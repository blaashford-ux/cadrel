// @vitest-environment jsdom
// The production template on the pages (docs/OVERHAUL-PLAN.md section 5): the Overview's card (phases, the next action, a slip), planning with a
// preview, the re-plan proposal, the Planner's Timeline, and the template's editor saving a new version.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const T = '2026-06-01T00:00:00.000Z';
const task = (id: string, title: string, o: Record<string, unknown> = {}) => ({
  id, projectId: 'b1', projectName: 'Book One', kind: 'task', title, notes: '', assigneeId: null, due: null, state: 'open', status: 'todo', priority: 'normal', start: null, estimateDays: null,
  phase: null, track: null, parentId: null, reporterId: 'ana', reviewerId: null, labels: [], templateKey: null, rule: null, doneReason: null, doneAt: null, dependsOn: [], assistant: null, createdAt: T, createdBy: 'ana', updatedAt: T, ...o
});
const phases = [{ key: 'details', name: 'Book details' }, { key: 'outline', name: 'Outline' }, { key: 'write', name: 'Write' }];
const next = task('t2', 'Chapter outline', { phase: 'outline', due: '2026-05-20', templateKey: 'b.outline', rule: { kind: 'outline' } });
let state: Record<string, unknown>;
const planned = { plan: { projectId: 'b1', level: 'book', templateKey: 'default', templateVersion: 0, targetDate: '2026-12-01', createdAt: T, createdBy: 'ana', updatedAt: T }, level: 'book', phases,
  view: { current: phases[1], next, complete: false, phases: [{ key: 'details', name: 'Book details', open: 0, done: 3, required: 0 }, { key: 'outline', name: 'Outline', open: 2, done: 0, required: 2 }, { key: 'write', name: 'Write', open: 2, done: 0, required: 2 }] },
  slipDays: 12, today: '2026-06-01', templateVersion: 0, closed: [{ taskId: 't1', title: 'Book premise', reason: 'The premise is written.' }] };
