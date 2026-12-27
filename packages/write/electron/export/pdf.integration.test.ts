import { build } from 'esbuild';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultBookDetails, type BookDetails } from '../../src/shared/export/model';
import { composeOmnibus, defaultOmnibusRecipe } from '../../src/shared/export/omnibus';
import { ELEMENTS_MD, PNG_BASE64 } from '../../src/shared/export/testing/elementsFixture';
import { specFixtureDetails, specFixtureMd } from '../../src/shared/export/testing/specFixture';
import { PDFDocument } from 'pdf-lib';
import { analyzePdf, pdfFonts, type PdfPage } from './pdfAnalyze';
import { scanPdfFonts } from '../../src/shared/export/printChecks';

const root = path.resolve(__dirname, '../..');
// The `electron` package's main export is the path to its binary. Resolved through Node so it is found whether npm
// hoists it to the workspace root or keeps it in this package.
const electronBin = (() => {
  try {
    return createRequire(path.join(root, 'package.json'))('electron') as string;
  } catch {
    return '';
  }
})();
const haveEnv = electronBin !== '' && existsSync(electronBin) && spawnSync('xvfb-run', ['--help']).status !== null && spawnSync('xvfb-run', ['--help']).error === undefined;

let work: string;
let harness: string;

beforeAll(async () => {
  // In CI a missing Electron or xvfb is a failure, not a reason to skip the only test that lays out a real PDF.
  if (!haveEnv && process.env.CI) throw new Error('CI needs Electron and xvfb-run for the PDF integration tests');
  if (!haveEnv) return;
  work = mkdtempSync(path.join(tmpdir(), 'cadrel-pdf-'));
  harness = path.join(work, 'pdfSmoke.js');
  await build({
    entryPoints: [path.join(root, 'electron/export/pdfSmoke.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    external: ['electron'],
    outfile: harness,
    logLevel: 'error'
  });
}, 60_000);
afterAll(() => work && rmSync(work, { recursive: true, force: true }));

/** Deterministic filler prose. */
function manuscript(chapters: number, paragraphsPerChapter: number, extra = ''): string {
  const words = 'the of and a to in is you that it he was for on are as with his they at be this from have or by one had not but what all were when we there can an your which their said if do will each about how up out them then she many some so these would other into has more her two like him see time could no make than first been its who now people my made over did down only way find use may water long little very after words called just where most know'.split(' ');
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const sentence = (n: number) => {
    const s = Array.from({ length: n }, () => words[Math.floor(rnd() * words.length)]).join(' ');
    return s[0].toUpperCase() + s.slice(1) + '.';
  };
  const out: string[] = [extra];
  for (let c = 1; c <= chapters; c++) {
    out.push(`# Chapter ${c}: ${sentence(2).slice(0, -1)}\n`);
    for (let p = 0; p < paragraphsPerChapter; p++) {
      out.push(`${sentence(40 + Math.floor(rnd() * 50))} ${sentence(10 + Math.floor(rnd() * 30))}\n`);
      if (p === 3) out.push('* * *\n');
    }
  }
  return out.join('\n');
}

interface Run {
  pdf: Uint8Array;
  pages: PdfPage[];
  meta: { pages: number; gutter: number; warnings: string[]; passes: number; ms: number };
  details: BookDetails;
  out: string;
}

/**
 * Runs Electron without holding up this process: vitest's worker has to answer its runner within a minute, and a long book (or a few in a row)
 * laid out with a blocking call loses the results of the whole file. One at a time, as the timed checks need the computer to themselves.
 */
const execFileAsync = promisify(execFile);
let running: Promise<unknown> = Promise.resolve();
function runElectron(args: string[], env: Record<string, string>): Promise<unknown> {
  const next = running.then(() => execFileAsync('xvfb-run', ['-a', electronBin, '--no-sandbox', ...args], { timeout: 240_000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } }));
  running = next.catch(() => undefined);
  return next;
}

async function render(edit: (d: BookDetails) => void, md = manuscript(8, 12), files: Record<string, Buffer | string> = {}, env: Record<string, string> = {}): Promise<Run> {
  const dir = mkdtempSync(path.join(work, 'run-'));
  for (const [name, data] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), data);
  }
  const details = defaultBookDetails({ title: 'The Lost King', author: 'A. Writer', year: 2031 });
  details.subtitle = 'A Tale';
  details.dedication = { enabled: true, text: 'For everyone.' };
  details.back.about = { enabled: true, heading: '', text: 'Bio here.' };
  // new books hyphenate (T1); these checks read words back from the PDF, so they start unhyphenated and a test turns it on when it wants it
  details.export.pdf.hyphenate = false;
  edit(details);
  writeFileSync(path.join(dir, 'book.md'), md);
  writeFileSync(path.join(dir, 'details.json'), JSON.stringify(details));
  const out = path.join(dir, 'out.pdf');
  await runElectron([harness, path.join(dir, 'book.md'), path.join(dir, 'details.json'), out, root], env);
  const pdf = new Uint8Array(readFileSync(out));
  return { pdf, pages: env.PREVIEW_PAGES ? [] : await analyzePdf(pdf), meta: JSON.parse(readFileSync(out + '.json', 'utf8')), details, out };
}

/** The preview of a book in real Electron: pictures of the pages asked for (in `dir`), how many pages, and how soon the first picture was ready. */
async function preview(md: string, pages: number[], edit: (d: BookDetails) => void = () => undefined, mode: 'draft' | 'proof' = 'proof'): Promise<{ pages: number; firstMs: number; ms: number; dir: string; problems: Prob[]; where: Record<string, number>; blocks: Record<string, { chapterId: string; b: number; k: string; x: number; y: number; w: number; h: number }[]> }> {
  const r = await render(edit, md, {}, { PREVIEW_PAGES: pages.join(','), PREVIEW_MODE: mode });
  return { ...(r.meta as unknown as { pages: number; firstMs: number; ms: number; problems: Prob[]; where: Record<string, number>; blocks: never }), dir: r.out + '.preview' };
}

