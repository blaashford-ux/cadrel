// The Planner's records (docs/OVERHAUL-PLAN.md section 7): statuses over the old states, priorities, subtasks one level deep, labels, a checklist,
// comments with @mentions, watchers, and the notifications each change causes (never to the person who made it).
import { beforeEach, describe, expect, it } from 'vitest';
import {
  WorkError, addCheckItem, addComment, addDependency, createPerson, createTask, deleteComment, editComment, findMentions, listChecklist, listComments, listNotifications, listTasks,
  listWatchers, markNotificationsRead, setCheckItem, setTaskState, setTaskStatus, setWatching, taskActivity, unreadCount, updateTask, checklistCounts, type Ctx
} from '../src/index';
import type { Db } from '../src/vault';
import { memoryDb } from './sqlite';

let db: Db, ana: string, bo: string, cy: string, ana2: string;
let tick = 0;
const at = (actor: string): Ctx => ({ studioId: 's1', actor, now: new Date(Date.UTC(2026, 9, 27, 10, 0, tick++)).toISOString() });
const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof WorkError ? e.code : `other:${(e as Error).message}`));
const inbox = async (who: string) => (await listNotifications(db, at(who), who)).map((n) => `${n.kind}: ${n.text}`);
beforeEach(async () => {
  db = memoryDb();
  const c = { studioId: 's1', actor: 'system', now: '2026-10-27T09:00:00.000Z' };
  const make = async (name: string) => (await createPerson(db, c, { name })).id;
  ana = await make('Ana');
  bo = await make('Bo');
  cy = await make('Cy Young');
  ana2 = await make('Ana Ruiz');
});

describe('statuses', () => {
  it('a task starts To do and Normal; a status moves its state with it; old tasks read from their state', async () => {
    const t = await createTask(db, at(ana), { projectId: 'p1', title: 'Outline' });
    expect([t.status, t.state, t.priority, t.reporterId]).toEqual(['todo', 'open', 'normal', ana]);
    expect((await setTaskStatus(db, at(ana), t.id, 'in_progress')).state).toBe('open');
    const done = await setTaskStatus(db, at(ana), t.id, 'done');
    expect([done.status, done.state, !!done.doneAt]).toEqual(['done', 'done', true]);
    expect((await setTaskState(db, at(ana), t.id, 'open')).status).toBe('todo');
    expect((await setTaskState(db, at(ana), t.id, 'cancelled')).status).toBe('cancelled');
    await db.batch([{ sql: "INSERT INTO task (id, studio_id, project_id, title, state, created_at, created_by, updated_at, updated_by) VALUES ('old', 's1', 'p1', 'Old', 'done', 'x', 'x', 'x', 'x')" }]);
    expect((await listTasks(db, at(ana), { state: 'any' })).find((x) => x.id === 'old')).toMatchObject({ status: 'done', priority: 'normal', labels: [] });
  });
  it('Done waits for what a task depends on; a new task cannot start closed', async () => {
    const a = await createTask(db, at(ana), { projectId: 'p1', title: 'Draft' });
    const b = await createTask(db, at(ana), { projectId: 'p1', title: 'Edit' });
    await addDependency(db, at(ana), b.id, a.id);
    expect(await code(setTaskStatus(db, at(ana), b.id, 'done'))).toBe('blocked');
    expect(await code(createTask(db, at(ana), { projectId: 'p1', title: 'x', status: 'done' }))).toBe('invalid');
    expect(await code(setTaskStatus(db, at(ana), a.id, 'nope' as never))).toBe('invalid');
  });
});

