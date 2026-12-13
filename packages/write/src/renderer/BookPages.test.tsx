// @vitest-environment jsdom
// Cadrel's Matter and Export pages drawn for real over a stand-in bridge that keeps books and sets in memory the way Write's main process does.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyOverrides, LEAF_PATHS, type Overrides } from '../shared/export/layers';
import { defaultBookDetails, type BookDetails } from '../shared/export/model';
import { applyMatter, linkedOverrides, MATTER_PATHS, matterFrom, type MatterKind, type MatterLink, type MatterSet } from '../shared/matterSets';
import type { WriteScope } from '../shared/scope';
import { ExportPage, MatterPage, matterSummary } from './BookPages';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ONE = '/root/Saga Book 1/One.md';
const TWO = '/root/Saga Book 2/Two.md';
let sets: MatterSet[];
let books: Record<string, { own: Overrides; title: string; matter: MatterLink }>;
const base = () => defaultBookDetails({ title: '', author: 'A. Writer' });
const resolved = (file: string): BookDetails => {
  const b = books[file];
  const inherited = applyMatter(base(), b.matter, sets);
  return { ...applyOverrides(inherited, b.own), title: b.title };
};
const bridge = {
  getProjectsConfig: vi.fn(async () => ({ root: '/root' })),
  matterBooks: vi.fn(async (dir: string) => Object.entries(books).filter(([f]) => f.startsWith(dir + '/')).map(([file, b]) => ({ file, rel: file.slice(dir.length + 1), title: b.title, matter: b.matter }))),
  listMatterSets: vi.fn(async () => sets),
  saveMatterSet: vi.fn(async (input: { id?: string; kind?: MatterKind; name?: string; overrides?: Overrides }) => {
    const cur = sets.find((s) => s.id === input.id);
    const saved: MatterSet = { id: cur?.id ?? `set${sets.length + 1}`, kind: cur?.kind ?? input.kind!, name: input.name ?? cur!.name, overrides: input.overrides ?? cur!.overrides, updated: '' };
    sets = cur ? sets.map((s) => (s.id === saved.id ? saved : s)) : [...sets, saved];
    return saved;
  }),
  deleteMatterSet: vi.fn(async (id: string) => void (sets = sets.filter((s) => s.id !== id))),
  linkMatter: vi.fn(async (file: string, kind: MatterKind, id: string | null, copy?: boolean) => {
    const b = books[file];
    const was = sets.find((s) => s.id === b.matter[kind]);
    b.own = Object.fromEntries(Object.entries(b.own).filter(([p]) => !MATTER_PATHS[kind].includes(p)));
    if (!id && copy && was) Object.assign(b.own, was.overrides);
    b.matter = { ...b.matter, [kind]: id };
    return b.matter;
  }),
  getBookDetails: vi.fn(async (file: string) => {
    const b = books[file];
    const setFields = Object.keys(linkedOverrides(b.matter, sets));
    return {
      details: resolved(file),
      inherited: applyMatter(base(), b.matter, sets),
      origins: Object.fromEntries(LEAF_PATHS.map((p) => [p, setFields.includes(p) ? 'set' : 'app'])),
      overrides: Object.keys(b.own),
      exists: true,
      damaged: false,
      matter: b.matter
    };
  }),
  saveBookDetails: vi.fn(async (file: string, details: BookDetails, overrides: string[]) => {
    books[file].own = Object.fromEntries(overrides.map((p) => [p, (p.split('.') as string[]).reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], details)]));
    books[file].title = details.title;
  }),
  readFile: vi.fn(async () => ({ text: '# One\n\nText.\n', stamp: null })),
  planExport: vi.fn(async () => ({ dir: '/out', outputs: [], errors: [], warnings: [] })),
  runExport: vi.fn(),
  onExportProgress: vi.fn(() => () => undefined),
  pickCoverImage: vi.fn(async () => '/art/cover.jpg'),
  pickFolder: vi.fn(async () => null),
  listInstalledFonts: vi.fn(async () => [] as string[]),
  bundledFontPreview: vi.fn(async () => null)
};

const scope: WriteScope = {
  project: 'p1',
  projectName: 'Saga',
  book: 'b1',
  bookName: 'Book 1',
  showClosed: false,
  links: [
    { module: 'write', ref: 'Saga Book 1', projectId: 'p1', projectName: 'Saga', level: 'book', bookId: 'b1', bookName: 'Book 1', closed: false },
    { module: 'write', ref: 'Saga Book 2', projectId: 'p1', projectName: 'Saga', level: 'book', bookId: 'b2', bookName: 'Book 2', closed: false }
  ]
};

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  const standard = structuredClone(base());
  standard.back.about = { enabled: true, heading: 'About the author', text: 'Set bio' };
  sets = [{ id: 'back1', kind: 'back', name: 'Standard back', overrides: matterFrom('back', standard), updated: '' }];
  books = {
    [ONE]: { own: { 'dedication.enabled': true, 'dedication.text': 'For Jo' }, title: 'The Lost King', matter: { front: null, back: 'back1' } },
    [TWO]: { own: {}, title: 'The Found Queen', matter: { front: null, back: null } }
  };
  (window as unknown as { cadrelWrite: unknown }).cadrelWrite = bridge;
  for (const f of Object.values(bridge)) f.mockClear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)));
