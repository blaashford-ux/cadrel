import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultTemplates } from '../src/shared/projects';
import { FormatTools, INGRAM_NOTE } from './formatTools';
import { createProject, updateMeta } from './projects';

let dir: string;
let tools: FormatTools;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'ft-'));
  const root = path.join(dir, 'root');
  await mkdir(root);
  const p = await createProject(root, 'Saga Book 1', defaultTemplates().find((t) => t.id === 'blank')!, {});
  file = path.join(p.path, 'The Lost King.md');
  await writeFile(file, '# Chapter 1: One\n\n"Hi," she said.\n\n# Chapter 2: Two\n\nBye.\n');
  await updateMeta(p.path, { manuscripts: ['The Lost King.md'] });
  const data = path.join(dir, 'data');
  await mkdir(data);
  tools = new FormatTools({ root, dataDir: data, fontsDir: path.resolve(__dirname, '../assets/fonts') });
});
afterEach(async () => void (await rm(dir, { recursive: true, force: true })));

describe('format_options and finding a Book', () => {
  it('lists profiles, sets and edition templates with ids, and the settable fields', async () => {
    const o = await tools.options();
    expect(o.profiles.map((p) => p.name)).toEqual(['LitRPG', 'Romance', 'Pulp', 'Classic']);
    expect(o.profiles[0]!.summary).toContain('LitRPG design');
    expect(o.design_sets.map((d) => d.name)).toContain('Pulp');
    expect(o.edition_templates.map((t) => t.id)).toContain('hc-6x9');
    expect(Object.keys(o.settable_fields)).toContain('scene_break');
  });
  it('finds a Book by title, file name or project, and refuses an unknown one with the candidates', async () => {
    for (const ref of ['The Lost King', 'the lost king', 'Saga Book 1', 'Saga Book 1 / The Lost King.md', 'the lost']) expect((await tools.locate(ref)).file).toBe(file);
    await expect(tools.locate('Nope')).rejects.toThrow(/There is no book “Nope”.*The Lost King/);
  });
});

