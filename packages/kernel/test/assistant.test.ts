// The assistant queue (docs/OVERHAUL-PLAN.md section 6, step 6): a task given to the assistant becomes a job, is claimed once it waits on nothing,
// logs, and comes back as a proposal In review with the person who gave it; accepting finishes the task, sending back queues it again.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  TEMPLATE_SKILLS, ASSISTANT_SKILLS, DEFAULT_PRODUCTION, WorkError, acceptJob, addDependency, attachInputs, cancelJob, claimJob, createPerson, createTask, digestFor, failJob, getJob, getTask,
  listJobs, listNotifications, logJob, makeToken, listTokens, personForToken, queueJob, requeueJob, revokeToken, setTaskStatus, submitJob, type Ctx
} from '../src/index';
import type { Db } from '../src/vault';
import { memoryDb } from './sqlite';

let db: Db, ana: string, bo: string;
let tick = 0;
const at = (actor: string): Ctx => ({ studioId: 's1', actor, now: new Date(Date.parse('2026-03-02T10:00:00Z') + tick++ * 1000).toISOString() });
const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof WorkError ? e.code : `other:${(e as Error).message}`));
beforeEach(async () => {
  db = memoryDb();
  const c = { studioId: 's1', actor: 'system', now: '2026-01-01T09:00:00.000Z' };
  ana = (await createPerson(db, c, { name: 'Ana' })).id;
  bo = (await createPerson(db, c, { name: 'Bo' })).id;
});

describe('skills', () => {
  it('every template key it names is in the default template, and every skill it names exists', () => {
    const keys = new Set(DEFAULT_PRODUCTION.tasks.map((t) => t.key));
    for (const [k, s] of Object.entries(TEMPLATE_SKILLS)) {
      expect(keys.has(k), k).toBe(true);
      expect(ASSISTANT_SKILLS[s], s).toBeTruthy();
    }
  });
});

