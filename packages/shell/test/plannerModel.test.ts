// The Planner's filters, swimlanes, sorting, @mention typing and saved views (docs/OVERHAUL-PLAN.md section 7.2).
import { describe, expect, it } from 'vitest';
import { NO_FILTER, filterTasks, insertMention, lanes, loadViews, mentionQuery, saveViews, sortTasks, type PlannerTask } from '../src/renderer/plannerModel';

let n = 0;
const task = (o: Partial<PlannerTask>): PlannerTask => ({
  id: `t${++n}`, projectId: 'b1', projectName: 'Book One', kind: 'task', title: 'Task', notes: '', assigneeId: null, due: null, state: 'open', status: 'todo', priority: 'normal',
  start: null, estimateDays: null, phase: null, track: null, parentId: null, reporterId: null, reviewerId: null, labels: [], templateKey: null, rule: null, doneReason: null, doneAt: null, dependsOn: [], assistant: null, createdAt: `2026-01-0${n % 9}`, createdBy: 'a', updatedAt: 'x', ...o
});
const name = (id: string) => ({ ana: 'Ana', bo: 'Bo' })[id] ?? id;

describe('filtering', () => {
  const tasks = [
    task({ title: 'Blurb', assigneeId: 'ana', labels: ['copy'] }),
    task({ title: 'Cover', assigneeId: 'bo', priority: 'urgent' }),
    task({ title: 'Ads', notes: 'facebook copy' }),
    task({ title: 'Old', state: 'done', status: 'done' }),
    task({ title: 'Sub', parentId: 't1' })
  ];
  const titles = (f: Partial<typeof NO_FILTER>) => filterTasks(tasks, { ...NO_FILTER, ...f }, 'ana').map((t) => t.title);
  it('shows open, top-level tasks by default', () => expect(titles({})).toEqual(['Blurb', 'Cover', 'Ads']));
  it('narrows by person, label, priority and text (title, description, labels)', () => {
    expect(titles({ who: 'me' })).toEqual(['Blurb']);
    expect(titles({ who: 'none' })).toEqual(['Ads']);
    expect(titles({ who: 'bo' })).toEqual(['Cover']);
    expect(titles({ label: 'copy' })).toEqual(['Blurb']);
    expect(titles({ priority: 'urgent' })).toEqual(['Cover']);
    expect(titles({ text: 'copy' })).toEqual(['Blurb', 'Ads']);
  });
  it('can include finished tasks and subtasks', () => {
    expect(titles({ closed: true })).toContain('Old');
    expect(titles({ subtasks: true })).toContain('Sub');
  });
});

describe('swimlanes and sorting', () => {
  const tasks = [task({ title: 'A', assigneeId: 'bo', projectId: 'b2', projectName: 'Book Two' }), task({ title: 'B' }), task({ title: 'C', assigneeId: 'ana', phase: 'Write' })];
  it('lanes are named, sorted, and the empty lane comes last', () => {
    expect(lanes(tasks, 'assignee', name).map((l) => l.name)).toEqual(['Ana', 'Bo', 'Unassigned']);
    expect(lanes(tasks, 'book', name).map((l) => l.name)).toEqual(['Book One', 'Book Two']);
    expect(lanes(tasks, 'phase', name).map((l) => [l.name, l.tasks.length])).toEqual([['Write', 1], ['No phase', 2]]);
    expect(lanes(tasks, 'none', name)).toHaveLength(1);
  });
  it('sorts by a column either way, unassigned and undated last', () => {
    expect(sortTasks(tasks, 'assignee', true, name).map((t) => t.title)).toEqual(['C', 'A', 'B']);
    expect(sortTasks(tasks, 'title', false, name).map((t) => t.title)).toEqual(['C', 'B', 'A']);
  });
});

describe('typing a mention', () => {
  it('finds the name being typed after an @ and puts the whole name in', () => {
    expect(mentionQuery('Hi @An', 6)).toEqual({ start: 3, query: 'An' });
    expect(mentionQuery('email a@b', 9)).toBeNull();
    expect(insertMention('Hi @An there', 3, 6, 'Ana Ruiz')).toEqual({ text: 'Hi @Ana Ruiz  there', caret: 13 });
  });
});

describe('saved views', () => {
  it('are kept per Studio and survive a bad entry', () => {
    const box = new Map<string, string>();
    const store = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
    saveViews('s1', [{ name: 'Mine', filter: { ...NO_FILTER, who: 'me' }, lane: 'book' }], store);
    expect(loadViews('s1', store)).toEqual([{ name: 'Mine', filter: { ...NO_FILTER, who: 'me' }, lane: 'book' }]);
    expect(loadViews('s2', store)).toEqual([]);
    box.set('cadrel.planner.views.s3', 'not json');
    expect(loadViews('s3', store)).toEqual([]);
  });
});