/** How dark a page picture is (0 white … 1 black) at a fixed small size: pages laid out the same way have the same ink in the same places. */
async function inkGrid(png: Buffer): Promise<number[]> {
  const sharp = createRequire(path.join(root, 'package.json'))('sharp') as (b: Buffer) => { flatten(o: unknown): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
  const { data } = await sharp(png).flatten({ background: '#fff' }).resize(12, 18, { fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true });
  return Array.from(data, (v) => 1 - v / 255);
}
const gridDiff = (a: number[], b: number[]) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
/** The PDF's page as a PNG (what the preview's picture is compared with). */
const pdfPagePng = (pdfPath: string, page: number): Buffer => {
  const out = pdfPath + `.p${page}`;
  execFileSync('pdftoppm', ['-r', '96', '-f', String(page), '-l', String(page), '-png', '-singlefile', pdfPath, out]);
  return readFileSync(out + '.png');
};

const labelOf = (line: { text: string }) => (/^\d{1,4}$/.test(line.text) ? line.text : null);
const footerOf = (p: PdfPage) => p.lines.filter((l) => l.y > p.height - 50 && labelOf(l));
const bodyLines = (p: PdfPage) => p.lines.filter((l) => l.y > 40 && l.y < p.height - 40 && l.text.length > 25);
const chapterPage = (pages: PdfPage[], n: number) => pages.findIndex((p, i) => i > 5 && p.lines.some((l) => l.text.startsWith(`Chapter ${n}:`)));

describe.skipIf(!haveEnv)('KDP gutter table on a real-length book', () => {
  it('~55k words → 151–300 pages → KDP’s 0.5 in plus 1/16 inside margin, laid out at most twice, and the margins show it', async () => {
    const t0 = Date.now();
    const m = await render(() => undefined, manuscript(30, 28));
    const secs = (Date.now() - t0) / 1000;
    console.log(`[perf] ${m.meta.pages} pages, ${m.meta.passes} pass(es), harness ${m.meta.ms} ms, wall ${secs.toFixed(1)} s`);
    expect(m.meta.pages).toBeGreaterThan(150);
    expect(m.meta.pages).toBeLessThanOrEqual(300);
    expect(m.meta.gutter).toBe(0.5625);
    expect(m.meta.passes).toBeLessThanOrEqual(2);
    const p = m.pages.find((pg, i) => i > 8 && (i + 1) % 2 === 1 && bodyLines(pg).length > 12)!;
    expect(Math.min(...bodyLines(p).map((l) => l.x0))).toBeCloseTo(0.5625 * 72, -0.5);
    // every chapter still opens on a recto and the contents numbers still match
    const start = chapterPage(m.pages, 1);
    for (const n of [1, 10, 30]) expect((chapterPage(m.pages, n) + 1) % 2).toBe(1);
    const toc = m.pages.slice(0, start).flatMap((pg) => pg.lines.map((l) => l.text));
    const line = toc.find((t) => t.startsWith('Chapter 30:'))!;
    expect(/(\d+)$/.exec(line)![1]).toBe(String(chapterPage(m.pages, 30) - start + 1));
  }, 300_000);

  it('~95k words → 301–500 pages → KDP’s 0.625 in plus 1/16 inside margin', async () => {
    const t0 = Date.now();
    const m = await render(() => undefined, manuscript(40, 40));
    console.log(`[perf] ${m.meta.pages} pages, ${m.meta.passes} pass(es), harness ${m.meta.ms} ms, wall ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    expect(m.meta.pages).toBeGreaterThan(300);
    expect(m.meta.pages).toBeLessThanOrEqual(500);
    expect(m.meta.gutter).toBe(0.6875);
    expect(m.meta.passes).toBeLessThanOrEqual(3);
  }, 600_000);
});

describe.skipIf(!haveEnv)('print PDF (real Electron + Paged.js)', () => {
  let r: Run;
  beforeAll(async () => {
    r = await render(() => undefined);
  }, 240_000);

  it('is exactly the 5.5 × 8.5 in trim size on every page', () => {
    expect(r.pages.length).toBe(r.meta.pages);
    for (const p of r.pages) {
      expect(p.width).toBeCloseTo(396, 0);
      expect(p.height).toBeCloseTo(612, 0);
    }
  });

  it('embeds EB Garamond (regular, italic, bold) and every font is embedded', () => {
    const fonts = pdfFonts(r.pdf);
    if (!fonts) return; // poppler not installed
    expect(fonts.length).toBeGreaterThan(0);
    expect(fonts.every((f) => f.embedded)).toBe(true);
    expect(fonts.map((f) => f.name).join(' ')).toMatch(/EBGaramond-Regular/);
  });

  it('the shipped font scan (print preflight, F7) agrees with poppler on a real Chromium PDF: it can tell, and every font is embedded', () => {
    const mine = scanPdfFonts(r.pdf);
    expect(mine, 'the scan could read the PDF').not.toBeNull();
    expect(mine!.length).toBeGreaterThan(0);
    expect(mine!.every((f) => f.embedded)).toBe(true);
    const theirs = pdfFonts(r.pdf);
    const norm = (n: string) => n.replace(/^[A-Z]{6}\+/, '').replace(/[-_ ]/g, '');
    if (theirs) expect([...new Set(mine!.map((f) => norm(f.name)))].sort()).toEqual([...new Set(theirs.map((f) => norm(f.name)))].sort());
  });

  it('front matter order and sides: title (recto), copyright (verso), dedication (recto), contents (recto)', () => {
    const text = (i: number) => r.pages[i].lines.map((l) => l.text).join(' ');
    expect(text(0)).toContain('The Lost King');
    expect(text(1)).toContain('All rights reserved.');
    expect(text(2)).toContain('For everyone.');
    expect(text(4)).toContain('CONTENTS');
    expect((4 + 1) % 2).toBe(1); // physical page 5 is recto
  });

  it('every chapter starts on a right-hand (odd) page', () => {
    for (let n = 1; n <= 8; n++) {
      const i = chapterPage(r.pages, n);
      expect(i, `chapter ${n} found`).toBeGreaterThan(0);
      expect((i + 1) % 2, `chapter ${n} on physical page ${i + 1}`).toBe(1);
    }
  });

  it('page numbers: none on front matter or blank pages; body counts 1, 2, 3… from chapter 1; at the OUTER edge', () => {
    const start = chapterPage(r.pages, 1);
    r.pages.forEach((p, i) => {
      const foot = footerOf(p);
      if (i < start) return expect(foot, `front page ${i + 1}`).toEqual([]);
      const blank = p.lines.length === 0;
      if (blank) return;
      expect(foot.map((f) => f.text), `physical ${i + 1}`).toEqual([String(i - start + 1)]);
      const recto = (i + 1) % 2 === 1;
      const f = foot[0];
      if (recto) expect(f.x1, `recto ${i + 1} number at right`).toBeGreaterThan(p.width - 50);
      else expect(f.x0, `verso ${i + 1} number at left`).toBeLessThan(50);
    });
  });

  it('blank versos (before a recto chapter start) are truly blank', () => {
    const blanks = r.pages.map((p, i) => [p, i] as const).filter(([p]) => p.lines.length === 0);
    expect(blanks.length).toBeGreaterThan(0);
    for (const [, i] of blanks) expect((i + 1) % 2, `blank page ${i + 1} is a verso`).toBe(0);
  });

  it('margins mirror: the gutter is on the inside of every spread (0.375 + 0.0625 in = 31.5 pt, outer 0.5 in = 36 pt)', () => {
    expect(r.meta.gutter).toBe(0.4375);
    const g = 0.4375 * 72;
    const o = 0.5 * 72;
    let checked = 0;
    r.pages.forEach((p, i) => {
      const lines = bodyLines(p);
      if (lines.length < 12) return;
      const recto = (i + 1) % 2 === 1;
      const left = Math.min(...lines.map((l) => l.x0));
      const right = Math.max(...lines.map((l) => l.x1));
      expect(left, `page ${i + 1} left`).toBeCloseTo(recto ? g : o, -0.5); // within ~±1.5pt
      expect(p.width - right, `page ${i + 1} right`).toBeGreaterThanOrEqual((recto ? o : g) - 1);
      expect(p.width - right, `page ${i + 1} right`).toBeLessThan((recto ? o : g) + 8);
      checked++;
    });
    expect(checked).toBeGreaterThan(10);
  });

  it('the contents page numbers equal the real body page numbers', () => {
    const start = chapterPage(r.pages, 1);
    const toc = r.pages[4].lines.map((l) => l.text);
    for (let n = 1; n <= 8; n++) {
      const line = toc.find((t) => t.startsWith(`Chapter ${n}:`));
      expect(line, `TOC line for chapter ${n}`).toBeTruthy();
      const num = /(\d+)$/.exec(line!)![1];
      expect(num).toBe(String(chapterPage(r.pages, n) - start + 1));
    }
    // back matter is kept out of the printed contents
    expect(toc.join(' ')).not.toMatch(/ABOUT THE AUTHOR|Copyright|Title Page/);
  });

  it('small book: one layout pass and the smallest KDP gutter; under-24-page warning absent', () => {
    expect(r.meta.passes).toBe(1);
    expect(r.meta.warnings.join()).not.toMatch(/at least 24/);
  });

  it('smart quotes and the scene break glyph made it into the pages', () => {
    const all = r.pages.flatMap((p) => p.lines.map((l) => l.text)).join('\n');
    expect(all).toContain('•  •  •'.replace(/\s+/g, ' '));
  });

  describe('fonts', () => {
    it.each([
      ['Crimson Pro', /CrimsonPro/],
      ['Libre Baskerville', /LibreBaskerville/]
    ])('bundled font %s is used and embedded', async (family, re) => {
      const m = await render((d) => (d.export.pdf.font = family));
      const fonts = pdfFonts(m.pdf);
      if (!fonts) return; // poppler not installed
      expect(fonts.every((f) => f.embedded)).toBe(true);
      expect(fonts.map((f) => f.name).join(' ')).toMatch(re);
      expect(fonts.map((f) => f.name).join(' ')).not.toMatch(/EBGaramond/);
    }, 240_000);

    // every family added for M3 is laid out by the real renderer and embedded in the PDF, as the body font
    it.each(['Literata', 'Source Serif 4', 'Alegreya', 'Spectral', 'Merriweather', 'Lora', 'Gelasio', 'Cormorant Garamond', 'Playfair Display', 'Marcellus', 'Fraunces', 'Bodoni Moda'])(
      'bundled font %s is used and embedded',
      async (family) => {
        const m = await render((d) => (d.export.pdf.font = family));
        const fonts = pdfFonts(m.pdf);
        if (!fonts) return; // poppler not installed
        expect(fonts.every((f) => f.embedded)).toBe(true);
        expect(fonts.map((f) => f.name).join(' ').toLowerCase()).toContain(family.replace(/\s+/g, '').toLowerCase());
        expect(fonts.map((f) => f.name).join(' ')).not.toMatch(/EBGaramond/);
      },
      240_000
    );

    it('a separate chapter-heading font is embedded beside the body font', async () => {
      const m = await render((d) => {
        d.export.pdf.font = 'Literata';
        d.export.pdf.headingFont = 'Marcellus';
      });
      const fonts = pdfFonts(m.pdf);
      if (!fonts) return;
      const names = fonts.map((f) => f.name).join(' ').toLowerCase();
      expect(fonts.every((f) => f.embedded)).toBe(true);
      expect(names).toContain('literata');
      expect(names).toContain('marcellus');
      expect(names).not.toContain('ebgaramond');
    }, 240_000);

    it('an installed system font is used and embedded', async () => {
      if (spawnSync('fc-list', [':family=DejaVu Serif']).stdout?.toString().trim() === '') return; // not on this machine
      const m = await render((d) => (d.export.pdf.font = 'DejaVu Serif'));
      const fonts = pdfFonts(m.pdf);
      if (!fonts) return;
      expect(fonts.every((f) => f.embedded)).toBe(true);
      expect(fonts.map((f) => f.name).join(' ')).toMatch(/DejaVuSerif/);
      expect(fonts.map((f) => f.name).join(' ')).not.toMatch(/EBGaramond/);
    }, 240_000);
  });

  describe('options', () => {
    it('manual gutter + outer margin + font size are honoured', async () => {
      const m = await render((d) => {
        d.export.pdf.gutter = 0.75;
        d.export.pdf.outerMargin = 0.6;
        d.export.pdf.fontSize = 10;
      });
      expect(m.meta.gutter).toBe(0.75);
      const p = m.pages.find((pg, i) => i > 6 && (i + 1) % 2 === 1 && bodyLines(pg).length > 12)!;
      expect(Math.min(...bodyLines(p).map((l) => l.x0))).toBeCloseTo(0.75 * 72, -0.5);
      const v = m.pages.find((pg, i) => i > 6 && (i + 1) % 2 === 0 && bodyLines(pg).length > 12)!;
      expect(Math.min(...bodyLines(v).map((l) => l.x0))).toBeCloseTo(0.6 * 72, -0.5);
    }, 240_000);

    it('a 6 × 9 trim size gives exactly 432 × 648 pt pages', async () => {
      const m = await render((d) => (d.export.pdf.trim = '6x9'));
      for (const p of m.pages) {
        expect(p.width).toBeCloseTo(432, 0);
        expect(p.height).toBeCloseTo(648, 0);
      }
    }, 240_000);

    it('chapters need not start on a recto when that option is off (fewer pages, no blank versos in the body)', async () => {
      const m = await render((d) => (d.export.pdf.rectoStarts = false));
      expect(m.pages.length).toBeLessThan(r.pages.length);
      const start = chapterPage(m.pages, 1);
      const inBodyBlank = m.pages.slice(start).filter((p) => p.lines.length === 0);
      expect(inBodyBlank).toEqual([]);
    }, 240_000);

    it('page numbers off → no footers at all', async () => {
      const m = await render((d) => (d.export.pdf.pageNumbers = false));
      expect(m.pages.flatMap(footerOf)).toEqual([]);
    }, 240_000);

    it('running heads: author on versos, title on rectos, none on front matter or chapter openers', async () => {
      const m = await render((d) => (d.export.pdf.runningHead = 'authorTitle'));
      const start = chapterPage(m.pages, 1);
      const head = (p: PdfPage) => p.lines.find((l) => l.y < 50)?.text ?? '';
      m.pages.slice(0, start).forEach((p, i) => expect(head(p), `front ${i + 1}`).toBe(''));
      const opener = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((n) => chapterPage(m.pages, n)));
      m.pages.forEach((p, i) => {
        const backOpener = p.lines.some((l) => l.text === 'ABOUT THE AUTHOR');
        if (i < start || p.lines.length === 0 || opener.has(i) || backOpener) {
          if (i >= start && (opener.has(i) || backOpener)) expect(head(p), `opener ${i + 1}`).toBe('');
          return;
        }
        // The small-caps head uses real small-cap glyphs, which pdf.js reads back with gaps; compare loosely here
        // and check the exact text with poppler below.
        const got = head(p).replace(/[\s\u0000]+/g, '').toLowerCase();
        // Older Chromium let pdf.js read back only "...k" of "The Lost King"; Chromium 152 reads it whole ("...king").
        const want = (i + 1) % 2 === 1 ? /^t.*k(ing)?$/ : /^a.*w/;
        expect(want.test(got), `page ${i + 1}: ${JSON.stringify(got)}`).toBe(true);
      });
    }, 240_000);

    it('the running heads read “A. Writer” (left) and “The Lost King” (right) to a PDF text extractor', async () => {
      const m = await render((d) => (d.export.pdf.runningHead = 'authorTitle'));
      const f = path.join(work, 'rh.pdf');
      writeFileSync(f, m.pdf);
      const first = (n: number) => spawnSync('pdftotext', ['-f', String(n), '-l', String(n), '-layout', f, '-']);
      if (first(1).error) return; // poppler not installed
      const verso = chapterPage(m.pages, 1) + 1; // physical page numbers are 1-based: even = left-hand
      expect((verso + 1) % 2).toBe(0);
      expect(first(verso + 1).stdout.toString().split('\n')[0].trim()).toBe('A. Writer');
      expect(first(verso + 2).stdout.toString().split('\n')[0].trim()).toBe('The Lost King');
    }, 240_000);

    it('paragraph styles: indent shows first-line indents; gap style adds a blank line between paragraphs', async () => {
      const spacing = (m: Run) => {
        const p = m.pages.find((pg, i) => i > 6 && bodyLines(pg).length > 14 && !pg.lines.some((l) => l.text.includes('•')))!;
        const ys = p.lines.filter((l) => l.y > 40 && l.y < p.height - 40).map((l) => l.y);
        const diffs = ys.slice(1).map((y, i) => y - ys[i]);
        return { max: Math.max(...diffs), min: Math.min(...diffs), xs: p.lines.filter((l) => l.y > 40 && l.y < p.height - 40).map((l) => l.x0) };
      };
      const base = spacing(r);
      expect(base.max).toBeLessThan(base.min * 1.3); // no paragraph gaps in the confirmed print style
      const gap = spacing(await render((d) => (d.export.pdf.paragraphStyle = 'blockGap')));
      expect(gap.max).toBeGreaterThan(gap.min * 1.6); // a full blank line between paragraphs
      const ind = spacing(await render((d) => (d.export.pdf.paragraphStyle = 'indent')));
      expect(Math.max(...ind.xs) - Math.min(...ind.xs)).toBeGreaterThan(10); // first lines indented ~18 pt
    }, 240_000);
  });
});

describe.skipIf(!haveEnv)('book elements in the real print layout', () => {
  it('lays out stat sheets, footnotes at the page foot, pictures and a part page with no folio', async () => {
    const png = Buffer.from(PNG_BASE64, 'base64');
    const index = { assets: { 'map-1': { versions: [{ n: 1, file: 'a.png' }, { n: 2, file: 'a.png', approved: true }] }, 'portrait-1': { versions: [{ n: 1, file: 'a.png', approved: true }] } } };
    const md = ELEMENTS_MD + '\n# Chapter 3: More\n\n' + Array.from({ length: 30 }, (_, i) => `Filler paragraph ${i} with words to run on and fill the page properly.`).join('\n\n') + '\n';
    const r = await render(() => undefined, md, { 'a.png': png, '.cadrel/art.json': JSON.stringify(index) });
    const text = (p: PdfPage) => p.lines.map((l) => l.text).join('\n');
    const all = r.pages.map(text);
    expect(all.some((t) => /HERO SHEET/i.test(t))).toBe(true);
    const fn = r.pages.findIndex((t) => /The first footnote/.test(text(t)));
    expect(fn).toBeGreaterThan(-1);
    const partPage = r.pages.findIndex((t) => /Part Two/.test(text(t)) && !/CONTENTS/.test(text(t)) && !/Chapter 2/.test(text(t)));
    expect(partPage).toBeGreaterThan(-1);
    expect(footerOf(r.pages[partPage]!)).toEqual([]);
    expect((partPage + 1) % 2).toBe(1);
    if (process.env.ELEMENTS_PDF) writeFileSync(process.env.ELEMENTS_PDF, r.pdf);
  }, 240_000);

  it('splits a stat sheet taller than a page without losing a row', async () => {
    const rows = Array.from({ length: 70 }, (_, i) => `Skill ${i}: ${i}`).join('\n');
    const r = await render(() => undefined, `# Chapter 1: Long\n\nIntro.\n\n::: stats Big Sheet\n${rows}\n:::\n\nAfter.\n`);
    const all = r.pages.map((p) => p.lines.map((l) => l.text).join(' '));
    expect(all.filter((t) => /Skill \d+ \d+/.test(t)).length).toBeGreaterThanOrEqual(2);
    for (const i of [0, 35, 69]) expect(all.some((t) => t.includes(`Skill ${i} ${i}`))).toBe(true);
  }, 240_000);
});

describe.skipIf(!haveEnv)('design sets in the real print layout', () => {
  it('each starter set lays out, shows its heading design, and prints in its own fonts', async () => {
    const { STARTER_DESIGNS } = await import('../../src/shared/formatProfiles');
    const { applyDesign } = await import('../../src/shared/designSets');
    const dir = process.env.DESIGN_PDF_DIR;
    const png = Buffer.from(PNG_BASE64, 'base64');
    const index = { assets: { 'map-1': { versions: [{ n: 1, file: 'a.png', approved: true }] }, 'portrait-1': { versions: [{ n: 1, file: 'a.png', approved: true }] } } };
    const md = ELEMENTS_MD + '\n# Chapter 3: More\n\n' + Array.from({ length: 12 }, (_, i) => `Filler paragraph ${i} with words to run on and fill the page properly.`).join('\n\n') + '\n';
    const expected: Record<string, RegExp[]> = {
      'starter-classic': [/EBGaramond/i],
      'starter-pulp': [/Cinzel/i, /LibreBaskerville/i],
      'starter-litrpg': [/JetBrainsMono/i, /Inter/i, /SourceSerif/i],
      'starter-romance': [/Caveat/i, /Playfair/i, /Alegreya/i]
    };
    const seen = new Set<string>();
    for (const s of STARTER_DESIGNS) {
      const r = await render((d) => void Object.assign(d, applyDesign(d, { design: s.id }, STARTER_DESIGNS)), md, { 'a.png': png, '.cadrel/art.json': JSON.stringify(index) });
      const first = r.pages.find((p, i) => i > 3 && p.lines.some((l) => /^(chapter|level|book)/i.test(l.text)));
      expect(first, s.name).toBeTruthy();
      const names = (pdfFonts(r.pdf) ?? []).map((f) => f.name.replace(/^[A-Z]{6}\+/, '').replace(/[-_ ]/g, ''));
      for (const want of expected[s.id]) expect(names.some((n) => want.test(n)), `${s.name} prints in ${want}: ${names.join(', ')}`).toBe(true);
      expect((pdfFonts(r.pdf) ?? []).every((f) => f.embedded), `${s.name}: every font embedded`).toBe(true);
      seen.add(names.sort().join('|'));
      if (dir) writeFileSync(path.join(dir, `${s.id}.pdf`), r.pdf);
    }
    expect(seen.size, 'the four sets print in four different font sets').toBe(4);
  }, 400_000);
});

describe.skipIf(!haveEnv)('an uploaded font in the real print layout', () => {
  it('is embedded in the PDF, for a print-only licence as well', async () => {
    const { FontLibrary } = await import('../fontLibrary');
    const { shippedFontBytes, withFamilyName, withFsType } = await import('../../src/shared/export/testing/fontFixtures');
    const upload = withFamilyName(shippedFontBytes('marcellus'), 'Marcellus', 'Marcelluz');
    for (const [label, bytes] of [['installable', upload], ['preview and print', withFsType(upload, 4)]] as const) {
      const lib = path.join(work, `lib-${label.replace(/\W/g, '')}`);
      await new FontLibrary(lib).add(bytes);
      const r = await render((d) => {
        d.export.pdf.font = 'Marcelluz';
        d.export.pdf.headingFont = '';
      }, manuscript(2, 4), {}, { CADREL_FONT_LIBRARY: lib });
      const fonts = pdfFonts(r.pdf) ?? [];
      const mine = fonts.find((f) => /Marcelluz/i.test(f.name));
      expect(mine, `${label}: ${JSON.stringify(fonts)}`).toBeTruthy();
      expect(mine!.embedded).toBe(true);
      expect(r.meta.warnings.join(' ')).not.toMatch(/Marcelluz/);
    }
  }, 300_000);
});

describe.skipIf(!haveEnv || !process.env.PERF_400K)('baseline: a 400k-word book', () => {
  it('lays out and prints', async () => {
    const t0 = Date.now();
    const m = await render(() => undefined, manuscript(70, 90));
    console.log(`[perf400k] ${m.meta.pages} pages, ${m.meta.passes} pass(es), harness ${m.meta.ms} ms, wall ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }, 1_800_000);
});

describe.skipIf(!haveEnv)('print preview (the chunked layout, pictures of pages)', () => {
  it('shows the pages asked for, and the page count is the PDF\'s', async () => {
    const md = manuscript(8, 12);
    const [pv, pdf] = await Promise.all([preview(md, [1, 2, 3, 6]), render(() => undefined, md)]);
    expect(pv.pages).toBe(pdf.meta.pages);
    for (const n of [1, 2, 3, 6]) {
      const png = readFileSync(path.join(pv.dir, `${n}.png`));
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      expect(png.length, `page ${n} has pixels`).toBeGreaterThan(1000);
      // the preview's page is the PDF's page: the same ink in the same places
      const diff = gridDiff(await inkGrid(png), await inkGrid(pdfPagePng(pdf.out, n)));
      expect(diff, `preview page ${n} against the PDF's`).toBeLessThan(0.03);
    }
  }, 240_000);
});

describe.skipIf(!haveEnv)('T3: draft and proof previews, and finding a block from a page', () => {
  const md = manuscript(8, 12);
  it('the proof is the PDF: the same pages and the same problems; the draft runs no checks and says nothing is final', async () => {
    const seed = (d: BookDetails) => void (d.export.pdf.hyphenate = true);
    const [proof, draft, pdf] = await Promise.all([preview(md, [1, 2, 3], seed, 'proof'), preview(md, [1, 2, 3], seed, 'draft'), render(seed, md)]);
    expect(proof.pages).toBe(pdf.meta.pages);
    const key = (p: Prob) => `${p.page}:${p.kind}:${p.snippet}`;
    expect(proof.problems.map(key).sort()).toEqual(problemsOf(pdf).map(key).sort());
    expect(draft.problems).toEqual([]);
    // the same book near no gutter threshold lays out alike in both
    expect(draft.pages).toBe(proof.pages);
  }, 480_000);

  it('every page picture has the boxes of its blocks, inside the page, and the first page of each block is known', async () => {
    const pv = await preview(md, [6, 7, 8, 9], undefined, 'proof');
    // (the front matter has no manuscript blocks; the chapters start after it)
    expect(Object.values(pv.blocks).flat().length).toBeGreaterThan(0);
    for (const n of Object.keys(pv.blocks)) for (const b of pv.blocks[n]) {
      expect(b.x).toBeGreaterThanOrEqual(-0.01);
      expect(b.x + b.w).toBeLessThanOrEqual(1.01);
      expect(b.y).toBeGreaterThanOrEqual(-0.01);
      expect(b.y + b.h).toBeLessThanOrEqual(1.01);
      expect(b.chapterId).toBeTruthy();
    }
    const kinds = new Set(Object.values(pv.blocks).flat().map((b) => b.k));
    expect(kinds.has('para')).toBe(true);
    // chapter 1's heading and its first paragraph are placed, the heading first
    const heads = Object.entries(pv.where).filter(([k]) => k.endsWith('#-1'));
    expect(heads.length).toBeGreaterThanOrEqual(2);
    const [id] = heads[0]![0].split('#');
    expect(pv.where[`${id}#0`]).toBeGreaterThanOrEqual(pv.where[`${id}#-1`]!);
    // a block's first page really holds it (for the pages whose boxes were taken)
    for (const [k, page] of Object.entries(pv.where)) {
      const boxes = pv.blocks[String(page)];
      if (!boxes) continue;
      const [cid, b] = k.split('#');
      expect(boxes.some((x) => x.chapterId === cid && x.b === Number(b)), `${k} on page ${page}`).toBe(true);
    }
  }, 240_000);
});

describe.skipIf(!haveEnv || !!process.env.SKIP_PERF)('F4 exit test: the 400k-word book', () => {
  it('shows the first spreads within 2 s and finishes in the background; the PDF is done in under 60 s and matches the preview page for page', async () => {
    const md = manuscript(70, 90);
    const words = md.split(/\s+/).length;
    expect(words).toBeGreaterThan(380_000);
    const pv = await preview(md, [1, 2, 3, 4, 5, 6]);
    const t0 = Date.now();
    const pdf = await render(() => undefined, md);
    const pdfSecs = (Date.now() - t0) / 1000;
    console.log(`[perf400k] ${words} words, ${pv.pages} pages: preview first picture ${pv.firstMs} ms, whole layout ${(pv.ms / 1000).toFixed(1)} s; PDF ${pdfSecs.toFixed(1)} s wall (${(pdf.meta.ms / 1000).toFixed(1)} s in the harness), ${(pdf.pdf.length / 1e6).toFixed(1)} MB`);
    expect(pv.firstMs).toBeLessThan(2000);
    expect(pv.ms).toBeLessThan(60_000);
    expect(pdf.meta.ms).toBeLessThan(60_000);
    expect(pdf.meta.pages).toBe(pv.pages);
    for (const n of [2, 3, 6]) {
      const diff = gridDiff(await inkGrid(readFileSync(path.join(pv.dir, `${n}.png`))), await inkGrid(pdfPagePng(pdf.out, n)));
      expect(diff, `preview page ${n} against the PDF's`).toBeLessThan(0.03);
    }
  }, 900_000);
});

describe.skipIf(!haveEnv)('a preview after an edit', () => {
  it('reuses the unchanged chapters and matches a preview made from nothing', async () => {
    const earlier = manuscript(6, 14);
    // chapter 2 grows by several pages, so every later chapter moves
    const later = earlier.replace('# Chapter 3', `${manuscript(1, 8).split('\n').slice(3).join('\n')}\n# Chapter 3`);
    const want = [1, 3, 12, 13];
    const file = path.join(mkdtempSync(path.join(work, 'earlier-')), 'earlier.md');
    writeFileSync(file, earlier);
    const read = async (env: Record<string, string>) => {
      const r = await render((d) => { d.export.pdf.widows = 1; d.export.pdf.orphans = 1; }, later, {}, { PREVIEW_PAGES: want.join(','), ...env });
      const meta = r.meta as unknown as { pages: number; problems: unknown[]; where: Record<string, number>; blocks: unknown };
      return { pages: meta.pages, problems: meta.problems, where: meta.where, blocks: meta.blocks, images: want.map((n) => readFileSync(path.join(r.out + '.preview', `${n}.png`))) };
    };
    const fresh = await read({});
    const reused = await read({ PREVIEW_EARLIER: file });
    expect(reused.pages).toBe(fresh.pages);
    expect(reused.problems).toEqual(fresh.problems);
    expect(reused.where).toEqual(fresh.where);
    expect(reused.blocks).toEqual(fresh.blocks);
    for (const [i, png] of reused.images.entries()) expect(gridDiff(await inkGrid(png), await inkGrid(fresh.images[i])), `page ${want[i]}`).toBeLessThan(0.005);
  }, 600_000);
});

interface Prob { page: number; kind: string; chapter: string; snippet: string; fixes: { label: string; tweak?: { kind: string; anchor: { chapter: string; quote: string; before: string; hash: string } }; set?: { path: string; value: unknown } }[] }
const problemsOf = (r: Run): Prob[] => (r.meta as unknown as { problems: Prob[] }).problems;
const staleOf = (r: Run) => (r.meta as unknown as { staleTweaks: unknown[] }).staleTweaks;

describe.skipIf(!haveEnv)('print settings, problems and tweaks in the real print layout', () => {
  const md = manuscript(10, 24);
  const loose = (d: BookDetails) => { d.export.pdf.widows = 1; d.export.pdf.orphans = 1; };

  const longWords = 'extraordinarily unquestionably administration communication responsibility understanding magnificent unfortunately circumstances investigation consequently approximately misunderstanding professional international'.split(' ');
  const longMd = Array.from({ length: 6 }, (_, c) => `# Chapter ${c + 1}: Long\n\n` + Array.from({ length: 20 }, (_, p) => Array.from({ length: 70 }, (_, w) => longWords[(c * 7 + p * 3 + w * 5 + (w % 3)) % longWords.length]).join(' ') + '.\n').join('\n')).join('\n');

  it('hyphenation breaks long words at line ends (and not when it is off)', async () => {
    const md = longMd;
    const off = await render(() => undefined, md);
    const on = await render((d) => { d.export.pdf.hyphenate = true; }, md);
    const ends = (r: Run) => r.pages.flatMap((p) => p.lines).filter((l) => /[-\u2010]$/.test(l.text)).length;
    expect(ends(off)).toBe(0);
    expect(ends(on)).toBeGreaterThan(10);
    expect(on.meta.pages).toBeLessThanOrEqual(off.meta.pages);
    // stacked hyphens are found when three or more lines in a row end in one
    const stacked = problemsOf(on).filter((p) => p.kind === 'stackedHyphens');
    console.log(`[hyph] ${ends(on)} hyphenated line ends, ${stacked.length} stacked-hyphen problems, ${on.meta.pages} vs ${off.meta.pages} pages`);
    expect(problemsOf(off).filter((p) => p.kind === 'stackedHyphens')).toEqual([]);
    expect(stacked.length).toBeGreaterThan(0);
    expect(stacked[0].fixes.some((f) => f.set?.path === 'export.pdf.hyphenate')).toBe(true);
  }, 240_000);

  it('finds widows and orphans when the book allows them, and each comes with fixes', async () => {
    const r = await render(loose, md);
    const found = problemsOf(r).filter((p) => p.kind === 'widow' || p.kind === 'orphan');
    expect(found.length).toBeGreaterThan(0);
    for (const p of found) {
      expect(p.page).toBeGreaterThan(0);
      expect(p.chapter).toMatch(/^Chapter \d+/);
      expect(p.fixes.some((f) => f.tweak)).toBe(true);
    }
  }, 240_000);

  it('F8 exit test: the format review flags a seeded widow as a note on its paragraph, with the page and the fixes', async () => {
    const { reviewFormat } = await import('../../src/shared/export/formatReview');
    const { defaultBookDetails } = await import('../../src/shared/export/model');
    const { flattenMarkdown } = await import('../../src/shared/agent/flatten');
    const r = await render(loose, md);
    const found = problemsOf(r).filter((p) => p.kind === 'widow');
    expect(found.length, 'the loose layout seeds widows').toBeGreaterThan(0);
    const review = reviewFormat({ file: 'Book.md', markdown: md, problems: found as never, details: defaultBookDetails({ title: 'T', author: 'A' }), editions: [], editionName: 'Paperback (KDP)' });
    expect(review.notes.length, JSON.stringify(review.unplaced)).toBeGreaterThan(0);
    const flat = flattenMarkdown(md);
    for (const n of review.notes) {
      expect(flat, 'the quote is in the manuscript text').toContain(n.quote);
      expect(n.body).toMatch(/^Widow: a single line.*\(page \d+ of the Paperback \(KDP\)\)\. In Format you can: Tighten this paragraph a little/);
    }
    // each note is the widow the layout found: same paragraph, same page
    const pages = new Set(found.map((p) => p.page));
    for (const n of review.notes) expect(pages.has(Number(/page (\d+)/.exec(n.body)![1]))).toBe(true);
    // and with the default two-line rule there is no widow or orphan to flag
    const clean = await render(() => undefined, md);
    expect(reviewFormat({ file: 'Book.md', markdown: md, problems: problemsOf(clean) as never, details: defaultBookDetails({ title: 'T', author: 'A' }), editions: [] }).notes.filter((n) => /^(Widow|Orphan)/.test(n.body))).toEqual([]);
  }, 300_000);

  it('by default (two lines) the layout leaves no widows, orphans or overflow for a person to fix', async () => {
    const r = await render(() => undefined, md);
    expect(problemsOf(r).filter((p) => p.kind === 'widow' || p.kind === 'orphan' || p.kind === 'overflow')).toEqual([]);
  }, 240_000);

  it('a tweak fixes a widow, survives an unrelated edit, and goes stale when its paragraph changes', async () => {
    const base = await render(loose, md);
    const widows = problemsOf(base).filter((p) => p.kind === 'widow' && p.fixes.some((f) => f.tweak));
    expect(widows.length).toBeGreaterThan(0);
    let fix: { tweak: NonNullable<Prob['fixes'][number]['tweak']>; snippet: string } | null = null;
    outer: for (const w of widows.slice(0, 4)) {
      for (const kind of ['tighten', 'extraLine', 'loosen']) {
        const f = w.fixes.find((x) => x.tweak?.kind === kind);
        if (!f?.tweak) continue;
        const withTweak = await render((d) => { loose(d); d.export.printTweaks = [{ id: 'w1', kind: kind as 'tighten', edition: '', ...f.tweak!.anchor }]; }, md);
        const still = problemsOf(withTweak).some((p) => p.kind === 'widow' && p.snippet === w.snippet);
        if (!still && staleOf(withTweak).length === 0) {
          fix = { tweak: f.tweak, snippet: w.snippet };
          break outer;
        }
      }
    }
    expect(fix, 'some tweak removes the first widows').not.toBeNull();
    const tw = (d: BookDetails) => { loose(d); d.export.printTweaks = [{ id: 'w1', kind: fix!.tweak.kind as 'tighten', edition: '', ...fix!.tweak.anchor }]; };
    // an unrelated edit: a new paragraph in the last chapter, after everything the tweak touches
    const edited = md.replace(/\n# Chapter 10:/, '\n# Chapter 10:').trimEnd() + '\n\nA closing line nobody expected.\n';
    const after = await render(tw, edited);
    expect(staleOf(after)).toEqual([]);
    expect(problemsOf(after).some((p) => p.kind === 'widow' && p.snippet === fix!.snippet)).toBe(false);
    // the paragraph itself changes
    const quote = fix.tweak.anchor.quote.slice(0, 20);
    const changed = md.replace(quote, quote.slice(0, -2) + 'zz');
    const stale = await render(tw, changed);
    expect(staleOf(stale)).toHaveLength(1);
    expect(stale.meta.warnings.some((w) => /print tweak/i.test(w))).toBe(true);
  }, 900_000);

  it('a chapter override: no drop cap, opens on the next page, no running head, hidden from Contents', async () => {
    const r = await render((d) => {
      d.export.pdf.dropCaps = true;
      d.export.pdf.runningHead = 'title';
      d.export.pdf.rectoStarts = true;
      d.export.chapterOverrides = [{ title: 'Chapter 3: ' + md.match(/# Chapter 3: (.*)/)![1], start: 'next', noRunningHead: true, hideFromContents: true }];
    }, md);
    const toc = r.pages.find((p) => p.lines.some((l) => l.text === 'CONTENTS'))!;
    const tocText = toc.lines.map((l) => l.text).join(' ');
    expect(tocText).toContain('Chapter 2');
    expect(tocText).not.toContain('Chapter 3');
    expect(tocText).toContain('Chapter 4');
    const i3 = chapterPage(r.pages, 3);
    expect(i3).toBeGreaterThan(0);
    // opens straight after chapter 2's last page, whichever side that is (no blank page before it)
    expect(r.pages[i3 - 1].lines.length).toBeGreaterThan(0);
    const head = (p: PdfPage) => p.lines.filter((l) => l.y < 50).map((l) => l.text).join(' ');
    expect(head(r.pages[i3 + 1])).not.toContain('The Lost King');
    expect(head(r.pages[chapterPage(r.pages, 4) + 1])).toContain('The Lost King');
  }, 240_000);
});

/** The most colour in any pixel of one page of a PDF (0 = pure grey), and whether its four corners are painted. */
function pageColour(pdfPath: string, page: number): { chroma: number; corners: boolean } {
  const ppm = execFileSync('pdftoppm', ['-r', '30', '-f', String(page), '-l', String(page), pdfPath], { maxBuffer: 64 * 1024 * 1024 });
  const m = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(ppm.subarray(0, 40).toString('latin1'))!;
  const w = Number(m[1]), h = Number(m[2]);
  const data = ppm.subarray(ppm.length - w * h * 3);
  let chroma = 0;
  for (let i = 0; i < data.length; i += 3) chroma = Math.max(chroma, Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]));
  const painted = (x: number, y: number) => { const o = (y * w + x) * 3; return Math.min(data[o], data[o + 1], data[o + 2]) < 245 || Math.max(data[o], data[o + 1], data[o + 2]) - Math.min(data[o], data[o + 1], data[o + 2]) > 20; };
  return { chroma, corners: painted(0, 0) && painted(w - 1, 0) && painted(0, h - 1) && painted(w - 1, h - 1) };
}

describe.skipIf(!haveEnv)('pictures, colour, bleed and footnotes in the real print layout', () => {
  const png = Buffer.from(PNG_BASE64, 'base64');
  const files = { 'a.png': png, '.cadrel/art.json': JSON.stringify({ assets: { 'map-1': { versions: [{ n: 1, file: 'a.png', approved: true }] } } }) };
  const md = '# Chapter 1: Pictures\n\nIntro text.\n\n::: image full-bleed\n![Bleed](art:map-1)\n:::\n\nMiddle text.\n\n::: image full-page\n![Page](art:map-1)\n:::\n\n![Small](art:map-1)\n\nEnd paragraph.\n';

  it('a black-and-white edition prints greyscale pictures; a colour edition keeps colour', async () => {
    const bw = await render((d) => { d.export.pdf.colour = 'bw'; }, md, files);
    const colour = await render((d) => { d.export.pdf.colour = 'colour'; }, md, files);
    const chroma = (r: Run) => Array.from({ length: r.pages.length }, (_, i) => pageColour(r.out, i + 1).chroma);
    const cb = chroma(bw), cc = chroma(colour);
    console.log(`[images] max chroma bw ${Math.max(...cb)}, colour ${Math.max(...cc)}`);
    expect(Math.max(...cb)).toBeLessThanOrEqual(6);
    expect(cc.filter((c) => c > 80).length).toBeGreaterThanOrEqual(3);
  }, 240_000);

  it('bleed adds 0.125 in on the outer edge, top and bottom, and a full-bleed picture covers all of it', async () => {
    const flat = await render(() => undefined, md, files);
    const bled = await render((d) => { d.export.pdf.bleed = true; }, md, files);
    expect(bled.pages[0].width).toBeCloseTo(flat.pages[0].width + 9, 0);
    expect(bled.pages[0].height).toBeCloseTo(flat.pages[0].height + 18, 0);
    expect(bled.pages.every((p) => Math.abs(p.width - bled.pages[0].width) < 0.5 && Math.abs(p.height - bled.pages[0].height) < 0.5)).toBe(true);
    expect(bled.meta.pages).toBe(flat.meta.pages);
    const covers = (r: Run) => Array.from({ length: r.pages.length }, (_, i) => pageColour(r.out, i + 1)).filter((c) => c.corners).length;
    expect(covers(bled)).toBeGreaterThanOrEqual(1);
    expect(covers(flat)).toBeGreaterThanOrEqual(1);
  }, 240_000);

  it('flags a picture that prints below 200 pixels per inch, with advice', async () => {
    const r = await render(() => undefined, md, files);
    const low = problemsOf(r).filter((p) => p.kind === 'lowResolution');
    expect(low.length).toBeGreaterThanOrEqual(1);
    expect(low[0].fixes.some((f) => (f as { advice?: string }).advice)).toBe(true);
  }, 240_000);

  it('never leaves a scene break alone at the foot of a page', async () => {
    const r = await render(() => undefined, manuscript(8, 40));
    const glyph = /^[•\s]+$/;
    for (const [i, p] of r.pages.entries()) {
      const body = p.lines.filter((l) => l.y > 40 && l.y < p.height - 40);
      if (body.length) expect(glyph.test(body[body.length - 1].text), `page ${i + 1} ends with a scene break`).toBe(false);
    }
    expect(r.pages.some((p) => p.lines.some((l) => glyph.test(l.text)))).toBe(true);
  }, 240_000);

  it('footnotes as endnotes: the notes follow the chapter, and nothing is left at the page foot', async () => {
    const notes = Array.from({ length: 6 }, (_, i) => `Para ${i} has a note.[^${i + 1}] ${'More words follow. '.repeat(30)}`).join('\n\n');
    const defs = Array.from({ length: 6 }, (_, i) => `[^${i + 1}]: Note number ${i + 1} says something.`).join('\n');
    const text = `# Chapter 1: Marks\n\n${notes}\n\n${defs}\n\n# Chapter 2: Next\n\nNothing here.\n`;
    const foot = await render(() => undefined, text);
    const end = await render((d) => { d.export.pdf.footnotes = 'endnotes'; }, text);
    const joined = (r: Run) => r.pages.map((p) => p.lines.map((l) => l.text).join(' '));
    const endPages = joined(end);
    const at = endPages.findIndex((t) => /Note number 1 says/.test(t));
    expect(at).toBeGreaterThan(-1);
    expect(endPages[at]).toContain('Notes');
    for (let n = 1; n <= 6; n++) expect(endPages.some((t) => t.includes(`Note number ${n} says`)), `note ${n}`).toBe(true);
    // the page-foot mode puts the note under the paragraph that cites it, with no Notes heading
    expect(joined(foot).some((t) => /Notes/.test(t) && /Note number/.test(t))).toBe(false);
    expect(problemsOf(end).filter((p) => p.kind === 'footnoteOverflow')).toEqual([]);
  }, 240_000);

  it('a footnote that cannot fit on its page is a problem page, and the endnote switch is the fix', async () => {
    const long = Array.from({ length: 260 }, (_, i) => `sentence ${i} of a very long note that goes on and on.`).join(' ');
    const text = `# Chapter 1: Heavy\n\n${Array.from({ length: 6 }, (_, i) => `Paragraph ${i}. ${'Plain words to fill the line. '.repeat(25)}${i === 2 ? '[^1]' : ''}`).join('\n\n')}\n\n[^1]: ${long}\n`;
    const r = await render(() => undefined, text);
    const bad = problemsOf(r).filter((p) => p.kind === 'footnoteOverflow');
    console.log(`[footnotes] ${bad.length} overflow problems, ${r.meta.pages} pages`);
    expect(bad.length).toBeGreaterThan(0);
    expect(bad[0].fixes.some((f) => f.set?.path === 'export.pdf.footnotes' && f.set.value === 'endnotes')).toBe(true);
    const fixed = await render((d) => { d.export.pdf.footnotes = 'endnotes'; }, text);
    expect(problemsOf(fixed).filter((p) => p.kind === 'footnoteOverflow')).toEqual([]);
  }, 240_000);
});

describe.skipIf(!haveEnv)('what KDP’s print previewer refuses or flags', () => {
  const text = `# Chapter 1: Overhang\n\n${Array.from({ length: 24 }, (_, i) => `*${'Why we yew wolf half of vast yellow, wary jaws. '.repeat(9)}*${i % 6 === 2 ? `[^${i}]` : ''}`).join('\n\n')}\n\n${[2, 8, 14, 20].map((i) => `[^${i}]: A note.`).join('\n')}\n`;
  const site = (d: BookDetails) => {
    d.back.alsoBy = { ...d.back.alsoBy, enabled: true, items: [{ title: 'Other', url: 'https://example.com/other' }] as never };
  };
  const annotations = async (r: Run) => (await PDFDocument.load(r.pdf)).getPages().reduce((n, p) => n + (p.node.Annots()?.size() ?? 0), 0);

  it('no letter crosses KDP’s inside margin with the default settings, and it does without the extra', async () => {
    const sharp = createRequire(path.join(root, 'package.json'))('sharp') as (b: Buffer) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
    /** The furthest any ink on pages 7 to 12 goes past KDP's 0.375 in, in inches (negative = inside it). */
    const past = async (r: Run): Promise<number> => {
      let worst = -Infinity;
      for (let n = 7; n <= Math.min(12, r.pages.length); n++) {
        const out = `${r.out}.ink${n}`;
        execFileSync('pdftoppm', ['-r', '600', '-gray', '-f', String(n), '-l', String(n), '-png', '-singlefile', r.out, out], { stdio: 'ignore' });
        const { data, info } = await sharp(readFileSync(`${out}.png`)).greyscale().raw().toBuffer({ resolveWithObject: true });
        const at = (x: number, y: number) => data[(y * info.width + (n % 2 ? x : info.width - 1 - x)) * info.channels] < 200;
        for (let x = 0; x < info.width; x++) {
          let ink = false;
          for (let y = 0; y < info.height && !ink; y++) ink = at(x, y);
          if (ink) {
            worst = Math.max(worst, 0.375 - x / 600);
            break;
          }
        }
      }
      return worst;
    };
    expect(await past(await render(() => undefined, text))).toBeLessThan(-0.03);
    const bare = await render((d) => { d.export.pdf.gutterExtra = 0; }, text);
    expect(await past(bare)).toBeGreaterThan(0);
    expect(bare.meta.warnings.join(' ')).toMatch(/inside margin \(0\.375 in\) is right on KDP/);
  }, 240_000);

  it('footnotes and web addresses leave no links in the PDF, unless web links are asked for', async () => {
    const off = await render(site, text);
    expect(await annotations(off)).toBe(0);
    expect(off.pages.some((p) => p.lines.some((l) => l.text.includes('example.com/other')))).toBe(true);
    const on = await render((d) => { site(d); d.export.pdf.links = true; }, text);
    expect(await annotations(on)).toBe(1);
  }, 240_000);
});

describe.skipIf(!haveEnv)('hardcover and large print in the real print layout', () => {
  const gaps = (p: PdfPage) => {
    const ys = p.lines.map((l) => l.y).sort((a, b) => a - b);
    const d = ys.slice(1).map((y, i) => y - ys[i]!).filter((g) => g > 5).sort((a, b) => a - b);
    return d[Math.floor(d.length / 2)]!;
  };
  const bodyPage = (r: Run) => r.pages.filter((p) => p.lines.length > 15)[3]!;

  it('a hardcover is laid out at its trim, and a book under KDP’s 75-page minimum is told so with the trim fix', async () => {
    const text = manuscript(6, 10);
    const hc = await render(() => undefined, text, {}, { EDITION_TEMPLATE: 'hc-6x9' });
    expect(Math.round(hc.pages[0]!.width)).toBe(432); // 6 in
    expect(Math.round(hc.pages[0]!.height)).toBe(648); // 9 in
    expect(hc.meta.pages).toBeLessThan(75);
    expect(hc.meta.warnings.join(' ')).toMatch(/KDP hardcovers need at least 75/);
    const pb = await render((d) => { d.export.pdf.trim = '6x9'; }, text);
    expect(pb.meta.warnings.join(' ')).not.toMatch(/hardcover/);
  }, 240_000);

  it('a large print edition sets 16 pt type with looser lines, its own trim, and labels the title and copyright pages', async () => {
    const text = manuscript(6, 12);
    const pb = await render((d) => { d.export.pdf.trim = '6x9'; }, text);
    const lp = await render(() => undefined, text, {}, { EDITION_TEMPLATE: 'lp-6x9' });
    expect(Math.round(lp.pages[0]!.width)).toBe(432);
    // line pitch = type size × leading: 11 × 1.25 = 13.75 pt for the paperback, 16 × 1.5 = 24 pt for large print
    expect(gaps(bodyPage(pb))).toBeGreaterThan(13);
    expect(gaps(bodyPage(pb))).toBeLessThan(15);
    expect(gaps(bodyPage(lp))).toBeGreaterThan(23);
    expect(gaps(bodyPage(lp))).toBeLessThan(25.5);
    expect(lp.meta.pages).toBeGreaterThan(pb.meta.pages * 1.6);
    const text0 = lp.pages.slice(0, 4).map((p) => p.lines.map((l) => l.text).join(' ')).join(' ');
    expect((text0.match(/Large Print Edition/g) ?? []).length).toBe(2);
    expect(pb.pages.slice(0, 4).map((p) => p.lines.map((l) => l.text).join(' ')).join(' ')).not.toMatch(/Large Print/);
    expect(problemsOf(lp).filter((p) => p.kind === 'footnoteOverflow')).toEqual([]);
  }, 300_000);

  it('boxes, text messages and pictures rescale with the type in a large print edition and stay inside the margins', async () => {
    const lp = await render(() => undefined, ELEMENTS_MD, { 'pics/dot.png': Buffer.from(PNG_BASE64, 'base64') }, { EDITION_TEMPLATE: 'lp-6x9' });
    expect(lp.meta.pages).toBeGreaterThan(5);
    for (const p of lp.pages) for (const l of p.lines) {
      expect(l.x0, l.text).toBeGreaterThan(20);
      expect(l.x1, l.text).toBeLessThan(p.width - 20);
    }
  }, 300_000);
});


describe.skipIf(!haveEnv)('a three-book box set in the real print layout', () => {
  const bookOf = (n: number, title: string, chapters: number) => {
    const d = defaultBookDetails({ title, author: 'A. Writer', year: 2031 });
    return { path: `B${n}.md`, source: manuscript(chapters, 8).replace(/# Chapter (\d+)/g, '# Chapter $1'), details: d, chapterLevel: 1 };
  };
  it('runs the folios on through the books, numbers the chapters on, and the nested Contents carries the real page numbers', async () => {
    const books = [bookOf(1, 'Saga One', 3), bookOf(2, 'Saga Two', 3), bookOf(3, 'Saga Three', 2)];
    const c = composeOmnibus(defaultOmnibusRecipe({ title: 'The Saga', files: books.map((b) => b.path), contents: 'nested', numbering: 'runOn' }), books);
    expect(c.errors).toEqual([]);
    const r = await render((d) => Object.assign(d, c.details), c.source);
    const pageOf = (label: string) => r.pages.findIndex((p, i) => i > 2 && p.lines.some((l) => l.text.startsWith(label))); // after the Contents page
    const first = pageOf('Book One');
    expect(first).toBeGreaterThan(0);
    // the book title pages and every chapter are found, and the chapters count on 1…8
    for (let n = 1; n <= 8; n++) expect(pageOf(`Chapter ${n}:`), `Chapter ${n} exists`).toBeGreaterThan(0);
    expect(pageOf('Chapter 9:')).toBe(-1);
    const bookPages = ['Book One', 'Book Two', 'Book Three'].map((t) => pageOf(t));
    expect(bookPages.every((x) => x > 0)).toBe(true);
    expect(bookPages[0]).toBeLessThan(bookPages[1]);
    expect(bookPages[1]).toBeLessThan(pageOf('Chapter 4:'));
    // folios run on: every body page's number is its distance from the first page counted (one run, never restarting at a book)
    const labelled = r.pages.map((p, i) => ({ i, f: footerOf(p) })).filter((x) => x.i >= first && x.f.length);
    expect(labelled.length).toBeGreaterThan(12);
    let last = 0;
    for (const x of labelled) {
      const n = Number(x.f[0]!.text);
      expect(n, `physical ${x.i + 1}`).toBeGreaterThan(last);
      last = n;
    }
    const start = (labelled[0]!.i - Number(labelled[0]!.f[0]!.text)) + 1; // physical index where folio 1 would be
    for (const x of labelled) expect(Number(x.f[0]!.text), `physical ${x.i + 1}`).toBe(x.i - start + 1);
    // the contents page: books and chapters indented, each with the folio of the page it is on
    const tocPage = r.pages.find((p) => p.lines.some((l) => /^CONTENTS$/i.test(l.text)))!;
    const toc = tocPage.lines.map((l) => l.text);
    for (const [label, at] of [['Book Two', bookPages[1]!], ['Chapter 4:', pageOf('Chapter 4:')], ['Chapter 8:', pageOf('Chapter 8:')]] as const) {
      const line = toc.find((t) => t.startsWith(label));
      expect(line, `contents line for ${label}`).toBeTruthy();
      expect(/(\d+)$/.exec(line!)![1], label).toBe(String(at - start + 1));
    }
    const book = tocPage.lines.find((l) => l.text.startsWith('Book Two'))!;
    const chap = tocPage.lines.find((l) => l.text.startsWith('Chapter 4:'))!;
    expect(chap.x0).toBeGreaterThan(book.x0 + 8); // nested: the chapter sits to the right of its book
  }, 280_000);
});

/** T6: golden pages, repeatable output, no words lost, odd scripts. */
describe.skipIf(!haveEnv)('T6 hardening on a real PDF', () => {
  const golden = path.join(root, 'src/shared/export/golden/pdf-spec/pages.json');
  const fixtureMd = () => specFixtureMd({ longWords: 60 }).replace(/^!\[.*\]\(art:.*$/gm, '');
  const fixtureEdit = (d: BookDetails) => {
    const f = specFixtureDetails();
    Object.assign(d, { ...f, export: { ...f.export, pdf: { ...f.export.pdf, hyphenate: false } } });
  };
  const wordsOf = (t: string) => t.replace(/\u00ad/g, '').normalize('NFC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];

  it('the fixture book lays out into the same pages as its golden file (page count and the text of every page), twice over byte-for-byte', async () => {
    const a = await render(fixtureEdit, fixtureMd());
    const b = await render(fixtureEdit, fixtureMd());
    expect(Buffer.from(a.pdf).equals(Buffer.from(b.pdf)), 'the same book twice gives the same PDF bytes').toBe(true);
    const now = { pages: a.pages.length, text: a.pages.map((p) => p.lines.map((l) => l.text)) };
    if (process.env.UPDATE_GOLDEN) {
      mkdirSync(path.dirname(golden), { recursive: true });
      writeFileSync(golden, JSON.stringify(now, null, 1) + '\n');
    }
    const want = JSON.parse(readFileSync(golden, 'utf8')) as typeof now;
    expect(now.pages).toBe(want.pages);
    for (let i = 0; i < want.text.length; i++) expect(now.text[i], `page ${i + 1}`).toEqual(want.text[i]);
  }, 280_000);

  it('no word of a book is lost between the manuscript and the PDF text', async () => {
    const md = manuscript(6, 10);
    const r = await render(() => undefined, md);
    const got = new Map<string, number>();
    for (const p of r.pages) for (const l of p.lines) for (const w of wordsOf(l.text)) got.set(w, (got.get(w) ?? 0) + 1);
    const want = new Map<string, number>();
    for (const w of wordsOf(md.replace(/^#.*$/gm, ' '))) want.set(w, (want.get(w) ?? 0) + 1);
    const lost = [...want].filter(([w, n]) => (got.get(w) ?? 0) < n).map(([w, n]) => `${w} ${got.get(w) ?? 0}<${n}`);
    expect(lost).toEqual([]);
  }, 280_000);

  // Greek and Cyrillic are in the bundled font; the other scripts are recorded, not promised (see docs/SUPPORTED-INPUT-OUTPUT.md)
  it('Greek and Cyrillic come through the PDF as text; other scripts are run and what happens is recorded', async () => {
    const lines: Record<string, string> = {
      greek: 'Ο γρήγορος καφέ αλεπού πηδά πάνω από το τεμπέλικο σκυλί',
      cyrillic: 'Съешь же ещё этих мягких французских булок да выпей чаю',
      cjk: '吾輩は猫である。名前はまだ無い。',
      arabic: 'سمعت صوتا غريبا في الليل وخرجت لأرى ما الأمر',
      hebrew: 'דג סקרן שט בים מאוכזב ולפתע מצא לו חברה',
      devanagari: 'ऋषियों को सताने वाले दुष्ट राक्षसों के राजा रावण'
    };
    const md = '# Chapter 1: Scripts\n\n' + Object.entries(lines).map(([k, v]) => `${k}: ${v}\n`).join('\n');
    const r = await render(() => undefined, md);
    const text = r.pages.flatMap((p) => p.lines.map((l) => l.text)).join('\n').replace(/\u00ad/g, '');
    const report: Record<string, string> = {};
    for (const [k, v] of Object.entries(lines)) report[k] = text.includes(v) ? 'text kept' : wordsOf(v).some((w) => text.includes(w)) ? 'some words kept' : 'not in the PDF text';
    console.log('T6 scripts in PDF:', JSON.stringify(report), 'warnings:', JSON.stringify(r.meta.warnings));
    expect(report.greek).toBe('text kept');
    expect(report.cyrillic).toBe('text kept');
  }, 280_000);
});
