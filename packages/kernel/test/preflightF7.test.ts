import { describe, expect, it } from 'vitest';
import { APPLE_PACK, KDP_PACK, KOBO_PACK, PACKS, PACK_FOR_CHANNEL, coverStaleFinding, runPreflight, runPrintPreflight, type EpubExtra, type PreflightFacts, type PrintFacts } from '../src';

const HASH = 'b'.repeat(64);
function facts(extra?: EpubExtra): PreflightFacts {
  const docs = [{ path: 'OEBPS/ch1.xhtml', wellFormed: true, brokenLinks: [], missingImages: [], duplicateIds: [], heading: 'One', types: ['chapter'] }];
  return {
    epub: {
      zip: { readable: true, entries: ['mimetype'], mimetypeFirst: true, mimetypeStored: true, mimetypeText: 'application/epub+zip' },
      rootfile: 'OEBPS/content.opf',
      opf: { path: 'OEBPS/content.opf', wellFormed: true, version: '3.0', title: 'T', creators: ['A'], language: 'en', identifiers: ['urn:isbn:9781234567897'], publisher: null, modified: 'x', series: null, seriesIndex: null, manifest: [{ id: 'a', href: 'ch1.xhtml', mediaType: 'application/xhtml+xml', properties: [], present: true }], spine: [{ idref: 'a', known: true }], duplicateIds: [] },
      nav: { path: 'OEBPS/nav.xhtml', hasToc: true, entries: [], landmarks: ['cover'] },
      ncx: true,
      documents: docs,
      cover: { path: 'c.jpg', format: 'jpeg', width: 1600, height: 2560, bytes: 1, hash: HASH, colour: 'rgb', dpi: 300 },
      titlePage: null,
      bytes: 1000,
      ...(extra ? { extra } : {})
    },
    book: { title: 'T', subtitle: '', author: 'A', series: null, seriesNumber: null, isbn: '9781234567897', asin: null, language: 'en', price: 1, publishedOn: null, blurb: 'b', keywords: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
    approvedCover: { assetId: 'x', version: 1, hash: HASH, format: 'jpeg', width: 1600, height: 2560, colour: 'rgb', dpi: 300, bytes: 1 }
  };
}
const A11Y = { 'schema:accessMode': ['textual'], 'schema:accessModeSufficient': ['textual'], 'schema:accessibilityFeature': ['tableOfContents'], 'schema:accessibilityHazard': ['none'], 'schema:accessibilitySummary': ['ok'] };
const extra = (o: Partial<EpubExtra> = {}): EpubExtra => ({ metaProperties: A11Y, documents: [{ path: 'OEBPS/ch1.xhtml', lang: 'en', imagesWithoutAlt: 0, imageCount: 0, externalLinks: [] }], images: [], ...o });
const rules = (f: PreflightFacts, pack = KDP_PACK) => runPreflight(f, pack).map((x) => x.ruleId);

describe('accessibility rules', () => {
  it('say nothing when the extractor did not read the extras, and nothing for a sound EPUB', () => {
    expect(rules(facts())).not.toContain('access.metadata');
    expect(runPreflight(facts(extra())).filter((x) => /^(access|store)\./.test(x.ruleId))).toEqual([]);
  });
  it('find missing metadata, a missing language and pictures without alt text', () => {
    const f = facts(extra({ metaProperties: { 'schema:accessMode': ['textual'] }, documents: [{ path: 'OEBPS/ch1.xhtml', lang: null, imagesWithoutAlt: 2, imageCount: 3, externalLinks: [] }] }));
    const found = runPreflight(f);
    expect(found.find((x) => x.ruleId === 'access.metadata')?.measured).toContain('schema:accessibilitySummary');
    expect(found.map((x) => x.ruleId)).toEqual(expect.arrayContaining(['access.lang', 'access.alt']));
    expect(found.find((x) => x.ruleId === 'access.alt')?.measured).toBe('2 pictures');
  });
  it('suggest landmarks when the navigation has none', () => {
    const f = facts(extra());
    f.epub.nav!.landmarks = [];
    expect(rules(f)).toContain('access.landmarks');
  });
});

describe('store packs', () => {
  it('has a pack for each store and maps channels to them', () => {
    expect(Object.keys(PACKS)).toEqual(expect.arrayContaining(['kdp-ebook', 'apple-ebook', 'kobo-ebook', 'google-ebook', 'bn-ebook']));
    expect(PACK_FOR_CHANNEL.apple).toBe(APPLE_PACK.id);
    expect(APPLE_PACK.verified).toBe('');
  });
  it('flag a rival store’s link, but not the store’s own', () => {
    const f = facts(extra({ documents: [{ path: 'OEBPS/ch1.xhtml', lang: 'en', imagesWithoutAlt: 0, imageCount: 0, externalLinks: ['https://www.amazon.com/dp/1', 'https://books.apple.com/x'] }] }));
    const found = runPreflight(f, APPLE_PACK).filter((x) => x.ruleId === 'store.links');
    expect(found).toHaveLength(1);
    expect(found[0]!.location).toContain('amazon.com');
    expect(found[0]!.location).not.toContain('apple.com');
    expect(rules(f, KDP_PACK)).toContain('store.links');
  });
  it('check image limits and Large Print labelling', () => {
    const f = facts(extra({ images: [{ path: 'big.png', bytes: 9 * 1024 * 1024, width: 5000, height: 3000 }] }));
    f.book.largePrint = true;
    const r = rules(f, APPLE_PACK);
    expect(r).toEqual(expect.arrayContaining(['store.imagebytes', 'store.imageside', 'store.largeprint']));
    f.book.title = 'T Large Print';
    expect(rules(f, APPLE_PACK)).not.toContain('store.largeprint');
  });
  it('an unverified pack never makes a limit an error, and a store has no keyword rule', () => {
    const f = facts();
    f.epub.cover!.width = 100;
    f.epub.cover!.height = 100;
    const found = runPreflight(f, KOBO_PACK);
    expect(found.find((x) => x.ruleId === 'cover.size')).toMatchObject({ grade: 'warning' });
    expect(found.find((x) => x.ruleId === 'cover.size')!.what).toContain('not verified');
    expect(found.map((x) => x.ruleId)).not.toContain('meta.keywords');
    expect(runPreflight(f, KDP_PACK).find((x) => x.ruleId === 'cover.size')).toMatchObject({ grade: 'error' });
    expect(runPreflight(f, KOBO_PACK).map((x) => x.what).join(' ')).not.toContain('KDP');
  });
  it('a missing title or author is an error in any store', () => {
    const f = facts();
    f.epub.opf!.creators = [];
    expect(runPreflight(f, KOBO_PACK).find((x) => x.ruleId === 'store.required')).toMatchObject({ grade: 'error' });
  });
});

const print = (o: Partial<PrintFacts> = {}): PrintFacts => ({ edition: 'Paperback', kind: 'paperback', pages: 300, pageLimits: { min: 24, max: 828 }, colour: 'bw', bleed: false, outerMargin: 0.5, gutter: 0.625, minGutter: 0.5, fonts: [{ name: 'Libre Baskerville', embedded: true }], images: [], ...o });
describe('print preflight', () => {
  it('has nothing to say about a sound interior', () => expect(runPrintPreflight(print())).toEqual([]));
  it('finds fonts not embedded, and says when it could not tell (never passes)', () => {
    expect(runPrintPreflight(print({ fonts: [{ name: 'Helvetica', embedded: false }] }))[0]).toMatchObject({ ruleId: 'print.fonts', grade: 'error', measured: 'Helvetica' });
    expect(runPrintPreflight(print({ fonts: null }))[0]).toMatchObject({ ruleId: 'print.fonts', grade: 'warning', measured: 'not checked' });
  });
  it('measures pictures at their printed size, grey editions, bleed and the margins', () => {
    const img = (o = {}) => ({ where: 'ch1', pixelsW: 600, pixelsH: 600, printedW: 3, printedH: 3, colour: false, fullBleed: false, ...o });
    expect(runPrintPreflight(print({ images: [img()] })).find((x) => x.ruleId === 'print.dpi')).toMatchObject({ grade: 'warning', measured: 'ch1 (200 dpi)' });
    expect(runPrintPreflight(print({ images: [img({ pixelsW: 300, pixelsH: 300 })] })).find((x) => x.ruleId === 'print.dpi')).toMatchObject({ grade: 'error' });
    expect(runPrintPreflight(print({ images: [img({ pixelsW: 900, pixelsH: 900 })] }))).toEqual([]);
    expect(runPrintPreflight(print({ images: [img({ pixelsW: 900, pixelsH: 900, colour: true })] })).map((x) => x.ruleId)).toEqual(['print.grey']);
    expect(runPrintPreflight(print({ colour: 'colour', images: [img({ pixelsW: 900, pixelsH: 900, colour: true })] }))).toEqual([]);
    expect(runPrintPreflight(print({ images: [img({ pixelsW: 900, pixelsH: 900, fullBleed: true })] })).map((x) => x.ruleId)).toEqual(['print.bleed']);
    expect(runPrintPreflight(print({ bleed: true })).map((x) => `${x.grade}:${x.ruleId}`)).toEqual(['suggestion:print.bleed']);
    expect(runPrintPreflight(print({ outerMargin: 0.1, gutter: 0.3 })).map((x) => x.ruleId)).toEqual(['print.margin', 'print.gutter']);
    expect(runPrintPreflight(print({ pages: 10 })).map((x) => x.ruleId)).toEqual(['print.pages']);
    expect(runPrintPreflight(print({ pages: 900 }))[0]!.measured).toBe('900 pages');
  });
});

describe('the stale-cover finding', () => {
  const spec = { name: 'Paperback', pages: 300, trim: '5.5x8.5', paper: 'cream' };
  it('is nothing when the cover was made for this book', () => expect(coverStaleFinding({ pages: 300, trim: '5.5x8.5', paper: 'cream' }, spec)).toBeNull());
  it('is an error once the trim or the spine changes beyond the tolerance', () => {
    expect(coverStaleFinding({ pages: 300, trim: '6x9', paper: 'cream' }, spec)).toMatchObject({ ruleId: 'cover.stale', grade: 'error' });
    expect(coverStaleFinding({ pages: 200, trim: '5.5x8.5', paper: 'cream' }, spec)!.measured).toContain('spine');
    expect(coverStaleFinding({ pages: 302, trim: '5.5x8.5', paper: 'cream' }, spec)).toBeNull();
  });
  it('is said plainly when there is no record or the cover was hand-sized, never silently passed', () => {
    expect(coverStaleFinding({ pages: 300, trim: '6x9', paper: 'cream' }, null)).toMatchObject({ grade: 'suggestion' });
    expect(coverStaleFinding(null, spec)).toMatchObject({ grade: 'warning' });
  });
});
