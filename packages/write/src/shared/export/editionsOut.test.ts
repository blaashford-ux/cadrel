import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { assembleBook } from './assemble';
import { buildEpub, kindleCss, verifyEpub } from './epub';
import { detailsForEdition, editionFileNames, LARGE_PRINT, targetOf } from './editionDetails';
import { editionFromTemplate, EDITION_TEMPLATES, type Edition } from './editions';
import { buildBackMatter, buildFrontMatter } from './matter';
import { defaultBookDetails } from './model';
import { composeOmnibus, defaultOmnibusRecipe } from './omnibus';
import { fillStoreUrls, resolveStoreUrl, storeOfChannel, storeOfUrl } from './stores';
import { ELEMENTS_MD } from './testing/elementsFixture';
import { epubcheckAvailable, runEpubcheck } from './testing/epubcheck';
import { hardcoverTrims, HARDCOVER_TRIM_KEYS, gutterForPages, pageLimits, PAPERBACK_TRIMS, trimsFor } from './trim';

const tpl = (id: string): Edition => editionFromTemplate(EDITION_TEMPLATES.find((t) => t.id === id)!, []);
const base = () => {
  const d = defaultBookDetails({ title: 'The Lost King', author: 'A. Writer', year: 2031 });
  d.back.links = { enabled: true, heading: '', intro: '', items: [{ label: 'The Lost King', url: 'https://books2read.com/lost', stores: { amazon: 'https://www.amazon.com/dp/B000', apple: 'https://books.apple.com/us/book/x/id1', kobo: 'https://www.kobo.com/ebook/x' } }] };
  d.back.alsoBy = { enabled: true, heading: '', items: [{ title: 'Book Two', url: 'https://books2read.com/two', blurb: '', stores: { kobo: 'https://www.kobo.com/ebook/two' } }, { title: 'Book Three', url: 'https://www.amazon.com/dp/B333', blurb: '' }] };
  return d;
};
const SRC = `${ELEMENTS_MD}\n\nRead [the Apple edition](https://books.apple.com/us/book/x/id1) or [my site](https://example.com/me).\n`;
const build = (e: Edition | null) => {
  const d = e ? detailsForEdition(base(), e) : base();
  const r = assembleBook(SRC, d, { ...(e ? { target: targetOf(e), edition: e.id } : {}), now: new Date('2031-01-01T00:00:00Z'), uuid: () => '123e4567-e89b-42d3-a456-426614174000' });
  expect(r.errors).toEqual([]);
  return r.build!;
};
const texts = (bytes: Uint8Array) => Object.entries(unzipSync(bytes)).filter(([n]) => n.endsWith('.xhtml')).map(([n, b]) => [n, strFromU8(b)] as const);

describe('hardcover', () => {
  it('offers KDP’s hardcover trims, and 8.25 × 11 only there', () => {
    expect(hardcoverTrims().map((t) => t.key)).toEqual(expect.arrayContaining(HARDCOVER_TRIM_KEYS));
    expect(hardcoverTrims().length).toBe(HARDCOVER_TRIM_KEYS.length);
    expect(PAPERBACK_TRIMS.some((t) => t.key === '8.25x11')).toBe(false);
    expect(trimsFor('hardcover').some((t) => t.key === '8.25x11')).toBe(true);
  });
  it('has its own page limits and the paperback gutter table inside them', () => {
    expect(pageLimits('hardcover')).toEqual({ min: 75, max: 550 });
    expect(pageLimits('paperback')).toEqual({ min: 24, max: 828 });
    expect(gutterForPages(550, 'hardcover')).toBe(0.75);
    expect(gutterForPages(120, 'hardcover')).toBe(0.375);
  });
  it('is a print edition with its own trim and the hardcover flag', () => {
    const e = tpl('hc-6x9');
    const d = detailsForEdition(base(), e);
    expect(d.export.outputs).toEqual({ epub: false, pdf: true, docx: false });
    expect(d.export.pdf.trim).toBe('6x9');
    expect(targetOf(e)).toMatchObject({ hardcover: true, largePrint: false });
  });
});