describe('fields', () => {
  it('priority, dates, estimate, phase, track and labels are checked and kept', async () => {
    const t = await createTask(db, at(ana), { projectId: 'p1', title: 'Cover brief', priority: 'high', start: '2026-11-01', due: '2026-11-10', estimateDays: 2.25, phase: 'Outline', track: 'cover', labels: ['Art ', 'art', 'Urgent fix'] });
    expect(t).toMatchObject({ priority: 'high', start: '2026-11-01', estimateDays: 2.3, phase: 'Outline', track: 'cover', labels: ['art', 'urgent fix'] });
    expect((await updateTask(db, at(ana), t.id, { labels: [] })).labels).toEqual([]);
    expect(await code(updateTask(db, at(ana), t.id, { start: '2026-12-01' }))).toBe('invalid'); // after it is due
    expect(await code(updateTask(db, at(ana), t.id, { priority: 'meh' as never }))).toBe('invalid');
    expect(await code(updateTask(db, at(ana), t.id, { track: 'nope' as never }))).toBe('invalid');
    expect(await code(updateTask(db, at(ana), t.id, { estimateDays: -1 }))).toBe('invalid');
  });
  it('subtasks go one level deep, in the same project', async () => {
    const parent = await createTask(db, at(ana), { projectId: 'p1', title: 'Launch' });
    const child = await createTask(db, at(ana), { projectId: 'p1', title: 'Ads', parentId: parent.id });
    expect(child.parentId).toBe(parent.id);
    expect(await code(createTask(db, at(ana), { projectId: 'p1', title: 'Deeper', parentId: child.id }))).toBe('invalid');
    expect(await code(createTask(db, at(ana), { projectId: 'p2', title: 'Elsewhere', parentId: parent.id }))).toBe('invalid');
    expect(await code(updateTask(db, at(ana), parent.id, { parentId: child.id }))).toBe('invalid');
    expect(await code(updateTask(db, at(ana), parent.id, { parentId: parent.id }))).toBe('invalid');
  });
});

describe('notifications', () => {
  it('assigning tells the new assignee, never the person who did it', async () => {
    const t = await createTask(db, at(ana), { projectId: 'p1', title: 'Blurb', assigneeId: bo });
    await createTask(db, at(ana), { projectId: 'p1', title: 'Mine', assigneeId: ana });
    await updateTask(db, at(ana), t.id, { assigneeId: cy });
    expect(await inbox(bo)).toEqual(['assigned: assigned you “Blurb”']);
    expect(await inbox(cy)).toEqual(['assigned: assigned you “Blurb”']);
    expect(await inbox(ana)).toEqual([]);
  });
  it('In review tells the reviewer; Done tells the watchers and whoever was waiting on it', async () => {
    const draft = await createTask(db, at(ana), { projectId: 'p1', title: 'Draft', assigneeId: bo, reviewerId: cy });
    const edit = await createTask(db, at(ana), { projectId: 'p1', title: 'Edit', assigneeId: ana2 });
    await addDependency(db, at(ana), edit.id, draft.id);
    await setTaskStatus(db, at(bo), draft.id, 'in_review');
    expect(await inbox(cy)).toEqual(['review: asked you to review “Draft”']);
    await setTaskStatus(db, at(cy), draft.id, 'done');
    expect(await inbox(bo)).toContain('done: finished “Draft”');
    expect(await inbox(ana)).toContain('done: finished “Draft”'); // the reporter watches
    expect(await inbox(ana2)).toContain('unblocked: finished “Draft”, which “Edit” was waiting on');
    expect(await inbox(cy)).not.toContain('done: finished “Draft”'); // the person who finished it
  });
  it('are counted, read one by one or all at once, and only the person’s own', async () => {
    await createTask(db, at(ana), { projectId: 'p1', title: 'A', assigneeId: bo });
    await createTask(db, at(ana), { projectId: 'p1', title: 'B', assigneeId: bo });
    const [first] = await listNotifications(db, at(bo), bo);
    expect(await unreadCount(db, at(bo), bo)).toBe(2);
    await markNotificationsRead(db, at(cy), cy, [first!.id]); // not Cy's
    expect(await unreadCount(db, at(bo), bo)).toBe(2);
    await markNotificationsRead(db, at(bo), bo, [first!.id]);
    expect(await unreadCount(db, at(bo), bo)).toBe(1);
    await markNotificationsRead(db, at(bo), bo);
    expect(await unreadCount(db, at(bo), bo)).toBe(0);
    expect((await listNotifications(db, at(bo), bo, { unread: true }))).toEqual([]);
  });
});

