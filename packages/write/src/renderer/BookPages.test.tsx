// @vitest-environment jsdom
// Cadrel's Matter and Format pages drawn for real over a stand-in bridge that keeps books and sets in memory the way Write's main process does.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyOverrides, LEAF_PATHS, type Overrides } from '../shared/export/layers';
import { defaultBookDetails, type BookDetails } from '../shared/export/model';
import { applyMatter, linkedOverrides, MATTER_PATHS, matterFrom, type MatterKind, type MatterLink, type MatterSet } from '../shared/matterSets';
import type { WriteScope } from '../shared/scope';
import { designFrom, linkedDesign, type DesignLink, type DesignSet, DESIGN_PATHS } from '../shared/designSets';
import { editionsFromOutputs, type Edition } from '../shared/export/editions';
import { planProfile, STARTER_DESIGNS, STARTER_PROFILES } from '../shared/formatProfiles';
import { MatterPage } from './BookPages';
import { FormatPage, matterSummary } from './FormatPage';
import { previewExport } from '../../electron/export/run';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SOURCE = '# Chapter One\n\nIt began.\n\n# Chapter Two\n\nIt ended.\n';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const ONE = '/root/Saga Book 1/One.md';
const TWO = '/root/Saga Book 2/Two.md';
let sets: MatterSet[];
let designSets: DesignSet[];
let designs: Record<string, DesignLink>;
let savedEditions: Record<string, Edition[]>;
let caps: { edit: boolean; export: boolean; design: boolean };
let books: Record<string, { own: Overrides; title: string; matter: MatterLink }>;
const base = () => defaultBookDetails({ title: '', author: 'A. Writer' });
const resolved = (file: string): BookDetails => {
  const b = books[file];
  const inherited = applyMatter(applyOverrides(base(), linkedDesign(designs[file] ?? { design: null }, designSets)), b.matter, sets);
  return { ...applyOverrides(inherited, b.own), title: b.title };
};
let fresh = false;
const savedProfiles: import('../shared/formatProfiles').FormatProfile[] = [];
const bridge = {
  getProjectsConfig: vi.fn(async () => ({ root: '/root' })),
  matterBooks: vi.fn(async (dir: string) => Object.entries(books).filter(([f]) => f.startsWith(dir + '/')).map(([file, b]) => ({ file, rel: file.slice(dir.length + 1), title: b.title, matter: b.matter, design: designs[file] }))),
  listDesignSets: vi.fn(async () => designSets),
  saveDesignSet: vi.fn(async (input: { id?: string; name?: string; overrides?: Overrides }) => {
    const cur = designSets.find((x) => x.id === input.id);
    const saved: DesignSet = { id: cur?.id ?? `design${designSets.length + 1}`, name: input.name ?? cur!.name, overrides: input.overrides ?? cur!.overrides, updated: '' };
    designSets = cur ? designSets.map((x) => (x.id === saved.id ? saved : x)) : [...designSets, saved];
    return saved;
  }),
  deleteDesignSet: vi.fn(async (id: string) => void (designSets = designSets.filter((x) => x.id !== id))),
  linkDesign: vi.fn(async (file: string, id: string | null, copy?: boolean) => {
    const was = designSets.find((x) => x.id === designs[file]?.design);
    books[file].own = Object.fromEntries(Object.entries(books[file].own).filter(([p]) => !DESIGN_PATHS.includes(p)));
    if (!id && copy && was) Object.assign(books[file].own, was.overrides);
    designs[file] = { design: id };
    return designs[file];
  }),
  saveEditions: vi.fn(async (file: string, e: Edition[]) => void (savedEditions[file] = e)),
  formatCaps: vi.fn(async () => caps),
  listFormatProfiles: vi.fn(async () => [...STARTER_PROFILES, ...savedProfiles]),
  defaultFormatProfile: vi.fn(async () => STARTER_PROFILES[3]),
  setDefaultFormatProfile: vi.fn(async () => undefined),
  planFormatProfile: vi.fn(async (file: string, id: string) => {
    const r = resolved(file);
    return planProfile(STARTER_PROFILES.find((p) => p.id === id)!, { design: designs[file] ?? { design: null }, matter: books[file].matter, editions: savedEditions[file] ?? editionsFromOutputs(r.export, ''), own: Object.keys(books[file].own) }, { design: STARTER_DESIGNS, matter: sets });
  }),
  applyFormatProfile: vi.fn(async (file: string, id: string, replace?: boolean) => {
    const profile = STARTER_PROFILES.find((p) => p.id === id)!;
    const plan = await bridge.planFormatProfile(file, id);
    if (plan.replacedFields.length && !replace) throw new Error('needs confirmation');
    designs[file] = { design: profile.design };
    savedEditions[file] = [...(savedEditions[file] ?? editionsFromOutputs(resolved(file).export, '')), ...plan.addedEditions];
    return { plan, undo: 'u1' };
  }),
  undoFormat: vi.fn(async () => true),
  saveFormatProfile: vi.fn(async (input: { name?: string }) => {
    const p = { id: `mine${savedProfiles.length + 1}`, name: input.name ?? 'x', design: null, front: null, back: null, editions: [] as string[], updated: '' };
    savedProfiles.push(p);
    return p;
  }),
  deleteFormatProfile: vi.fn(async () => undefined),
  firstFormatVisit: vi.fn(async () => {
    fresh = false;
    return { profile: 'Classic', undo: 'first1' };
  }),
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
      inherited: applyMatter(applyOverrides(base(), linkedDesign(designs[file] ?? { design: null }, designSets)), b.matter, sets),
      origins: Object.fromEntries(LEAF_PATHS.map((p) => [p, setFields.includes(p) ? 'set' : 'app'])),
      design: designs[file] ?? { design: null },
      editions: savedEditions[file] ?? editionsFromOutputs(resolved(file).export, ''),
      editionsSaved: !!savedEditions[file],
      overrides: Object.keys(b.own),
      exists: !fresh,
      damaged: false,
      matter: b.matter
    };
  }),
  saveBookDetails: vi.fn(async (file: string, details: BookDetails, overrides: string[]) => {
    books[file].own = Object.fromEntries(overrides.map((p) => [p, (p.split('.') as string[]).reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], details)]));
    books[file].title = details.title;
  }),
  readFile: vi.fn(async () => ({ text: SOURCE, stamp: null })),
  readBookText: vi.fn(async () => SOURCE),
  // the real preview, over the stand-in's manuscript and a cover that is a PNG
  previewExport: vi.fn((file: string, d: BookDetails) => previewExport(file, { readText: async () => SOURCE, readBytes: async () => PNG }, d)),
  planExport: vi.fn(async () => ({ dir: '/out', outputs: [], errors: [], warnings: [] })),
  runExport: vi.fn(async () => ({ ok: true, errors: [], warnings: [], outputs: [{ kind: 'epub', path: '/out/The Lost King - Ebook.epub', bytes: 4096, warnings: [] }] })),
  cancelExport: vi.fn(),
  openOutput: vi.fn(async () => ''),
  revealOutput: vi.fn(),
  onExportProgress: vi.fn(() => () => undefined),
  pickCoverImage: vi.fn(async () => '/art/cover.jpg'),
  pickFolder: vi.fn(async () => null),
  listInstalledFonts: vi.fn(async () => [] as string[]),
  bundledFontPreview: vi.fn(async () => null),
  fontLibrary: vi.fn(async () => []),
  addFonts: vi.fn(async () => ({ added: [], refused: [], shared: null, errors: [] })),
  removeFont: vi.fn(async () => undefined),
  syncFonts: vi.fn(async () => ({ pushed: [], pulled: [], refused: [], errors: [], unavailable: true }))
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
  designSets = [{ id: 'pulp', name: 'Pulp', overrides: { ...designFrom(base()), 'export.sceneBreak': '* * *' }, updated: '' }];
  designs = {};
  fresh = false;
  savedProfiles.length = 0;
  savedEditions = {};
  caps = { edit: true, export: true, design: true };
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
const tab = (name: string) => [...host.querySelectorAll('[role="tab"]')].find((t) => t.textContent === name || t.querySelector('.step-label')?.textContent === name);

