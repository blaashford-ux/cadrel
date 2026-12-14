import { build } from 'esbuild';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PDFDocument, PDFName } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analyzePdf, pdfFonts, type PdfPage } from './pdfAnalyze';
import { specFixtureDetails, specFixtureMd } from '../../src/shared/export/testing/specFixture';
import type { BookDetails } from '../../src/shared/export/model';

/**
 * T0 of the typesetting plan: the PDF cells of the spec audit, read from a real laid-out PDF of the section 13 fixture.
 * Each `expect` records what is true today. When a later step builds the feature the matching line fails, and the step
 * updates it (and the table in FORMAT-EXIT-TEST.md) in the same commit.
 */
const root = path.resolve(__dirname, '../..');
const electronBin = (() => {
  try {
    return createRequire(path.join(root, 'package.json'))('electron') as string;
  } catch {
    return '';
  }
})();
const haveEnv = electronBin !== '' && existsSync(electronBin) && spawnSync('xvfb-run', ['--help']).error === undefined;

let work: string;
let harness: string;

beforeAll(async () => {
  if (!haveEnv && process.env.CI) throw new Error('CI needs Electron and xvfb-run for the spec audit');
  if (!haveEnv) return;
  work = mkdtempSync(path.join(tmpdir(), 'cadrel-audit-'));
  harness = path.join(work, 'pdfSmoke.js');
  await build({ entryPoints: [path.join(root, 'electron/export/pdfSmoke.ts')], bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: harness, logLevel: 'error' });
}, 60_000);
afterAll(() => work && rmSync(work, { recursive: true, force: true }));

function layout(name: string, edit: (d: BookDetails) => void = () => undefined): { pdf: Uint8Array; out: string } {
  const dir = mkdtempSync(path.join(work, `${name}-`));
  const details = specFixtureDetails();
  edit(details);
  writeFileSync(path.join(dir, 'book.md'), specFixtureMd({ longWords: 1500 }));
  writeFileSync(path.join(dir, 'details.json'), JSON.stringify(details));
  const out = path.join(dir, 'out.pdf');
  execFileSync('xvfb-run', ['-a', electronBin, '--no-sandbox', harness, path.join(dir, 'book.md'), path.join(dir, 'details.json'), out, root], { stdio: 'pipe', timeout: 240_000 });
  return { pdf: new Uint8Array(readFileSync(out)), out };
}

describe.skipIf(!haveEnv)('T0 spec audit: the print PDF (typesetting spec 4.8, 7.6, 10.1)', () => {
  let a: { pdf: Uint8Array; out: string };
  let b: { pdf: Uint8Array; out: string };
  let doc: PDFDocument;
  let pages: PdfPage[];

  beforeAll(async () => {
    a = layout('a', (d) => void (d.export.pdf.runningHead = 'authorTitle'));
    b = layout('b', (d) => void (d.export.pdf.runningHead = 'authorTitle'));
    doc = await PDFDocument.load(a.pdf);
    pages = await analyzePdf(a.pdf);
  }, 480_000);

  it('7.6 page size is the trim size: 5.5 x 8.5 in', () => {
    const p = doc.getPage(5);
    expect(Math.round(p.getWidth())).toBe(396);
    expect(Math.round(p.getHeight())).toBe(612);
  });

  it('7.6 NOT BUILT: no TrimBox or BleedBox is written (only the MediaBox)', () => {
    const node = doc.getPage(5).node;
    expect(node.has(PDFName.of('MediaBox'))).toBe(true);
    expect(node.has(PDFName.of('TrimBox'))).toBe(false);
    expect(node.has(PDFName.of('BleedBox'))).toBe(false);
  });

  it('7.6 NOT BUILT: the PDF carries no title or author', () => {
    expect(doc.getTitle()).toBeUndefined();
    expect(doc.getAuthor()).toBeUndefined();
  });

  it('10.1 NOT BUILT: two exports of the same book are not byte-identical', () => {
    // dates and document ids differ run to run; same page count and text though
    expect(Buffer.compare(Buffer.from(a.pdf), Buffer.from(b.pdf))).not.toBe(0);
  });

  it('10.1 the same book lays out to the same pages and text each time', async () => {
    const pb = await analyzePdf(b.pdf);
    expect(pb.length).toBe(pages.length);
    expect(pb.map((p) => p.lines.map((l) => l.text))).toEqual(pages.map((p) => p.lines.map((l) => l.text)));
  });

  it('7.6 fonts are embedded', () => {
    const fonts = pdfFonts(a.pdf);
    if (fonts) expect(fonts.every((f) => f.embedded)).toBe(true);
  });

  it('4.8 folios: front matter is numbered in Arabic like the body (NOT BUILT: no Roman numerals)', () => {
    const folios = pages.map((p) => p.lines.map((l) => l.text).filter((t) => /^(\d+|[ivxlc]+)$/i.test(t)));
    expect(folios.flat().some((t) => /^[ivxlc]+$/i.test(t))).toBe(false);
    expect(folios.flat().some((t) => /^\d+$/.test(t))).toBe(true);
  });

  it('4.8 running heads: author on one side and title on the other, never the chapter or section title (NOT BUILT: chapter-title heads)', () => {
    // a running head is the first line of many pages; a chapter heading is the first line of one
    const count = new Map<string, number>();
    for (const p of pages.slice(6)) if (p.lines[0]) count.set(p.lines[0].text.toLowerCase(), (count.get(p.lines[0].text.toLowerCase()) ?? 0) + 1);
    const repeated = [...count].filter(([, n]) => n >= 3).map(([t]) => t).sort();
    expect(repeated).toEqual(['a. author', 'the spec fixture']);
  });

  it('7.5 NOT BUILT: a character the fonts lack (猫) is not reported by any check', () => {
    // the glyph is drawn from a fallback font; the layout's warnings carry no missing-glyph message
    const meta = JSON.parse(readFileSync(a.out + '.json', 'utf8')) as { warnings: string[] };
    expect(meta.warnings.join('\n')).not.toMatch(/glyph|missing character|not in the font/i);
    expect(pages.flatMap((p) => p.lines.map((l) => l.text)).join('\n')).toContain('猫');
  });
});
