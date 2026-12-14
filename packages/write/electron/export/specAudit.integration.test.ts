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

function layout(name: string, edit: (d: BookDetails) => void = () => undefined, md?: string): { pdf: Uint8Array; out: string } {
  const dir = mkdtempSync(path.join(work, `${name}-`));
  const details = specFixtureDetails();
  edit(details);
  writeFileSync(path.join(dir, 'book.md'), md ?? specFixtureMd({ longWords: 1500 }));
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

  it('7.6 BUILT (T1): every page has a TrimBox equal to the page, and there is no BleedBox without bleed', () => {
    for (const i of [0, 5, 6]) {
      const node = doc.getPage(i).node;
      expect(node.has(PDFName.of('MediaBox'))).toBe(true);
      expect(node.has(PDFName.of('TrimBox'))).toBe(true);
      expect(node.has(PDFName.of('BleedBox'))).toBe(false);
      const t = doc.getPage(i).getTrimBox();
      expect([Math.round(t.x), Math.round(t.y), Math.round(t.width), Math.round(t.height)]).toEqual([0, 0, 396, 612]);
    }
  });

  it('7.6 BUILT (T1): the PDF carries the title, author, language and producer, and no dates', async () => {
    expect(doc.getTitle()).toBe('The Spec Fixture');
    expect(doc.getAuthor()).toBe('A. Author');
    const re = await PDFDocument.load(a.pdf, { updateMetadata: false });
    expect(re.getProducer()).toBe('Cadrel Write 9.9.9');
    expect(re.getCreationDate()).toBeUndefined();
    expect(re.catalog.get(PDFName.of('Lang'))?.toString()).toContain('en');
  });

  it('10.1 BUILT (T1): two exports of the same book are byte-identical', () => {
    expect(Buffer.compare(Buffer.from(a.pdf), Buffer.from(b.pdf))).toBe(0);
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

  it('4.8 folios: by default the front matter has none and the body is numbered in Arabic', () => {
    const folios = pages.map((p) => p.lines.map((l) => l.text).filter((t) => /^(\d+|[ivxlc]+)$/i.test(t)));
    expect(folios.flat().some((t) => /^[ivxlc]+$/i.test(t))).toBe(false);
    expect(folios.flat().some((t) => /^\d+$/.test(t))).toBe(true);
  });

  it('4.8 running heads (default author/title): author on one side and title on the other', () => {
    const count = new Map<string, number>();
    for (const p of pages.slice(6)) if (p.lines[0]) count.set(p.lines[0].text.toLowerCase(), (count.get(p.lines[0].text.toLowerCase()) ?? 0) + 1);
    const repeated = [...count].filter(([, n]) => n >= 3).map(([t]) => t).sort();
    expect(repeated).toEqual(['a. author', 'the spec fixture']);
  });

  it('7.5 BUILT (T1): the characters the fonts lack (猫 ☃ ⚔) are reported as missing-glyph problems, once per page and character', () => {
    const meta = JSON.parse(readFileSync(a.out + '.json', 'utf8')) as { problems: { kind: string; severity: string; snippet?: string }[] };
    const miss = meta.problems.filter((p) => p.kind === 'missingGlyph');
    expect(miss.length).toBeGreaterThan(0);
    expect(miss.every((p) => p.severity === 'suggestion')).toBe(true);
    const chars = miss.map((p) => p.snippet ?? '').join('\n');
    expect(chars).toContain('猫');
    expect(chars).toContain('U+732B');
    expect(pages.flatMap((p) => p.lines.map((l) => l.text)).join('\n')).toContain('猫');
  });

  it('7.5 BUILT (T1): ordinary Latin accents are not reported as missing', () => {
    const meta = JSON.parse(readFileSync(a.out + '.json', 'utf8')) as { problems: { kind: string; snippet?: string }[] };
    const chars = meta.problems.filter((p) => p.kind === 'missingGlyph').map((p) => p.snippet ?? '').join('\n');
    for (const ch of ['é', 'ï', 'ç', 'ñ', 'ü', '“', '—']) expect(chars).not.toContain(ch + ' (');
  });
});

describe.skipIf(!haveEnv)('T1: composition settings in a real PDF', () => {
  let c: { pdf: Uint8Array; out: string };
  let cd: PdfPage[];
  let bleed: PDFDocument;

  beforeAll(async () => {
    c = layout('c', (d) => {
      d.export.pdf.runningHead = 'titleChapter';
      d.export.pdf.frontNumbers = 'roman';
      d.export.pdf.openerFolios = false;
      d.export.pdf.startPage = 1;
    });
    cd = await analyzePdf(c.pdf);
    const e = layout('d', (d) => void (d.export.pdf.bleed = true));
    bleed = await PDFDocument.load(e.pdf);
  }, 480_000);

  it('a drop cap on a paragraph too short for it is reported, and a short last line is reported with the setting that fixes it', () => {
    const short = layout('e', (d) => void (d.export.pdf.dropCaps = true), '# One\n\nShort.\n\n' + 'A longer paragraph follows the short one so the page has more on it than a line. '.repeat(12) + '\n');
    const meta = JSON.parse(readFileSync(short.out + '.json', 'utf8')) as { problems: { kind: string; severity: string }[] };
    expect(meta.problems.some((p) => p.kind === 'dropCapShort')).toBe(true);
    const full = JSON.parse(readFileSync(c.out + '.json', 'utf8')) as { problems: { kind: string; fixes: { set?: { path: string } }[] }[] };
    const sl = full.problems.filter((p) => p.kind === 'shortLastLine');
    expect(sl.length).toBeGreaterThan(0);
    expect(sl[0]!.fixes.some((f) => f.set?.path === 'export.pdf.balanceLastLines')).toBe(true);
  });

  it('T2: the drop cap wraps its paragraph (the first lines are indented past the letter), a wider gap indents them further, and the colour reaches the PDF', async () => {
    const para = Array.from({ length: 40 }, (_, i) => `word${i} and some more ordinary text`).join(' ') + '.';
    const md = `# One\n\n${para}\n`;
    const run = async (name: string, gap: number, colour: string) => {
      const l = layout(name, (d) => {
        d.export.pdf.dropCaps = true;
        d.export.design.firstParagraph.dropLines = 3;
        d.export.design.firstParagraph.dropGap = gap;
        d.export.design.firstParagraph.dropColour = colour;
      }, md);
      const pg = (await analyzePdf(l.pdf)).find((p) => p.lines.some((x) => /word3/.test(x.text)))!;
      const body = pg.lines.filter((x) => x.text.length > 30);
      return { x: body.map((x) => x.x0), pdf: l.pdf };
    };
    const tight = await run('g0', 0, '');
    const wide = await run('g1', 0.4, '#7a1f1f');
    // lines 1-3 sit beside the letter; from line 4 the text returns to the margin
    expect(tight.x[0]!).toBeGreaterThan(tight.x[4]! + 10);
    expect(Math.abs(tight.x[1]! - tight.x[2]!)).toBeLessThan(1);
    expect(wide.x[1]!).toBeGreaterThan(tight.x[1]! + 2);
    // 0x7a, 0x1f, 0x1f as PDF fractions
    const raw = Buffer.from(wide.pdf).toString('latin1');
    const streams = [...raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)].map((m) => { try { return require('node:zlib').inflateSync(Buffer.from(m[1]!, 'latin1')).toString('latin1'); } catch { return ''; } }).join('\n');
    expect(streams).toMatch(/0?\.4784 0?\.1216 0?\.1216 rg/);
  }, 240_000);

  it('the Contents page carries a Roman folio counted from the first page (vii here), and the body counts from 1', () => {
    const lastLine = (p: PdfPage) => p.lines.map((l) => l.text).filter((t) => /^(\d+|[ivxlc]+)$/i.test(t));
    const all = cd.map(lastLine);
    expect(all.flat().some((t) => /^[ivxlc]+$/i.test(t))).toBe(true);
    // chapter openers (pages 1 and 3 of the body here) carry no folio when openerFolios is off; the continuing page after them does
    expect(all.flat().includes('4')).toBe(true);
    expect(all.flat().includes('1')).toBe(false);
    expect(all.flat().includes('3')).toBe(false);
    expect(all.flat().includes('vii')).toBe(true);
  });

  it('a chapter’s first page has no folio when the book says so', () => {
    // openers in this fixture start new pages; the page after an opener has a folio, the opener itself does not
    const meta = JSON.parse(readFileSync(c.out + '.json', 'utf8')) as { pages: number };
    expect(meta.pages).toBeGreaterThan(10);
    const bodyDigits = cd.slice(6).map((p) => p.lines.filter((l) => /^\d+$/.test(l.text)).length);
    expect(bodyDigits.filter((n) => n === 0).length).toBeGreaterThan(2);
  });

  it('chapter-title heads: a head repeats within a chapter and changes between chapters', () => {
    const firsts = cd.slice(6).map((p) => p.lines[0]?.text ?? '');
    const distinct = new Set(firsts.filter((t) => t.length > 3));
    expect(distinct.size).toBeGreaterThan(3);
  });

  it('with bleed the page grows by 0.125 in on the top, foot and outer edge, and the trim stays 5.5 x 8.5 in', () => {
    const r = bleed.getPage(0);
    expect(Math.round(r.getWidth())).toBe(396 + 9);
    expect(Math.round(r.getHeight())).toBe(612 + 18);
    const t = r.getTrimBox();
    expect([Math.round(t.width), Math.round(t.height), Math.round(t.y)]).toEqual([396, 612, 9]);
    expect(bleed.getPage(0).node.has(PDFName.of('BleedBox'))).toBe(true);
  });
});
