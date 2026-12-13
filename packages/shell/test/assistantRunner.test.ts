// The assistant on this computer (docs/OVERHAUL-PLAN.md section 6, step 6), against a real Studio service: the files a job reads are added from
// the Book's folder (then its Series'), a job nobody picked up runs here when the person asked for that, a proposal is written into the Write
// folder only when accepted, a runner that breaks fails the job, a confidential Series takes back what the assistant had, and the weekly digest
// goes to the Inbox once a week.
import { describe, expect, it, vi } from 'vitest';
import { bootstrapStudio, emptyTree, type Ctx, type ProjectTree } from '@cadrel/kernel';
import { memoryStudioDb } from '@cadrel/store';
import { StudioService, dbAccess } from '@cadrel/service';
import { AssistantHost } from '../src/main/assistantHost';
import { unclaimed, type AssistantFiles, type RunHere } from '../src/main/assistantRunner';
import { fakeRunner } from '../src/main/agentRunner';
import type { AssistantSettings } from '../src/main/settings';

const S = 'studio1';
const at = '2026-01-01T00:00:00.000Z';
const P = (id: string, parentId: string | null, extra: Record<string, unknown> = {}) => ({ id, parentId, name: id === 'ser' ? 'Storm Series' : id === 'b1' ? 'Book One' : id, kind: parentId ? 'Book' : 'Series', status: 'active' as const, order: 0, workflowId: null, stage: null, createdAt: at, updatedAt: at, ...extra });

async function setup(o: { runner?: RunHere | null; settings?: AssistantSettings; now?: () => number } = {}) {
  let tree: ProjectTree = { ...emptyTree(), projects: [P('ser', null), P('b1', 'ser')] };
  const db = memoryStudioDb();
  const clock = { t: Date.parse('2026-10-27T10:00:00.000Z') };
  const now = o.now ?? (() => clock.t);
  await bootstrapStudio(db, { studioId: S, actor: 'ana', now: new Date(now()).toISOString() } as Ctx, { id: 'ana', name: 'Ana' });
  const svc = new StudioService({ db, studioId: S, access: dbAccess(db, S), now: () => new Date(now()), projects: async () => tree });
  const ana = svc.as('ana');
  // Book One's folder has the outline; the Series' folder has the premise; the manuscript is the Book's chapters
  const disk: Record<string, string> = { 'Book One/Outline.md': '# Outline\n\nA storm.', 'Storm/Premise.md': 'A sailor and a storm.', 'Book One/@manuscript': 'Chapter 1. Rain.' };
  const saved: Record<string, string> = {};
  const files: AssistantFiles = {
    folders: async (id) => (id === 'b1' ? ['Book One', 'Storm'] : id === 'ser' ? ['Storm'] : []),
    read: async (folder, file) => disk[`${folder}/${file}`] ?? null,
    manuscript: async (folder) => disk[`${folder}/@manuscript`] ?? null,
    save: async (folder, file, text) => void (saved[`${folder}/${file}`] = text)
  };
  let settings: AssistantSettings = o.settings ?? {};
  const changed = vi.fn();
  const host = new AssistantHost({
    service: () => ana.assistant,
    me: () => 'ana',
    files,
    tree: async () => tree,
    task: (id) => ana.work.task(id),
    settings: () => settings,
    saveSettings: (change) => {
      const a = { ...settings };
      change(a);
      settings = a;
    },
    apiKey: { get: async () => null, put: async () => undefined, delete: async () => undefined },
    makeRunner: () => {
      throw new Error('no SDK in tests');
    },
    fakeRunner: o.runner === undefined ? fakeRunner : o.runner,
    server: () => null,
    mayMarkConfidential: async () => true,
    setConfidential: async (id, on) => void (tree = { ...tree, projects: tree.projects.map((p) => (p.id === id ? { ...p, ...(on ? { confidential: true as const } : { confidential: undefined }) } : p)) }),
    changed,
    now
  });
  return { ana, host, saved, clock, changed, getSettings: () => settings };
}