const draw = async (el: React.ReactElement) => {
  await act(async () => root.render(el));
  await settle();
  await settle();
};
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => {
  expect(el, 'the control is there').toBeTruthy();
  await act(async () => (el as HTMLElement).click());
  await settle();
};
const choose = async (label: string, value: string) => {
  const sel = host.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement;
  expect(sel, label).toBeTruthy();
  await act(async () => {
    sel.value = value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
};
const typeIn = async (el: Element | null, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el!.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const tab = (name: string) => [...host.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name);

describe('Matter page', () => {
  it('lists every Book in the Series with the sets each uses, and asks before a set replaces a Book’s own pages', async () => {
    await draw(<MatterPage scope={scope} />);
    const rows = [...host.querySelectorAll('.matter-table tbody tr')].map((r) => r.querySelector('td')!.textContent);
    expect(rows).toEqual(['Book 1', 'Book 2']);
    expect((host.querySelector('select[aria-label="Back matter for One.md"]') as HTMLSelectElement).value).toBe('back1');
    await choose('Back matter for Two.md', 'back1');
    expect(host.textContent).toContain('Use “Standard back” for this book’s back matter?');
    expect(bridge.linkMatter).not.toHaveBeenCalled();
    await click(button('Use the set'));
    expect(bridge.linkMatter).toHaveBeenCalledWith(TWO, 'back', 'back1', false);
    expect(books[TWO].matter.back).toBe('back1');
  });

  it('edits a linked set for every Book that uses it, and the Book’s own fields for the Book alone', async () => {
    await draw(<MatterPage scope={scope} />);
    await click(tab('Back matter'));
    expect(host.textContent).toContain('Editing the set “Standard back” · used by 1 book here');
    const bio = host.querySelector('textarea[aria-label="Bio"]') ?? [...host.querySelectorAll('textarea')].find((t) => (t as HTMLTextAreaElement).value === 'Set bio');
    expect((bio as HTMLTextAreaElement).value).toBe('Set bio');
    await typeIn(bio!, 'New bio');
    await click(button('Save'));
    expect(bridge.saveMatterSet).toHaveBeenCalledWith({ id: 'back1', overrides: expect.objectContaining({ 'back.about.text': 'New bio' }) });
    expect(bridge.saveBookDetails).not.toHaveBeenCalled();
    expect(sets[0].overrides['back.about.text']).toBe('New bio');
  });

  it('saves a Book’s own front matter as a set and points the Book at it', async () => {
    await draw(<MatterPage scope={scope} />);
    await click(button('Save as a set…'));
    await typeIn(host.querySelector('input[aria-label="Set name"]'), 'Jo front');
    await act(async () => (host.querySelector('form.matter-name') as HTMLFormElement).requestSubmit());
    await settle();
    expect(bridge.saveMatterSet).toHaveBeenCalledWith(expect.objectContaining({ kind: 'front', name: 'Jo front', overrides: expect.objectContaining({ 'dedication.text': 'For Jo' }) }));
    expect(bridge.linkMatter).toHaveBeenCalledWith(ONE, 'front', 'set2');
    expect(books[ONE].matter.front).toBe('set2');
  });

  it('makes a copy of a set for one Book: the pages stay, the link goes', async () => {
    await draw(<MatterPage scope={scope} />);
    await click(tab('Back matter'));
    await click(button('Make a copy for this book only'));
    expect(bridge.linkMatter).toHaveBeenCalledWith(ONE, 'back', null, true);
    expect(books[ONE].own['back.about.text']).toBe('Set bio');
  });
});

describe('Export page', () => {
  it('puts together manuscript, front matter, back matter and cover, with the export settings below', async () => {
    await draw(<ExportPage scope={scope} chapterLevel={1} dirtyFiles={new Set([ONE])} saveFile={async () => true} />);
    const parts = host.querySelector('[aria-label="What goes into the book"]')!;
    expect(parts.textContent).toContain('One.md');
    expect(parts.textContent).toContain('unsaved edits');
    expect(parts.textContent).toContain('Copyright page · Dedication');
    expect(parts.textContent).toContain('About the author');
    expect((parts.querySelector('select[aria-label="Back matter for One.md"]') as HTMLSelectElement).value).toBe('back1');
    await click([...parts.querySelectorAll('button')].find((b) => b.textContent === 'Choose…'));
    expect(parts.textContent).toContain('cover.jpg');
    expect(host.textContent).toContain('Outputs');
    expect(button('Save settings')?.disabled).toBe(false);
    await click(button('Save settings'));
    expect(bridge.saveBookDetails).toHaveBeenCalledWith(ONE, expect.anything(), expect.arrayContaining(['export.epub.coverImage']));
    // another Book of the Series
    await choose('Book', TWO);
    expect(host.querySelector('[aria-label="What goes into the book"]')!.textContent).toContain('Two.md');
  });

  it('says what each kind of matter adds', () => {
    const d = base();
    d.back.links.enabled = false;
    d.back.custom = { enabled: true, heading: '', text: 'x' };
    expect(matterSummary('back', d)).toContain('Custom page');
  });
});
