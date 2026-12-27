// @vitest-environment jsdom
// The overhaul's frame (docs/OVERHAUL-PLAN.md, step 1): the rail shows a Series' tools inside a Series and the Studio's pages outside it, with no
// way from a Series to another one; the Series header's tabs change only the Book; pages follow the Series without a switch; Market is global.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScopeView } from '../src/shared/api';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scopeOf = (o: Partial<ScopeView> = {}): ScopeView => ({
  project: 's', book: null, showClosed: false, books: ['b1', 'b2'], closed: [], bookImplied: false,
  projectName: 'Dragon Rider', bookName: null, bookNames: { b1: 'Book One', b2: 'Book Two', b3: 'Book Zero' }, links: [], hidden: [], ...o
});
const bridge = { scope: { get: vi.fn(async () => scopeOf()), set: vi.fn(async () => scopeOf()), onChange: vi.fn(() => () => undefined), openMenu: vi.fn() }, user: { get: vi.fn(async () => ({ name: 'Ana' })), avatar: vi.fn(async () => null), onChange: vi.fn(() => () => undefined) } };
let Rail: typeof import('../src/renderer/Rail').Rail;
let SeriesBar: typeof import('../src/renderer/SeriesBar').SeriesBar;
let bar: typeof import('../src/renderer/SeriesBar');
let usePageScope: typeof import('../src/renderer/PageScope').usePageScope;
let root: Root;
let host: HTMLElement;

beforeAll(async () => {
  (window as unknown as { cadrel: unknown }).cadrel = bridge;
  Rail = (await import('../src/renderer/Rail')).Rail;
  bar = await import('../src/renderer/SeriesBar');
  SeriesBar = bar.SeriesBar;
  usePageScope = (await import('../src/renderer/PageScope')).usePageScope;
});
beforeEach(() => {
  bridge.scope.set.mockClear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const labels = () => [...host.querySelectorAll('.rail-btn')].map((b) => b.getAttribute('aria-label'));
const tabs = () => [...host.querySelectorAll('.series-tabs [role="tab"]')].map((b) => b.textContent);

describe('the rail', () => {
  it('inside a Series lists its tools in the order a book is made, and Market, and nothing that leads to another Series', () => {
    act(() => root.render(<Rail page="write" onGo={() => undefined} isAdmin canRead={false} updateAvailable={false} />));
    expect(labels()).toEqual(['Overview', 'Planner', 'Develop', 'Outline', 'Write', 'Edit', 'Beta', 'Cover & Art', 'Matter', 'Format', 'Publish', 'Launch', 'Files', 'Notes', 'Market', 'Inbox', 'Profile', 'Settings']);
    expect(host.querySelector('.scope-btn')).toBeNull();
  });
  it('outside a Series lists the Studio’s pages, with Finance and the administrators’ pages', () => {
    act(() => root.render(<Rail page="home" onGo={() => undefined} isAdmin canRead={false} updateAvailable={false} />));
    expect(labels()).toEqual(['Series', 'My Books', 'Market', 'Finance', 'Extensions', 'People & access', 'Templates', 'Inbox', 'Profile', 'Settings']);
  });
  it('Market and Finance are Studio pages, so going to them leaves the Series’ rail', () => {
    act(() => root.render(<Rail page="market" onGo={() => undefined} isAdmin={false} canRead updateAvailable={false} />));
    expect(labels()).toContain('Finance');
    expect(labels()).toContain('Read');
    expect(labels()).not.toContain('Overview');
  });
});

describe('the Series header', () => {
  it('has the Series and each open Book as tabs, and a tab changes only the Book', () => {
    const go = vi.fn();
    act(() => root.render(<SeriesBar scope={scopeOf()} onGo={go} overlay={false} />));
    expect(host.querySelector('.series-name')?.textContent).toBe('Dragon Rider');
    expect(tabs()).toEqual(['Series', 'Book One', 'Book Two']);
    const two = [...host.querySelectorAll('.series-tabs [role="tab"]')][2] as HTMLButtonElement;
    act(() => two.click());
    expect(bridge.scope.set).toHaveBeenCalledWith({ book: 'b2' });
    expect(go).not.toHaveBeenCalled();
  });
  it('the way out is to the Studio, never to another Series', () => {
    const go = vi.fn();
    act(() => root.render(<SeriesBar scope={scopeOf()} onGo={go} overlay={false} />));
    act(() => (host.querySelector('.series-back') as HTMLButtonElement).click());
    expect(go).toHaveBeenCalledWith('home');
    expect(bridge.scope.set).not.toHaveBeenCalledWith(expect.objectContaining({ project: expect.anything() }));
  });
  it('a standalone novel (one Book with the series\u2019 own name) has no tabs, and can still be given a second Book', () => {
    act(() => root.render(<SeriesBar scope={scopeOf({ books: ['b1'], book: 'b1', bookImplied: true, projectName: 'Book One' })} onGo={() => undefined} overlay={false} />));
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(0);
    expect(host.querySelector('.series-add')).toBeTruthy();
  });
  it('a series with one Book so far shows that Book, with nothing to choose', () => {
    act(() => root.render(<SeriesBar scope={scopeOf({ books: ['b1'], book: 'b1', bookImplied: true })} onGo={() => undefined} overlay={false} />));
    expect(tabs()).toEqual(['Book One']);
    expect((host.querySelector('.series-tabs [role="tab"]') as HTMLButtonElement).disabled).toBe(true);
  });
  it('published Books are hidden behind a switch, and marked when shown', () => {
    act(() => root.render(<SeriesBar scope={scopeOf({ closed: ['b3'] })} onGo={() => undefined} overlay={false} />));
    const toggle = host.querySelector('.series-closed') as HTMLButtonElement;
    expect(toggle.textContent).toBe('Show published (1)');
    act(() => toggle.click());
    expect(bridge.scope.set).toHaveBeenCalledWith({ showClosed: true });
    act(() => root.render(<SeriesBar scope={scopeOf({ closed: ['b3'], books: ['b3', 'b1', 'b2'], showClosed: true })} onGo={() => undefined} overlay={false} />));
    expect(tabs()).toEqual(['Series', 'Book Zero ✓', 'Book One', 'Book Two']);
  });
  it('+ Book goes to the Overview and leaves a request the Overview takes once', () => {
    const go = vi.fn();
    act(() => root.render(<SeriesBar scope={scopeOf()} onGo={go} overlay={false} />));
    act(() => (host.querySelector('.series-add') as HTMLButtonElement).click());
    expect(go).toHaveBeenCalledWith('overview');
    expect(bar.takeAddBook()).toBe(true);
    expect(bar.takeAddBook()).toBe(false);
  });
});

describe('what a page shows', () => {
  function Probe({ page }: { page: string }) {
    const ps = usePageScope(page);
    return <span data-on={String(ps.on)} data-mode={ps.mode} />;
  }
  it('a page inside a Series always shows the Series; a Studio page always shows the Studio', async () => {
    await act(async () => root.render(<><Probe page="planner" /><Probe page="mybooks" /></>));
    const [planner, mybooks] = [...host.querySelectorAll('span')];
    expect(planner!.dataset).toMatchObject({ on: 'true', mode: 'project' });
    expect(mybooks!.dataset).toMatchObject({ on: 'false', mode: 'all' });
  });
});
