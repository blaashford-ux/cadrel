import type { PageBlock } from '../../src/shared/export/structure';
import { createHash } from 'node:crypto';
import { BrowserWindow, nativeImage } from 'electron';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { applyPrintFacts, cleanAnnotations, newPrintDocument } from './pdfFacts';
import type { BookBuild } from '../../src/shared/export/assemble';
import { buildChunkHtml, headsFor, numberingOf, printSections, type PrintLayout, type PrintSection } from '../../src/shared/export/printHtml';
import { problemsFor, type PrintProblem, type RawProblem } from '../../src/shared/export/printProblems';
import { labelsFor, placeChunks, placeNext, type ChunkCount, type PlacedChunk, type Placement } from '../../src/shared/export/printPlan';
import { trimByKey } from '../../src/shared/export/trim';
import { NO_GLYPH_RANGES, type Ranges } from '../../src/shared/export/fontCoverage';

/**
 * The chunked print layout (FORMAT-PLAN.md, F4). Every section that opens a page (a chapter, the Contents, a title page…) is laid out by
 * Paged.js in its own hidden window, several at once; folios, running heads and Contents numbers are then written from every chunk's page
 * count, and the chunks are printed in order and joined into one PDF. The preview reads the same layout, so it matches the PDF page for page.
 */

export interface ChunkProgress {
  /** Chunks whose layout is finished, and the chunks there are. */
  done: number;
  of: number;
  /** Pages laid out so far. */
  pages: number;
}

export interface ChunkEnv {
  fontCss: string;
  scripts: string;
  signal?: AbortSignal;
  onProgress?: (p: ChunkProgress) => void;
  /** The app's version, written into the PDF's producer. */
  appVersion?: string;
  /** The characters the book's body font can draw; a character outside it is reported. Null when the font's file can't be read (an installed font). */
  coverage?: Ranges | null;
  /** Windows laid out at once (default: by the number of processors, 2 to 4). */
  concurrency?: number;
  /** Preview mode: instead of printing, take pictures of these pages (1-based, of the whole book) and call `onImage` for each as soon as it is ready. */
  capture?: { pages: number[]; onImage?: (page: number, png: Uint8Array, blocks: PageBlock[]) => void; /** The first page each block is on (key `chapterId#block`; -1 is the heading), for a chunk. */ onWhere?: (where: Record<string, number>) => void };
  /** A draft preview: the checks are not run (a draft is not a proof). */
  draft?: boolean;
  /** Preview mode: what earlier layouts found, so a section that is unchanged and shows none of the pages wanted is not laid out again. */
  cache?: LayoutCache;
}

/** What one section's layout found: everything the preview needs from it apart from pictures. */
export interface SectionLayout {
  pages: number;
  raw: RawProblem[];
  /** Each block on the section's pages, and the first of them (0-based) it is on. */
  where: [number, number][];
}
export type LayoutCache = Map<string, SectionLayout>;
/** Sections kept: several books' worth, at two gutters each. */
const CACHE_LIMIT = 2000;

const concurrencyDefault = () => Math.min(4, Math.max(2, os.cpus().length - 1));

/** An open, laid-out chunk. */
interface Laid {
  win: BrowserWindow;
  dir: string;
  pages: number;
}

async function layoutChunk(book: BookBuild, layout: PrintLayout, env: ChunkEnv, section: PrintSection, verso: boolean): Promise<Laid> {
  if (env.signal?.aborted) throw new Error('cancelled');
  const win = new BrowserWindow({ show: false, width: 1000, height: 1400, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false, spellcheck: false, offscreen: true } });
  win.webContents.setFrameRate(60);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cadrel-chunk-'));
  try {
    const file = path.join(dir, 'chunk.html');
    await fs.writeFile(file, buildChunkHtml(book, layout, env, section, verso));
    await win.loadFile(file);
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    // a black-and-white interior has greyscale pictures: converted before layout, so the layout and the print agree
    if (book.settings.pdf.colour === 'bw' && section.html.includes('<img')) await win.webContents.executeJavaScript('window.__cadrelWriteGrey()');
    // Paged.js stamps footnote anchors with ids made from the clock and Math.random; seeding both from the section's id keeps one book's PDF the same bytes each time
    const seed = createHash('sha1').update(section.id).digest().readUInt32LE(0);
    await win.webContents.executeJavaScript(`window.__cadrelSeedPaged(${seed})`);
    const total: number = await win.webContents.executeJavaScript('window.PagedPolyfill.preview().then(() => { window.__cadrelUnseedPaged(); return window.__cadrelWriteCount(); })');
    return { win, dir, pages: total - (verso ? 1 : 0) };
  } catch (e) {
    await dispose({ win, dir, pages: 0 });
    throw e;
  }
}