describe('the queue', () => {
  it('queues a task, stays with the person, is claimed once, logs, and comes back In review as a proposal', async () => {
    const t = await createTask(db, at(ana), { projectId: 'b1', title: 'Blurb', assigneeId: bo });
    const job = await queueJob(db, at(ana), { taskId: t.id, skill: 'outline-to-blurb' });
    expect([job.status, job.ready, job.writes, job.requestedBy]).toEqual(['queued', true, ['Marketing/Blurb.md'], ana]);
    const queued = await getTask(db, at(ana), t.id);
    expect([queued!.assigneeId, queued!.reviewerId, queued!.assistant?.status]).toEqual([ana, ana, 'queued']);
    expect(await code(queueJob(db, at(ana), { taskId: t.id }))).toBe('exists');

    await attachInputs(db, at(ana), job.id, [{ path: 'Outline.md', text: 'Chapter one: a storm.' }]);
    const claimed = await claimJob(db, at(ana), job.id, 'cowork');
    expect([claimed.status, claimed.runner, claimed.inputs]).toEqual(['claimed', 'cowork', [{ path: 'Outline.md', text: 'Chapter one: a storm.' }]]);
    expect((await getTask(db, at(ana), t.id))!.status).toBe('in_progress');
    expect(await code(claimJob(db, at(bo), job.id, 'duet'))).toBe('conflict');
    expect(await code(logJob(db, at(bo), job.id, 'not mine'))).toBe('conflict');
    await logJob(db, at(ana), job.id, 'Read the outline.');

    expect(await code(submitJob(db, at(ana), job.id, { summary: 'Done', files: [{ path: 'Chapters/01.md', text: 'x' }] }))).toBe('invalid');
    expect(await code(submitJob(db, at(ana), job.id, { summary: '' }))).toBe('invalid');
    const sent = await submitJob(db, at(ana), job.id, { summary: 'A blurb in three paragraphs.', files: [{ path: 'Marketing/Blurb.md', text: 'The storm came.' }, { path: 'Assistant/Notes.md', text: 'alt hooks' }] });
    expect([sent.status, sent.log.map((l) => l.text)]).toEqual(['submitted', ['Started (Cowork).', 'Read the outline.', 'Sent for review.']]);
    const review = (await getTask(db, at(ana), t.id))!;
    expect([review.status, review.assigneeId, review.reviewerId]).toEqual(['in_review', ana, ana]);
    // the person is told even though their own runner did the work
    const told = await listNotifications(db, at(ana), ana, {});
    expect(told.some((n) => n.kind === 'proposal' && n.actor === 'assistant' && n.taskId === t.id)).toBe(true);

    const { job: done, task } = await acceptJob(db, at(ana), job.id);
    expect([done.status, task.state]).toEqual(['accepted', 'done']);
    expect((await getTask(db, at(ana), t.id))!.assistant).toBeNull();
  });

  it('an edit comes back as notes on the manuscript, never as a document; other skills leave no notes', async () => {
    const t = await createTask(db, at(ana), { projectId: 'b1', title: 'Developmental edit' });
    const job = await queueJob(db, at(ana), { taskId: t.id, skill: 'developmental-edit' });
    expect(job.writes).toEqual([]);
    await attachInputs(db, at(ana), job.id, [{ path: '@manuscript/Manuscript/Book.md', text: '## Chapter 0: One\n\nRain.' }]);
    expect((await getJob(db, at(ana), job.id, true))!.inputs!.map((i) => i.path)).toEqual(['@manuscript/Manuscript/Book.md']);
    expect(await code(attachInputs(db, at(ana), job.id, [{ path: '@manuscript/../x', text: 'no' }]))).toBe('invalid');
    await claimJob(db, at(ana), job.id, 'duet');
    // an edit with no notes, a note with no quote, a comment with nothing to say, a suggestion with no replacement: all refused
    expect(await code(submitJob(db, at(ana), job.id, { summary: 'Looks fine.' }))).toBe('invalid');
    expect(await code(submitJob(db, at(ana), job.id, { summary: 'x', notes: [{ file: 'Manuscript/Book.md', kind: 'comment', body: 'Hm' }] }))).toBe('invalid');
    expect(await code(submitJob(db, at(ana), job.id, { summary: 'x', notes: [{ file: 'Manuscript/Book.md', kind: 'comment', quote: 'Rain' }] }))).toBe('invalid');
    expect(await code(submitJob(db, at(ana), job.id, { summary: 'x', notes: [{ file: 'Manuscript/Book.md', kind: 'suggestion', quote: 'Rain' }] }))).toBe('invalid');
    const sent = await submitJob(db, at(ana), job.id, {
      summary: 'The opening is slow.',
      files: [],
      notes: [
        { file: '@manuscript/Manuscript/Book.md', kind: 'comment', quote: 'Rain.', body: 'Start with a person.', chapter: 0, ignored: true },
        { file: 'Manuscript/Book.md', kind: 'suggestion', quote: 'Rain', replacement: 'Sleet', category: 'word choice' }
      ]
    });
    expect(sent.result!.notes).toEqual([
      { file: 'Manuscript/Book.md', kind: 'comment', quote: 'Rain.', body: 'Start with a person.', chapter: 0 },
      { file: 'Manuscript/Book.md', kind: 'suggestion', quote: 'Rain', replacement: 'Sleet', category: 'word choice' }
    ]);
    expect(sent.log.at(-1)!.text).toBe('Sent for review, with 2 notes on the manuscript.');
    for (const s of ['developmental-edit', 'line-edit', 'copy-edit']) expect(ASSISTANT_SKILLS[s]!.notes?.need, s).toBe('required');
    expect(ASSISTANT_SKILLS['continuity-check']!.notes?.need).toBe('allowed');

    const blurb = await createTask(db, at(ana), { projectId: 'b1', title: 'Blurb' });
    const bj = await queueJob(db, at(ana), { taskId: blurb.id, skill: 'outline-to-blurb' });
    await claimJob(db, at(ana), bj.id, 'cowork');
    expect(await code(submitJob(db, at(ana), bj.id, { summary: 'x', files: [{ path: 'Marketing/Blurb.md', text: 'y' }], notes: [{ file: 'a.md', kind: 'comment', quote: 'q', body: 'b' }] }))).toBe('invalid');
  });

  it('F8: the format skills leave notes (or, for store copy, a file), and a suggestion can turn lines into a book element', async () => {
    for (const id of ['format-cleanup', 'format-review']) expect(ASSISTANT_SKILLS[id]!.notes?.need, id).toBe('allowed');
    expect(ASSISTANT_SKILLS['store-copy']).toMatchObject({ writes: ['Marketing/Store Copy.md'] });
    expect(ASSISTANT_SKILLS['store-copy']!.notes).toBeUndefined();
    const t = await createTask(db, at(ana), { projectId: 'b1', title: 'Pre-format cleanup' });
    const job = await queueJob(db, at(ana), { taskId: t.id, skill: 'format-cleanup' });
    await claimJob(db, at(ana), job.id, 'here');
    const stats = { file: 'Manuscript/Book.md', kind: 'suggestion', quote: 'Name: Kael\nLevel: 1\nSTR: 12', replacement: 'Name: Kael\nLevel: 1\nSTR: 12', fence: { name: 'stats', arg: 'Sheet' }, category: 'format' };
    // only a suggestion can be an element, and only a known one; a title is one line
    expect(await code(submitJob(db, at(ana), job.id, { summary: 'x', notes: [{ ...stats, kind: 'comment', body: 'b' }] }))).toBe('invalid');
    expect(await code(submitJob(db, at(ana), job.id, { summary: 'x', notes: [{ ...stats, fence: { name: 'wobble' } }] }))).toBe('invalid');
    expect(await code(submitJob(db, at(ana), job.id, { summary: 'x', notes: [{ ...stats, fence: { name: 'stats', arg: 'two\nlines' } }] }))).toBe('invalid');
    const sent = await submitJob(db, at(ana), job.id, { summary: 'One stat sheet.', files: [], notes: [stats] });
    expect(sent.result!.notes).toEqual([{ ...stats }]);
    // nothing to clean up is a fine answer
    const t2 = await createTask(db, at(ana), { projectId: 'b1', title: 'Cleanup again' });
    const j2 = await queueJob(db, at(ana), { taskId: t2.id, skill: 'format-cleanup' });
    await claimJob(db, at(ana), j2.id, 'here');
    expect((await submitJob(db, at(ana), j2.id, { summary: 'Nothing to clean up.', files: [], notes: [] })).status).toBe('submitted');
  });

  it('a job whose task waits on something open is not ready and cannot be claimed until it is done', async () => {
    const draft = await createTask(db, at(ana), { projectId: 'b1', title: 'Draft' });
    const dev = await createTask(db, at(ana), { projectId: 'b1', title: 'Developmental pass' });
    await addDependency(db, at(ana), dev.id, draft.id);
    const job = await queueJob(db, at(ana), { taskId: dev.id, skill: 'developmental-edit' });
    expect([job.ready, job.waitingOn]).toEqual([false, ['Draft']]);
    expect(await listJobs(db, at(ana), { ready: true })).toEqual([]);
    expect(await code(claimJob(db, at(ana), job.id, 'here'))).toBe('blocked');
    await setTaskStatus(db, at(ana), draft.id, 'done');
    expect((await listJobs(db, at(ana), { ready: true })).map((j) => j.id)).toEqual([job.id]);
    expect((await claimJob(db, at(ana), job.id, 'here')).status).toBe('claimed');
  });

  it('send back queues it again with the note in its brief; a failure returns the task to To do and says why', async () => {
    const t = await createTask(db, at(ana), { projectId: 'b1', title: 'Keywords' });
    const job = await queueJob(db, at(ana), { taskId: t.id, skill: 'outline-to-keywords' });
    await claimJob(db, at(ana), job.id, 'here');
    await submitJob(db, at(ana), job.id, { summary: 'Seven lines.', files: [{ path: 'Marketing/Keywords.md', text: 'a\nb' }] });
    const back = await requeueJob(db, at(ana), job.id, 'Fewer trope words.');
    expect([back.status, back.attempts, back.brief]).toEqual(['queued', 1, expect.stringContaining('Fewer trope words.')]);
    expect((await getTask(db, at(ana), t.id))!.status).toBe('todo');
    await claimJob(db, at(ana), job.id, 'here');
    const failed = await failJob(db, at(ana), job.id, 'No outline found.');
    expect([failed.status, (await getTask(db, at(ana), t.id))!.status]).toEqual(['failed', 'todo']);
    expect((await listNotifications(db, at(ana), ana, {})).some((n) => n.kind === 'status' && /No outline found/.test(n.text))).toBe(true);
    expect((await cancelJob(db, at(ana), job.id)).status).toBe('cancelled');
    expect((await getTask(db, at(ana), t.id))!.assistant).toBeNull();
  });

  it('keeps the inputs within one row: what does not fit is cut and marked', async () => {
    const t = await createTask(db, at(ana), { projectId: 'b1', title: 'Line pass' });
    const job = await queueJob(db, at(ana), { taskId: t.id, skill: 'line-edit' });
    const big = 'x'.repeat(1_600_000);
    const j = await attachInputs(db, at(ana), job.id, [{ path: '@manuscript', text: big }]);
    const withText = (await getJob(db, at(ana), j.id, true))!;
    expect([withText.inputs![0]!.text.length, withText.inputs![0]!.truncated]).toEqual([1_500_000, true]);
    expect(await code(attachInputs(db, at(ana), job.id, [{ path: '../secret', text: '' }]))).toBe('invalid');
  });
});