describe('the assistant on this computer', () => {
  it('adds the files a job reads from the Book’s folder, then its Series’, and the manuscript', async () => {
    const { host } = await setup();
    const inputs = await host.runner.inputsFor({ projectId: 'b1', skill: 'developmental-edit', reads: ['@manuscript', 'Outline.md', 'Premise.md', 'Missing.md'] });
    expect(inputs).toEqual([
      { path: '@manuscript', text: 'Chapter 1. Rain.' },
      { path: 'Outline.md', text: '# Outline\n\nA storm.' },
      { path: 'Premise.md', text: 'A sailor and a storm.' }
    ]);
  });

  it('a job given to the assistant gets its files at the next pass, and a ready one nobody picked up runs here when asked to', async () => {
    const { ana, host, clock } = await setup({ settings: { autoRun: true, unclaimedMinutes: 3 } });
    const t = await ana.work.createTask({ projectId: 'b1', title: 'Write the blurb' });
    const job = await host.call('queue', [{ taskId: t.id, skill: 'outline-to-blurb' }]) as { id: string };
    await host.tick();
    const waiting = (await ana.assistant.job(job.id, true))!;
    expect(waiting.status).toBe('queued');
    expect(waiting.inputs?.map((i) => i.path)).toEqual(['Outline.md', 'Premise.md']);
    expect(unclaimed(waiting, 3, clock.t)).toBe(false);
    // nobody picks it up for three minutes: Cadrel runs it
    clock.t += 3 * 60_000;
    await host.tick();
    await vi.waitFor(async () => expect((await ana.assistant.job(job.id))!.status).toBe('submitted'));
    const done = (await ana.assistant.job(job.id))!;
    expect(done.runner).toBe('here');
    expect(done.result!.files.map((f) => f.path)).toEqual(['Marketing/Blurb.md']);
    expect(done.result!.files[0]!.text).toContain('from Outline.md, Premise.md');
    expect((await ana.work.task(t.id))!.status).toBe('in_review');
  });

  it('writes the proposal into the Write folder only when it is accepted, and closes the task', async () => {
    const { ana, host, saved } = await setup();
    const t = await ana.work.createTask({ projectId: 'b1', title: 'Keywords' });
    const job = await host.call('queue', [{ taskId: t.id, skill: 'outline-to-keywords' }]) as { id: string };
    await host.call('runHere', [job.id]);
    expect(saved).toEqual({});
    expect(await host.call('accept', [job.id])).toEqual({ written: ['Marketing/Keywords.md'] });
    expect(Object.keys(saved)).toEqual(['Book One/Marketing/Keywords.md']);
    expect((await ana.work.task(t.id))!.state).toBe('done');
  });

  it('a runner that breaks, or stops without a result, fails the job and gives the task back', async () => {
    const broken: RunHere = async (_j, _b, tools) => {
      await tools.log('Starting.');
      throw new Error('the network went away');
    };
    const { ana, host } = await setup({ runner: broken });
    const t = await ana.work.createTask({ projectId: 'b1', title: 'Blurb' });
    const job = await host.call('queue', [{ taskId: t.id, skill: 'outline-to-blurb' }]) as { id: string };
    const after = await host.call('runHere', [job.id]) as { status: string; log: { text: string }[] };
    expect(after.status).toBe('failed');
    expect(after.log.map((l) => l.text).join(' | ')).toContain('the network went away');
    expect((await ana.work.task(t.id))!.status).toBe('todo');
    // sent back, it waits again
    expect(((await host.call('sendBack', [job.id, 'Try once more.'])) as { status: string }).status).toBe('queued');
  });

  it('marking a Series confidential takes back what the assistant had of it', async () => {
    const { ana, host } = await setup({ runner: null });
    const t = await ana.work.createTask({ projectId: 'b1', title: 'Blurb' });
    const job = await host.call('queue', [{ taskId: t.id }]) as { id: string };
    const s = await host.call('setConfidential', ['ser', true]) as { series: { id: string; confidential: boolean }[] };
    expect(s.series.find((x) => x.id === 'ser')!.confidential).toBe(true);
    expect((await ana.assistant.job(job.id))!.status).toBe('cancelled');
    await expect(host.call('queue', [{ taskId: t.id }])).rejects.toThrow(/confidential/);
    await expect(host.call('setConfidential', ['b1', true])).rejects.toThrow(/Only a Series/);
  });

  it('without a key or a runner, Run here says how to get one; a bad key is refused', async () => {
    const { ana, host } = await setup({ runner: null });
    const t = await ana.work.createTask({ projectId: 'b1', title: 'Blurb' });
    const job = await host.call('queue', [{ taskId: t.id }]) as { id: string };
    await expect(host.call('runHere', [job.id])).rejects.toThrow(/API key/);
    await expect(host.call('setApiKey', ['not a key'])).rejects.toThrow(/does not look like/);
    expect((await host.state()).canRunHere).toBe(false);
    await expect(host.call('rm -rf', [])).rejects.toThrow(/not something/);
  });

  it('puts the weekly digest in the Inbox once a week, starting a week after it is first on', async () => {
    const { ana, host, clock, getSettings } = await setup({ runner: null });
    await host.tick();
    expect(getSettings().lastDigest).toBeTruthy();
    expect((await ana.work.notifications({})).filter((n) => n.kind === 'digest')).toHaveLength(0);
    clock.t += 7 * 24 * 3600_000;
    await host.tick();
    await host.tick();
    const digests = (await ana.work.notifications({})).filter((n) => n.kind === 'digest');
    expect(digests).toHaveLength(1);
    expect(digests[0]!.actor).toBe('assistant');
  });
});