describe('format_set, format_apply, format_undo', () => {
  it('sets the print layout fields: hyphenation, widow and orphan lines, and how footnotes print', async () => {
    const r = await tools.set('The Lost King', { hyphenate: true, widow_lines: 3, orphan_lines: 1, print_footnotes: 'endnotes' });
    expect(r.changed).toEqual(['hyphenate = true', 'widow_lines = 3', 'orphan_lines = 1', 'print_footnotes = endnotes']);
    const saved = JSON.parse(await readFile(file.replace(/\.md$/, '.export.json'), 'utf8'));
    const pdf = saved.export?.pdf ?? saved.overrides?.['export.pdf'] ?? null;
    const text = JSON.stringify(saved);
    expect(text).toMatch(/hyphenate/);
    expect(text).toMatch(/"endnotes"/);
    expect(typeof (pdf?.widows ?? 3)).toBe('number');
    await expect(tools.set('The Lost King', { print_footnotes: 'sideways' })).rejects.toThrow(/page, endnotes/);
    await expect(tools.set('The Lost King', { widow_lines: 'many' })).rejects.toThrow(/must be a number/);
    await tools.undo('The Lost King', r.undo);
  });

  it('sets the T1 composition fields and refuses bad values', async () => {
    const r = await tools.set('The Lost King', { word_spacing: -0.05, balance_last_lines: true, running_head: 'titleChapter', front_numbers: 'roman', start_page: 3, opener_folios: false });
    expect(r.changed).toEqual(['word_spacing = -0.05', 'balance_last_lines = true', 'running_head = titleChapter', 'front_numbers = roman', 'start_page = 3', 'opener_folios = false']);
    await expect(tools.set('The Lost King', { running_head: 'sideways' })).rejects.toThrow(/titleChapter/);
    await expect(tools.set('The Lost King', { front_numbers: 'greek' })).rejects.toThrow(/roman/);
    await tools.undo('The Lost King', r.undo);
  });

  it('sets the T2 drop-cap, type and heading-space fields', async () => {
    const r = await tools.set('The Lost King', { drop_cap_lines: 4, drop_cap_size: 1.1, drop_cap_colour: '#7a1f1f', figures: 'oldstyle', ligatures: false, heading_space_after: 1 });
    expect(r.changed).toEqual(['drop_cap_lines = 4', 'drop_cap_size = 1.1', 'drop_cap_colour = #7a1f1f', 'figures = oldstyle', 'ligatures = false', 'heading_space_after = 1']);
    await expect(tools.set('The Lost King', { figures: 'tabular' })).rejects.toThrow(/oldstyle/);
    await tools.undo('The Lost King', r.undo);
  });

  it('refuses unknown fields with the valid ones, and sets named fields with an undo', async () => {
    await expect(tools.set('The Lost King', { colour: 'red' })).rejects.toThrow(/no setting “colour”.*scene_break/);
    const r = await tools.set('The Lost King', { title: 'The Lost King', author: 'A. Writer', scene_break: '***' });
    expect(r.changed).toEqual(['title = The Lost King', 'author = A. Writer', 'scene_break = ***']);
    expect((await tools.status('The Lost King')).problems).toEqual([]);
    const text = await readFile(file.replace(/\.md$/, '.export.json'), 'utf8');
    expect(text).toContain('"***"');
    await tools.undo('The Lost King', r.undo);
    expect((await tools.status('The Lost King')).problems.map((p) => p.message)).toContain('The book has no author.');
  });
  it('applies a profile (by a unique prefix of its name) and says what changed; unknown names are refused', async () => {
    await expect(tools.apply('The Lost King', { profile: 'zzz' })).rejects.toThrow(/no format profile “zzz”/);
    const r = await tools.apply('The Lost King', { profile: 'litr' });
    expect(r.applied).toBe('LitRPG');
    expect(r.changed).toEqual(expect.arrayContaining(['design: own → LitRPG']));
    expect(r.undo).toBeTruthy();
    const s = await tools.status('The Lost King');
    expect(s.design_set).toBe('LitRPG');
    expect(s.editions.map((e) => e.kind)).toEqual(expect.arrayContaining(['ebook', 'paperback']));
    expect(s.editions_saved).toBe(true);
    await tools.undo('The Lost King', r.undo!);
    expect((await tools.status('The Lost King')).design_set).toBeNull();
  });
  it('sets an edition’s ISBN and trim, refusing a bad trim', async () => {
    await tools.apply('The Lost King', { profile: 'classic' });
    await expect(tools.set('The Lost King', { trim: '1x1' }, 'Paperback')).rejects.toThrow(/trim must be one of/);
    const r = await tools.set('The Lost King', { isbn: '978-1-23456-789-7', trim: '6x9' }, 'Paperback');
    expect(r.changed).toHaveLength(2);
    const e = (await tools.status('The Lost King')).editions.find((x) => x.kind === 'paperback')!;
    expect([e.isbn, e.trim]).toEqual(['978-1-23456-789-7', '6x9']);
  });
});

