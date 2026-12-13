// The assistant as a team member, behind the permission check (docs/OVERHAUL-PLAN.md section 6, step 6): queueing needs the task and the
// assistant, the policy and a confidential Series stop it, the plan can give the assistant its tasks, and closing or reassigning takes it back.
import { describe, expect, it } from 'vitest';
import { bootstrapStudio, emptyTree, type Ctx, type ProjectTree } from '@cadrel/kernel';
import { memoryStudioDb } from '@cadrel/store';
import { PermissionDenied, StudioService, dbAccess } from '../src/index';

const S = 'studio1';
const NOW = () => new Date('2026-10-27T10:00:00.000Z');
const denied = (p: Promise<unknown>) => p.then(() => false, (e) => e instanceof PermissionDenied);

const now = '2026-01-01T00:00:00.000Z';
const P = (id: string, parentId: string | null, extra: Record<string, unknown> = {}) => ({ id, parentId, name: id, kind: parentId ? 'Book' : 'Series', status: 'active' as const, order: 0, workflowId: null, stage: null, createdAt: now, updatedAt: now, ...extra });

async function studio(tree?: ProjectTree) {
  const db = memoryStudioDb();
  await bootstrapStudio(db, { studioId: S, actor: 'ana', now: NOW().toISOString() } as Ctx, { id: 'ana', name: 'Ana' });
  const svc = new StudioService({ db, studioId: S, access: dbAccess(db, S), now: NOW, ...(tree ? { projects: async () => tree } : {}) });
  const ana = svc.as('ana');
  const person = async (name: string, roleKey: string) => {
    const p = await ana.people.create({ name });
    await ana.people.grant({ subject: { kind: 'person', id: p.id }, roleId: `role_${roleKey}`, scope: { kind: 'studio', id: S } });
    return p.id;
  };
  return { svc, ana, person, db };
}

describe('the assistant queue behind the permission check', () => {
  it('queues, claims, submits and accepts as the person; the policy turned off stops every step', async () => {
    const { ana } = await studio();
    const t = await ana.work.createTask({ projectId: 'p1', title: 'Blurb' });
    const job = await ana.assistant.queue({ taskId: t.id, skill: 'outline-to-blurb' });
    expect((await ana.assistant.jobs({ ready: true })).map((j) => j.id)).toEqual([job.id]);
    await ana.assistant.claim(job.id, 'cowork');
    await ana.policy.set({ assistantEnabled: false });
    expect(await denied(ana.assistant.log(job.id, 'still here?'))).toBe(true);
    await ana.policy.set({ assistantEnabled: true });
    await ana.assistant.submit(job.id, { summary: 'A blurb.', files: [{ path: 'Marketing/Blurb.md', text: 'Storm.' }] });
    expect((await ana.work.task(t.id))!.status).toBe('in_review');
    const { task } = await ana.assistant.accept(job.id);
    expect(task.state).toBe('done');
  });

  it('a role without assistant.use cannot give a task to the assistant or run one', async () => {
    const { svc, ana, person } = await studio();
    const reader = await person('Gus', 'guest');
    const t = await ana.work.createTask({ projectId: 'p1', title: 'Keywords', assigneeId: reader });
    expect(await denied(svc.as(reader).assistant.queue({ taskId: t.id }))).toBe(true);
    const job = await ana.assistant.queue({ taskId: t.id });
    expect(await denied(svc.as(reader).assistant.claim(job.id, 'duet'))).toBe(true);
  });

  it('never queues a task of a confidential Series, and stops a queued one when the Series becomes confidential', async () => {
    const tree: ProjectTree = { ...emptyTree(), projects: [P('ser', null), P('b1', 'ser'), P('sec', null, { confidential: true }), P('b2', 'sec')] };
    const { ana } = await studio(tree);
    const open = await ana.work.createTask({ projectId: 'b1', title: 'Blurb' });
    const secret = await ana.work.createTask({ projectId: 'b2', title: 'Blurb' });
    await expect(ana.assistant.queue({ taskId: secret.id })).rejects.toThrow(/confidential/);
    expect(await ana.assistant.mayWorkOn('b2')).toEqual({ ok: false, reason: expect.stringMatching(/confidential/) });
    const job = await ana.assistant.queue({ taskId: open.id });
    tree.projects[0] = { ...tree.projects[0]!, confidential: true };
    expect(await ana.assistant.jobs({ ready: true })).toEqual([]);
    await expect(ana.assistant.claim(job.id, 'here')).rejects.toThrow(/confidential/);
  });

  it('a plan can give the assistant its tasks: blurb, keywords and the first edit pass, each starting when it waits on nothing', async () => {
    const tree: ProjectTree = { ...emptyTree(), projects: [P('ser', null), P('b1', 'ser')] };
    const { ana } = await studio(tree);
    const r = await ana.work.planProject({ projectId: 'b1', level: 'book', target: '2027-06-01', assistantKeys: ['b.blurb', 'b.keywords', 'b.dev'] });
    expect(r.assistant).toEqual({ queued: 3, reason: null });
    const jobs = await ana.assistant.jobs({ status: 'queued' });
    expect(jobs.map((j) => j.skill).sort()).toEqual(['developmental-edit', 'outline-to-blurb', 'outline-to-keywords']);
    expect(jobs.every((j) => !j.ready)).toBe(true); // the dev pass waits on the draft, the blurb on the dev pass, the keywords on the blurb
  });

  it('closing the task by hand or giving it to someone takes it back from the assistant', async () => {
    const { ana, person } = await studio();
    const bo = await person('Bo', 'author');
    const a = await ana.work.createTask({ projectId: 'p1', title: 'A' });
    const b = await ana.work.createTask({ projectId: 'p1', title: 'B' });
    const ja = await ana.assistant.queue({ taskId: a.id });
    const jb = await ana.assistant.queue({ taskId: b.id });
    await ana.work.setStatus(a.id, 'cancelled');
    await ana.work.updateTask(b.id, { assigneeId: bo });
    expect((await ana.assistant.job(ja.id))!.status).toBe('cancelled');
    expect((await ana.assistant.job(jb.id))!.status).toBe('cancelled');
    expect((await ana.work.task(b.id))!.assistant).toBeNull();
  });

  it('only the person who gave it the task adds its files, accepts it or sends it back (or task.manage)', async () => {
    const { svc, ana, person } = await studio();
    const al = await person('Al', 'author');
    const t = await svc.as(al).work.createTask({ projectId: 'p1', title: 'Mine', assigneeId: al });
    const job = await svc.as(al).assistant.queue({ taskId: t.id });
    expect(await denied(ana.assistant.attachInputs(job.id, []))).toBe(true);
    await svc.as(al).assistant.attachInputs(job.id, [{ path: 'Outline.md', text: 'x' }]);
    expect((await svc.as(al).assistant.job(job.id, true))!.inputs).toEqual([{ path: 'Outline.md', text: 'x' }]);
    expect((await svc.as(al).assistant.claim(job.id, 'here')).status).toBe('claimed');
  });

  it('makes connector tokens for oneself and a digest that lands in one’s own Inbox', async () => {
    const { ana } = await studio();
    const { token } = await ana.assistant.makeToken('Duet');
    expect(token).toMatch(/^cadrel_/);
    expect(await ana.assistant.tokens()).toHaveLength(1);
    const d = await ana.assistant.digest(true);
    expect(d.text).toMatch(/^Your week/);
    expect((await ana.work.notifications()).some((n) => n.kind === 'digest')).toBe(true);
  });
});