const template = {
  key: 'default', name: 'Series and books', version: 0, createdAt: null, createdBy: null, seriesPhases: [{ key: 'concept', name: 'Concept' }], bookPhases: phases,
  tasks: [{ key: 'b.premise', title: 'Book premise', level: 'book', phase: 'details', offsetDays: -175, durationDays: 3, required: true, rule: { kind: 'brief', brief: 'manuscript' } }, { key: 's.premise', title: 'Series premise', level: 'series', phase: 'concept', offsetDays: 0, durationDays: 3, required: true }]
};
const bridge = {
  assistant: {
    state: vi.fn(async () => ({ available: true, me: 'ana', settings: { autoRun: false, unclaimedMinutes: 3, model: '', digest: true }, hasKey: false, canRunHere: true, running: [], connector: null, tokens: [], skills: [], jobs: [], series: [] })),
    jobs: vi.fn(async (): Promise<unknown[]> => []),
    mayWorkOn: vi.fn(async () => ({ ok: true })),
    queue: vi.fn(async () => ({})), runHere: vi.fn(async () => ({})), accept: vi.fn(async () => ({ written: ['Marketing/Blurb.md'] })), sendBack: vi.fn(async () => ({})), cancel: vi.fn(async () => ({})), stop: vi.fn(async () => false),
    onChanged: vi.fn(() => () => undefined)
  },
  navigate: vi.fn(async () => undefined),
  scope: { get: vi.fn(async () => null), set: vi.fn(), onChange: vi.fn(() => () => undefined) },
  studios: { get: vi.fn(async () => ({ activeId: 'st', studios: [] })), onChange: vi.fn(() => () => undefined) },
  work: {
    plan: vi.fn(async () => ({ available: true, me: 'ana', today: '2026-06-01', people: [{ id: 'ana', name: 'Ana' }, { id: 'bo', name: 'Bo' }], workflows: [], projects: [],
      tasks: [task('t1', 'Book premise', { state: 'done', status: 'done', start: '2026-05-01', due: '2026-05-04', track: 'manuscript' }), task('t3', 'Cover brief', { track: 'cover', start: '2026-05-10', due: '2026-05-15', dependsOn: ['t1'] }), task('t4', 'No date yet')] })),
    checklists: vi.fn(async () => ({})),
    plans: vi.fn(async () => [{ projectId: 'b1', targetDate: '2026-06-20' }]),
    productionState: vi.fn(async () => state),
    previewPlan: vi.fn(async (i: { target: string | null }) => [
      { key: 'b.premise', title: 'Book premise', phase: 'details', track: 'manuscript', start: i.target ? '2026-05-01' : null, due: i.target ? '2026-05-04' : null, required: true, deadline: false, dependsOn: [], rule: { kind: 'brief', brief: 'manuscript' }, notes: '' },
      { key: 'b.cast', title: 'Book-only characters', phase: 'details', track: 'manuscript', start: null, due: null, required: false, deadline: false, dependsOn: [], rule: null, notes: '' }
    ]),
    planProject: vi.fn(async () => ({ plan: {}, created: 2 })),
    proposeReplan: vi.fn(async (_id: string, to: string | null) => ({ from: '2026-12-01', to: to || '2026-12-13', shiftDays: to ? 31 : 12, changes: [{ taskId: 't2', title: 'Chapter outline', from: { start: '2026-05-10', due: '2026-05-20' }, to: { start: '2026-05-22', due: '2026-06-01' } }] })),
    applyReplan: vi.fn(async () => ({})),
    state: vi.fn(async () => ({ available: true, assignable: [{ id: 'ana', name: 'Ana' }] })),
    detail: vi.fn(async () => ({ comments: [], checklist: [], watchers: [], activity: [] })),
    productionTemplate: vi.fn(async () => template),
    saveProductionTemplate: vi.fn(async (i: { body: object }) => ({ ...template, ...i.body, version: 1, createdAt: T }))
  }
};
let Production: typeof import('../src/renderer/Production');
let Planner: typeof import('../src/renderer/Planner').Planner;
let root: Root;
let host: HTMLElement;
beforeAll(async () => {
  (window as unknown as { cadrel: unknown }).cadrel = bridge;
  Production = await import('../src/renderer/Production');
  ({ Planner } = await import('../src/renderer/Planner'));
});
beforeEach(() => {
  state = planned;
  for (const f of Object.values(bridge.work)) f.mockClear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); });
const q = (sel: string) => host.querySelector(sel) as HTMLElement;
const byText = (sel: string, text: string) => [...host.querySelectorAll(sel)].find((e) => e.textContent?.includes(text)) as HTMLElement;
const click = async (el: Element) => { await act(async () => (el as HTMLElement).click()); await settle(); };
const pick = async (el: HTMLSelectElement | HTMLInputElement, value: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
};
const card = async () => {
  await act(async () => root.render(<Production.ProductionCard projectId="b1" projectName="Book One" level="book" />));
  await settle();
};