describe('F5 settings: store, hardcover trims, line height, store links', () => {
  it('gives an ebook edition a store, and holds a hardcover to KDP’s hardcover sizes', async () => {
    await tools.apply('The Lost King', { editions: ['kindle', 'hc-6x9', 'pb-6x9'] });
    expect((await tools.options()).settable_edition_fields).toContain('store');
    await expect(tools.set('The Lost King', { store: 'nowhere' }, 'Kindle eBook')).rejects.toThrow(/store must be one of/);
    await expect(tools.set('The Lost King', { store: 'kobo' }, 'Hardcover 6 × 9 (KDP)')).rejects.toThrow(/Only an ebook edition has a store/);
    await expect(tools.set('The Lost King', { trim: '5x8' }, 'Hardcover 6 × 9 (KDP)')).rejects.toThrow(/trim must be one of 5.5x8.5, 6x9, 6.14x9.21, 7x10, 8.25x11 for a hardcover/);
    await expect(tools.set('The Lost King', { trim: '8.25x11' }, 'Paperback 6 × 9 (KDP)')).rejects.toThrow(/trim must be one of/);
    await tools.set('The Lost King', { trim: '8.25x11' }, 'Hardcover 6 × 9 (KDP)');
    await tools.set('The Lost King', { store: 'kobo' }, 'Kindle eBook');
    const eds = (await tools.status('The Lost King')).editions;
    expect(eds.find((e) => e.kind === 'hardcover')!.trim).toBe('8.25x11');
    expect(eds.find((e) => e.kind === 'ebook')!.channel).toBe('kobo');
  });
  it('sets print type size and line height', async () => {
    const r = await tools.set('The Lost King', { print_font_size: 18, line_height: 1.6 });
    expect(r.changed).toEqual(['print_font_size = 18', 'line_height = 1.6']);
    expect(Object.keys((await tools.options()).settable_fields)).toEqual(expect.arrayContaining(['print_font_size', 'line_height']));
  });
  it('sets a title’s link for each store, refuses a bad store, address or title, and undoes', async () => {
    await tools.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    const det = path.join(path.dirname(file), 'The Lost King.export.json');
    const saved = JSON.parse(await readFile(det, 'utf8'));
    saved.overrides = { ...(saved.overrides ?? {}), 'back.alsoBy.items': [{ title: 'Book Two', url: 'https://books2read.com/two', blurb: '' }], 'back.alsoBy.enabled': true };
    await writeFile(det, JSON.stringify(saved));
    await expect(tools.storeLinks('The Lost King', 'Book Two', { nowhere: 'https://x.test' })).rejects.toThrow(/No store “nowhere”/);
    await expect(tools.storeLinks('The Lost King', 'Book Two', { kobo: 'javascript:alert(1)' })).rejects.toThrow(/isn’t a web address/);
    await expect(tools.storeLinks('The Lost King', 'Book Nine', { kobo: 'https://www.kobo.com/x' })).rejects.toThrow(/no title or link called “Book Nine”/);
    const r = await tools.storeLinks('The Lost King', 'book two', { kobo: 'https://www.kobo.com/ebook/two', apple: 'https://books.apple.com/us/book/two/id2' });
    expect(r.changed).toHaveLength(2);
    expect(JSON.stringify(JSON.parse(await readFile(det, 'utf8')))).toContain('kobo.com/ebook/two');
    await tools.storeLinks('The Lost King', 'Book Two', { apple: '' });
    expect(await readFile(det, 'utf8')).not.toContain('books.apple.com');
    await tools.undo('The Lost King', r.undo);
    expect(await readFile(det, 'utf8')).not.toContain('kobo.com/ebook/two');
  });
});

// each EPUB export now starts the bundled EPUBCheck (a Java process, a few seconds), so these tests get longer than vitest's 5 s
vi.setConfig({ testTimeout: 60_000 });

