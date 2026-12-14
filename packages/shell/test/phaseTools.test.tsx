// @vitest-environment jsdom
// Each tool finishes its own phase (docs/OVERHAUL-PLAN.md step 5): the phase checklist, a document edited in place, the Outline and Beta
// tools, Publish's sales copy, and the Market research kept with the Series.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const T = '2026-06-01T00:00:00.000Z';
const task = (id: string, title: string, o: Record<string, unknown> = {}) => ({
  id, projectId: 'b1', kind: 'task', title, notes: '', assigneeId: null, due: null, state: 'open', status: 'todo', priority: 'normal', start: null, estimateDays: null,
  phase: null, track: null, parentId: null, reporterId: 'ana', reviewerId: null, labels: [], templateKey: null, rule: null, doneReason: null, doneAt: null, dependsOn: [], assistant: null, createdAt: T, createdBy: 'ana', updatedAt: T, ...o
});
const tasks = [
  task('t1', 'Blurb', { phase: 'publish', track: 'marketing', due: '2026-05-01', templateKey: 'b.blurb', rule: { kind: 'doc', doc: 'blurb' } }),
  task('t2', 'Front and back matter', { phase: 'publish', due: '2026-06-10', templateKey: 'b.matter', rule: { kind: 'manual' } }),
  task('t3', 'Print PDF', { phase: 'publish', state: 'done', doneReason: 'The PDF is exported.', templateKey: 'b.print', rule: { kind: 'export', format: 'pdf' } }),
  task('t4', 'Chapter outline', { phase: 'outline', templateKey: 'b.outline', rule: { kind: 'outline' } })
];
let production: Record<string, unknown>;
let folder: string | null;
let files: { file: string; kind: string; size: number }[];
const texts: Record<string, string> = {};
const scopeListeners: ((s: unknown) => void)[] = [];
const scopeOf = (book: string | null) => ({ project: 's', book, projectName: 'Ashfall', bookName: book && 'Embers', bookNames: {}, bookImplied: false, links: [], hidden: [] });
const bridge = {
  navigate: vi.fn(async () => undefined),
  overview: vi.fn(async () => ({ market: { categories: [{ key: 'cat-1', name: 'Epic Fantasy' }] } })),
  scope: { get: vi.fn(async () => scopeOf('b1')), onChange: (f: (s: unknown) => void) => void scopeListeners.push(f), set: vi.fn(), openMenu: vi.fn() },
  studio: { unlink: vi.fn(async () => undefined) },
  manage: { addManuscript: vi.fn(async () => { folder = 'Embers'; return '/x/Embers'; }) },
  docs: {
    list: vi.fn(async () => ({ folder, files, exports: [] })),
    read: vi.fn(async (_p: string, f: string) => (f in texts ? { file: f, text: texts[f] } : null)),
    save: vi.fn(async (_p: string, f: string, t: string) => ((texts[f] = t), { file: f, created: true })),
    newOutline: vi.fn(async () => ((files = [...files, { file: 'Outline.md', kind: 'outline', size: 10 }]), (texts['Outline.md'] = '# Embers — chapter outline'), { file: 'Outline.md' }))
  },
  work: {
    productionState: vi.fn(async () => production),
    syncProduction: vi.fn(async () => []),
    setState: vi.fn(async (id: string, state: string) => ({ ...tasks.find((t) => t.id === id), state })),
    plans: vi.fn(async () => []),
    state: vi.fn(async () => ({
      available: true, me: 'ana', people: [{ id: 'ana', name: 'Ana' }, { id: 'bo', name: 'Bo' }, { id: 'cy', name: 'Cy' }], assignable: [{ id: 'ana', name: 'Ana' }, { id: 'bo', name: 'Bo' }, { id: 'cy', name: 'Cy' }],
      may: { edit: true, assign: true, manage: true }, tasks: roundTasks, approvals: [], decisions: [], approved: []
    })),
    requestApproval: vi.fn(async () => ({})),
    createTask: vi.fn(async (i: Record<string, unknown>) => ({ ...task('r1', String(i.title)), ...i })),
    addCheck: vi.fn(async () => ({})),
    setCheck: vi.fn(async () => ({})),
    detail: vi.fn(async () => ({ comments: [], checklist: [{ id: 'c1', taskId: 'r0', text: 'Bo: read and send notes', done: true }, { id: 'c2', taskId: 'r0', text: 'Cy: read and send notes', done: false }], watchers: [], activity: [] }))
  }
};
let roundTasks: unknown[] = [];
let Tools: typeof import('../src/renderer/PhaseTools');
let OutlinePage: typeof import('../src/renderer/Outline').OutlinePage;
let BetaPage: typeof import('../src/renderer/Beta').BetaPage;
let root: Root;
let host: HTMLElement;