describe('the Overview’s production card', () => {
  it('shows the phases with the current one marked, the next action, what the work ticked, and the slip', async () => {
    await card();
    const steps = [...host.querySelectorAll('.phase-step')];
    expect(steps.map((s) => s.className.split(' ')[1])).toEqual(['done', 'current', 'todo']);
    expect(q('.next-action').textContent).toContain('Chapter outline');
    expect(host.textContent).toContain('Ticked by the work: Book premise (The premise is written.)');
    expect(host.textContent).toContain('12 days behind');
    await click(byText('.next-action button', 'Chapter outline'));
    expect(bridge.navigate).toHaveBeenCalledWith('planner');
  });
  it('re-planning shows what moves before anything does, then applies it', async () => {
    await card();
    await click(byText('button', 'Re-plan'));
    expect(bridge.work.proposeReplan).toHaveBeenCalledWith('b1', null);
    expect(q('table.replan').textContent).toContain('Chapter outline');
    await pick(q('input[aria-label="New release date"]') as HTMLInputElement, '2027-01-01');
    expect(bridge.work.proposeReplan).toHaveBeenLastCalledWith('b1', '2027-01-01');
    await click(byText('.modal button', 'Move 1 task'));
    expect(bridge.work.applyReplan).toHaveBeenCalledWith('b1', expect.objectContaining({ to: '2027-01-01', shiftDays: 31 }));
  });
  it('a Book with no plan offers to plan it; the preview follows the date and the tasks go to the people chosen', async () => {
    state = { ...planned, plan: null, slipDays: 0, closed: [], view: { current: null, next: null, complete: false, phases: phases.map((p) => ({ ...p, open: 0, done: 0, required: 0 })) } };
    await card();
    await click(byText('button', 'Plan this book'));
    expect(q('.plan-preview').textContent).toContain('Book premise ✱');
    expect(q('.plan-preview').textContent).toContain('(optional)');
    expect(q('.plan-preview').textContent).toContain('no date');
    await pick(q('input[aria-label="Target release date"]') as HTMLInputElement, '2026-12-01');
    expect(bridge.work.previewPlan).toHaveBeenLastCalledWith({ projectId: 'b1', level: 'book', target: '2026-12-01' });
    await pick(q('select[aria-label="Cover tasks to"]') as HTMLSelectElement, 'bo');
    await click(byText('.modal button', 'Make these tasks'));
    // the assistant may work on this Book, so the tasks it can do go to it from the start
    expect(bridge.work.planProject).toHaveBeenCalledWith({ projectId: 'b1', level: 'book', target: '2026-12-01', assignee: 'ana', assignees: { cover: 'bo' }, assistantKeys: ['b.blurb', 'b.keywords', 'b.dev'] });
  });
});

describe('the Planner’s Timeline', () => {
  it('draws the dated tasks as bars by track, with the release, and says what has no date', async () => {
    await act(async () => root.render(<Planner studio={{ tree: { version: 1, projects: [] }, notes: [], author: 'Ana', openByProject: {} } as never} onProject={() => undefined} />));
    await settle();
    await click(byText('[role="tab"]', 'Timeline'));
    expect([...host.querySelectorAll('.tl-bar')].map((b) => b.getAttribute('aria-label'))).toEqual(['Book premise, due 2026-05-04', 'Cover brief, due 2026-05-15']);
    expect(q('.tl-bar.done')).toBeTruthy();
    expect(q('.tl-release').getAttribute('title')).toBe('Release 2026-06-20');
    expect(host.textContent).toContain('1 open task has no date');
    await click(q('.tl-bar.track-cover'));
    expect(q('.tk-title')).toBeTruthy();
  });
});

describe('the template’s editor', () => {
  it('changes a Book task and saves the template as a new version', async () => {
    await act(async () => root.render(<Production.ProductionTemplateEditor />));
    await settle();
    expect([...host.querySelectorAll('.prod-table tbody tr')]).toHaveLength(1);
    expect(q('.prod-table').textContent).toContain('A brief exists: manuscript');
    await pick(q('input[aria-label="Days from release of Book premise"]') as HTMLInputElement, '-160');
    await click(byText('button', 'Save as a new version'));
    const body = bridge.work.saveProductionTemplate.mock.calls[0]![0] as unknown as { body: { tasks: { key: string; offsetDays: number }[] }; basedOn: number };
    expect(body.basedOn).toBe(0);
    expect(body.body.tasks.find((t) => t.key === 'b.premise')!.offsetDays).toBe(-160);
    expect(host.textContent).toContain('Saved as a new version');
    await click(byText('.seg button', 'Series'));
    expect(q('.prod-table').textContent).not.toContain('Due (days)');
  });
});