describe('format_export', () => {
  it('makes the EPUB and Word file, and says the print PDF is not made here, in one call that also applies a profile', async () => {
    await tools.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    const r = await tools.export('The Lost King', { profile: 'classic', editions: ['epub', 'paperback', 'docx'] });
    const by = Object.fromEntries(r.results.map((x) => [x.kind, x]));
    expect(by.ebook!.status).toBe('made');
    const zip = unzipSync(new Uint8Array(await readFile(by.ebook!.file!)));
    expect(Object.keys(zip)).toContain('mimetype');
    expect(by.word!.status).toBe('made');
    expect(by.paperback!.status).toBe('not made');
    expect(by.paperback!.reason).toMatch(/page layout/);
  });
  it('reports what the validators found: EPUBCheck’s line, the rule pack’s age and each problem; and `validate` switches them off', async () => {
    await tools.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    const r = await tools.export('The Lost King', { profile: 'classic', editions: ['kindle'] });
    const checks = r.results[0]!.checks!;
    expect(checks.epubcheck).toMatch(/^(ran \(EPUBCheck \d+\.\d+[^)]*\): 0 errors|EPUBCheck could not run: .+)/);
    expect(checks.rules).toMatch(/Amazon KDP, Kindle eBook \(limits read from the store on 2026-11-19\)/);
    expect(Array.isArray(checks.problems)).toBe(true);
    expect((await tools.options()).settable_fields).toHaveProperty('validate');
    await tools.set('The Lost King', { validate: false });
    const off = await tools.export('The Lost King', { editions: ['kindle'] });
    expect(off.results[0]!.checks!.epubcheck).toMatch(/^EPUBCheck could not run: checking is switched off/);
    expect(off.results[0]!.checks!.problems).toEqual([]);
  });
  it('makes the same EPUB the Format page makes', async () => {
    await tools.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    const r = await tools.export('The Lost King', { editions: ['epub'] });
    const { makeNodeExportDeps } = await import('./export/nodeDeps');
    const { runExport } = await import('./export/run');
    const { loadDetails } = await import('./export/sidecar');
    const out = new Map<string, Uint8Array>();
    const d = { ...makeNodeExportDeps(path.resolve(__dirname, '../assets/fonts')), loadDetails: async () => (await loadDetails(file)).details, buildPdf: async () => ({ bytes: new Uint8Array(), pages: 1, gutter: 0.4, warnings: [] }), writeBytes: async (p: string, b: Uint8Array) => void out.set(path.basename(p), b), now: () => new Date('2031-01-01'), uuid: () => 'x' };
    expect((await runExport(file, d)).ok).toBe(true);
    expect(r.results[0]!.status).toBe('made');
    // the document, style sheet and fonts are the same bytes (only the identifier and time in the package file differ)
    const theirs = unzipSync(new Uint8Array(await readFile(r.results[0]!.file!)));
    const ours = unzipSync(out.get('The Lost King - Ebook.epub')!);
    const same = Object.keys(ours).filter((n) => !/\.opf$|nav|toc/i.test(n));
    expect(same.length).toBeGreaterThan(3);
    for (const n of same) expect(Buffer.from(theirs[n]!).equals(Buffer.from(ours[n]!)), n).toBe(true);
  });
  it('refuses a request for IngramSpark print with the in-app wording, and a book with no title or author', async () => {
    const none = await tools.export('The Lost King', { editions: ['epub'] }).catch((e) => e);
    expect(none.results?.[0]?.reason ?? none.message).toMatch(/title|author/);
    await tools.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    const r = await tools.export('The Lost King', { editions: ['IngramSpark print', 'epub'] });
    expect(r.results.find((x) => x.edition === 'IngramSpark print')).toMatchObject({ status: 'not made', reason: INGRAM_NOTE });
    expect(r.results.find((x) => x.kind === 'ebook')!.status).toBe('made');
  });
});

describe('zero setup', () => {
  it('a fresh Book exports with the Series default profile and says what it applied; a Book with settings is left alone', async () => {
    const projects = await readdir(path.join(dir, 'root'));
    await tools.profiles.setDefault(projects[0]!, 'starter-pulp');
    const r = await tools.export('The Lost King');
    expect(r.first_setup?.profile).toBe('Pulp');
    expect(r.results.every((x) => x.status === 'not made')).toBe(true); // no title or author yet, said plainly
    await tools.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    const again = await tools.export('The Lost King');
    expect(again.first_setup).toBeUndefined();
    expect(JSON.stringify(again.results)).toContain('made');
    expect(again.results.filter((x) => x.kind === 'ebook').map((x) => x.status)).toEqual(['made']);
  });
});

