// F8, the assistant's pre-format cleanup, end to end on one computer with real files: a task given to the assistant with the Pre-format cleanup skill
// is run by Cadrel itself (no API key, no model), reads the manuscript as written, and leaves notes in Write's notes panel; the stat sheet, system
// messages, texts and letter come as suggestions that wrap their paragraphs in the element, the rest as comments.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { bootstrapStudio, emptyTree, type Ctx, type ProjectTree } from '@cadrel/kernel';
import { memoryStudioDb } from '@cadrel/store';
import { StudioService, dbAccess } from '@cadrel/service';
import { LITRPG_PLAIN } from '@cadrel/write/src/shared/export/testing/litrpgPlain';
import { nodeFs } from '@cadrel/write/electron/nodeFs';
import { getNotes } from '@cadrel/write/src/shared/agent/tools';
import { AssistantHost } from '../src/main/assistantHost';
import type { AssistantFiles } from '../src/main/assistantRunner';
import { localRunners } from '../src/main/localRunners';
import { ProjectDocs } from '../src/main/projectDocs';

const S = 'studio1';
let root: string;
afterEach(() => rmSync(root, { recursive: true, force: true }));

async function setup(withKey = false) {
  root = mkdtempSync(path.join(tmpdir(), 'cleanup-'));
  mkdirSync(path.join(root, 'Book One', 'Manuscript'), { recursive: true });
  mkdirSync(path.join(root, 'Book One', '.cadrel'), { recursive: true });
  writeFileSync(path.join(root, 'Book One', '.cadrel', 'project.json'), '{"status":"drafting"}');
  writeFileSync(path.join(root, 'Book One', 'Manuscript', 'Book One.md'), LITRPG_PLAIN);
  const docs = new ProjectDocs(() => root);
  const tree: ProjectTree = { ...emptyTree(), projects: [{ id: 'ser', parentId: null, name: 'Storm Series', kind: 'Series', status: 'active', order: 0, createdAt: '2026-01-01T00:00:00.000Z' } as never, { id: 'b1', parentId: 'ser', name: 'Book One', kind: 'Book', status: 'active', order: 0, createdAt: '2026-01-01T00:00:00.000Z' } as never] };
  const db = memoryStudioDb();
  const now = () => Date.parse('2026-10-27T10:00:00.000Z');
  await bootstrapStudio(db, { studioId: S, actor: 'ana', now: new Date(now()).toISOString() } as Ctx, { id: 'ana', name: 'Ana' });
  const svc = new StudioService({ db, studioId: S, access: dbAccess(db, S), now: () => new Date(now()), projects: async () => tree });
  const ana = svc.as('ana');
  const files: AssistantFiles = {
    folders: async (id) => (id === 'b1' ? ['Book One'] : []),
    read: async (folder, file) => (await docs.read(folder, file))?.text ?? null,
    manuscript: (folder) => docs.manuscript(folder),
    markdown: (folder) => docs.markdown(folder),
    save: async (folder, file, text) => void (await docs.save(folder, file, text, false)),
    placeNotes: (folder, skill, notes) => docs.placeNotes(folder, skill, notes),
    withdrawNotes: (folder, ids) => docs.withdrawNotes(folder, ids)
  };
  const host = new AssistantHost({
    service: () => ana.assistant, me: () => 'ana', files, tree: async () => tree, task: (id) => ana.work.task(id),
    settings: () => ({}), saveSettings: () => undefined,
    apiKey: { get: async () => (withKey ? 'sk-test' : null), put: async () => undefined, delete: async () => undefined },
    makeRunner: () => { throw new Error('no model in this test'); },
    localRunners: localRunners(files),
    server: () => null, mayMarkConfidential: async () => true, setConfidential: async () => undefined, now
  });
  return { ana, host, docs };
}

const reviewItems = async () => {
  const notes = await getNotes({ fs: nodeFs, root, agent: 'cadrel', agentName: 'Cadrel' }, 'Book One');
  return notes.map((n) => ({ kind: n.kind, fence: n.fence, quote: n.quote, replacement: n.replacement, category: n.category }));
};

describe('F8: Pre-format cleanup runs here with no key and leaves notes in Write', () => {
  it('finds a plain-text LitRPG manuscript’s elements and puts them in the notes panel as suggestions and comments; accepting the job closes the task', async () => {
    const { ana, host } = await setup(false);
    const t = await ana.work.createTask({ projectId: 'b1', title: 'Pre-format cleanup' });
    const job = (await host.call('queue', [{ taskId: t.id, skill: 'format-cleanup' }])) as { id: string };
    const done = (await host.call('runHere', [job.id])) as { status: string; runner: string; result: { summary: string; notes: { kind: string }[] } };
    expect(done.status).toBe('submitted');
    expect(done.runner).toBe('here');
    expect(done.result.summary).toMatch(/1 stat sheet, 1 system message, 1 run of text messages, 1 letter/);
    expect(done.result.notes).toHaveLength(6);
    // they are in Write's notes panel already, signed for the skill
    const items = await reviewItems();
    expect(items.map((i) => i.fence?.name ?? i.kind).sort()).toEqual(['comment', 'comment', 'letter', 'stats', 'system', 'texts']);
    expect(items.every((i) => i.category === 'format')).toBe(true);
    expect(items.find((i) => i.fence?.name === 'stats')).toMatchObject({ fence: { name: 'stats', arg: 'Character Sheet' }, replacement: 'Name: Kael\nLevel: 1\nSTR: 12\nDEX: 9\nClass: Wanderer' });
    // the manuscript itself is untouched
    expect(readFileSync(path.join(root, 'Book One', 'Manuscript', 'Book One.md'), 'utf8')).toBe(LITRPG_PLAIN);
    expect(await host.call('accept', [job.id])).toMatchObject({ notes: 6 });
    expect((await ana.work.task(t.id))!.state).toBe('done');
  });

  it('a skill that needs a model still asks for a key; only the cleanup runs without one', async () => {
    const { ana, host } = await setup(false);
    const t = await ana.work.createTask({ projectId: 'b1', title: 'Blurb' });
    const job = (await host.call('queue', [{ taskId: t.id, skill: 'outline-to-blurb' }])) as { id: string };
    await expect(host.call('runHere', [job.id])).rejects.toThrow(/API key/);
  });
});
