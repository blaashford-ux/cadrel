import { describe, expect, it } from 'vitest';
import { defaultBookDetails } from '../shared/export/model';
import { runEpubChecks, runPrintPreflight, APPLE_PACK, KDP_PACK, type EpubExtra, type PrintFacts } from '@cadrel/kernel';
import { validationMessage } from '../shared/export/validation';
import { fixFor } from './problemFixes';

describe('fixes for the problems Format shows', () => {
  it('points each known problem at the step that holds it', () => {
    expect(fixFor('“Chapter 1”: the image “art:x” has no alt text')).toMatchObject({ step: 'book' });
    expect(fixFor('“A”: the picture “art:y” is not approved in Art; version 2 (the latest) was used.')).toMatchObject({ step: 'book' });
    expect(fixFor('The book needs a title (Book Details → Title page).')).toMatchObject({ step: 'front' });
    expect(fixFor('Choose at least one output (Editions).')).toMatchObject({ step: 'editions' });
    expect(fixFor('There are no chapters to export. Every chapter needs a Heading 1 (a line starting with “# ”).')).toMatchObject({ step: 'book' });
    expect(fixFor('The cover image isn’t a JPEG or PNG, so it was left out.')).toMatchObject({ step: 'book' });
  });
  it('offers the change itself where one change resolves it', () => {
    const d = defaultBookDetails();
    d.back.patreon.enabled = true;
    const f = fixFor('The Patreon page is switched on, but your profile has no Patreon link, so it was left out. Add one in your Profile.');
    expect(f && 'edit' in f).toBe(true);
    if (f && 'edit' in f) f.edit(d);
    expect(d.back.patreon.enabled).toBe(false);
    d.export.pdf.font = 'Nonesuch';
    const g = fixFor('The font “Nonesuch” isn’t installed on this computer, so the print PDF used Crimson Pro instead.');
    if (g && 'edit' in g) g.edit(d);
    expect(d.export.pdf.font).not.toBe('Nonesuch');
  });
  it('has a fix for every F5 problem', () => {
    expect(fixFor('The link for “Book Two” goes to Amazon, so it was left out of the Kobo edition (a store\'s edition can\'t link to another store). Add a link for this store to the title.')).toMatchObject({ step: 'back' });
    expect(fixFor('The text links to Apple Books (https://books.apple.com/x), which a Amazon edition can\'t carry, so the link was taken out.')).toMatchObject({ step: 'book' });
    expect(fixFor('“Hardcover” and “Paperback” have the same ISBN. KDP needs a different ISBN for each format.')).toMatchObject({ step: 'editions' });
    expect(fixFor('The interior is 60 pages; KDP hardcovers need at least 75.')).toMatchObject({ step: 'editions' });
    expect(fixFor('The interior is 600 pages; KDP\'s maximum for hardcovers is 550.')).toMatchObject({ step: 'editions' });
    expect(fixFor('KDP doesn\'t offer a 5 × 8 in hardcover. Its hardcover sizes are 5.5 × 8.5 in.')).toMatchObject({ step: 'editions' });
    expect(fixFor('3 pictures have no alt text, so the EPUB can’t say its pictures are described (readers using a screen reader hear nothing for them).')).toMatchObject({ step: 'book' });
  });
  it('shows no button for a sentence it does not know', () => {
    expect(fixFor('Straight quotes were converted to typographic quotes.')).toBeNull();
  });
});

describe('fixes for the F7 validators', () => {
  it('EPUBCheck’s own findings open the chapter or the manuscript, whatever words they quote', () => {
    const p = (o: object) => ({ source: 'epubcheck' as const, ruleId: 'epubcheck.RSC-001', grade: 'error' as const, what: 'File "OEBPS/gone.xhtml" could not be found.', location: 'OEBPS/gone.xhtml', ...o });
    expect(fixFor(validationMessage(p({ chapter: 'Chapter 2: Two' })))).toMatchObject({ label: 'Go to the chapter', step: 'book' });
    expect(fixFor(validationMessage(p({})))).toMatchObject({ label: 'Review the manuscript', step: 'book' });
    expect(fixFor('EPUBCheck could not run: it did not finish in 120 seconds. The export is made, but it has not been checked.')).toMatchObject({ step: 'export' });
  });
  it('every problem the accessibility, store and print rules can raise has a fix', () => {
    const extra: EpubExtra = {
      metaProperties: {},
      documents: [{ path: 'OEBPS/ch1.xhtml', lang: null, imagesWithoutAlt: 2, imageCount: 2, externalLinks: ['https://www.amazon.com/dp/1'] }],
      images: [{ path: 'big.png', bytes: 20 * 1024 * 1024, width: 9000, height: 9000 }]
    };
    const epub = {
      opf: { path: 'OEBPS/content.opf', wellFormed: true, version: '3.0', title: null, creators: [], language: null, identifiers: [], publisher: null, modified: null, series: null, seriesIndex: null, manifest: [], spine: [], duplicateIds: [] },
      nav: { path: 'OEBPS/nav.xhtml', hasToc: true, entries: [], landmarks: [] },
      bytes: 3 * 1024 ** 3,
      extra
    };
    const book = { title: 'T', subtitle: '', author: '', series: null, seriesNumber: null, isbn: null, asin: null, language: null, price: null, publishedOn: null, blurb: null, keywords: null, largePrint: true };
    const found = [...runEpubChecks({ epub, book }, APPLE_PACK), ...runEpubChecks({ epub, book }, { ...KDP_PACK, store: { ...KDP_PACK.store!, requiresIsbn: true } })];
    const printed: PrintFacts = { edition: 'P', kind: 'paperback', pages: 300, pageLimits: { min: 24, max: 828 }, colour: 'bw', bleed: true, outerMargin: 0.1, gutter: 0.5, minGutter: 0.5, fonts: [{ name: 'Helvetica', embedded: false }], images: [{ where: 'c', pixelsW: 300, pixelsH: 300, printedW: 3, printedH: 3, colour: true, fullBleed: false }, { where: 'd', pixelsW: 500, pixelsH: 500, printedW: 3, printedH: 3, colour: false, fullBleed: true }] };
    const all = [...found, ...runPrintPreflight(printed), ...runPrintPreflight({ ...printed, fonts: null, bleed: false }), ...runPrintPreflight({ ...printed, bleed: true, images: [] })];
    const rules = new Set(all.map((f) => f.ruleId));
    for (const id of ['access.metadata', 'access.lang', 'access.alt', 'access.landmarks', 'store.links', 'store.imagebytes', 'store.imageside', 'store.filesize', 'store.required', 'store.isbn', 'store.largeprint', 'print.fonts', 'print.dpi', 'print.grey', 'print.bleed', 'print.margin']) expect(rules.has(id), `the test raises ${id}`).toBe(true);
    const bare = all.filter((f) => f.ruleId !== 'print.bleed' || /Bleed is on|run to the edge/.test(f.what)).map((f) => ({ id: f.ruleId, msg: validationMessage({ source: f.ruleId.startsWith('print') ? 'print' : f.ruleId.startsWith('access') ? 'accessibility' : 'store', ruleId: f.ruleId, grade: f.grade, what: f.what, location: f.location ?? '' }) }));
    const without = bare.filter((b) => !fixFor(b.msg));
    expect(without, `problems with no fix: ${without.map((w) => w.msg).join(' | ')}`).toEqual([]);
  });
});