beforeAll(async () => {
  (window as unknown as { cadrel: unknown }).cadrel = bridge;
  Tools = await import('../src/renderer/PhaseTools');
  ({ OutlinePage } = await import('../src/renderer/Outline'));
  ({ BetaPage } = await import('../src/renderer/Beta'));
});
beforeEach(() => {
  production = { plan: { projectId: 'b1', level: 'book', targetDate: '2026-09-01' }, level: 'book', phases: [], view: {}, slipDays: 0, today: '2026-06-01', templateVersion: 0, closed: [], tasks };
  folder = 'Embers';
  files = [];
  roundTasks = [];
  for (const k of Object.keys(texts)) delete texts[k];
  for (const g of [bridge.docs, bridge.work, bridge.manage, bridge.studio]) for (const f of Object.values(g)) (f as ReturnType<typeof vi.fn>).mockClear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => undefined);
};
const draw = async (el: JSX.Element) => {
  await act(async () => root.render(el));
  await settle();
};
const byText = (text: string | RegExp, tag = 'button') => [...host.querySelectorAll(tag)].find((e) => (typeof text === 'string' ? e.textContent === text : text.test(e.textContent ?? ''))) as HTMLElement | undefined;
const click = async (el: Element | null | undefined) => {
  expect(el, 'the control is there').toBeTruthy();
  await act(async () => (el as HTMLElement).click());
  await settle();
};
const type = async (el: Element | null, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el!.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
};

describe('the phase checklist', () => {
  it('lists the tasks of its phases in date order, says what closes each, and a tick by hand closes it', async () => {
    await draw(<Tools.PhaseChecklist projectId="b1" pick={{ phases: ['publish'] }} heading="Publish checklist" />);
    const rows = [...host.querySelectorAll('.checklist-rows li')].map((li) => li.textContent);
    expect(rows).toHaveLength(3); // the outline is another tool's
    expect(rows[0]).toMatch(/^Blurb.*When the blurb is written/);
    expect(rows[2]).toMatch(/Print PDF.*The PDF is exported\./);
    expect(host.textContent).toContain('1 of 3 done');
    await click(host.querySelector('input[aria-label="Front and back matter"]'));
    expect(bridge.work.setState).toHaveBeenCalledWith('t2', 'done');
    await click(byText('Check now'));
    expect(bridge.work.productionState).toHaveBeenLastCalledWith('b1', true);
  });

  it('with no plan points to the Overview; a series tool with no series phases asks for a Book', async () => {
    production = { ...production, plan: null, tasks: [] };
    await draw(<Tools.PhaseChecklist projectId="b1" pick={{ phases: ['publish'] }} heading="Publish checklist" />);
    expect(host.textContent).toContain('has no production plan yet. Plan it from the Overview');
    await draw(<Tools.ToolChecklist scope={scopeOf(null) as never} book={{ phases: ['publish'] }} heading="Publish checklist" />);
    expect(host.textContent).toContain('Choose a Book in the header');
  });
});