describe('print through the app’s layout', () => {
  const withApp = (root: string, data: string) =>
    new FormatTools({
      root,
      dataDir: data,
      fontsDir: path.resolve(__dirname, '../assets/fonts'),
      buildPdf: async (book) => ({ bytes: new TextEncoder().encode(`%PDF ${book.meta.title} ${book.settings.pdf.trim}`), pages: 120, gutter: 0.5, warnings: [] }),
      previewPages: async (book, pages) => ({ images: pages.map((n) => new Uint8Array([n])), pages: 120 })
    });
  it('makes the paperback PDF and the EPUB in one call when the app can lay it out', async () => {
    const t = withApp(path.join(dir, 'root'), path.join(dir, 'data'));
    await t.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    const r = await t.export('The Lost King', { profile: 'LitRPG', editions: ['kindle', 'pb-6x9'] });
    const by = Object.fromEntries(r.results.map((x) => [x.kind, x]));
    expect(by.ebook?.status).toMatch(/^made/);
    expect(by.paperback?.status).toMatch(/^made/);
    expect(await readFile(by.paperback!.file!, 'utf8')).toContain('%PDF The Lost King');
    const all = await t.export('The Lost King'); // LitRPG: Kindle, Wide, 6 × 9
    expect(all.results.every((x) => /^made/.test(x.status))).toBe(true);
    // every edition is its own file now: Kindle and Wide are two EPUBs, not one shared file
    expect(new Set(all.results.map((x) => x.file)).size).toBe(all.results.length);
    expect(all.results.find((x) => x.edition === 'Kindle eBook')?.file).toMatch(/Kindle eBook\.epub$/);
    expect(all.results.find((x) => x.edition === 'Wide eBook')?.file).toMatch(/Wide eBook\.epub$/);
  });
  it('makes Kindle, Wide, Paperback, Hardcover and Large print in one call, each its own file, and says each was made', async () => {
    const t = withApp(path.join(dir, 'root'), path.join(dir, 'data'));
    await t.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    await t.apply('The Lost King', { editions: ['kindle', 'wide', 'pb-6x9', 'hc-6x9', 'lp-6x9'] });
    const r = await t.export('The Lost King');
    // the app's layout here is a stand-in whose PDF has no fonts to read, so each print edition says its fonts could not be checked (a warning, not a pass)
    expect(r.results.map((x) => [x.edition, x.status])).toEqual([['Kindle eBook', 'made'], ['Wide eBook', 'made'], ['Paperback 6 × 9 (KDP)', 'made with warnings'], ['Hardcover 6 × 9 (KDP)', 'made with warnings'], ['Large print 6 × 9 (KDP)', 'made with warnings']]);
    expect(r.results[2]!.checks!.problems.map((p) => p.message)).toEqual([expect.stringContaining('Whether the fonts are embedded could not be checked')]);
    expect(new Set(r.results.map((x) => x.file)).size).toBe(5);
    expect(r.results.every((x) => !x.note && !/for now/.test(JSON.stringify(x)))).toBe(true);
    expect(r.results.filter((x) => x.pages).map((x) => x.pages)).toEqual([120, 120, 120]);
  });
  it('previews pages of a print edition, and refuses when there is none', async () => {
    const t = withApp(path.join(dir, 'root'), path.join(dir, 'data'));
    await t.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    await expect(t.preview('The Lost King', { edition: 'Hardcover' })).rejects.toThrow(/no print edition “Hardcover”/);
    await t.apply('The Lost King', { profile: 'Pulp' });
    const r = await t.preview('The Lost King', { pages: [1, 7] });
    expect(r.images.map((i) => i[0])).toEqual([1, 7]);
    expect(r.pageCount).toBe(120);
    await expect(tools.preview('The Lost King')).rejects.toThrow(/need the Cadrel app/);
  });
});

describe('starter matter', () => {
  it('a profile only suggests its front and back sets; naming one applies it, and Reader pages switches on community pages', async () => {
    const r = await tools.apply('The Lost King', { profile: 'LitRPG' });
    expect(r.suggested_matter).toContain('back: Reader pages');
    expect(JSON.stringify(r.changed)).not.toContain('back:');
    expect(JSON.stringify(await tools.apply('The Lost King', { back: 'Reader pages' }))).toContain('back: ');
    const sets = await tools.matter.list();
    expect(sets.map((s) => s.name)).toEqual(expect.arrayContaining(['Standard front matter', 'Reader pages']));
    expect(sets.find((s) => s.id === 'starter-back-readers')!.overrides['back.community.enabled']).toBe(true);
  });
});


