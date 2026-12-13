import { resolveTweaks } from '../../src/shared/export/printTweaks';
import type { PrintProblem } from '../../src/shared/export/printProblems';
import type { PrintTweak } from '../../src/shared/export/model';
import { BrowserWindow } from 'electron';
import { buildChunkedPdf } from './printChunks';
import { designFontFamilies } from '../../src/shared/export/design';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BookBuild } from '../../src/shared/export/assemble';
import { bundledFont, fontFaceCss, fontFiles, headingFamily, setLibraryFonts, type BundledFont } from '../../src/shared/export/fonts';
import { layoutWithGutter } from '../../src/shared/export/gutter';
import { buildPrintHtml, postLayoutConfig, type PrintLayout } from '../../src/shared/export/printHtml';
import { estimatePages, KDP_MAX_PAGES, KDP_MIN_PAGES, trimByKey } from '../../src/shared/export/trim';

/** Where the print pipeline finds its bundled files. */
export interface PdfResources {
  /** Folder holding one sub-folder of .ttf files per bundled font family. */
  fontsDir: string;
  /** Path to Paged.js's paged.polyfill.js. */
  pagedJsPath: string;
  /** The Studio font library's families, when there is one: set for the printing process before the fonts are read. */
  libraryFonts?: () => Promise<BundledFont[]>;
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

interface Rendered {
  pdf: Buffer;
  pages: number;
}

/** Lays out one HTML document with Paged.js in a hidden window and prints it to PDF. */
async function renderHtml(
  html: string,
  post: { firstBodyId: string; config: unknown },
  onProgress: (p: PdfProgress) => void,
  pass: number,
  signal?: AbortSignal
): Promise<Rendered> {
  const win = new BrowserWindow({
    show: false,
    width: 1000,
    height: 1400,
    // Offscreen rendering keeps producing frames. A merely hidden window gets none, and Paged.js waits
    // on animation frames between pages (laying out a book took ~1 s per page instead of ~20 ms).
    webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false, spellcheck: false, offscreen: true }
  });
  win.webContents.setFrameRate(60);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cadrel-print-'));
  let poll: NodeJS.Timeout | undefined;
  // Destroying a window leaves its pending executeJavaScript/printToPDF promises unresolved, so
  // every await below is raced against this one, which rejects on cancel.
  let abort = () => undefined as void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => {
      if (!win.isDestroyed()) win.destroy();
      reject(new Error('cancelled'));
    };
  });
  cancelled.catch(() => undefined); // never an unhandled rejection
  const guard = <T,>(p: Promise<T>): Promise<T> => Promise.race([p, cancelled]);
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);
  try {
    const file = path.join(dir, 'book.html');
    await fs.writeFile(file, html);
    await guard(win.loadFile(file));
    await guard(win.webContents.executeJavaScript('document.fonts.ready.then(() => true)'));

    poll = setInterval(() => {
      if (win.isDestroyed()) return;
      win.webContents
        .executeJavaScript('document.querySelectorAll(".pagedjs_page").length')
        .then((n: number) => onProgress({ stage: 'laying-out', page: n, pass }))
        .catch(() => undefined);
    }, 400);
    const pages: number = await guard(
      win.webContents.executeJavaScript(
        `window.PagedPolyfill.preview().then(() => window.__cadrelWritePostLayout(${JSON.stringify(post.firstBodyId)}, ${JSON.stringify(post.config)}))`
      )
    );
    clearInterval(poll);
    onProgress({ stage: 'printing', pass });
    const pdf = await guard(win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: false, margins: { top: 0, bottom: 0, left: 0, right: 0 } }));
    return { pdf, pages };
  } finally {
    if (poll) clearInterval(poll);
    signal?.removeEventListener('abort', abort);
    if (!win.isDestroyed()) win.destroy();
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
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
  const [fontCss, paged] = await Promise.all([loadBookFontCssFor(resources, book), fs.readFile(resources.pagedJsPath, 'utf8')]);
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
      const r = await buildChunkedPdf(book, layout, { fontCss, scripts, ...(signal ? { signal } : {}), onProgress: (p) => onProgress({ stage: 'laying-out', page: p.pages, pass }) });
      onProgress({ stage: 'printing', pass });
      return { output: r, pages: r.pages };
    }
  });

  const warnings: string[] = [];
  if (result.pages < KDP_MIN_PAGES) warnings.push(`The interior is ${result.pages} pages; KDP paperbacks need at least ${KDP_MIN_PAGES}.`);
  if (result.pages > KDP_MAX_PAGES) warnings.push(`The interior is ${result.pages} pages; KDP's maximum is ${KDP_MAX_PAGES}.`);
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
  /** What the layout found wrong, with fixes on offer. */
  problems: PrintProblem[];
  /** Print tweaks whose paragraph has changed: listed, not applied. */
  staleTweaks: PrintTweak[];
}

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
  onImage?: (page: number, png: Uint8Array) => void
): Promise<PreviewResult> {
  const s = book.settings.pdf;
  const [fontCss, paged] = await Promise.all([loadBookFontCssFor(resources, book), fs.readFile(resources.pagedJsPath, 'utf8')]);
  const scripts = `<script>window.PagedConfig = { auto: false };</script>\n<script>${paged.replace(/<\/script/gi, '<\\/script')}</script>`;
  const trim = trimByKey(s.trim);
  const estimate = estimatePages({ words: book.totalWords, chapters: book.chapters.length, trim, fontSize: s.fontSize, outerMargin: s.outerMargin, topMargin: s.topMargin, bottomMargin: s.bottomMargin, frontPages: book.front.length * 2 + 2 });
  const pages = [...new Set(want.map((x) => Math.max(1, Math.floor(x))))].slice(0, 12);
  let got = new Map<number, Uint8Array>();
  // the same gutter search as the PDF, so the preview has the PDF's page count; a second pass (a book near a gutter threshold) replaces the pictures
  const r = await layoutWithGutter({
    auto: s.gutter === 'auto',
    manualGutter: s.gutter === 'auto' ? 0 : s.gutter,
    estimatedPages: estimate,
    render: async (gutter) => {
      got = new Map();
      const mine = got;
      const layout: PrintLayout = { trimKey: s.trim, gutter, outer: s.outerMargin, top: s.topMargin, bottom: s.bottomMargin, bleed: s.bleed ? BLEED_IN : 0 };
      const out = await buildChunkedPdf(book, layout, { fontCss, scripts, ...(signal ? { signal } : {}), capture: { pages, onImage: (n, png) => { mine.set(n, png); onImage?.(n, png); } } });
      return { output: out, pages: out.pages };
    }
  });
  // a page past the end shows the last one, as before
  const images = want.slice(0, 12).map((n) => {
    const k = Math.min(Math.max(1, Math.floor(n)), Math.max(1, r.pages));
    return got.get(k) ?? got.get(Math.max(1, ...[...got.keys()])) ?? new Uint8Array(0);
  });
  return { images, pages: r.pages, problems: r.output.problems, staleTweaks: resolveTweaks(book.chapters, book.settings.printTweaks, book.edition ?? '').stale };
}
