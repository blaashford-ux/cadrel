import { EventEmitter } from 'node:events';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { defaultBookDetails, type BookDetails } from '../../src/shared/export/model';
import { EDITION_TEMPLATES, editionFromTemplate, type Edition } from '../../src/shared/export/editions';
import { extractChecksInput } from '../../src/shared/export/epubFacts';
import { printImageFacts, scanPdfFonts } from '../../src/shared/export/printChecks';
import type { BookBuild } from '../../src/shared/export/assemble';
import { locateEpubCheck, runEpubCheck, type EpubCheckOutcome } from './epubcheck';
import { runExport, validationMessage, type ExportDeps } from './run';

const MD = '/proj/Novels/book.md';
const SRC = '# Chapter 1: One\n\n"Hi," she said.\n\n# Chapter 2: Two\n\nBye.\n';
const ASSETS = path.resolve(__dirname, '../../assets');
const bundled = locateEpubCheck([ASSETS], {});
const haveBundled = 'found' in bundled;
// CI builds EPUBCheck before the tests (npm run build:epubcheck); a missing one there is a failure, not a skip
const real = (haveBundled || process.env.CI ? it : it.skip) as typeof it;

function setup(edit: (d: BookDetails) => void = () => undefined, editions?: Edition[]) {
  const details = defaultBookDetails({ title: 'The Lost King', author: 'A. Writer', year: 2031 });
  details.export.outputs = { epub: true, pdf: false, docx: false };
  edit(details);
  const files = new Map<string, Uint8Array | string>([[MD, SRC]]);
  const deps: ExportDeps = {
    readText: async (p) => {
      const v = files.get(p);
      if (typeof v !== 'string') throw new Error('ENOENT ' + p);
      return v;
    },
    readBytes: async () => {
      throw new Error('ENOENT');
    },
    writeBytes: async (p, b) => void files.set(p, b),
    mkdirp: async () => undefined,
    exists: async (p) => files.has(p),
    loadDetails: async () => details,
    ...(editions ? { loadEditions: async () => editions } : {}),
    buildPdf: async () => ({ bytes: new Uint8Array([37, 80, 68, 70]), pages: 120, gutter: 0.5, warnings: [] }),
    now: () => new Date('2031-05-06T07:08:09Z'),
    uuid: () => 'abc'
  };
  return { deps, files };
}

/** A zip that is an EPUB in shape and wrong inside: a manifest file that is not there, a picture that is not there, an unclosed tag. */
function brokenEpub(): Uint8Array {
  return zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8('<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'OEBPS/content.opf': strToU8('<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>T</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="gone" href="gone.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>'),
    'OEBPS/ch1.xhtml': strToU8('<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p>hi<img src="nope.png"/></body></html>')
  });
}

describe('locating EPUBCheck', () => {
  const yes = (...ok: string[]) => (p: string) => ok.includes(p);
  it('prefers the bundled copy, then a jar named by EPUBCHECK_JAR, and says why when there is neither', () => {
    const root = '/app/resources';
    const exe = process.platform === 'win32' ? 'java.exe' : 'java';
    const jar = path.join(root, 'epubcheck', 'epubcheck.jar');
    const java = path.join(root, 'jre', 'bin', exe);
    expect(locateEpubCheck([root], {}, yes(jar, java))).toEqual({ found: { java, jar, source: 'bundled' } });
    expect(locateEpubCheck([root], { EPUBCHECK_JAR: '/x/e.jar' }, yes('/x/e.jar'))).toEqual({ found: { java: 'java', jar: '/x/e.jar', source: 'installed' } });
    expect(locateEpubCheck([root], {}, yes())).toMatchObject({ reason: expect.stringContaining('not bundled') });
    expect(locateEpubCheck([root], {}, yes(jar))).toMatchObject({ reason: expect.stringContaining('Java runtime is missing') });
  });
});

describe('running EPUBCheck', () => {
  real('lists the errors in a broken EPUB, with the rule and the file for each', async () => {
    const r = await runEpubCheck(brokenEpub(), (bundled as { found: Parameters<typeof runEpubCheck>[1] }).found);
    expect(r.status).toBe('ran');
    if (r.status !== 'ran') return;
    expect(r.version).toMatch(/^\d+\.\d+/);
    const errors = r.findings.filter((f) => f.grade === 'error');
    expect(errors.length).toBeGreaterThanOrEqual(3);
    expect(r.findings.map((f) => f.ruleId)).toEqual(expect.arrayContaining(['epubcheck.RSC-001', 'epubcheck.RSC-007', 'epubcheck.RSC-016']));
    expect(r.findings.find((f) => f.ruleId === 'epubcheck.RSC-007')).toMatchObject({ location: expect.stringContaining('ch1.xhtml') });
  }, 60_000);

  it('says why it did not run, and never throws: a program that will not start, one that does not finish, one that makes no report', async () => {
    const install = { java: '/no/such/java', jar: '/no/such.jar', source: 'bundled' as const };
    const r = await runEpubCheck(new Uint8Array([1]), install);
    expect(r).toMatchObject({ status: 'not run', reason: expect.stringContaining('could not be started') });
    const hang = (() => Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill: () => true })) as unknown as typeof import('node:child_process').spawn;
    expect(await runEpubCheck(new Uint8Array([1]), install, { timeoutMs: 20, spawnFn: hang })).toMatchObject({ status: 'not run', reason: expect.stringContaining('did not finish') });
    const quits = (() => {
      const p = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill: () => true });
      setTimeout(() => p.emit('exit', 1), 5);
      return p;
    }) as unknown as typeof import('node:child_process').spawn;
    expect(await runEpubCheck(new Uint8Array([1]), install, { spawnFn: quits })).toMatchObject({ status: 'not run', reason: expect.stringContaining('no report') });
  });
});