describe('large print', () => {
  it('sets 16 pt type and looser lines unless the edition says otherwise, and labels the title and copyright pages', () => {
    const e = tpl('lp-6x9');
    const d = detailsForEdition(base(), e);
    expect(d.export.pdf.fontSize).toBe(LARGE_PRINT.fontSize);
    expect(d.export.pdf.lineHeight).toBe(1.5);
    expect(d.export.pdf.hyphenate).toBe(false);
    expect(base().export.pdf.fontSize).toBe(11);
    const own = detailsForEdition(base(), { ...e, overrides: { 'export.pdf.fontSize': 18, 'export.pdf.lineHeight': 1.6 } });
    expect(own.export.pdf.fontSize).toBe(18);
    expect(own.export.pdf.lineHeight).toBe(1.6);
    const front = buildFrontMatter(d, targetOf(e));
    expect(JSON.stringify(front.find((p) => p.id === 'title'))).toContain('Large Print Edition');
    expect(JSON.stringify(front.find((p) => p.id === 'copyright'))).toContain('Large Print Edition');
    expect(JSON.stringify(buildFrontMatter(d))).not.toContain('Large Print');
  });
  it('keeps a bigger size the author already chose', () => {
    const b = base();
    b.export.pdf.fontSize = 20;
    expect(detailsForEdition(b, tpl('lp-6x9')).export.pdf.fontSize).toBe(20);
  });
});

describe('edition file names', () => {
  it('keeps a lone kind’s plain name, and names several of one kind after their editions', () => {
    const plain = (k: string) => (k === 'epub' ? 'T - Ebook.epub' : k === 'pdf' ? 'T - Print Interior.pdf' : 'T - Ebook.docx');
    const one = editionFileNames([tpl('kindle'), tpl('pb-6x9')], 'T', plain as never);
    expect([...one.values()]).toEqual(['T - Ebook.epub', 'T - Print Interior.pdf']);
    const eds = [tpl('kindle'), tpl('wide'), tpl('pb-6x9'), tpl('hc-6x9'), tpl('lp-6x9')];
    const names = [...editionFileNames(eds, 'The Lost King', plain as never).values()];
    expect(names).toEqual(['The Lost King - Kindle eBook.epub', 'The Lost King - Wide eBook.epub', 'The Lost King - Paperback 6 × 9 (KDP).pdf', 'The Lost King - Hardcover 6 × 9 (KDP).pdf', 'The Lost King - Large print 6 × 9 (KDP).pdf']);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
  });
  it('numbers two editions with the same name', () => {
    const a = tpl('kindle');
    const b = { ...tpl('wide'), name: 'Kindle eBook', id: 'x2' };
    expect([...editionFileNames([a, b], 'T', (() => '') as never).values()]).toEqual(['T - Kindle eBook.epub', 'T - Kindle eBook 2.epub']);
  });
});

describe('per-store links', () => {
  it('knows which store an address belongs to', () => {
    expect(storeOfUrl('https://www.amazon.co.uk/dp/B0')).toBe('amazon');
    expect(storeOfUrl('https://a.co/d/xyz')).toBe('amazon');
    expect(storeOfUrl('https://books.apple.com/us/book/x/id1')).toBe('apple');
    expect(storeOfUrl('https://www.kobo.com/x')).toBe('kobo');
    expect(storeOfUrl('https://play.google.com/store/books/details?id=1')).toBe('google');
    expect(storeOfUrl('https://www.barnesandnoble.com/w/x')).toBe('bn');
    expect(storeOfUrl('https://books2read.com/x')).toBeNull();
    expect(storeOfUrl('not a url')).toBeNull();
    expect(storeOfChannel('kdp')).toBe('amazon');
    expect(storeOfChannel('universal')).toBeNull();
  });
  it('uses the store’s own link, else the universal one, and never another store’s', () => {
    const item = { url: 'https://books2read.com/x', stores: { amazon: 'https://www.amazon.com/dp/1' } };
    expect(resolveStoreUrl(item, 'kdp').url).toBe('https://www.amazon.com/dp/1');
    expect(resolveStoreUrl(item, 'kobo').url).toBe('https://books2read.com/x');
    expect(resolveStoreUrl(item, 'universal').url).toBe('https://books2read.com/x');
    const amazonOnly = { url: 'https://www.amazon.com/dp/9' };
    expect(resolveStoreUrl(amazonOnly, 'kobo')).toEqual({ url: '', rejected: { url: 'https://www.amazon.com/dp/9', store: 'amazon' } });
    expect(resolveStoreUrl(amazonOnly, 'kdp').url).toBe('https://www.amazon.com/dp/9');
    expect(resolveStoreUrl(amazonOnly, 'universal').url).toBe('https://www.amazon.com/dp/9');
  });
  it('fills only the stores with no link, from known records', () => {
    const r = fillStoreUrls({ title: 'T', stores: { amazon: 'https://mine' } }, { amazon: 'https://theirs', kobo: 'https://www.kobo.com/k' });
    expect(r.filled).toEqual(['kobo']);
    expect(r.item.stores).toEqual({ amazon: 'https://mine', kobo: 'https://www.kobo.com/k' });
    expect(fillStoreUrls({ title: 'T' }, {}).filled).toEqual([]);
  });
  it('puts each store’s link in its edition’s back matter', () => {
    const go = (channel: Parameters<typeof buildBackMatter>[3]) => {
      const warnings: string[] = [];
      return { json: JSON.stringify(buildBackMatter(base(), warnings, null, channel)), warnings };
    };
    const kdp = go('kdp');
    expect(kdp.json).toContain('amazon.com/dp/B000');
    expect(kdp.json).not.toMatch(/apple\.com|kobo\.com/);
    const kobo = go('kobo');
    expect(kobo.json).toContain('kobo.com/ebook/x');
    expect(kobo.json).toContain('kobo.com/ebook/two');
    expect(kobo.json).not.toMatch(/amazon\.com|apple\.com/);
    expect(kobo.warnings.join(' ')).toMatch(/“Book Three” goes to Amazon, so it was left out of the Kobo edition/);
    const wide = go('universal');
    expect(wide.json).toContain('books2read.com/lost');
  });
});

