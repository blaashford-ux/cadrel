// @vitest-environment jsdom
// The Planner's views (docs/OVERHAUL-PLAN.md section 7): the Board in status columns, a card dropped on a column moves it, the List changes
// several tasks at once, a task opens in a panel where comments offer people to @mention, and the Inbox opens the task a notification is about.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const T = '2026-06-01T00:00:00.000Z';
const task = (id: string, title: string, o: Record<string, unknown> = {}) => ({
  id, projectId: 'b1', projectName: 'Book One', kind: 'task', title, notes: '', assigneeId: null, due: null, state: 'open', status: 'todo', priority: 'normal', start: null, estimateDays: null,
  phase: null, track: null, parentId: null, reporterId: 'ana', reviewerId: null, labels: [], templateKey: null, rule: null, doneReason: null, doneAt: null, dependsOn: [], createdAt: T, createdBy: 'ana', updatedAt: T, ...o
});
const tasks = [task('t1', 'Write blurb', { assigneeId: 'ana', priority: 'urgent' }), task('t2', 'Cover brief', { status: 'in_progress' }), task('t3', 'Sub of blurb', { parentId: 't1' })];
const plan = () => ({ available: true, me: 'ana', today: '2026-06-01', people: [{ id: 'ana', name: 'Ana' }, { id: 'bo', name: 'Bo Lind' }], workflows: [], projects: [], tasks });
const scope = { project: 's1', book: 'b1', showClosed: false, books: ['b1'], closed: [], bookImplied: false, projectName: 'Dragon', bookName: 'Book One', bookNames: { b1: 'Book One' }, links: [], hidden: [] };
const bridge = {
  navigate: vi.fn(async () => undefined),
  scope: { get: vi.fn(async () => scope), set: vi.fn(), onChange: vi.fn(() => () => undefined) },
  studios: { get: vi.fn(async () => ({ activeId: 'st', studios: [] })), onChange: vi.fn(() => () => undefined) },
  work: {
    plan: vi.fn(async () => plan()),
    checklists: vi.fn(async () => ({ t1: { done: 1, total: 3 } })),
    setStatus: vi.fn(async () => ({})), updateTask: vi.fn(async () => ({})), createTask: vi.fn(async () => task('t9', 'New')),
    state: vi.fn(async () => ({ available: true, assignable: [{ id: 'ana', name: 'Ana' }, { id: 'bo', name: 'Bo Lind' }] })),
    detail: vi.fn(async () => ({ comments: [], checklist: [], watchers: ['ana'], activity: [{ at: T, actor: 'ana', action: 'task.create', detail: null }] })),
    comment: vi.fn(async () => ({})),
    notifications: vi.fn(async () => [{ id: 'n1', kind: 'mentioned', taskId: 't2', actor: 'bo', text: 'mentioned you on “Cover brief”', createdAt: T, readAt: null }]),
    unreadCount: vi.fn(async () => 1), markRead: vi.fn(async () => undefined),
    mine: vi.fn(async () => ({ available: true, tasks: [task('t1', 'Write blurb', { due: '2026-05-01' })], approvals: [], reviews: [] }))
  }
};
let Planner: typeof import('../src/renderer/Planner').Planner;
let Inbox: typeof import('../src/renderer/Inbox').Inbox;
let root: Root;
let host: HTMLElement;
beforeAll(async () => {
  (window as unknown as { cadrel: unknown }).cadrel = bridge;
  ({ Planner } = await import('../src/renderer/Planner'));
  ({ Inbox } = await import('../src/renderer/Inbox'));
});
beforeEach(() => {
  for (const f of Object.values(bridge.work)) f.mockClear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const q = (sel: string) => host.querySelector(sel) as HTMLElement;
const byText = (sel: string, text: string) => [...host.querySelectorAll(sel)].find((e) => e.textContent?.includes(text)) as HTMLElement;
const click = async (el: Element) => { await act(async () => (el as HTMLElement).click()); await settle(); };
const pick = async (el: HTMLSelectElement | HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    if (!(el instanceof HTMLSelectElement)) el.setSelectionRange?.(value.length, value.length);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
};
const render = async () => {
  await act(async () => root.render(<Planner studio={{ tree: { version: 1, projects: [] }, notes: [], author: 'Ana', openByProject: {} } as never} onProject={() => undefined} />));
  await settle();
};

describe('the Board', () => {
  it('puts each task in its status column, most urgent first, with its checklist and subtasks; subtasks are not cards of their own', async () => {
    await render();
    const col = (name: string) => q(`.board-col[aria-label^="${name},"]`);
    expect(col('To do').textContent).toContain('Write blurb');
    expect(col('To do').textContent).toContain('☑ 1/3');
    expect(col('To do').textContent).toContain('⊟ 0/1');
    expect(col('In progress').textContent).toContain('Cover brief');
    expect(host.textContent).not.toContain('Sub of blurb');
  });
  it('a card dropped on a column moves the task there', async () => {
    await render();
    const drop = new Event('drop', { bubbles: true }) as Event & { dataTransfer: unknown };
    drop.dataTransfer = { getData: () => 't1' };
    await act(async () => q('.board-col[aria-label^="In review,"]').dispatchEvent(drop));
    await settle();
    expect(bridge.work.setStatus).toHaveBeenCalledWith('t1', 'in_review');
  });
  it('a quick add lands in To do on the Book in scope', async () => {
    await render();
    await click(byText('.quick-add', '+ Add'));
    await pick(q('[aria-label="Quick add a task"]') as HTMLInputElement, 'Order proof copy');
    await act(async () => (q('[aria-label="Quick add a task"]').closest('form') as HTMLFormElement).requestSubmit());
    await settle();
    expect(bridge.work.createTask).toHaveBeenCalledWith({ projectId: 'b1', title: 'Order proof copy', status: 'todo' });
  });
});

describe('the List', () => {
  it('changes the chosen tasks at once', async () => {
    await render();
    await click(byText('[role="tab"]', 'List'));
    await click(q('[aria-label="Choose all"]'));
    await pick(q('[aria-label="Assign chosen"]') as HTMLSelectElement, 'bo');
    expect(bridge.work.updateTask.mock.calls).toEqual([['t1', { assigneeId: 'bo' }], ['t2', { assigneeId: 'bo' }]]);
  });
});

describe('the task panel', () => {
  it('opens from a card, shows the activity, and offers people to mention after an @', async () => {
    await render();
    await click(byText('.board-open', 'Cover brief'));
    expect(q('.task-panel').getAttribute('aria-label')).toBe('Task: Cover brief');
    expect(q('.tk-activity').textContent).toContain('Ana created the task');
    const box = q('textarea[aria-label="Comment"]') as HTMLTextAreaElement;
    await pick(box, 'Can you look @Bo');
    await click(byText('.mention-offers button', 'Bo Lind'));
    expect(box.value).toBe('Can you look @Bo Lind ');
    await act(async () => (box.closest('form') as HTMLFormElement).requestSubmit());
    await settle();
    expect(bridge.work.comment).toHaveBeenCalledWith({ taskId: 't2', body: 'Can you look @Bo Lind' });
  });
});

describe('the Inbox', () => {
  it('lists notifications and late work; opening one marks it read and opens its task', async () => {
    await act(async () => root.render(<Inbox />));
    await settle();
    expect(q('.inbox-list').textContent).toContain('mentioned you on “Cover brief”');
    expect(host.textContent).toContain('was due 2026-05-01');
    await click(byText('.inbox-list .link', 'Cover brief'));
    expect(bridge.work.markRead).toHaveBeenCalledWith(['n1']);
    expect(bridge.navigate).toHaveBeenCalledWith('planner');
  });
});