describe('an export validates its EPUB', () => {
  real('a real export passes the bundled EPUBCheck with no errors', async () => {
    const { deps } = setup();
    const found = (bundled as { found: Parameters<typeof runEpubCheck>[1] }).found;
    const r = await runExport(MD, { ...deps, epubcheck: (b) => runEpubCheck(b, found) });
    expect(r.ok).toBe(true);
    const v = r.outputs[0]!.validation!;
    expect(v.epubcheck).toMatchObject({ status: 'ran', errors: 0 });
    expect(v.problems.filter((p) => p.source === 'epubcheck' && p.grade === 'error')).toEqual([]);
  }, 90_000);

  it('turns EPUBCheck’s findings into problems that name the chapter, and counts them', async () => {
    const { deps } = setup();
    const fake: EpubCheckOutcome = { status: 'ran', version: '5.4.0', findings: [{ ruleId: 'epubcheck.RSC-005', grade: 'error', what: 'Element "p" not allowed here.', location: 'OEBPS/text/chapter2.xhtml:12', measured: 'RSC-005', expected: '' }, { ruleId: 'epubcheck.OPF-014', grade: 'warning', what: 'Scripted content.', location: 'OEBPS/content.opf', measured: 'OPF-014', expected: '' }] };
    const r = await runExport(MD, { ...deps, epubcheck: async () => fake });
    expect(r.ok).toBe(true);
    const v = r.outputs[0]!.validation!;
    expect(v.epubcheck).toEqual({ status: 'ran', version: '5.4.0', errors: 1, warnings: 1 });
    const p = v.problems.find((x) => x.ruleId === 'epubcheck.RSC-005')!;
    expect(p.chapter).toBe('Chapter 2: Two');
    expect(validationMessage(p)).toBe('EPUBCheck found a problem in “Chapter 2: Two”: Element "p" not allowed here.');
    expect(validationMessage(v.problems.find((x) => x.ruleId === 'epubcheck.OPF-014')!)).toContain('content.opf');
  });

  it('EPUBCheck missing, failing or throwing leaves the export a success and says "not run", never passed', async () => {
    for (const epubcheck of [undefined, async (): Promise<EpubCheckOutcome> => ({ status: 'not run', reason: 'it did not finish in 120 seconds' }), async (): Promise<EpubCheckOutcome> => { throw new Error('boom'); }]) {
      const { deps } = setup();
      const r = await runExport(MD, { ...deps, ...(epubcheck ? { epubcheck } : {}) });
      expect(r.ok).toBe(true);
      expect(r.outputs).toHaveLength(1);
      const v = r.outputs[0]!.validation!;
      expect(v.epubcheck.status).toBe('not run');
      expect(v.epubcheck).toHaveProperty('reason');
    }
  });

  it('the store’s edition is checked against that store’s pack, whose limits are not yet verified', async () => {
    const apple = editionFromTemplate(EDITION_TEMPLATES.find((t) => t.id === 'apple')!, []);
    const { deps } = setup(() => undefined, [apple]);
    const r = await runExport(MD, deps);
    expect(r.outputs[0]!.validation!.pack).toEqual({ id: 'apple-ebook', title: 'Apple Books', verified: '' });
    const kindle = editionFromTemplate(EDITION_TEMPLATES.find((t) => t.id === 'kindle')!, []);
    const k = await runExport(MD, setup(() => undefined, [kindle]).deps);
    expect(k.outputs[0]!.validation!.pack).toMatchObject({ id: 'kdp-ebook' });
    const wide = editionFromTemplate(EDITION_TEMPLATES.find((t) => t.id === 'wide')!, []);
    expect((await runExport(MD, setup(() => undefined, [wide]).deps)).outputs[0]!.validation!.pack).toBeUndefined();
  });

  it('the print PDF is run through the print preflight, and a PDF whose fonts cannot be read says so', async () => {
    const { deps } = setup((d) => (d.export.outputs = { epub: false, pdf: true, docx: false }));
    const r = await runExport(MD, deps);
    const v = r.outputs[0]!.validation!;
    expect(v.epubcheck.status).toBe('not applicable');
    expect(v.problems.find((p) => p.ruleId === 'print.fonts')).toMatchObject({ source: 'print', grade: 'warning', measured: 'not checked' });
    expect(v.problems.map((p) => p.ruleId)).not.toContain('print.pages');
  });
});