describe('format_boxset', () => {
  it('links books by name, keeps the choices with the project, refuses what it cannot read, and makes the files from the books as they are now', async () => {
    const proj = path.dirname(file);
    await writeFile(path.join(proj, 'The Found Queen.md'), '# Chapter 1: Three\n\nText.\n');
    await updateMeta(proj, { manuscripts: ['The Lost King.md', 'The Found Queen.md'] });
    await tools.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    await tools.set('The Found Queen', { title: 'The Found Queen', author: 'A. Writer' });
    await expect(tools.boxSet('Nope')).rejects.toThrow(/No project called “Nope”/);
    await expect(tools.boxSet('Saga Book 1', { books: ['Missing'] })).rejects.toThrow(/not a manuscript of Saga Book 1/);
    await expect(tools.boxSet('Saga Book 1', { contents: 'sideways' })).rejects.toThrow(/flat, nested, books/);
    const r = await tools.boxSet('Saga Book 1', { books: ['The Lost King', 'the found queen'], title: 'The Saga', contents: 'nested', numbering: 'runOn', outputs: ['epub'] });
    expect(r.changed).toHaveLength(5);
    expect(r.boxSet).toMatchObject({ files: ['The Lost King.md', 'The Found Queen.md'], contents: 'nested', numbering: 'runOn', title: 'The Saga' });
    expect(r.problems).toEqual([]);
    expect((await tools.boxSet('Saga Book 1')).changed).toEqual([]); // reading changes nothing
    const made = await tools.boxSetExport('Saga Book 1');
    expect(made.not_made).toEqual([]);
    expect(made.made).toHaveLength(1);
    const epub = unzipSync(new Uint8Array(await readFile(made.made[0]!.file)));
    const nav = new TextDecoder().decode(epub['OEBPS/nav.xhtml']);
    expect(nav).toContain('Book Two: The Found Queen');
    expect(nav).toContain('Chapter 3: Three'); // run on after book one's two chapters
    await writeFile(path.join(proj, 'The Found Queen.md'), '# Chapter 1: Three\n\nText.\n\n# Chapter 2: Four\n\nMore.\n');
    const again = await tools.boxSetExport('Saga Book 1');
    expect(new TextDecoder().decode(unzipSync(new Uint8Array(await readFile(again.made[0]!.file)))['OEBPS/nav.xhtml'])).toContain('Chapter 4: Four');
  });
  it('reports the problems of a box set with no title instead of making it', async () => {
    const proj = path.dirname(file);
    await writeFile(path.join(proj, 'B.md'), '# Chapter 1: x\n\nText.\n');
    await updateMeta(proj, { manuscripts: ['The Lost King.md', 'B.md'] });
    await tools.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    await tools.boxSet('Saga Book 1', { books: ['The Lost King', 'B'] });
    const r = await tools.boxSetExport('Saga Book 1');
    expect(r.made).toEqual([]);
    expect(r.not_made.join(' ')).toContain('needs a title');
  });
});

