import { resolveTweaks } from '../../src/shared/export/printTweaks';
import type { PrintProblem } from '../../src/shared/export/printProblems';
import type { PrintTweak } from '../../src/shared/export/model';
import { BrowserWindow } from 'electron';
import { buildChunkedPdf, type LayoutCache } from './printChunks';
import type { PageBlock } from '../../src/shared/export/structure';
import { designFontFamilies } from '../../src/shared/export/design';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BookBuild } from '../../src/shared/export/assemble';
import { bundledFont, fontFaceCss, fontFiles, headingFamily, setLibraryFonts, type BundledFont } from '../../src/shared/export/fonts';
import { fontCoverage, type Ranges } from '../../src/shared/export/fontCoverage';
import { layoutWithGutter } from '../../src/shared/export/gutter';
import type { PrintLayout } from '../../src/shared/export/printHtml';
import { estimatePages, gutterForPages, HARDCOVER_TRIM_KEYS, pageLimits, trimByKey } from '../../src/shared/export/trim';

/** Where the print pipeline finds its bundled files. */
export interface PdfResources {
  /** Folder holding one sub-folder of .ttf files per bundled font family. */
  fontsDir: string;
  /** Path to Paged.js's paged.polyfill.js. */
  pagedJsPath: string;
  /** The Studio font library's families, when there is one: set for the printing process before the fonts are read. */
  libraryFonts?: () => Promise<BundledFont[]>;
  /** The app's version, written into the PDF's producer. */
  appVersion?: string;
}

export interface PdfProgress {
  stage: 'preparing' | 'laying-out' | 'printing';
  /** Pages laid out so far (only during 'laying-out'). */
  page?: number;
  /** Which layout pass this is (the gutter may need a second pass). */
  pass?: number;
}

/** The bleed KDP asks for, in inches, on the top, bottom and outer edges. */
export const BLEED_IN = 0.125;

export interface PdfResult {
  bytes: Uint8Array;
  pages: number;
  gutter: number;
  warnings: string[];
  /** What the layout found wrong on the pages (widows, stacked hyphens, overflow…), with the fixes on offer. */
  problems: PrintProblem[];
  /** Print tweaks whose paragraph has changed: listed, not applied. */
  staleTweaks: PrintTweak[];
}

/**
 * @font-face rules with the font files inlined, so the page needs no file access. Only the bundled
 * families need this; any other family is an installed font that Chromium finds by name (and embeds).
 */
export async function loadFontCss(fontsDir: string, family: string): Promise<string> {
  const bundled = bundledFont(family);
  if (!bundled) return '';
  const data = new Map<string, string>();
  for (const f of fontFiles(bundled)) data.set(f.file, (await fs.readFile(path.join(bundled.library?.dir ?? path.join(fontsDir, bundled.slug), f.file))).toString('base64'));
  return fontFaceCss(bundled, (f) => `data:font/${f.format === 'opentype' ? 'otf' : 'ttf'};base64,${data.get(f.file)}`);
}

/** The book's face rules, after the Studio font library is made known to this process. */
/** The characters the book's body font can draw, read from its file (null for an installed font, whose file is not read). */
export async function bodyFontCoverage(resources: PdfResources, family: string): Promise<Ranges | null> {
  const b = bundledFont(family);
  const f = b ? fontFiles(b).find((x) => x.style === 'normal') ?? fontFiles(b)[0] : undefined;
  if (!b || !f) return null;
  try {
    return fontCoverage(new Uint8Array(await fs.readFile(path.join(b.library?.dir ?? path.join(resources.fontsDir, b.slug), f.file))));
  } catch {
    return null;
  }
}

async function loadBookFontCssFor(resources: PdfResources, book: BookBuild): Promise<string> {
  if (resources.libraryFonts) setLibraryFonts(await resources.libraryFonts().catch(() => []));
  return loadBookFontCss(resources.fontsDir, book.settings.pdf, designFontFamilies(book.settings.design));
}