describe('a print export says what it laid out as', () => {
  it('carries the final page count, trim, paper, bleed and ISBN of each print edition, for the Studio to keep', async () => {
    const pb = { ...editionFromTemplate(EDITION_TEMPLATES.find((t) => t.id === 'pb-6x9')!, [], '978-1-23456-789-7'), paper: 'white' as const };
    const hc = editionFromTemplate(EDITION_TEMPLATES.find((t) => t.id === 'hc-6x9')!, [pb]);
    const { deps } = setup(() => undefined, [pb, hc]);
    const r = await runExport(MD, deps);
    const by = Object.fromEntries(r.outputs.map((o) => [o.editionId, o]));
    expect(by[pb.id]!.pages).toBe(120);
    expect(by[pb.id]!.spec).toMatchObject({ kind: 'paperback', channel: 'kdp', trim: '6x9', paper: 'white', isbn: '978-1-23456-789-7', title: 'The Lost King' });
    expect(by[hc.id]!.spec).toMatchObject({ kind: 'hardcover', trim: '6x9' });
  });
  it('a book with no editions still says it, as a paperback', async () => {
    const { deps } = setup((d) => (d.export.outputs = { epub: false, pdf: true, docx: false }));
    const r = await runExport(MD, deps);
    expect(r.outputs[0]!.spec).toMatchObject({ kind: 'paperback', channel: 'kdp', paper: 'white', title: 'The Lost King' });
  });
  it('an EPUB or Word file has no spec (only print is published)', async () => {
    const r = await runExport(MD, setup((d) => (d.export.outputs = { epub: true, pdf: false, docx: true })).deps);
    expect(r.outputs.every((o) => o.spec === undefined)).toBe(true);
  });
});

describe('the EPUB reader for the rules', () => {
  it('reads the accessibility metadata, languages, pictures and links from Write’s own EPUB', async () => {
    const { deps, files } = setup();
    await runExport(MD, deps);
    const epub = [...files.entries()].find(([k]) => k.endsWith('.epub'))![1] as Uint8Array;
    const f = extractChecksInput(epub)!;
    expect(Object.keys(f.epub.extra!.metaProperties)).toEqual(expect.arrayContaining(['schema:accessMode', 'schema:accessibilitySummary']));
    expect(f.epub.extra!.documents.length).toBeGreaterThanOrEqual(2);
    expect(f.epub.extra!.documents.every((d) => d.lang === 'en')).toBe(true);
    expect(f.epub.nav!.landmarks.length).toBeGreaterThan(0);
    expect(f.epub.opf).toMatchObject({ title: 'The Lost King', creators: ['A. Writer'], language: 'en' });
    expect(extractChecksInput(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('print facts', () => {
  it('estimates how big each picture prints, by the layout rules for its mode', () => {
    const img = (w: number, h: number) => ({ src: 'a.png', path: 'images/a.png', mime: 'image/png' as const, bytes: new Uint8Array(0), width: w, height: h, version: null, approved: true });
    const book = (mode: string, w: number, h: number) =>
      ({ chapters: [{ title: 'One', blocks: [{ t: 'image', src: 'a.png', alt: 'x', mode }] }], images: new Map([['a.png', img(w, h)]]) }) as unknown as BookBuild;
    const text = { width: 4.5, height: 7 };
    const trim = { width: 6, height: 9 };
    // 1200 px is 12.5 in at 96 px/in, so it is shrunk to the 4.5 in text width: 267 dpi
    const a = printImageFacts(book('inline', 1200, 800), text, trim)[0]!;
    expect(a.printedW).toBeCloseTo(4.5);
    expect(Math.round(a.pixelsW / a.printedW!)).toBe(267);
    expect(printImageFacts(book('small', 1200, 800), text, trim)[0]!.printedW).toBeCloseTo(1.8);
    const bleed = printImageFacts(book('full-bleed', 1800, 2700), text, trim)[0]!;
    expect(bleed.fullBleed).toBe(true);
    expect(bleed.printedW).toBeCloseTo(6);
    expect(printImageFacts(book('chapter-head', 1200, 400), text, trim)[0]!.printedH).toBeLessThanOrEqual(2.2);
  });
  it('scanPdfFonts says it cannot tell for anything that is not a readable PDF', () => {
    expect(scanPdfFonts(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(scanPdfFonts(strToU8('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n'))).toBeNull();
    const loose = strToU8('%PDF-1.4\n1 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n2 0 obj\n<< /Type /FontDescriptor /FontName /ABCDEF+Gentium /FontFile2 9 0 R >>\nendobj\n');
    expect(scanPdfFonts(loose)).toEqual([{ name: 'Gentium', embedded: true }, { name: 'Helvetica', embedded: false }]);
  });
});