describe('connector tokens', () => {
  it('are shown once, kept as a hash, name their person, and stop working when revoked', async () => {
    const { token, record } = await makeToken(db, at(ana), 'Duet');
    expect(token.startsWith('cadrel_')).toBe(true);
    expect(await personForToken(db, at(ana), token)).toBe(ana);
    expect(await personForToken(db, at(ana), 'cadrel_wrong')).toBeNull();
    await revokeToken(db, at(bo), record.id); // not Bo's: nothing happens
    expect(await personForToken(db, at(ana), token)).toBe(ana);
    await revokeToken(db, at(ana), record.id);
    expect(await personForToken(db, at(ana), token)).toBeNull();
    expect((await listTokens(db, at(ana), ana))[0]!.revokedAt).not.toBeNull();
  });
});

describe('the digest', () => {
  it('counts what was done, what waits for review, what is late and what is due', async () => {
    const a = await createTask(db, at(ana), { projectId: 'b1', title: 'Late', assigneeId: ana, due: '2026-02-01' });
    await createTask(db, at(ana), { projectId: 'b1', title: 'Soon', assigneeId: ana, due: '2026-03-05' });
    const d = await createTask(db, at(ana), { projectId: 'b1', title: 'Done one' });
    await setTaskStatus(db, at(ana), d.id, 'done');
    const g = await digestFor(db, at(ana), ana, null);
    expect([g.done, g.proposals, g.late, g.dueSoon]).toEqual([1, 0, 1, 1]);
    expect(g.text).toMatch(/1 task done/);
    expect((await digestFor(db, at(ana), ana, [])).done).toBe(0);
    void a;
  });
});