describe('the Kindle EPUB', () => {
  it('carries no other store’s links, in the matter or the text, and says what it took out', () => {
    const warns: string[] = [];
    const kindle = tpl('kindle');
    const zip = buildEpub(build(kindle), undefined, undefined, (m) => warns.push(m));
    const all = texts(zip).map(([, t]) => t).join('\n');
    const hrefs = [...all.matchAll(/href="(https?:[^"]+)"/g)].map((m) => m[1]!);
    expect(hrefs.length).toBeGreaterThan(0);
    for (const h of hrefs) expect(['amazon', null]).toContain(storeOfUrl(h));
    expect(all).not.toMatch(/apple\.com|kobo\.com|barnesandnoble|play\.google/);
    expect(all).toContain('amazon.com/dp/B000');
    expect(all).toContain('example.com/me');
    expect(all).toContain('the Apple edition');
    expect(warns.join(' ')).toMatch(/The text links to Apple Books/);
    expect(verifyEpub(zip)).toEqual([]);
  });
  it('is plain: no flex, grid, background pictures or viewport units, boxes as tables, bubbles as ruled paragraphs', () => {
    const css = kindleCss();
    expect(css).not.toMatch(/display:\s*(flex|grid)|background-image|url\(|vh\b|vw\b/);
    const zip = unzipSync(buildEpub(build(tpl('kindle'))));
    const sheet = strFromU8(zip['OEBPS/stylesheet.css']!);
    expect(sheet).not.toMatch(/display:\s*(flex|grid)|background-image|url\(/);
    expect(sheet).toContain('Kindle-safe overrides');
    const chapters = texts(buildEpub(build(tpl('kindle')))).filter(([n]) => n.includes('chapter')).map(([, t]) => t).join('\n');
    expect(chapters).toContain('<table class="box');
    expect(chapters).not.toContain('<aside class="box');
    expect(chapters).toContain('class="msg ');
  });
  it('keeps full styling in a wide edition', () => {
    const zip = buildEpub(build(tpl('wide')));
    const sheet = strFromU8(unzipSync(zip)['OEBPS/stylesheet.css']!);
    expect(sheet).not.toContain('Kindle-safe overrides');
    expect(sheet).toContain('border-radius: 0.9em');
    const chapters = texts(zip).filter(([n]) => n.includes('chapter')).map(([, t]) => t).join('\n');
    expect(chapters).toContain('<aside class="box');
    expect(chapters).toContain('apple.com');
  });
});

describe('EPUB accessibility', () => {
  const opf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['OEBPS/content.opf']!);
  it('says what is true: textual, navigable, no hazards; pictures only when there are some', () => {
    const o = opf(buildEpub(build(tpl('wide'))));
    for (const v of ['textual', 'displayTransformability', 'readingOrder', 'structuralNavigation', 'tableOfContents']) expect(o).toContain(`>${v}<`);
    expect(o).toContain('property="schema:accessibilityHazard">none<');
    expect(o).toContain('property="schema:accessModeSufficient">textual<');
    expect(o).toMatch(/schema:accessibilitySummary">[^<]*reflowable text/);
    expect(o).not.toContain('conformsTo');
  });
  it('declares alternative text only when every picture has some', () => {
    const plain = build(tpl('wide'));
    expect(opf(buildEpub(plain))).not.toContain('>alternativeText<');
    expect(opf(buildEpub(plain))).not.toContain('schema:accessMode">visual');
    const withPic = build(tpl('wide'));
    withPic.images = new Map([['a', { src: 'a', path: 'images/a.png', mime: 'image/png', bytes: new Uint8Array([1]), width: 1, height: 1, version: null, approved: true }]]);
    withPic.imageProblems = [];
    const described = opf(buildEpub(withPic));
    expect(described).toContain('>alternativeText<');
    expect(described).toContain('schema:accessMode">visual');
    withPic.imageProblems = [{ kind: 'noAlt', src: 'a', chapter: 'One', message: 'x' }];
    const missing = opf(buildEpub(withPic));
    expect(missing).not.toContain('>alternativeText<');
    expect(missing).toMatch(/1 of its 1 picture has no text description/);
  });
  it('the self-check catches a missing lang, missing metadata and a contents list out of reading order', () => {
    const files = unzipSync(buildEpub(build(tpl('wide'))));
    const redo = (edit: (f: Record<string, string>) => void) => {
      const text: Record<string, string> = Object.fromEntries(Object.entries(files).filter(([n]) => /\.(xhtml|opf)$/.test(n)).map(([n, b]) => [n, strFromU8(b)]));
      edit(text);
      return verifyEpub(buildEpubFrom(files, text));
    };
    expect(redo(() => undefined)).toEqual([]);
    expect(redo((t) => void (t['OEBPS/text/chapter1.xhtml'] = t['OEBPS/text/chapter1.xhtml']!.replace(/ lang="[^"]*"/, '')))).toContain('text/chapter1.xhtml has no lang attribute');
    expect(redo((t) => void (t['OEBPS/content.opf'] = t['OEBPS/content.opf']!.replace(/<meta property="schema:accessibilitySummary">[^<]*<\/meta>/, '')))).toContain('missing accessibility metadata (schema:accessibilitySummary)');
    expect(
      redo((t) => {
        const nav = t['OEBPS/nav.xhtml'] ?? '';
        void nav;
        t['OEBPS/content.opf'] = t['OEBPS/content.opf']!.replace('<itemref idref="chapter1"/>', '@@').replace('<itemref idref="chapter2"/>', '<itemref idref="chapter1"/>').replace('@@', '<itemref idref="chapter2"/>');
      }).some((p) => /out of reading order/.test(p))
    ).toBe(true);
  });
  it.runIf(epubcheckAvailable)('every edition’s EPUB passes EPUBCheck, accessibility metadata included', () => {
    for (const id of ['kindle', 'wide', 'kobo', 'apple']) {
      const r = runEpubcheck(buildEpub(build(tpl(id))));
      expect(r.output, id).toMatch(/No errors or warnings detected/);
      expect(r.ok, `${id}: ${r.output}`).toBe(true);
    }
  }, 120_000);
});

describe('a box set’s nested Contents', () => {
  const books = [1, 2, 3].map((n) => ({ path: `B${n}.md`, source: `# Chapter 1: A${n}\n\nText.\n\n# Chapter 2: B${n}\n\nText.\n`, details: defaultBookDetails({ title: `Saga ${n}`, author: 'A. Writer', year: 2031 }), chapterLevel: 1 }));
  const built = (contents: 'nested' | 'books') => {
    const c = composeOmnibus(defaultOmnibusRecipe({ title: 'The Saga', files: books.map((b) => b.path), contents, numbering: 'runOn' }), books);
    return assembleBook(c.source, c.details, { now: new Date('2031-01-01T00:00:00Z'), uuid: () => '123e4567-e89b-12d3-a456-426614174000' }).build!;
  };
  it.runIf(epubcheckAvailable)('passes EPUBCheck with no errors or warnings, nested and one line per book', () => {
    for (const mode of ['nested', 'books'] as const) {
      const r = runEpubcheck(buildEpub(built(mode)));
      expect(r.output, mode).toMatch(/No errors or warnings detected/);
      expect(r.ok, `${mode}: ${r.output}`).toBe(true);
    }
  }, 120_000);
  it('passes the built-in EPUB self-check, and the Word contents indents each book’s chapters', async () => {
    expect(verifyEpub(buildEpub(built('nested')))).toEqual([]);
    const { buildDocx } = await import('./docx');
    const docx = unzipSync(await buildDocx(built('nested')));
    const xml = strFromU8(docx['word/document.xml']!);
    expect(xml).toMatch(/w:ind w:left="480"[^>]*\/>[\s\S]*?Chapter 1: A1/);
  });
});

/** The package re-zipped with some documents replaced (stored mimetype first, as the check requires). */
import { strToU8, zipSync, type Zippable } from 'fflate';
function buildEpubFrom(files: Record<string, Uint8Array>, changed: Record<string, string>): Uint8Array {
  const mtime = new Date('1980-01-01T00:00:00');
  const zip: Zippable = { mimetype: [strToU8('application/epub+zip'), { level: 0, mtime }] };
  for (const [n, b] of Object.entries(files)) if (n !== 'mimetype') zip[n] = [changed[n] !== undefined ? strToU8(changed[n]!) : b, { level: 6, mtime }];
  return zipSync(zip);
}
