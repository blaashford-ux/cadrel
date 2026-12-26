// The production template on this computer (docs/OVERHAUL-PLAN.md section 5): what the computer knows for the rules (Write's words and goal, an
// outline, Market links on the Book or its Series), throttling the checks, and the Timeline's layout.
import { describe, expect, it } from 'vitest';
import type { ProjectTree } from '@cadrel/kernel';
import { localFacts, planLevelOf, throttle } from '../src/main/production';
import { timelineModel, type PlannerTask } from '../src/renderer/plannerModel';

const tree: ProjectTree = {
  version: 1,
  projects: [
    { id: 's', name: 'Series', parentId: null, status: 'active', createdAt: 'x', kind: 'Series' },
    { id: 'b', name: 'Book One', parentId: 's', status: 'active', createdAt: 'x', kind: 'Book' },
    { id: 'c', name: 'Book Two', parentId: 's', status: 'active', createdAt: 'x', kind: 'Book' }
  ],
  links: [
    { projectId: 'b', module: 'write', ref: 'book-one' },
    { projectId: 's', module: 'market', ref: 'cat-1' },
    { projectId: 'b', module: 'market', ref: 'cat-2' },
    { projectId: 'b', module: 'market', ref: 'cat-1' },
    { projectId: 's', module: 'comp', ref: 'B000000001' }
  ]
} as unknown as ProjectTree;
const src = { write: async () => [{ name: 'book-one', words: 41000, goalWords: 90000 }], hasOutline: async (f: string) => f === 'book-one' };

describe('what this computer knows', () => {
  it('a Book has its Write folder’s words, goal and outline, and counts its Series’ Market links once each', async () => {
    expect(await localFacts(tree, 'b', src)).toEqual({ hasManuscript: true, hasOutline: true, words: 41000, goalWords: 90000, marketLinks: 2, matter: [], comps: 1, docs: [], exports: [] });
  });
  it('a Book with no Write folder has no manuscript, words or outline', async () => {
    expect(await localFacts(tree, 'c', src)).toMatchObject({ hasManuscript: false, hasOutline: false, words: 0, goalWords: null, marketLinks: 1 });
  });
  it('a Write listing that fails reads as no words, not an error', async () => {
    expect((await localFacts(tree, 'b', { write: async () => Promise.reject(new Error('gone')), hasOutline: async () => false })).words).toBe(0);
  });
  it('a top-level project is planned as a Series, anything under it as a Book', () => {
    expect([planLevelOf(tree, 's'), planLevelOf(tree, 'b')]).toEqual(['series', 'book']);
  });
});

describe('throttling the checks', () => {
  it('runs a key at most once in the window unless forced', async () => {
    let now = 0;
    const t = throttle<number>(60_000, () => now);
    let runs = 0;
    const run = async () => ++runs;
    expect(await t('a', run)).toBe(1);
    expect(await t('a', run)).toBeNull();
    expect(await t('b', run)).toBe(2);
    expect(await t('a', run, true)).toBe(3);
    now = 61_000;
    expect(await t('a', run)).toBe(4);
  });
});

let n = 0;
const task = (o: Partial<PlannerTask>): PlannerTask => ({
  id: `t${++n}`, projectId: 'b', projectName: 'Book One', kind: 'task', title: 'Task', notes: '', assigneeId: null, due: null, state: 'open', status: 'todo', priority: 'normal', start: null, estimateDays: null,
  phase: null, track: null, parentId: null, reporterId: null, reviewerId: null, labels: [], templateKey: null, rule: null, doneReason: null, doneAt: null, dependsOn: [], assistant: null, createdAt: 'x', createdBy: 'a', updatedAt: 'x', ...o
});

describe('the Timeline', () => {
  it('lays dated tasks on one axis by Book and track, marks the release and today, and counts what has no date', () => {
    const a = task({ title: 'Outline', track: 'manuscript', start: '2026-03-01', due: '2026-03-11' });
    const b = task({ title: 'Cover', track: 'cover', start: '2026-03-05', due: '2026-03-20', dependsOn: [a.id] });
    const c = task({ title: 'Late', track: 'manuscript', due: '2026-03-02' });
    const m = timelineModel([a, b, c, task({ title: 'No date' }), task({ title: 'Sub', due: '2026-03-03', parentId: a.id })], '2026-03-10', { b: '2026-04-01' });
    expect(m.undated).toBe(1);
    expect(m.groups).toHaveLength(1);
    expect(m.groups[0]!.lanes.map((l) => [l.track, l.bars.map((x) => x.title)])).toEqual([['manuscript', ['Outline', 'Late']], ['cover', ['Cover']]]);
    const outline = m.groups[0]!.lanes[0]!.bars[0]!;
    const cover = m.groups[0]!.lanes[1]!.bars[0]!;
    expect(cover.left).toBeGreaterThan(outline.left);
    expect(cover.dependsOn).toEqual([a.id]);
    expect(m.groups[0]!.lanes[0]!.bars[1]!.late).toBe(true);
    expect(m.groups[0]!.release!.left).toBeGreaterThan(cover.left + cover.width - 0.01);
    expect(m.today).toBeGreaterThan(0);
    expect(m.months.map((x) => x.label).length).toBeGreaterThanOrEqual(1);
  });
  it('nothing dated is an empty timeline', () => {
    expect(timelineModel([task({})], '2026-03-10').groups).toEqual([]);
  });
});

describe('a manuscript with nothing in it (B5)', () => {
  it('has not been started', async () => {
    const tree: ProjectTree = { projects: [], links: [{ projectId: 'b', module: 'write', ref: 'Book' }] };
    const at = (words: number) => localFacts(tree, 'b', { write: async () => [{ name: 'Book', words, goalWords: null }], hasOutline: async () => false });
    expect((await at(0)).hasManuscript).toBe(false);
    expect((await at(12)).hasManuscript).toBe(true);
  });
});
