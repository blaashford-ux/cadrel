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

export interface PdfResult {
  bytes: Uint8Array;
  pages: number;
  gutter: number;
  warnings: string[];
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
      const layout: PrintLayout = { trimKey: s.trim, gutter, outer: s.outerMargin, top: s.topMargin, bottom: s.bottomMargin };
      const r = await buildChunkedPdf(book, layout, { fontCss, scripts, ...(signal ? { signal } : {}), onProgress: (p) => onProgress({ stage: 'laying-out', page: p.pages, pass }) });
      onProgress({ stage: 'printing', pass });
      return { output: r.pdf, pages: r.pages };
    }
  });

  const warnings: string[] = [];
  if (result.pages < KDP_MIN_PAGES) warnings.push(`The interior is ${result.pages} pages; KDP paperbacks need at least ${KDP_MIN_PAGES}.`);
  if (result.pages > KDP_MAX_PAGES) warnings.push(`The interior is ${result.pages} pages; KDP's maximum is ${KDP_MAX_PAGES}.`);
  if (s.gutter !== 'auto' && result.gutter < 0.375) warnings.push('The inside margin is narrower than KDP recommends (0.375 in minimum).');
  return { bytes: new Uint8Array(result.output), pages: result.pages, gutter: result.gutter, warnings };
}

export interface PreviewResult {
  /** PNG images of the requested pages, in the order asked. */
  images: Uint8Array[];
  /** Pages in the whole layout. */
  pages: number;
}

/** Lays the book out once and returns PNG images of chosen pages (1-based; default the first). Runs in the Electron main process. */
export async function buildPrintPreview(book: BookBuild, resources: PdfResources, want: number[] = [1], signal?: AbortSignal): Promise<PreviewResult> {
  const s = book.settings.pdf;
  const [fontCss, paged] = await Promise.all([loadBookFontCssFor(resources, book), fs.readFile(resources.pagedJsPath, 'utf8')]);
  const scripts = `<script>window.PagedConfig = { auto: false };</script>\n<script>${paged.replace(/<\/script/gi, '<\\/script')}</script>`;
  const gutter = s.gutter === 'auto' ? 0.5 : s.gutter;
  const layout: PrintLayout = { trimKey: s.trim, gutter, outer: s.outerMargin, top: s.topMargin, bottom: s.bottomMargin };
  const html = buildPrintHtml(book, layout, { fontCss, scripts });
  const win = new BrowserWindow({ show: false, width: 1000, height: 1400, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false, spellcheck: false, offscreen: true } });
  win.webContents.setFrameRate(60);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cadrel-preview-'));
  const stop = () => !win.isDestroyed() && win.destroy();
  signal?.addEventListener('abort', stop);
  try {
    const file = path.join(dir, 'book.html');
    await fs.writeFile(file, html);
    await win.loadFile(file);
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    const pages: number = await win.webContents.executeJavaScript(
      `window.PagedPolyfill.preview().then(() => window.__cadrelWritePostLayout(${JSON.stringify(book.chapters[0].id)}, ${JSON.stringify(postLayoutConfig(book))}))`
    );
    const images: Uint8Array[] = [];
    for (const n of want.map((x) => Math.min(Math.max(1, Math.floor(x)), Math.max(1, pages))).slice(0, 12)) {
      const rect: { x: number; y: number; width: number; height: number } = await win.webContents.executeJavaScript(
        `(() => { const el = document.querySelectorAll('.pagedjs_page')[${n - 1}]; el.scrollIntoView({ block: 'start' }); const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.ceil(r.width), height: Math.ceil(r.height) }; })()`
      );
      await new Promise((r) => setTimeout(r, 150));
      // the whole viewport, then the page cut out of it (a rectangle outside what has painted is an error in offscreen mode)
      const shot = await win.webContents.capturePage();
      const size = shot.getSize();
      const f = size.width / 1000; // the picture may be scaled against the window's CSS pixels
      const cut = shot.crop({ x: Math.max(0, Math.round(rect.x * f)), y: Math.max(0, Math.round(rect.y * f)), width: Math.max(1, Math.min(size.width, Math.round(rect.width * f))), height: Math.max(1, Math.min(size.height, Math.round(rect.height * f))) });
      images.push(new Uint8Array(cut.toPNG()));
    }
    return { images, pages };
  } finally {
    signal?.removeEventListener('abort', stop);
    stop();
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