describe('a document edited in place', () => {
  it('reads it, counts its words against what makes it count, saves it and tells the plan at once', async () => {
    texts['Marketing/Blurb.md'] = 'Too short.';
    await draw(<Tools.ProjectDoc projectId="b1" level="book" file="Marketing/Blurb.md" label="Blurb" minWords={30} />);
    expect(host.textContent).toContain('2 words · 30 to count');
    expect(host.querySelector('textarea')).toBeNull(); // a document with something in it opens formatted
    await click(byText('Edit'));
    await type(host.querySelector('textarea'), Array.from({ length: 31 }, (_, i) => `w${i}`).join(' '));
    await click(byText('Save'));
    expect(bridge.docs.save).toHaveBeenCalledWith('b1', 'Marketing/Blurb.md', expect.stringMatching(/^w0 w1/));
    expect(bridge.work.syncProduction).toHaveBeenCalledWith('b1');
    expect(host.textContent).toContain('Saved.');
  });

  it('a project with no Write folder is offered one, made from the right template', async () => {
    folder = null;
    await draw(<Tools.ProjectDoc projectId="s" level="series" file="Premise.md" label="Premise" />);
    await click(byText('Make its Write folder'));
    expect(bridge.manage.addManuscript).toHaveBeenCalledWith('s', 'series');
    expect(host.querySelector('textarea')).toBeTruthy();
  });
});

describe('the Outline tool', () => {
  it('starts an outline from the skeleton, edits it, and asks for the outline sign-off', async () => {
    await draw(<OutlinePage studio={null} />);
    expect(host.textContent).toContain('Outline checklist');
    expect(host.textContent).toContain('Chapter outline'); // the plan's task
    expect(host.textContent).toContain('No outline in Embers yet');
    await click(byText('New outline'));
    expect(bridge.docs.newOutline).toHaveBeenCalledWith('b1', 'Embers');
    expect(host.querySelector('.md-view')?.textContent).toContain('chapter outline'); // read formatted, not as raw Markdown
    expect(host.querySelector('.md-view')?.textContent).not.toContain('## ');
    await click(byText('Edit'));
    expect((host.querySelector('textarea') as HTMLTextAreaElement).value).toContain('chapter outline');
    await type(host.querySelector('select[aria-label="Who approves"]'), 'bo');
    await click(byText('Ask for sign-off'));
    expect(bridge.work.requestApproval).toHaveBeenCalledWith({ projectId: 'b1', label: 'Outline approved', approverIds: ['bo'] });
  });
});

describe('the Beta tool', () => {
  it('starts a round with a line per reader, shows each round’s readers, and closes it', async () => {
    roundTasks = [task('r0', 'Beta round 1', { track: 'beta', due: '2026-07-01' })];
    await draw(<BetaPage studio={null} />);
    expect(host.textContent).toContain('1 of 2 readers done');
    await click(host.querySelector('input[aria-label="Cy: read and send notes"]'));
    expect(bridge.work.setCheck).toHaveBeenCalledWith('c2', { done: true });
    await click([...host.querySelectorAll('label')].find((l) => l.textContent?.trim() === 'Bo')?.querySelector('input'));
    await click(byText('Start the round'));
    expect(bridge.work.createTask).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'b1', title: 'Beta round 2', track: 'beta', assigneeId: 'ana' }));
    expect(bridge.work.addCheck).toHaveBeenCalledWith('r1', 'Bo: read and send notes');
    await click(byText('Close the round'));
    expect(bridge.work.setState).toHaveBeenCalledWith('r0', 'done');
    await click(byText('Invite a reader'));
    expect(bridge.navigate).toHaveBeenCalledWith('people');
  });
});

describe('Market research kept with the Series', () => {
  it('lists the saved categories by name and the comps, and removes one from this series only', async () => {
    const tree = { version: 1, projects: [{ id: 's', name: 'Ashfall', parentId: null, status: 'active' }], links: [{ projectId: 's', module: 'market', ref: 'cat-1' }, { projectId: 's', module: 'comp', ref: 'B000000001' }] };
    await draw(<Tools.MarketResearch scope={scopeOf(null) as never} studio={{ tree } as never} />);
    expect(host.textContent).toContain('Categories (1)Epic Fantasy');
    expect(host.textContent).toContain('Comps (1)B000000001');
    await click(byText('Remove'));
    expect(bridge.studio.unlink).toHaveBeenCalledWith('market', 'cat-1', 's');
  });
});