describe('Matter page', () => {
  it('asks before a set replaces a Book’s own pages', async () => {
    books[ONE].matter.back = null;
    await draw(<MatterPage scope={scope} />);
    expect(host.querySelector('.matter-table')).toBeNull();
    await click(tab('Back matter'));
    await choose('Back matter for One.md', 'back1');
    expect(host.textContent).toContain('Use “Standard back” for this book’s back matter?');
    expect(bridge.linkMatter).not.toHaveBeenCalled();
    await click(button('Use the set'));
    expect(bridge.linkMatter).toHaveBeenCalledWith(ONE, 'back', 'back1', false);
  });

  it('says page by page whether a Book takes the Series’ or has its own, and keeps what is typed for the Book', async () => {
    sets[0].name = 'Series: Saga';
    await draw(<MatterPage scope={scope} />);
    await click(tab('Back matter'));
    const about = () => [...host.querySelectorAll('.series-pages li')].find((l) => l.textContent!.includes('About the author'))!.textContent;
    expect(about()).toContain('From the Series');
    await typeIn([...host.querySelectorAll('textarea')].find((t) => t.value === 'Set bio')!, 'My bio');
    expect(about()).toContain('This book’s own');
    await click(button('Save'));
    expect(bridge.saveMatterSet).not.toHaveBeenCalled();
  });

  it('gives the Series its own pages on the Series tab, which a Book takes or gives back', async () => {
    await draw(<MatterPage scope={{ ...scope, book: null, bookName: null }} />);
    await click(tab('Back matter'));
    await click(button('Write the Series’ back matter'));
    expect(bridge.saveMatterSet).toHaveBeenCalledWith(expect.objectContaining({ kind: 'back', name: `Series: ${scope.projectName}` }));
  });

  it('keeps what is typed for the Book, and changes the set only by its own action, which names the books', async () => {
    await draw(<MatterPage scope={scope} />);
    await click(tab('Back matter'));
    expect(host.textContent).toContain('Starts from the set “Standard back” · used by 1 book here');
    await typeIn([...host.querySelectorAll('textarea')].find((t) => t.value === 'Set bio')!, 'New bio');
    await click(button('Save'));
    expect(bridge.saveMatterSet).not.toHaveBeenCalled();
    await click(button('Update the set from these pages…'));
    expect(host.querySelector('[aria-label="Update the set"]')!.textContent).toContain('changes it for');
    await click(button('Update the set'));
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

const shadow = () => host.querySelector('.preview-pages')?.shadowRoot ?? null;
const waitFor = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 40 && !ok(); i++) await settle();
  expect(ok(), what).toBe(true);
};

describe('Format page', () => {
  it('shows the EPUB as it will be: cover, front matter, Contents, chapters and back matter, with the Contents linking into it', async () => {
    books[ONE].own['export.epub.coverImage'] = '/art/cover.png';
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await waitFor(() => !!shadow()?.querySelector('section.epub-page'), 'the preview to draw');
    const pages = [...shadow()!.querySelectorAll('section.epub-page')].map((p) => p.getAttribute('aria-label'));
    expect(pages).toEqual(['Cover', 'Title Page', 'Copyright', 'Dedication', 'Contents', 'Chapter One', 'Chapter Two', 'About the author']);
    expect([...shadow()!.querySelectorAll('#toc li')].map((l) => l.textContent)).toEqual(['Chapter One', 'Chapter Two', 'About the author']);
    expect(shadow()!.querySelector('style')!.textContent).toContain('.epub-body, .epub-body p {');
    expect(host.querySelector('.preview-bar')!.textContent).toContain('2 chapters');
    // the cover shows on the first step too
    expect(host.querySelector('img.cover-thumb')?.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
    // a Contents link moves the preview to the chapter
    await act(async () => (shadow()!.querySelector('#toc a') as HTMLElement).click());
    await settle();
    expect(shadow()!.querySelector('.epub-page.focus')?.id).toBe('page-chapter1');
  });

  it('follows unsaved edits: a chapter left out leaves the preview at once, before anything is saved', async () => {
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await waitFor(() => !!shadow()?.querySelector('section.epub-page'), 'the preview to draw');
    const two = [...host.querySelectorAll('.chapter-list label')].find((l) => l.textContent?.includes('Chapter Two'))!.querySelector('input')!;
    await act(async () => two.click());
    await waitFor(() => ![...shadow()!.querySelectorAll('section.epub-page')].some((p) => p.getAttribute('aria-label') === 'Chapter Two'), 'Chapter Two to leave the preview');
    expect(bridge.saveBookDetails).not.toHaveBeenCalled();
    expect(button('Save')!.disabled).toBe(false);
    await click(button('Save'));
    expect(bridge.saveBookDetails).toHaveBeenCalledWith(ONE, expect.anything(), expect.arrayContaining(['export.excludedChapters']));
  });

  it('shows the Book’s front and back matter read-only, and overrides it for one edition without touching the Book or a set', async () => {
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    const steps = [...host.querySelectorAll('.format-steps [role="tab"]')].map((t) => t.querySelector('.step-label')!.textContent);
    expect(steps).toEqual(['Manuscript & cover', 'Front matter', 'Back matter', 'Design', 'Editions', 'Export']);
    await click([...host.querySelectorAll('.format-steps [role="tab"]')].find((t) => t.textContent?.includes('Back matter')));
    const locked = () => (host.querySelector('fieldset.format-matter') as HTMLFieldSetElement).disabled;
    expect(locked()).toBe(true);
    const target = host.querySelector('select[aria-label="Override for"]') as HTMLSelectElement;
    await choose('Override for', (target.options[1] as HTMLOptionElement).value);
    expect(locked()).toBe(false);
    const bio = [...host.querySelectorAll('textarea')].find((t) => (t as HTMLTextAreaElement).value === 'Set bio')!;
    await typeIn(bio, 'New bio');
    expect(host.textContent).toContain('Overridden for');
    await click(button('Remove override'));
    while (button('Remove override')) await click(button('Remove override'));
    expect(host.textContent).not.toContain('Overridden for');
    await typeIn([...host.querySelectorAll('textarea')].find((t) => (t as HTMLTextAreaElement).value === 'Set bio')!, 'New bio');
    await click(button('Save'));
    expect(bridge.saveMatterSet).not.toHaveBeenCalled();
    expect(bridge.saveEditions).toHaveBeenCalledWith(ONE, expect.arrayContaining([expect.objectContaining({ overrides: expect.objectContaining({ 'back.about.text': 'New bio' }) })]));
  });

  it('exports from the last step once the title and author are confirmed, and shows what it made', async () => {
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await click(button('Next: Front matter →'));
    for (const next of ['Next: Back matter →', 'Next: Design →', 'Next: Editions →', 'Next: Export →']) await click(button(next));
    const go = [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Export EPUB')) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    await click([...host.querySelectorAll('label.toggle')].find((l) => l.textContent?.includes('exactly as they should appear'))!.querySelector('input'));
    expect(go.disabled).toBe(false);
    await click(go);
    expect(bridge.runExport).toHaveBeenCalledWith(ONE);
    expect(host.textContent).toContain('The Lost King - Ebook.epub');
  });

  it('picks a design set for the Book, shows the Studio’s sets, and makes a copy for this Book only', async () => {
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await click(tab('Design'));
    expect([...host.querySelectorAll('select[aria-label="Design set"] option')].map((o) => o.textContent)).toEqual(['This book’s own', 'Pulp']);
    await choose('Design set', 'pulp');
    expect(bridge.linkDesign).toHaveBeenCalledWith(ONE, 'pulp', true);
    await waitFor(() => host.textContent!.includes('used by 1 book here'), 'the link to show');
    await click(button('Make a copy for this book only'));
    expect(bridge.linkDesign).toHaveBeenLastCalledWith(ONE, null, true);
    expect(books[ONE].own['export.sceneBreak']).toBe('* * *');
  });

  it('only offers to save or delete design sets to someone who manages them', async () => {
    caps = { edit: true, export: true, design: false };
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await click(tab('Design'));
    expect(button('Save as a set…')).toBeUndefined();
    await choose('Design set', 'pulp');
    expect(button('Delete set')).toBeUndefined();
    expect(button('Make a copy for this book only')).toBeTruthy();
  });

  it('lists the Book’s editions (one per output until changed), adds one, and saves them with the Book', async () => {
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await click(tab('Editions'));
    expect([...host.querySelectorAll('.edition')].map((e) => e.getAttribute('aria-label'))).toEqual(['Edition eBook', 'Edition Paperback (KDP)']);
    expect(host.textContent).toContain('IngramSpark');
    expect((host.querySelector('option[value="ingram"]') as HTMLOptionElement).disabled).toBe(true);
    expect(button('Save')!.disabled).toBe(true);
    await choose('Edition to add', 'hc-6x9');
    await click(button('Add edition'));
    expect([...host.querySelectorAll('.edition')]).toHaveLength(3);
    expect(button('Save')!.disabled).toBe(false);
    await click(button('Save'));
    expect(bridge.saveEditions).toHaveBeenCalledWith(ONE, expect.arrayContaining([expect.objectContaining({ id: 'hc-6x9', kind: 'hardcover', trim: '6x9' })]));
  });

  it('F5: an ebook edition picks its store, a hardcover offers only KDP’s hardcover sizes, and large print can be added', async () => {
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await click(tab('Editions'));
    const ebook = host.querySelector('.edition[aria-label="Edition eBook"]')!;
    const store = [...ebook.querySelectorAll('select')].find((x) => x.getAttribute('aria-label') === 'Store' || x.closest('label')?.textContent?.startsWith('Store')) as HTMLSelectElement;
    expect(store, 'a store choice on the ebook').toBeTruthy();
    expect([...store.options].map((o) => o.value)).toEqual(['kdp', 'apple', 'kobo', 'google', 'bn', 'd2d', 'universal']);
    await choose('Edition to add', 'hc-6x9');
    await click(button('Add edition'));
    await choose('Edition to add', 'lp-6x9');
    await click(button('Add edition'));
    const hard = [...host.querySelectorAll('.edition')].find((e) => e.getAttribute('aria-label')?.startsWith('Edition Hardcover'))!;
    const trims = [...hard.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === '6x9'))!;
    expect([...trims.options].map((o) => o.value)).toEqual(['5.5x8.5', '6x9', '6.14x9.21', '7x10', '8.25x11']);
    const paper = [...host.querySelectorAll('.edition')].find((e) => e.getAttribute('aria-label')?.startsWith('Edition Paperback'))!;
    expect([...[...paper.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === '6x9'))!.options].some((o) => o.value === '8.25x11')).toBe(false);
    expect(host.textContent).toContain('75 to 550 pages');
    expect(host.textContent).toContain('16 pt type, looser lines');
    expect(host.textContent).toContain('IngramSpark');
  });

  it('F5: the eBook preview has Kindle, Kobo, iPhone and tablet frames and light, sepia and dark themes', async () => {
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await waitFor(() => !!shadow()?.querySelector('section.epub-page'), 'the preview to draw');
    expect([...host.querySelectorAll('.device-tabs button')].map((b) => b.textContent)).toEqual(['Kindle Paperwhite', 'Kobo', 'Apple Books (iPhone)', 'Tablet']);
    expect([...host.querySelectorAll('.theme-tabs button')].map((b) => b.textContent)).toEqual(['Light', 'Sepia', 'Dark']);
    expect(host.querySelector('.device-frame')?.className).toContain('device-kindle');
    await click([...host.querySelectorAll('.device-tabs button')].find((b) => b.textContent === 'Apple Books (iPhone)'));
    expect(host.querySelector('.device-frame')?.className).toContain('device-iphone');
    await click([...host.querySelectorAll('.theme-tabs button')].find((b) => b.textContent === 'Dark'));
    expect(host.querySelector('.device-frame')?.getAttribute('data-theme')).toBe('dark');
    expect(host.querySelector('.theme-tabs button.active')?.textContent).toBe('Dark');
    expect(shadow()!.querySelector('style')!.textContent).toContain('background: #16161a');
  });

  it('F5: the Export step lists a file for every edition, and says Cadrel makes no IngramSpark print files', async () => {
    bridge.planExport.mockResolvedValue({
      dir: '/out',
      outputs: [
        { kind: 'epub', edition: 'Kindle eBook', path: '/out/Kindle eBook.epub', exists: false },
        { kind: 'pdf', edition: 'Hardcover 6 × 9 (KDP)', path: '/out/Hardcover.pdf', exists: true },
        { kind: 'pdf', edition: 'Large print 6 × 9 (KDP)', path: '/out/Large print.pdf', exists: false }
      ]
    } as never);
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await click(tab('Export'));
    await act(async () => new Promise((r) => setTimeout(r, 400)));
    const items = [...host.querySelectorAll('ul.plan li')].map((li) => li.textContent);
    expect(items).toHaveLength(3);
    expect(items[0]).toContain('Kindle eBook: ');
    expect(items[1]).toContain('Hardcover 6 × 9 (KDP): ');
    expect(items[1]).toContain('replaces the existing file');
    expect(host.querySelector('.ingram-note')?.textContent).toContain('Cadrel doesn’t make IngramSpark print files');
    bridge.planExport.mockResolvedValue({ dir: '/out', outputs: [], errors: [], warnings: [] } as never);
  });

  it('shows an edition picker beside the preview once there is more than one edition', async () => {
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    expect(host.querySelector('select[aria-label="Edition"]')).toBeTruthy();
    await choose('Edition', 'paperback');
    expect(host.textContent).not.toContain('comes with print'); // print editions have their own preview now (the Print tab)
    expect([...host.querySelectorAll('.preview-mode button')].map((b) => b.textContent)).toEqual(['eBook', 'Print']);
  });

  it('keeps everything read-only for a role that cannot change the format', async () => {
    caps = { edit: false, export: true, design: false };
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    expect(host.textContent).toContain('can look at this Book’s format but not change it');
    expect((host.querySelector('fieldset.format-step') as HTMLFieldSetElement).disabled).toBe(true);
    expect(button('Save')!.disabled).toBe(true);
  });

  it('formats a Book as a profile: shows what would change, asks before replacing its own settings, applies, and can undo', async () => {
    designSets = [...STARTER_DESIGNS];
    books[ONE].own = { ...books[ONE].own, 'export.sceneBreak': '###' };
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await click(button('Format as…'));
    await waitFor(() => !!host.querySelector('.format-as li'), 'the plan to show');
    expect(host.querySelector('.format-as')!.textContent).toContain('Add edition: Kindle eBook');
    const apply = button('Apply')!;
    expect(apply.disabled).toBe(true); // it would replace the scene break the Book set itself
    await click(host.querySelector('.format-as input[type="checkbox"]'));
    expect(button('Apply')!.disabled).toBe(false);
    await click(button('Apply'));
    expect(bridge.applyFormatProfile).toHaveBeenCalledWith(ONE, 'starter-classic', true);
    expect(host.textContent).toContain('Applied “Classic”');
    await click(button('Undo'));
    expect(bridge.undoFormat).toHaveBeenCalledWith(ONE, 'u1');
  });

  it('lets someone who manages design make a profile the Series’ default, and no one else', async () => {
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await click(button('Format as…'));
    await waitFor(() => !!button('Make it this Series’ default'), 'the button');
    await click(button('Make it this Series’ default'));
    expect(bridge.setDefaultFormatProfile).toHaveBeenCalledWith(ONE, 'starter-classic');
    await waitFor(() => !!button('Apply to the other 1 book'), 'the offer to apply it to the other Book');
    await click(button('Apply to the other 1 book'));
    expect(bridge.applyFormatProfile).toHaveBeenCalledWith(TWO, 'starter-classic', false);
    expect(host.textContent).toContain('Applied to 1 other book.');
  });

  it('sets a Book with no settings up with its default profile on the first visit, and offers to undo it', async () => {
    fresh = true;
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await waitFor(() => host.textContent!.includes('Set up with the Classic profile'), 'the first-visit notice');
    expect(bridge.firstFormatVisit).toHaveBeenCalledWith(ONE);
    await click(button('Undo'));
    expect(bridge.undoFormat).toHaveBeenCalledWith(ONE, 'first1');
  });

  it('saves the Book’s setup as a profile, duplicates one, and lets the owner of a profile delete it', async () => {
    await draw(<FormatPage scope={scope} chapterLevel={1} dirtyFiles={new Set()} saveFile={async () => true} />);
    await click(button('Format as…'));
    await waitFor(() => !!host.querySelector('.profile-card'), 'the profile cards');
    expect(host.querySelectorAll('.profile-card').length).toBe(STARTER_PROFILES.length);
    const name = host.querySelector<HTMLInputElement>('input[aria-label="New profile name"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'My setup');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(button('Save this Book’s setup as a profile'));
    expect(bridge.saveFormatProfile).toHaveBeenCalledWith(expect.objectContaining({ name: 'My setup', editions: expect.any(Array) }));
    await waitFor(() => !!button('Delete'), 'Delete, now that your own profile is chosen');
    await click(button('Delete'));
    await act(async () => { [...document.querySelectorAll<HTMLButtonElement>('.cd-dialog button')].at(-1)!.click(); await new Promise((r) => setTimeout(r, 10)); });
    expect(bridge.deleteFormatProfile).toHaveBeenCalledWith('mine1');
    await waitFor(() => !!button('Duplicate'), 'a shipped profile is chosen again');
    await click(button('Duplicate'));
    expect(bridge.saveFormatProfile).toHaveBeenCalledWith(expect.objectContaining({ name: expect.stringContaining('copy') }));
  });

  it('says what each kind of matter adds', () => {
    const d = base();
    d.back.links.enabled = false;
    d.back.custom = { enabled: true, heading: '', text: 'x' };
    expect(matterSummary('back', d)).toContain('Custom page');
  });
});

describe('the Series tab', () => {
  it('lists the Books and asks for one to be chosen in the header, rather than taking the first', async () => {
    await draw(<MatterPage scope={{ ...scope, book: null, bookName: null }} />);
    expect(host.textContent).toContain('Choose a book in the tabs above to edit its pages.');
    expect(host.querySelector('[aria-label^="Matter of"]')).toBeNull();
  });
});
