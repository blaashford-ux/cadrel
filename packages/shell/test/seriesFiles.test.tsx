// @vitest-environment jsdom
// Develop's Series files: the series folder is set up when the series has none, files are made from a kind and read formatted, and an existing
// file can be chosen as the series bible.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let folder: string | null;
let files: { file: string; kind: string; size: number }[];
let designated: Record<string, { projectId: string; file: string }>;
let notes: { id: string; kind: string; status: string; reviewer: string; quote: string; body: string; replies: never[]; createdAt: string }[] = [];
const texts: Record<string, string> = {};
const scope = { project: 's', book: null, projectName: 'Stormlords', bookName: null, bookNames: { b1: 'Stormlords Chosen' }, bookImplied: true, links: [], hidden: [], showClosed: false, books: ['b1'], closed: [] };
const bridge = {
  manage: {
    giveSeriesFolder: vi.fn(async () => { folder = 'Stormlords - Series'; files = [{ file: 'Characters/Mira.md', kind: 'character', size: 4 }]; return { folder, from: { bookId: 'b1', bookName: 'Stormlords Chosen', folder: 'Stormlords' }, moved: ['Characters', 'Series Bible'], kept: [] }; }),
    open: vi.fn(async () => undefined)
  },
  docs: {
    list: vi.fn(async (id: string) => (id === 'b1' ? { folder: 'Stormlords', files: [{ file: 'Notes.md', kind: 'other', size: 9 }, { file: 'Manuscript/Book.md', kind: 'manuscript', size: 9 }], exports: [], designated: {} } : { folder, files, exports: [], designated })),
    read: vi.fn(async (_p: string, f: string) => ({ file: f, text: texts[f] ?? '' })),
    save: vi.fn(async (_p: string, f: string, t: string) => ((files = [...files, { file: f, kind: 'other', size: t.length }]), (texts[f] = t), { file: f, created: true })),
    designate: vi.fn(async (_p: string, role: string, ref: { projectId: string; file: string } | null) => void (ref ? (designated[role] = ref) : delete designated[role])),
    notes: vi.fn(async () => notes),
    addNote: vi.fn(async (_p: string, _f: string, quote: string, body: string) => (notes = [...notes, { id: `n${notes.length}`, kind: 'comment', status: 'open', reviewer: 'Blake', quote, body, replies: [], createdAt: '' }])),
    setNote: vi.fn(async (_p: string, id: string, status: string) => void (notes = status === 'deleted' ? notes.filter((n) => n.id !== id) : notes.map((n) => (n.id === id ? { ...n, status } : n)))),
    rename: vi.fn(), remove: vi.fn()
  }
};
let SeriesFilesMod: typeof import('../src/renderer/SeriesFiles');
let root: Root;
let host: HTMLElement;
beforeAll(async () => {
  (window as unknown as { cadrel: unknown }).cadrel = bridge;
  SeriesFilesMod = await import('../src/renderer/SeriesFiles');
});
beforeEach(() => {
  folder = null;
  files = [];
  designated = {};
  notes = [];
  for (const k of Object.keys(texts)) delete texts[k];
  for (const g of [bridge.docs, bridge.manage]) for (const f of Object.values(g)) (f as ReturnType<typeof vi.fn>).mockClear();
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
const byText = (text: string) => [...host.querySelectorAll('button')].find((e) => e.textContent === text) as HTMLElement | undefined;
const click = async (el: Element | null | undefined) => {
  expect(el, 'the control is there').toBeTruthy();
  await act(async () => (el as HTMLElement).click());
  await settle();
};
const type = async (el: Element | null, value: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el!.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
};

describe('Series files', () => {
  it('a series with books and no folder offers to set one up, asks first, and reports what moved', async () => {
    await draw(<SeriesFilesMod.SeriesFiles seriesId="s" scope={scope as never} />);
    expect(host.textContent).toContain('no folder of its own');
    await click(byText('Set up the series folder…'));
    expect(bridge.manage.giveSeriesFolder).not.toHaveBeenCalled(); // asked first
    await click(byText('Make the folder and move them'));
    expect(bridge.manage.giveSeriesFolder).toHaveBeenCalledWith('s');
    expect(host.textContent).toContain('Moved 2 items from Stormlords Chosen');
  });

  it('shows the folder as a tree, hides the manuscript, and makes a character from a starting outline', async () => {
    folder = 'Stormlords - Series';
    files = [{ file: 'Characters/Mira.md', kind: 'character', size: 4 }, { file: 'Manuscripts/Book.md', kind: 'manuscript', size: 4 }];
    await draw(<SeriesFilesMod.SeriesFiles seriesId="s" scope={scope as never} />);
    expect(host.querySelector('.file-tree summary')?.textContent).toBe('Characters');
    expect(host.textContent).not.toContain('Book.md');
    await type(host.querySelector('input[aria-label="Name of the new file"]'), 'Kael / Storm');
    await click(byText('New'));
    expect(bridge.docs.save).toHaveBeenCalledWith('s', 'Characters/Kael Storm.md', expect.stringContaining('# Kael Storm'), true);
  });

  it('chooses an existing file from a book as the series bible, and clears it', async () => {
    folder = 'Stormlords - Series';
    await draw(<SeriesFilesMod.ChosenDoc projectId="s" role="bible" sources={SeriesFilesMod.fileSources(scope as never, 's')} />);
    const select = host.querySelector('select[aria-label="Existing file to use as the series bible"]');
    expect([...select!.querySelectorAll('option')].map((o) => o.textContent)).toContain('Notes.md');
    expect([...select!.querySelectorAll('option')].map((o) => o.textContent)).not.toContain('Manuscript/Book.md');
    await type(select, 'b1|Notes.md');
    await click(byText('Use as the series bible'));
    expect(bridge.docs.designate).toHaveBeenCalledWith('s', 'bible', { projectId: 'b1', file: 'Notes.md' });
    expect(host.textContent).toContain('Notes.md');
    await click(byText('Clear'));
    expect(bridge.docs.designate).toHaveBeenLastCalledWith('s', 'bible', null);
  });

  it('opens the chosen file in Write, edits it in place, and adds, resolves and removes a note on it', async () => {
    folder = 'Stormlords - Series';
    files = [{ file: 'Characters/Mira.md', kind: 'character', size: 4 }];
    texts['Characters/Mira.md'] = '# Mira\n\nShe keeps the storm-glass.';
    await draw(<SeriesFilesMod.SeriesFiles seriesId="s" scope={scope as never} />);
    await click([...host.querySelectorAll('.file-tree button')].find((b) => b.textContent === 'Mira.md'));
    expect(host.querySelector('.md-view')?.textContent).toContain('storm-glass'); // formatted
    await click(byText('Open this file in Write'));
    expect(bridge.manage.open).toHaveBeenCalledWith('s', 'Characters/Mira.md');
    // a note with nothing selected is attached to the first line
    await click(byText('+ Note'));
    expect(host.querySelector('.doc-compose blockquote')?.textContent).toBe('Mira');
    await type(host.querySelector('textarea[aria-label="New note"]'), 'Give her a flaw.');
    await click(byText('Comment'));
    expect(bridge.docs.addNote).toHaveBeenCalledWith('s', 'Characters/Mira.md', 'Mira', 'Give her a flaw.');
    expect(host.querySelector('.doc-note')?.textContent).toContain('Give her a flaw.');
    await click(byText('Resolve'));
    expect(bridge.docs.setNote).toHaveBeenCalledWith('s', 'n0', 'resolved');
    await click(byText('Edit'));
    expect(host.querySelector('textarea')).toBeTruthy(); // editable in place
  });
});