/** Face rules for the body font and, when it is a different bundled family, the heading font. */
export async function loadBookFontCss(fontsDir: string, s: { font: string; headingFont?: string }, extra: readonly string[] = []): Promise<string> {
  const families = [...new Set([s.font, headingFamily(s), ...extra].map((f) => f.toLowerCase()))];
  const parts = await Promise.all(families.map((f) => loadFontCss(fontsDir, f)));
  return parts.filter(Boolean).join('\n');
}

/** Builds the KDP print-interior PDF for a book. Runs in the Electron main process. */
export async function buildPrintPdf(
  book: BookBuild,
  resources: PdfResources,
  onProgress: (p: PdfProgress) => void = () => undefined,
  signal?: AbortSignal
): Promise<PdfResult> {
  const s = book.settings.pdf;
  const s2 = book.settings;
  const trim = trimByKey(s.trim);
  onProgress({ stage: 'preparing' });
  const [fontCss, paged, coverage] = await Promise.all([loadBookFontCssFor(resources, book), fs.readFile(resources.pagedJsPath, 'utf8'), bodyFontCoverage(resources, book.settings.pdf.font)]);
  const scripts = `<script>window.PagedConfig = { auto: false };</script>\n<script>${paged.replace(/<\/script/gi, '<\\/script')}</script>`;

  const estimate = estimatePages({
    words: book.totalWords,
    chapters: book.chapters.length,
    trim,
    fontSize: s.fontSize,
    outerMargin: s.outerMargin,
    topMargin: s.topMargin,
    bottomMargin: s.bottomMargin,
    frontPages: book.front.length * 2 + 2
  });

  let pass = 0;
  const result = await layoutWithGutter({
    auto: s.gutter === 'auto',
    manualGutter: s.gutter === 'auto' ? 0 : s.gutter,
    estimatedPages: estimate,
    render: async (gutter) => {
      pass++;
      const layout: PrintLayout = { trimKey: s.trim, gutter, outer: s.outerMargin, top: s.topMargin, bottom: s.bottomMargin, bleed: s.bleed ? BLEED_IN : 0 };
      const r = await buildChunkedPdf(book, layout, { fontCss, scripts, coverage, ...(resources.appVersion ? { appVersion: resources.appVersion } : {}), ...(signal ? { signal } : {}), onProgress: (p) => onProgress({ stage: 'laying-out', page: p.pages, pass }) });
      onProgress({ stage: 'printing', pass });
      return { output: r, pages: r.pages };
    }
  });

  const warnings: string[] = [];
  const hard = book.target?.hardcover === true;
  const limits = pageLimits(hard ? 'hardcover' : 'paperback');
  const noun = hard ? 'hardcovers' : 'paperbacks';
  if (result.pages < limits.min) warnings.push(`The interior is ${result.pages} pages; KDP ${noun} need at least ${limits.min}.`);
  if (result.pages > limits.max) warnings.push(`The interior is ${result.pages} pages; KDP's maximum for ${noun} is ${limits.max}.`);
  if (hard && !HARDCOVER_TRIM_KEYS.includes(s.trim)) warnings.push(`KDP doesn't offer a ${trim.label} hardcover. Its hardcover sizes are ${HARDCOVER_TRIM_KEYS.map((k) => trimByKey(k).label).join(', ')}.`);
  if (!hard && s.trim === '8.25x11') warnings.push('KDP offers 8.25 × 11 in only as a hardcover.');
  if (s.gutter !== 'auto' && result.gutter < 0.375) warnings.push('The inside margin is narrower than KDP recommends (0.375 in minimum).');
  const stale = resolveTweaks(book.chapters, s2.printTweaks, book.edition ?? '').stale;
  for (const t of stale) warnings.push(`A print tweak on “${t.chapter}” (“${t.quote.slice(0, 40)}…”) no longer matches its paragraph, so it was not applied.`);
  return { bytes: new Uint8Array(result.output.pdf), pages: result.pages, gutter: result.gutter, warnings, problems: result.output.problems, staleTweaks: stale };
}

export interface PreviewResult {
  /** PNG images of the requested pages, in the order asked. */
  images: Uint8Array[];
  /** Pages in the whole layout. */
  pages: number;
  /** The first page each block is on (`chapterId#block`, -1 the heading). */
  where: Record<string, number>;
  /** What the layout found wrong, with fixes on offer. */
  problems: PrintProblem[];
  /** Print tweaks whose paragraph has changed: listed, not applied. */
  staleTweaks: PrintTweak[];
}