describe('comments', () => {
  it('finds @mentions by whole name, longest first, in any case', () => {
    const people = [{ id: 'a', name: 'Ana' }, { id: 'r', name: 'Ana Ruiz' }, { id: 'b', name: 'Bo' }];
    expect(findMentions('@ana ruiz can you look? cc @Bo', people)).toEqual(['r', 'b']);
    expect(findMentions('@Ana and @Bob', people)).toEqual(['a']);
    expect(findMentions('email bo@x.test', people)).toEqual([]);
  });
  it('a comment tells the people it mentions, and the other watchers that there is a comment', async () => {
    const t = await createTask(db, at(ana), { projectId: 'p1', title: 'Cover', assigneeId: bo });
    const c1 = await addComment(db, at(bo), { taskId: t.id, body: 'Draft attached. @Cy Young what do you think?' });
    expect(c1.mentions).toEqual([cy]);
    expect(await inbox(cy)).toEqual(['mentioned: mentioned you on “Cover”: Draft attached. @Cy Young what do you think?']);
    expect(await inbox(ana)).toEqual(['comment: commented on “Cover”: Draft attached. @Cy Young what do you think?']);
    expect(await listWatchers(db, t.id)).toEqual([ana, bo, cy].sort());
    const reply = await addComment(db, at(cy), { taskId: t.id, body: 'Love it', parentId: c1.id });
    const deeper = await addComment(db, at(bo), { taskId: t.id, body: 'Thanks', parentId: reply.id });
    expect([reply.parentId, deeper.parentId]).toEqual([c1.id, c1.id]); // one level
    expect((await listComments(db, at(ana), t.id)).map((c) => c.body)).toEqual(['Draft attached. @Cy Young what do you think?', 'Love it', 'Thanks']);
  });
  it('edits tell only newly mentioned people; a removed comment keeps its place', async () => {
    const t = await createTask(db, at(ana), { projectId: 'p1', title: 'Blurb' });
    const c1 = await addComment(db, at(ana), { taskId: t.id, body: 'Ask @Bo' });
    await editComment(db, at(ana), c1.id, 'Ask @Bo and @Ana Ruiz');
    expect(await inbox(bo)).toHaveLength(1);
    expect(await inbox(ana2)).toEqual(['mentioned: mentioned you on “Blurb”']);
    await deleteComment(db, at(ana), c1.id);
    expect((await listComments(db, at(ana), t.id))[0]).toMatchObject({ body: '', mentions: [] });
    expect(await code(editComment(db, at(ana), c1.id, 'again'))).toBe('conflict');
    expect(await code(addComment(db, at(ana), { taskId: t.id, body: '  ' }))).toBe('invalid');
  });
});

describe('checklist, watching and activity', () => {
  it('keeps a checklist in order and counts it', async () => {
    const t = await createTask(db, at(ana), { projectId: 'p1', title: 'Pre-launch' });
    const a = await addCheckItem(db, at(ana), t.id, 'ARC copies sent');
    await addCheckItem(db, at(ana), t.id, 'Newsletter scheduled');
    await setCheckItem(db, at(ana), a.id, { done: true });
    expect((await listChecklist(db, t.id)).map((i) => [i.text, i.done])).toEqual([['ARC copies sent', true], ['Newsletter scheduled', false]]);
    expect(await checklistCounts(db, [t.id])).toEqual({ [t.id]: { done: 1, total: 2 } });
  });
  it('a person can watch and stop watching; activity lists what happened, newest first', async () => {
    const t = await createTask(db, at(ana), { projectId: 'p1', title: 'Ads' });
    expect(await setWatching(db, at(bo), t.id, bo, true)).toEqual([ana, bo].sort());
    expect(await setWatching(db, at(ana), t.id, ana, false)).toEqual([bo]);
    await setTaskStatus(db, at(ana), t.id, 'in_progress');
    expect((await taskActivity(db, t.id)).map((a) => a.action)).toEqual(['task.status', 'task.create']);
  });
});