/** A picture of page `index` (0-based) of the window's Paged.js layout. */
async function shoot(win: BrowserWindow, index: number): Promise<Uint8Array> {
  const rect: { x: number; y: number; width: number; height: number } = await win.webContents.executeJavaScript(
    `(() => { const el = document.querySelectorAll('.pagedjs_page')[${index}]; el.scrollIntoView({ block: 'start' }); const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.ceil(r.width), height: Math.ceil(r.height) }; })()`
  );
  await new Promise((r) => setTimeout(r, 120));
  // the whole viewport, then the page cut out of it (a rectangle outside what has painted is an error in offscreen mode)
  const shot = await win.webContents.capturePage();
  const size = shot.getSize();
  const f = size.width / 1000; // the picture may be scaled against the window's CSS pixels
  const cut = shot.crop({ x: Math.max(0, Math.round(rect.x * f)), y: Math.max(0, Math.round(rect.y * f)), width: Math.max(1, Math.min(size.width, Math.round(rect.width * f))), height: Math.max(1, Math.min(size.height, Math.round(rect.height * f))) });
  return new Uint8Array(cut.toPNG());
}

/** A white page at trim size (96 px to the inch), for the blank page a recto chapter leaves behind it. */
async function blankPng(w: number, h: number): Promise<Uint8Array> {
  const W = Math.round(w * 96), H = Math.round(h * 96);
  const buf = Buffer.alloc(W * H * 4, 255);
  return new Uint8Array(nativeImage.createFromBitmap(buf, { width: W, height: H }).toPNG());
}

async function dispose(l: Laid): Promise<void> {
  if (!l.win.isDestroyed()) l.win.destroy();
  await fs.rm(l.dir, { recursive: true, force: true }).catch(() => undefined);
}

const sortProblems = (p: PrintProblem[]): PrintProblem[] => [...p].sort((a, b) => a.page - b.page);

const counts = (sections: PrintSection[], pages: number[]): ChunkCount[] => sections.map((s, i) => ({ id: s.id, kind: s.kind, recto: s.recto, opener: s.opener, ...(s.noHead ? { noHead: true } : {}), pages: pages[i] }));

export interface ChunkedResult {
  pdf: Uint8Array;
  pages: number;
  placement: Placement;
  /** What the layout found wrong on its pages, in page order. */
  problems: PrintProblem[];
}

/** Runs `n` jobs `limit` at a time, in index order, calling `settle(i, result)` for each as it finishes. */
async function pool<T>(n: number, limit: number, job: (i: number) => Promise<T>, settle: (i: number, r: T) => void): Promise<void> {
  let next = 0;
  let failed: unknown = null;
  const worker = async () => {
    while (!failed) {
      const i = next++;
      if (i >= n) return;
      try {
        settle(i, await job(i));
      } catch (e) {
        failed = failed ?? e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, n) }, worker));
  if (failed) throw failed;
}

/**
 * Lays the book out chunk by chunk and returns the placement (page counts and positions) only: what the preview and the page estimate use.
 * Every window is closed again; nothing is printed.
 */
export async function layoutPlacement(book: BookBuild, layout: PrintLayout, env: ChunkEnv): Promise<Placement> {
  const sections = printSections(book);
  const pages: number[] = new Array(sections.length).fill(0);
  let done = 0;
  await pool(
    sections.length,
    env.concurrency ?? concurrencyDefault(),
    async (i) => {
      const l = await layoutChunk(book, layout, env, sections[i], false);
      const n = l.pages;
      await dispose(l);
      return n;
    },
    (i, n) => {
      pages[i] = n;
      done++;
      env.onProgress?.({ done, of: sections.length, pages: pages.reduce((a, b) => a + b, 0) });
    }
  );
  return placeChunks(counts(sections, pages), book.chapters[0]?.id ?? '');
}