/** What earlier previews laid out, and each book's last page count: an edit then lays out only what it changed. */
const previewLayouts: LayoutCache = new Map();
const previewPages = new Map<string, number>();

/**
 * Lays the book out chunk by chunk (the same layout the PDF prints) and returns PNG images of chosen pages (1-based; default the first).
 * `onImage` hears each picture as soon as its chunk is laid out, so the first spreads show while the rest of the book is still being laid out.
 * Runs in the Electron main process.
 */
export async function buildPrintPreview(
  book: BookBuild,
  resources: PdfResources,
  want: number[] = [1],
  signal?: AbortSignal,
  onImage?: (page: number, png: Uint8Array, blocks: PageBlock[]) => void,
  /** `draft`: one layout pass at the estimated margin and no checks (quicker, and not the book's final pagination); `proof`: as the PDF is made. */
  mode: 'draft' | 'proof' = 'proof'
): Promise<PreviewResult> {
  const s = book.settings.pdf;
  const [fontCss, paged, coverage] = await Promise.all([loadBookFontCssFor(resources, book), fs.readFile(resources.pagedJsPath, 'utf8'), bodyFontCoverage(resources, book.settings.pdf.font)]);
  const scripts = `<script>window.PagedConfig = { auto: false };</script>\n<script>${paged.replace(/<\/script/gi, '<\\/script')}</script>`;
  const trim = trimByKey(s.trim);
  const estimate = estimatePages({ words: book.totalWords, chapters: book.chapters.length, trim, fontSize: s.fontSize, outerMargin: s.outerMargin, topMargin: s.topMargin, bottomMargin: s.bottomMargin, frontPages: book.front.length * 2 + 2 });
  // the last proof's length picks the inside margin, so a draft and its proof share one layout instead of each making its own
  const bookKey = JSON.stringify([book.meta.title, book.meta.author, book.edition ?? '', s.trim, s.fontSize]);
  const likely = previewPages.get(bookKey) ?? estimate;
  const pages = [...new Set(want.map((x) => Math.max(1, Math.floor(x))))].slice(0, 12);
  let got = new Map<number, Uint8Array>();
  let where: Record<string, number> = {};
  // the same gutter search as the PDF, so the preview has the PDF's page count; a second pass (a book near a gutter threshold) replaces the pictures
  const r = await layoutWithGutter({
    auto: s.gutter === 'auto' && mode === 'proof',
    manualGutter: s.gutter === 'auto' ? gutterForPages(likely) : s.gutter,
    estimatedPages: likely,
    render: async (gutter) => {
      got = new Map();
      where = {};
      const myWhere = where;
      const mine = got;
      const layout: PrintLayout = { trimKey: s.trim, gutter, outer: s.outerMargin, top: s.topMargin, bottom: s.bottomMargin, bleed: s.bleed ? BLEED_IN : 0 };
      const out = await buildChunkedPdf(book, layout, { fontCss, scripts, ...(resources.appVersion ? { appVersion: resources.appVersion } : {}), ...(signal ? { signal } : {}), ...(mode === 'draft' ? { draft: true } : {}), cache: previewLayouts, capture: { pages, onWhere: (w) => Object.assign(myWhere, w), onImage: (n, png, blocks) => { mine.set(n, png); onImage?.(n, png, blocks); } } });
      return { output: out, pages: out.pages };
    }
  });
  if (mode === 'proof') previewPages.set(bookKey, r.pages);
  // a page past the end shows the last one, as before
  const images = want.slice(0, 12).map((n) => {
    const k = Math.min(Math.max(1, Math.floor(n)), Math.max(1, r.pages));
    return got.get(k) ?? got.get(Math.max(1, ...[...got.keys()])) ?? new Uint8Array(0);
  });
  return { images, pages: r.pages, where, problems: r.output.problems, staleTweaks: resolveTweaks(book.chapters, book.settings.printTweaks, book.edition ?? '').stale };
}