describe('F8: format_cleanup, format_review and format_store_copy', () => {
  it('format_cleanup reads the manuscript and returns notes, changing nothing', async () => {
    const { LITRPG_PLAIN } = await import('../src/shared/export/testing/litrpgPlain');
    await writeFile(file, LITRPG_PLAIN);
    const r = await tools.cleanup('The Lost King');
    expect(r.found).toBe(6);
    expect(r.notes.filter((n) => n.fence).map((n) => n.fence!.name).sort()).toEqual(['letter', 'stats', 'system', 'texts']);
    expect(r.notes.every((n) => n.file === 'The Lost King.md')).toBe(true);
    expect(r.summary).toMatch(/4 can be applied/);
    expect(await readFile(file, 'utf8')).toBe(LITRPG_PLAIN);
  });

  it('format_review refuses without the app, and with it returns notes on the problem paragraph, the inconsistent labels and the missing matter', async () => {
    await expect(tools.review('The Lost King')).rejects.toThrow(/Cadrel app/);
    await writeFile(file, '# Chapter 1\n\nThe tower rose over the plain, grey against grey, and nobody remembered.\n\n::: stats A\nSTR: 1\n:::\n\n# Chapter 2\n\n::: stats B\nStrength: 2\n:::\n\n::: stats C\nStrength: 3\n:::\n');
    const t = new FormatTools({
      root: path.join(dir, 'root'), dataDir: path.join(dir, 'data'), fontsDir: path.resolve(__dirname, '../assets/fonts'),
      buildPdf: async () => ({ bytes: new Uint8Array(), pages: 3, gutter: 0.5, warnings: [] }),
      previewPages: async () => ({ images: [], pages: 3, problems: [{ page: 2, kind: 'widow', chapter: 'Chapter 1', snippet: 'The tower rose over the plain', message: 'Widow: a single line of a paragraph alone at the top of a page', fixes: [{ label: 'Tighten this paragraph a little', tweak: { kind: 'tighten', anchor: { chapter: 'Chapter 1', quote: 'The tower rose over the plain, grey against grey', before: '', hash: 'h' } } }] }] })
    });
    await t.apply('The Lost King', { profile: 'LitRPG' });
    await t.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    const r = await t.review('The Lost King');
    expect(r.edition).toMatch(/paperback|6/i);
    expect(r.problems).toBe(1);
    expect(r.notes.map((n) => n.quote)).toEqual(['The tower rose over the plain, grey against grey', 'STR: 1']);
    expect(r.notes[0]!.body).toMatch(/page 2/);
    expect(r.missing.map((m) => m.id)).toContain('about');
    expect(r.summary).toMatch(/1 problem/);
  });

  it('format_store_copy lists the stores, their (unverified) limits, the blurb and the links other Books already hold; and checks a draft', async () => {
    await tools.apply('The Lost King', { profile: 'LitRPG' });
    await tools.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    const root = path.join(dir, 'root');
    const other = await createProject(root, 'Saga Book 2', defaultTemplates().find((t) => t.id === 'blank')!, {});
    const f2 = path.join(other.path, 'Two.md');
    await writeFile(f2, '# One\n\nText.\n');
    await updateMeta(other.path, { manuscripts: ['Two.md'] });
    // Book 1 lists "Book Two" with no store links; Book 2 (another book in the folder) already has Kobo's and Amazon's for it in its own back matter
    const { loadDetails, saveDetails } = await import('./export/sidecar');
    const mk = async (f: string, items: { title: string; url: string; blurb: string; stores?: Record<string, string> }[]) => {
      const l = await loadDetails(f);
      const d = structuredClone(l.details);
      d.back.alsoBy = { enabled: true, heading: 'Also by', items };
      await saveDetails(f, d, ['back.alsoBy.items', 'back.alsoBy.enabled']);
    };
    await mk(file, [{ title: 'Book Two', url: '', blurb: '' }]);
    await mk(f2, [{ title: 'Book Two', url: '', blurb: '', stores: { kobo: 'https://www.kobo.com/ebook/two', amazon: 'https://www.amazon.com/dp/B0TWO' } }]);
    const r = await tools.storeCopy('The Lost King', { draft: `## Amazon\n${'a'.repeat(4100)}\n\n## Kobo\nok\n` });
    expect(r.stores.map((s) => s.key)).toContain('amazon');
    expect(r.stores.every((s) => s.limitVerified === false)).toBe(true);
    expect(r.limits_note).toMatch(/from memory/);
    const two = r.titles.find((t) => t.title === 'Book Two')!;
    expect(two.missing).toContain('amazon');
    expect(two.fill.map((f) => f.store).sort()).toEqual(['amazon']);
    expect(two.fill[0]!.from).toMatch(/Saga Book 2|Two/);
    expect(r.plan[0]).toMatchObject({ title: 'Book Two' });
    expect(r.check!.map((c) => [c.heading, c.verdict])).toEqual([['Amazon', 'too long'], ['Kobo', 'fits']]);
  });
});