/**
 * The whole book as one PDF. Chunks are laid out up to `concurrency` at a time and printed in order as soon as every chunk before them
 * is known (so their folios are known); a chunk that must open on a left-hand page is laid out again with its padding page.
 */
export async function buildChunkedPdf(book: BookBuild, layout: PrintLayout, env: ChunkEnv): Promise<ChunkedResult> {
  const sections = printSections(book);
  const n = sections.length;
  const limit = env.concurrency ?? concurrencyDefault();
  const firstBody = book.chapters[0]?.id ?? '';
  const heads = headsFor(book);
  const numbering = numberingOf(book);
  const trim = trimByKey(layout.trimKey);
  const laid: (Laid | null)[] = new Array(n).fill(null);
  const pageCount: number[] = new Array(n).fill(0);
  const known: boolean[] = new Array(n).fill(false);
  const pdfs: (Uint8Array | null)[] = new Array(n).fill(null);
  const placed: (PlacedChunk | null)[] = new Array(n).fill(null);
  const problems: PrintProblem[] = [];
  const seenProblems = new Set<number>(); // chunks whose pages have been looked over
  const tocIdx = sections.findIndex((s) => s.kind === 'toc');
  let doneCount = 0;
  const pagesSoFar = () => pageCount.reduce((a, b) => a + b, 0);
  // the preview remembers each section's layout, keyed by everything that goes into it
  const cache = env.capture ? env.cache : undefined;
  const shared = createHash('sha1').update(env.fontCss).update(env.scripts).update(JSON.stringify([env.coverage ?? null, book.settings.pdf.colour, book.settings.pdf.dropCaps, book.settings.design.firstParagraph.dropLines])).digest('hex');
  const keys = cache ? sections.map((s) => createHash('sha1').update(shared).update(buildChunkHtml(book, layout, { fontCss: '' }, s, false)).digest('hex')) : [];
  const records: (SectionLayout | undefined)[] = new Array(n).fill(undefined);
  const checksFor = (p: { kind: PrintSection['kind'] }, lead: number) => JSON.stringify({ lead, last: p.kind === 'body', minLines: 2, dropLines: book.settings.pdf.dropCaps ? book.settings.design.firstParagraph.dropLines : 0, ...(env.coverage ? { coverage: env.coverage, noGlyph: NO_GLYPH_RANGES } : {}) });
  const lookOver = async (l: Laid, i: number, lead: number): Promise<RawProblem[]> => {
    const raw: RawProblem[] = await l.win.webContents.executeJavaScript(`(() => { try { return window.__cadrelWriteProblems(${checksFor(sections[i], lead)}); } catch (e) { return { error: String(e && e.stack || e) }; } })()`);
    if (!Array.isArray(raw)) throw new Error(`looking over ${sections[i].id}: ${(raw as { error?: string }).error ?? 'no answer'}`);
    return raw;
  };
  const read = async (l: Laid, i: number): Promise<SectionLayout> => {
    const where = new Map<number, number>();
    for (let j = 0; j < l.pages; j++) {
      const found: { b: number }[] = await l.win.webContents.executeJavaScript(`window.__cadrelWriteBlocks(${j})`).catch(() => []);
      for (const r of Array.isArray(found) ? found : []) if (!where.has(r.b)) where.set(r.b, j);
    }
    const kind = sections[i].kind;
    return { pages: l.pages, raw: kind === 'body' || kind === 'back' ? await lookOver(l, i, 0) : [], where: [...where] };
  };
  const wantsPictures = (p: PlacedChunk) => !!env.capture?.pages.some((g) => g > p.start - (p.blankBefore ? 1 : 0) && g <= p.start + p.pages);
  const closeAll = async () => {
    await Promise.all(laid.map((l, i) => (l ? ((laid[i] = null), dispose(l)) : undefined)));
  };

  try {
    // phase 1: lay every chunk out; the Contents page is laid out again at the end, once its numbers are known
    let failure: unknown = null;
    const inFlightCap = limit + 4; // laid-out windows kept open waiting for their turn to print
    let waiters: (() => void)[] = [];
    let printedUpTo = 0; // chunks [0, printedUpTo) are printed
    const wake = () => {
      const w = waiters;
      waiters = [];
      w.forEach((f) => f());
    };
    const layoutWorker = async (i: number) => {
      while (i > printedUpTo + inFlightCap && !failure) await new Promise<void>((r) => waiters.push(r));
      if (failure) return;
      let rec = cache?.get(keys[i]);
      let l: Laid | null = null;
      if (!rec) {
        l = await layoutChunk(book, layout, env, sections[i], false);
        if (cache) {
          try {
            rec = await read(l, i);
          } catch (e) {
            await dispose(l);
            throw e;
          }
        }
      }
      if (rec && cache) {
        // the most recently used go to the end, so the first is the one to drop
        cache.delete(keys[i]);
        cache.set(keys[i], rec);
        if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
      }
      records[i] = rec;
      pageCount[i] = rec?.pages ?? l!.pages;
      known[i] = true;
      doneCount++;
      env.onProgress?.({ done: doneCount, of: n, pages: pagesSoFar() });
      if (l && i === tocIdx) await dispose(l);
      else laid[i] = l;
      wake();
    };
    let nextLayout = 0;
    const workers = Array.from({ length: Math.min(limit, n) }, async () => {
      try {
        while (!failure) {
          const i = nextLayout++;
          if (i >= n) return;
          await layoutWorker(i);
        }
      } catch (e) {
        failure = failure ?? e;
        wake();
      }
    });
    // phase 2 (concurrent): print in order as soon as a chunk and everything before it is known
    let pos = 0;
    const printer = (async () => {
      for (let i = 0; i < n; i++) {
        while (!known[i] && !failure) await new Promise<void>((r) => waiters.push(r));
        if (failure) throw failure;
        if (env.signal?.aborted) throw new Error('cancelled');
        const p = placeNext({ id: sections[i].id, kind: sections[i].kind, recto: sections[i].recto, opener: sections[i].opener, ...(sections[i].noHead ? { noHead: true } : {}), pages: pageCount[i] }, pos);
        placed[i] = p;
        pos = p.start + p.pages;
        if (i === tocIdx) {
          printedUpTo = i + 1; // printed at the end
          wake();
          continue;
        }
        const rec = records[i];
        if (rec) {
          if (!env.draft) problems.push(...problemsFor(rec.raw, p.start, sections[i].chapterId, book));
          if (env.capture?.onWhere) env.capture.onWhere(Object.fromEntries(rec.where.map(([b, j]) => [`${sections[i].chapterId ?? ''}#${b}`, p.start + j + 1])));
          // nothing on these pages is wanted as a picture: no window is needed
          if (!wantsPictures(p)) {
            if (laid[i]) await dispose(laid[i]!);
            laid[i] = null;
            printedUpTo = i + 1;
            wake();
            continue;
          }
        }
        let l = laid[i];
        if (l && p.verso) {
          // opens on a left-hand page: laid out again with a padding page so its margins mirror
          await dispose(l);
          laid[i] = l = null;
        }
        if (!l) {
          l = await layoutChunk(book, layout, env, sections[i], p.verso);
          laid[i] = l;
          pageCount[i] = l.pages;
        }
        pdfs[i] = await printChunk(l, p, p.verso ? 1 : 0, null);
        await dispose(l);
        laid[i] = null;
        printedUpTo = i + 1;
        wake();
      }
    })();
    await Promise.all([printer.catch((e) => { failure = failure ?? e; wake(); throw e; }), ...workers]);
    if (failure) throw failure;
    // the Contents page, with every number known
    const all = placeChunks(counts(sections, pageCount), firstBody);
    if (tocIdx >= 0 && (!cache || wantsPictures(all.chunks[tocIdx]))) {
      const p = all.chunks[tocIdx];
      const l = await layoutChunk(book, layout, env, sections[tocIdx], p.verso);
      try {
        pdfs[tocIdx] = await printChunk(l, p, p.verso ? 1 : 0, all);
      } finally {
        await dispose(l);
      }
    }
    if (env.capture) return { pdf: new Uint8Array(0), pages: all.total, placement: all, problems: sortProblems(problems) };
    // every chunk's labels were worked out as it was printed, from the pages before it, which is what `all` holds too
    const merged = await newPrintDocument();
    const bl = layout.bleed ?? 0;
    const blankSize: [number, number] = [(trim.width + bl) * 72, (trim.height + 2 * bl) * 72];
    for (let i = 0; i < n; i++) {
      const p = all.chunks[i];
      if (p.blankBefore) merged.addPage(blankSize);
      const doc = await PDFDocument.load(pdfs[i]!);
      cleanAnnotations(doc, book.settings.pdf.links);
      const take = doc.getPageIndices().slice(p.verso ? 1 : 0, (p.verso ? 1 : 0) + p.pages);
      for (const page of await merged.copyPages(doc, take)) merged.addPage(page);
    }
    applyPrintFacts(merged, { trimWidth: trim.width, trimHeight: trim.height, bleed: bl, title: book.meta.title, author: book.meta.author, language: book.meta.language, producer: `Cadrel Write${env.appVersion ? ` ${env.appVersion}` : ''}`, ...(book.meta.subtitle ? { subject: book.meta.subtitle } : {}) });
    return { pdf: await merged.save({ useObjectStreams: true }), pages: all.total, placement: all, problems: sortProblems(problems) };

    /** Writes the chunk's folios, heads and Contents numbers, and prints it. `all` is the whole placement (Contents only); otherwise the prefix is enough. */
    async function printChunk(l: Laid, p: PlacedChunk, lead: number, whole: Placement | null): Promise<Uint8Array> {
      // folios need only the pages before the chunk and where the first chapter falls
      const prefix: Placement = whole ?? prefixPlacement(p);
      const lab = labelsFor(p, prefix, heads, numbering);
      const idx = sections.findIndex((x) => x.id === p.id);
      if (!cache && (p.kind === 'body' || p.kind === 'back') && !seenProblems.has(idx) && !env.draft) {
        seenProblems.add(idx);
        problems.push(...problemsFor(await lookOver(l, idx, lead), p.start, sections[idx].chapterId, book));
      }
      await l.win.webContents.executeJavaScript(`window.__cadrelWriteApplyChunk(${JSON.stringify({ lead, labels: lab.labels, heads: lab.heads, toc: lab.toc })})`);
      if (env.capture) {
        await captureFrom(l, p, lead);
        return new Uint8Array(0);
      }
      const buf = await l.win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: false, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
      return new Uint8Array(buf);
    }
    async function captureFrom(l: Laid, p: PlacedChunk, lead: number): Promise<void> {
      const cap = env.capture!;
      if (cap.onWhere && !cache) {
        const cid0 = sections.find((x) => x.id === p.id)?.chapterId ?? '';
        const where: Record<string, number> = {};
        for (let j = 0; j < p.pages; j++) {
          const raw: { b: number }[] = await l.win.webContents.executeJavaScript(`window.__cadrelWriteBlocks(${lead + j})`).catch(() => []);
          for (const r of Array.isArray(raw) ? raw : []) where[`${cid0}#${r.b}`] ??= p.start + j + 1;
        }
        cap.onWhere(where);
      }
      for (const g of cap.pages) {
        if (g - 1 === p.start - 1 && p.blankBefore) {
          cap.onImage?.(g, await blankPng(trim.width, trim.height), []);
          continue;
        }
        const idx = g - 1 - p.start;
        if (idx < 0 || idx >= p.pages) continue;
        const png = await shoot(l.win, lead + idx);
        const raw: Omit<PageBlock, 'chapterId'>[] = await l.win.webContents.executeJavaScript(`window.__cadrelWriteBlocks(${lead + idx})`).catch(() => []);
        const cid = sections.find((x) => x.id === p.id)?.chapterId ?? '';
        cap.onImage?.(g, png, Array.isArray(raw) ? raw.map((r) => ({ ...r, chapterId: cid })) : []);
      }
    }
    /** What is known when chunk `p` is printed: the chunks up to it, and the first chapter if it is at or before it. */
    function prefixPlacement(p: PlacedChunk): Placement {
      const chunks = placed.filter((x): x is PlacedChunk => !!x);
      const first = chunks.find((c) => c.id === firstBody);
      return { chunks, total: p.start + p.pages, firstBody: first ? first.start : -1 };
    }
  } finally {
    await closeAll();
  }
}
