import type { ExportKind, ExportOutput, ExportPlan, ExportProgress, ExportResult, LoremResult } from '../../src/shared/api';
import { assembleBook, type BookBuild } from '../../src/shared/export/assemble';
import { resolveImages } from '../../src/shared/export/images';
import { parseManuscript, type ParseCache } from '../../src/shared/export/manuscript';
import { fileImagePort } from './imagePort';
import type { AuthorLinks } from '../../src/shared/export/matter';
import { buildDocx } from '../../src/shared/export/docx';
import { buildEpub, verifyEpub, type EpubCover, type EpubFamilyFiles, type EpubFonts } from '../../src/shared/export/epub';
import { bundledFont, DEFAULT_FONT, embeddableInEbook, headingFamily, setLibraryFonts, type BundledFont } from '../../src/shared/export/fonts';
import { designFontFamilies } from '../../src/shared/export/design';
import type { BookDetails, PrintTweak } from '../../src/shared/export/model';
import type { PrintProblem } from '../../src/shared/export/printProblems';
import { composeOmnibus, describeBook, type OmnibusBook, type OmnibusBookInfo, type OmnibusRecipe } from '../../src/shared/export/omnibus';
import { outputFileName, resolveOutputDir } from '../../src/shared/export/outputs';
import { detailsForEdition, editionFileNames, targetOf } from '../../src/shared/export/editionDetails';
import type { Edition } from '../../src/shared/export/editions';
import { joinParts, joinPath } from '../../src/shared/paths';
import { PACKS, PACK_FOR_CHANNEL, runEpubChecks, runPrintPreflight, type Finding } from '@cadrel/kernel';
import type { ExportValidation, ValidationProblem } from '../../src/shared/api';
import { EPUBCHECK_NOT_RUN, SWITCHED_OFF_REASON, validationMessage } from '../../src/shared/export/validation';
export { EPUBCHECK_NOT_RUN, validationMessage };
import { extractChecksInput } from '../../src/shared/export/epubFacts';
import { printFactsFor } from '../../src/shared/export/printChecks';
import type { EpubCheckOutcome } from './epubcheck';
import { outline, type OutlineChapter, type PageBlock } from '../../src/shared/export/structure';
import { buildEpubPreview, type EpubPreview } from '../../src/shared/export/preview';
import { clampLoremWords, loremManuscript } from '../../src/shared/export/lorem';

/** Everything the orchestrator needs from the outside world, so it can be tested without Electron. */
export interface ExportDeps {
  readText(path: string): Promise<string>;
  readBytes(path: string, maxBytes: number): Promise<Uint8Array>;
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  mkdirp(dir: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  loadDetails(manuscript: string): Promise<BookDetails>;
  /** The book's editions. When given (and not empty) an export makes one file per edition; without it, one per kind of output the details switch on. */
  loadEditions?(manuscript: string): Promise<Edition[]>;
  buildPdf(
    book: BookBuild,
    onProgress: (message: string) => void,
    signal?: AbortSignal
  ): Promise<{ bytes: Uint8Array; pages: number; gutter: number; warnings: string[] }>;
  /** Lays the book out and returns pictures of pages, calling `onImage` as each is ready (the Format page's print preview). */
  buildPreview?(book: BookBuild, pages: number[], onImage: (page: number, png: Uint8Array, blocks: PageBlock[]) => void, mode?: 'draft' | 'proof', signal?: AbortSignal): Promise<{ images: Uint8Array[]; pages: number; where?: Record<string, number>; problems: PrintProblem[]; staleTweaks: PrintTweak[] }>;
  /** The files of a bundled font family (keyed by FONT_FILES names), for embedding in the EPUB. */
  loadBundledFont?(family: string): Promise<EpubFamilyFiles | null>;
  /** The Studio font library's families on this computer, made known to the export before it looks fonts up. */
  libraryFonts?(): Promise<BundledFont[]>;
  /** Families installed on this computer; empty or absent when that can't be known. */
  installedFonts?(): Promise<string[]>;
  /** The heading level that starts a chapter (default 1). */
  chapterLevel?(file: string): number | Promise<number>;
  /** The author's profile links (their Patreon), for back-matter pages that use them. */
  author?(): Promise<AuthorLinks | null>;
  /** Runs EPUBCheck over a finished EPUB (the bundled one in the app). Absent: the export says EPUBCheck could not run. */
  epubcheck?(bytes: Uint8Array): Promise<EpubCheckOutcome>;
  /** A picture from Art, by asset id, for a book's cover (`art:<id>`): its approved version, else the newest. Absent where Art is not reachable. */
  artImage?(file: string, assetId: string): Promise<{ bytes: Uint8Array; version: number | null; approved: boolean; name: string } | null>;
  /** Re-encodes a PNG as a JPEG (white behind any transparency). Null when it cannot be done here. An ebook cover is always a JPEG: Amazon will not take a PNG. */
  toJpeg?(png: Uint8Array): Promise<Uint8Array | null>;
  now?(): Date;
  uuid?(): string;
}

const KINDS: ExportKind[] = ['epub', 'pdf', 'docx'];

/** Looks up the pictures a manuscript uses (Art assets and files in the Write folder). */
async function picturesFor(file: string, text: string, deps: Pick<ExportDeps, 'readBytes' | 'readText' | 'chapterLevel'>, details: BookDetails, cache?: ParseCache) {
  const head = details.export.design.heading.image;
  const ms = parseManuscript(text, await deps.chapterLevel?.(file), cache);
  return resolveImages(ms.chapters, fileImagePort(file, deps), [...(head ? [{ src: head, where: 'the chapter-head picture' }] : []), ...details.export.chapterOverrides.filter((o) => o.image).map((o) => ({ src: o.image!, where: `“${o.title}” (chapter override)` }))]);
}
const MAX_COVER_BYTES = 20 * 1024 * 1024;

/** The files an export makes: one per edition (when the book has editions), else one per output kind. */
export interface ExportJob {
  kind: ExportKind;
  fileName: string;
  edition?: Edition;
}
export function exportJobs(d: BookDetails, editions?: readonly Edition[]): ExportJob[] {
  if (editions && editions.length > 0) {
    const names = editionFileNames(editions, d.title, (k) => outputFileName(k, d.title));
    return editions.map((e) => ({ kind: e.kind === 'ebook' ? 'epub' : e.kind === 'word' ? 'docx' : 'pdf', fileName: names.get(e.id)!, edition: e }));
  }
  return KINDS.filter((k) => d.export.outputs[k]).map((kind) => ({ kind, fileName: outputFileName(kind, d.title) }));
}

/** What a print layout is, for the cover's size: the same for an export and for Format's full preview. */
function printSpec(jd: BookDetails, book: BookBuild, edition: Edition | undefined): NonNullable<ExportOutput['spec']> {
  return { title: jd.title, kind: edition && edition.kind !== 'ebook' && edition.kind !== 'word' ? edition.kind : 'paperback', channel: edition?.channel ?? 'kdp', trim: book.settings.pdf.trim, paper: edition?.paper ?? 'white', bleed: book.settings.pdf.bleed, isbn: jd.copyright.isbn.trim() };
}

/** Where an export would write. `unsaved` (the dialog's current edits) is used instead of the saved details if given. */
export async function planExport(file: string, deps: Pick<ExportDeps, 'loadDetails' | 'exists' | 'loadEditions'>, unsaved?: BookDetails, unsavedEditions?: Edition[]): Promise<ExportPlan> {
  const d = unsaved ?? (await deps.loadDetails(file));
  const dir = resolveOutputDir(file, d.export.outputDir);
  const outputs = [];
  for (const job of exportJobs(d, unsavedEditions ?? (await deps.loadEditions?.(file)))) {
    const p = joinPath(dir, job.fileName);
    outputs.push({ kind: job.kind, path: p, exists: await deps.exists(p), ...(job.edition ? { edition: job.edition.name } : {}) });
  }
  return { dir, outputs };
}

const isArtCover = (src: string): boolean => /^art:/i.test(src);

/**
 * The ebook cover a book names: a file, or a picture from Art (`art:<assetId>`, as it stands in Art, exported or not). It is always made a JPEG,
 * because Amazon will not take a PNG: a PNG is converted, and where it cannot be the cover is left out and the book says why.
 */
export async function loadCover(file: string, src: string, deps: Pick<ExportDeps, 'readBytes' | 'artImage' | 'toJpeg'>): Promise<{ cover?: EpubCover; warnings: string[] }> {
  const warnings: string[] = [];
  let data: Uint8Array;
  if (isArtCover(src)) {
    const id = src.replace(/^art:/i, '').trim();
    const got = await deps.artImage?.(file, id).catch(() => null);
    if (!got) return { warnings: [`The cover picture from Art (${id}) couldn’t be read, so it was left out. Check that it is still in Art and that you may see it.`] };
    if (!got.approved) warnings.push(`The cover “${got.name}” from Art is not approved yet${got.version ? ` (version ${got.version} is used)` : ''}.`);
    data = got.bytes;
  } else {
    try {
      data = await deps.readBytes(src, MAX_COVER_BYTES);
    } catch {
      return { warnings: [`The cover image couldn’t be read (${src}), so it was left out.`] };
    }
  }
  const ext = detectCover(data);
  if (!ext) return { warnings: [...warnings, 'The cover image isn’t a JPEG or PNG, so it was left out.'] };
  if (ext === 'jpg') return { cover: { bytes: data, ext: 'jpg' }, warnings };
  const jpeg = await deps.toJpeg?.(data).catch(() => null);
  if (!jpeg) return { warnings: [...warnings, 'The cover is a PNG, and Amazon only takes a JPEG cover. It couldn’t be converted here, so it was left out. Choose a JPEG, or export from the Cadrel app.'] };
  return { cover: { bytes: jpeg, ext: 'jpg' }, warnings: [...warnings, 'The PNG cover was converted to a JPEG, which is what Amazon takes.'] };
}

function detectCover(bytes: Uint8Array): EpubCover['ext'] | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return null;
}

export interface PreviewResult {
  /** Null when there is nothing to show (no chapters). */
  preview: EpubPreview | null;
  /** What would stop the export (the preview still shows the book where it can). */
  errors: string[];
  warnings: string[];
}

const coverCache = new Map<string, { at: number; src: string | null; warning?: string }>();
const COVER_CACHE_MS = 15_000;

/** The cover as a data: URL for the preview (read again at most every few seconds, so typing in the form does not re-read it). */
async function coverSrc(file: string, path: string, deps: Pick<ExportDeps, 'readBytes' | 'artImage'>, now: number): Promise<{ src: string | null; warning?: string }> {
  const key = `${file}\u0000${path}`;
  const hit = coverCache.get(key);
  if (hit && now - hit.at < COVER_CACHE_MS) return hit;
  let got: { src: string | null; warning?: string };
  // the preview shows the picture as it is; the EPUB itself is always made with a JPEG
  const c = await loadCover(file, path, { readBytes: deps.readBytes, artImage: deps.artImage, toJpeg: async (b) => b });
  if (c.cover) got = { src: `data:image/${detectCover(c.cover.bytes) === 'png' ? 'png' : 'jpeg'};base64,${Buffer.from(c.cover.bytes).toString('base64')}` };
  else got = { src: null, warning: c.warnings[0] };
  coverCache.set(key, { at: now, ...got });
  return got;
}

/**
 * The EPUB as it would be made from the manuscript on disk and `details` (the form's unsaved settings), for the Format page's
 * preview. Missing title or author are shown as such, and reported, rather than stopping the preview.
 */
/** Parsed chapters of each book being previewed, so a keystroke re-parses only the chapter it changed. */
const previewCaches = new Map<string, ParseCache>();

export async function previewExport(file: string, deps: Pick<ExportDeps, 'readText' | 'readBytes' | 'chapterLevel' | 'author' | 'now' | 'libraryFonts' | 'artImage'>, details: BookDetails, edition?: Edition): Promise<PreviewResult> {
  setLibraryFonts((await deps.libraryFonts?.().catch(() => [])) ?? []);
  const errors: string[] = [];
  if (!details.title.trim()) errors.push('The book needs a title.');
  if (!details.author.trim()) errors.push('The book needs an author or pen name.');
  const named = { ...details, title: details.title.trim() || 'Untitled', author: details.author.trim() || 'Author' };
  const shown = edition && edition.kind === 'ebook' ? detailsForEdition(named, edition) : named;
  const text = await deps.readText(file);
  const cache = previewCaches.get(file) ?? (previewCaches.set(file, new Map()), previewCaches.get(file)!);
  const images = await picturesFor(file, text, deps, shown, cache);
  const assembled = assembleBook(text, shown, { ...(edition && edition.kind === 'ebook' ? { target: targetOf(edition) } : {}), now: deps.now?.(), uuid: () => 'preview', chapterLevel: await deps.chapterLevel?.(file), author: await deps.author?.().catch(() => null), cache, images });
  if (!assembled.build) return { preview: null, errors: [...errors, ...assembled.errors], warnings: [] };
  const warnings = [...assembled.build.warnings];
  const coverPath = details.export.epub.coverImage.trim();
  const cover = coverPath ? await coverSrc(file, coverPath, deps, Date.now()) : { src: null };
  if (cover.warning) warnings.push(cover.warning);
  return { preview: buildEpubPreview(assembled.build, cover.src), errors, warnings };
}

export interface PrintPreviewResult {
  /** Which preview this is: a draft is not the book's final pagination. */
  mode?: 'draft' | 'proof';
  /** The chapters and their blocks, for the structure view. */
  outline?: OutlineChapter[];
  pages: number;
  where?: Record<string, number>;
  problems: PrintProblem[];
  staleTweaks: PrintTweak[];
  errors: string[];
  /** A full layout of a saved print edition: what the Studio keeps so a cover can be sized from the book. */
  laidOut?: ExportOutput;
}

/**
 * The print layout of the manuscript on disk with `details` (the form's unsaved settings): pictures of the pages asked for, sent to `onImage`
 * as they are ready, and what the layout found wrong. `edition` limits print tweaks to one edition.
 */
export async function printPreviewExport(
  file: string,
  deps: Pick<ExportDeps, 'readText' | 'readBytes' | 'chapterLevel' | 'author' | 'now' | 'libraryFonts' | 'buildPreview' | 'loadEditions'>,
  details: BookDetails,
  pages: number[],
  onImage: (page: number, png: Uint8Array, blocks: PageBlock[]) => void,
  edition = '',
  mode: 'draft' | 'proof' = 'proof',
  signal?: AbortSignal
): Promise<PrintPreviewResult> {
  setLibraryFonts((await deps.libraryFonts?.().catch(() => [])) ?? []);
  if (!deps.buildPreview) return { pages: 0, problems: [], staleTweaks: [], errors: ['The print preview needs the Cadrel app.'] };
  // the edition's own settings (and large print's type) apply here exactly as they do to its export, or the pages counted are not the book's
  const chosen = edition ? (await deps.loadEditions?.(file).catch(() => undefined))?.find((e) => e.id === edition) : undefined;
  const merged = chosen ? detailsForEdition(details, chosen) : details;
  const shown = { ...merged, title: merged.title.trim() || 'Untitled', author: merged.author.trim() || 'Author' };
  const text = await deps.readText(file);
  const cache = previewCaches.get(file) ?? (previewCaches.set(file, new Map()), previewCaches.get(file)!);
  const images = await picturesFor(file, text, deps, shown, cache);
  const assembled = assembleBook(text, shown, { edition, now: deps.now?.(), uuid: () => 'preview', chapterLevel: await deps.chapterLevel?.(file), author: await deps.author?.().catch(() => null), cache, images });
  if (!assembled.build) return { pages: 0, problems: [], staleTweaks: [], errors: assembled.errors };
  const r = await deps.buildPreview(assembled.build, pages, onImage, mode, signal);
  // a full layout of a print edition is as good a count as an export's, so the cover can be sized from it
  const laidOut = mode === 'proof' && chosen && chosen.kind !== 'ebook' && chosen.kind !== 'word' && r.pages > 0 && !signal?.aborted
    ? ({ kind: 'pdf', path: '', bytes: 0, warnings: [], edition: chosen.name, editionId: chosen.id, pages: r.pages, spec: printSpec(merged, assembled.build, chosen) } satisfies ExportOutput)
    : undefined;
  return { pages: r.pages, where: r.where ?? {}, problems: r.problems, staleTweaks: r.staleTweaks, errors: [], mode, outline: outline(assembled.build.chapters), ...(laidOut ? { laidOut } : {}) };
}

// ---- validation: EPUBCheck, the store's rules, accessibility and the print preflight (F7) ------------------------------------------------

const problemOf = (source: ValidationProblem['source'], f: Finding, chapter?: string): ValidationProblem => ({ source, ruleId: f.ruleId, grade: f.grade, what: f.what, location: f.location ?? '', ...(f.measured ? { measured: f.measured } : {}), ...(f.expected ? { expected: f.expected } : {}), ...(chapter ? { chapter } : {}) });

/** The chapter an EPUB file belongs to ("OEBPS/text/chapter3.xhtml:12"), by the id the build gave it. */
function chapterOfLocation(book: BookBuild, location: string): string | undefined {
  const id = /(?:^|\/)([^/:]+)\.xhtml/.exec(location)?.[1];
  return id ? book.chapters.find((c) => c.id === id)?.title : undefined;
}

/** At most two EPUBCheck runs at once, so a book with many store editions does not start a Java process for each. */
const checkPool = (() => {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T,>(job: () => Promise<T>): Promise<T> => {
    if (running >= 2) await new Promise<void>((go) => waiting.push(go));
    running++;
    try {
      return await job();
    } finally {
      running--;
      waiting.shift()?.();
    }
  };
})();

const SWITCHED_OFF: ExportValidation = { epubcheck: { status: 'not run', reason: SWITCHED_OFF_REASON }, problems: [] };

/** Validates a finished EPUB. Never throws, and never reports a check that did not run as passed. */
async function validateEpub(bytes: Uint8Array, book: BookBuild, jd: BookDetails, edition: Edition | undefined, deps: Pick<ExportDeps, 'epubcheck'>): Promise<ExportValidation> {
  const problems: ValidationProblem[] = [];
  let epubcheck: ExportValidation['epubcheck'];
  try {
    const r = deps.epubcheck ? await deps.epubcheck(bytes) : ({ status: 'not run', reason: 'this build has no EPUBCheck' } as const);
    if (r.status === 'ran') {
      for (const f of r.findings) problems.push(problemOf('epubcheck', f, chapterOfLocation(book, f.location ?? '')));
      epubcheck = { status: 'ran', version: r.version, errors: r.findings.filter((f) => f.grade === 'error').length, warnings: r.findings.filter((f) => f.grade === 'warning').length };
    } else epubcheck = { status: 'not run', reason: r.reason };
  } catch (e) {
    epubcheck = { status: 'not run', reason: e instanceof Error ? e.message : String(e) };
  }
  const packId = PACK_FOR_CHANNEL[edition?.channel ?? 'kdp'];
  const pack = packId ? PACKS[packId] : undefined;
  try {
    const input = extractChecksInput(bytes);
    if (input) {
      const m = book.meta;
      const found = runEpubChecks(
        { ...input, book: { title: m.title, subtitle: m.subtitle, author: m.author, series: null, seriesNumber: null, isbn: m.isbn.trim() || null, asin: null, language: m.language, price: null, publishedOn: null, blurb: m.description || null, keywords: null, largePrint: edition?.kind === 'largePrint' } },
        pack ?? { ...PACKS['kdp-ebook']!, store: undefined }
      );
      // only the file's own rules run here; the catalogue's (price, keywords, blurb) are Preflight's, which reads the Studio's records
      for (const f of found) problems.push(problemOf(f.ruleId.startsWith('access.') ? 'accessibility' : 'store', f));
    }
  } catch {
    // a failure to read our own EPUB for these checks is not a problem with the book; the EPUBCheck line above still stands
  }
  return { epubcheck, ...(pack ? { pack: { id: pack.id, title: pack.title, verified: pack.verified } } : {}), problems };
}

/** The print preflight over a laid-out PDF; the page-count and inside-margin rules are left to the layout's own warnings, which say the same. */
function validatePrint(book: BookBuild, laid: { pages: number; gutter: number; pdf: Uint8Array }, label: string): ExportValidation {
  const problems = runPrintPreflight(printFactsFor(book, laid, label))
    .filter((f) => f.ruleId !== 'print.pages' && f.ruleId !== 'print.gutter')
    .map((f) => problemOf('print', f));
  return { epubcheck: { status: 'not applicable' }, problems };
}

/**
 * Runs an export: reads the manuscript as saved on disk and the book's saved details, builds every
 * enabled output, and writes each one atomically. One failing output doesn't stop the others.
 */
export async function runExport(
  file: string,
  deps: ExportDeps,
  onProgress: (p: ExportProgress) => void = () => undefined,
  signal?: AbortSignal
): Promise<ExportResult> {
  const result: ExportResult = { ok: false, errors: [], warnings: [], outputs: [] };
  const say = (kind: ExportProgress['kind'], message: string) => onProgress({ kind, message });
  const cancelled = () => signal?.aborted === true;

  say('prepare', 'Reading the manuscript…');
  setLibraryFonts((await deps.libraryFonts?.().catch(() => [])) ?? []);
  const details = await deps.loadDetails(file);
  const jobs = exportJobs(details, await deps.loadEditions?.(file));
  if (jobs.length === 0) {
    result.errors.push('Choose at least one output to build.');
    return result;
  }
  const text = await deps.readText(file);
  const chapterLevel = await deps.chapterLevel?.(file);
  const author = await deps.author?.().catch(() => null);
  const parseCache: ParseCache = new Map();
  const imageCache = new Map<string, Awaited<ReturnType<typeof picturesFor>>>();
  const seen = new Set<string>();
  const warn = (m: string) => {
    if (seen.has(m)) return;
    seen.add(m);
    result.warnings.push(m);
  };
  // two print editions with one ISBN is a mistake KDP rejects at upload
  const printIsbns = new Map<string, string>();
  for (const j of jobs) {
    const e = j.edition;
    const isbn = (e && detailsForEdition(details, e).copyright.isbn.replace(/[^0-9Xx]/g, '').toUpperCase()) || '';
    if (!e || !isbn || e.kind === 'ebook' || e.kind === 'word') continue;
    const other = printIsbns.get(isbn);
    if (other) warn(`“${e.name}” and “${other}” have the same ISBN. KDP needs a different ISBN for each format.`);
    else printIsbns.set(isbn, e.name);
  }

  // Fonts: a family the profile names but this computer no longer has falls back to the default, loudly.
  let installed: string[] | null = null;
  const isInstalled = async (family: string) => {
    installed ??= (await deps.installedFonts?.().catch(() => [])) ?? [];
    return installed.length === 0 || installed.some((f) => f.toLowerCase() === family.toLowerCase());
  };

  // every edition is put together before anything is written, so a missing title or no chapters stops the export with nothing made
  const prepared: { job: ExportJob; jd: BookDetails; book: BookBuild }[] = [];
  for (const job of jobs) {
    const { edition } = job;
    const jd = edition ? detailsForEdition(details, edition) : details;
    const imgKey = JSON.stringify([jd.export.design.heading.image, jd.export.chapterOverrides.map((o) => o.image)]);
    let images = imageCache.get(imgKey);
    if (!images) imageCache.set(imgKey, (images = await picturesFor(file, text, deps, jd)));
    const assembled = assembleBook(text, jd, { ...(edition ? { target: targetOf(edition), edition: edition.id } : {}), now: deps.now?.(), uuid: deps.uuid, chapterLevel, author, images, cache: parseCache });
    if (!assembled.build) {
      for (const m of assembled.errors) if (!result.errors.includes(m)) result.errors.push(m);
      return result;
    }
    prepared.push({ job, jd, book: assembled.build });
  }

  const checking: Promise<void>[] = [];
  const dir = resolveOutputDir(file, details.export.outputDir);
  try {
    await deps.mkdirp(dir);
  } catch (e) {
    result.errors.push(`Could not create the output folder ${dir}: ${e instanceof Error ? e.message : e}`);
    return result;
  }

  for (const { job, jd, book } of prepared) {
    const { kind, edition } = job;
    if (cancelled()) {
      result.errors.push('The export was cancelled.');
      break;
    }
    const label = edition ? edition.name : kind.toUpperCase();
    const target = joinPath(dir, job.fileName);
    const out: ExportOutput = { kind, path: target, bytes: 0, warnings: [], ...(edition ? { edition: edition.name, editionId: edition.id } : {}) };
    for (const m of book.warnings) warn(m);
    try {
      let bytes: Uint8Array;
      if (kind === 'epub') {
        let epubFonts: EpubFonts | undefined;
        for (const family of new Set([book.settings.epub.font, headingFamily(book.settings.epub), ...designFontFamilies(book.settings.design)])) {
          const bundled = bundledFont(family);
          if (bundled && !embeddableInEbook(bundled)) {
            warn(`“${family}” is licensed for preview and print only, so the EPUB doesn’t embed it and e-readers will use their own font. The print PDF uses it.`);
          } else if (bundled) {
            const files = (await deps.loadBundledFont?.(family).catch(() => null)) ?? undefined;
            if (files) (epubFonts ??= {})[bundled.family.toLowerCase()] = files;
            else warn(`The font files for “${family}” couldn’t be read, so the EPUB doesn’t embed them.`);
          } else {
            warn(
              `“${family}” is installed on your computer but isn’t embedded in the EPUB (its licence may not allow it), so e-readers will use their own font unless they have it. Pick one of the bundled fonts to embed it.`
            );
          }
        }
        say('epub', edition ? `Building ${label}…` : 'Building the EPUB…');
        let cover: EpubCover | undefined;
        const coverPath = jd.export.epub.coverImage.trim();
        if (coverPath) {
          const c = await loadCover(file, coverPath, deps);
          cover = c.cover;
          out.warnings.push(...c.warnings);
        }
        bytes = buildEpub(book, cover, epubFonts, (m) => out.warnings.push(m));
        const problems = verifyEpub(bytes);
        if (problems.length) throw new Error(`the EPUB failed its self-check: ${problems.join('; ')}`);
        const noAlt = book.imageProblems.filter((p) => p.kind === 'noAlt').length;
        if (noAlt) out.warnings.push(`${noAlt} picture${noAlt === 1 ? ' has' : 's have'} no alt text, so the EPUB can’t say its pictures are described (readers using a screen reader hear nothing for them).`);
        // EPUBCheck starts a Java process (a few seconds each), so the checks run beside the next edition's layout and are all waited for before the export is reported
        if (jd.export.validate) checking.push(checkPool(() => validateEpub(bytes, book, jd, edition, deps)).then((v) => void (out.validation = v)));
        else out.validation = SWITCHED_OFF;
      } else if (kind === 'pdf') {
        const family = book.settings.pdf.font;
        if (!bundledFont(family) && !(await isInstalled(family))) {
          warn(`The font “${family}” isn’t installed on this computer, so the print PDF used ${DEFAULT_FONT} instead.`);
          book.settings = { ...book.settings, pdf: { ...book.settings.pdf, font: DEFAULT_FONT } };
        }
        const head = book.settings.pdf.headingFont;
        if (head && !bundledFont(head) && !(await isInstalled(head))) {
          warn(`The heading font “${head}” isn’t installed on this computer, so the print PDF used the body font for headings.`);
          book.settings = { ...book.settings, pdf: { ...book.settings.pdf, headingFont: '' } };
        }
        say('pdf', edition ? `Laying out ${label}…` : 'Laying out the print interior…');
        const r = await deps.buildPdf(book, (m) => say('pdf', m), signal);
        bytes = r.bytes;
        out.pages = r.pages;
        out.gutter = r.gutter;
        out.spec = printSpec(jd, book, edition);
        out.warnings.push(...r.warnings);
        out.validation = jd.export.validate ? validatePrint(book, { pages: r.pages, gutter: r.gutter, pdf: r.bytes }, label) : SWITCHED_OFF;
        if (cancelled()) throw new Error('cancelled');
      } else {
        say('docx', edition ? `Building ${label}…` : 'Building the DOCX…');
        bytes = await buildDocx(book);
      }
      say(kind, 'Saving…');
      await deps.writeBytes(target, bytes);
      out.bytes = bytes.length;
      result.outputs.push(out);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      result.errors.push(cancelled() ? 'The export was cancelled.' : `${label}: ${msg}`);
    }
  }
  if (checking.length) say('epub', 'Finishing the EPUB checks…');
  await Promise.all(checking);
  result.ok = result.errors.length === 0 && result.outputs.length === jobs.length;
  return result;
}


// ---- Lorem Ipsum: a page count from stand-in text ---------------------------------------------------------------------------------

/**
 * Lays the book out in print with Lorem Ipsum in place of its manuscript, to learn how many pages it would be: the stand-in is `words` words in
 * chapters of 2,500, set between the book's real front and back matter, in each print edition's own trim, paper and design. Nothing is written
 * to disk (no PDF, no output folder), and the manuscript and settings are untouched. The editions' `spec` is filled in as a real export's would
 * be, so the caller can hand the page counts to the Cover Designer.
 */
export async function runLorem(
  file: string,
  words: number,
  deps: ExportDeps,
  onProgress: (p: ExportProgress) => void = () => undefined,
  signal?: AbortSignal
): Promise<LoremResult> {
  const target = clampLoremWords(words);
  const level = (await deps.chapterLevel?.(file)) ?? 1;
  const lorem = loremManuscript({ words: target, chapterLevel: level });
  const isPrint = (e: Edition) => e.kind !== 'ebook' && e.kind !== 'word';
  const pdfOnly = (d: BookDetails): BookDetails => ({ ...d, export: { ...d.export, validate: false, outputs: { epub: false, pdf: true, docx: false } } });
  const stand: ExportDeps = {
    ...deps,
    readText: (p) => (p === file ? Promise.resolve(lorem.markdown) : deps.readText(p)),
    loadDetails: async (p) => pdfOnly(await deps.loadDetails(p)),
    // only the print editions are laid out; a book with none gets the one print PDF its settings describe
    loadEditions: async (p) => ((await deps.loadEditions?.(p)) ?? []).filter(isPrint),
    // the pages are counted, not kept: no file and no folder
    mkdirp: () => Promise.resolve(),
    writeBytes: () => Promise.resolve(),
    exists: () => Promise.resolve(false)
  };
  const r = await runExport(file, stand, onProgress, signal);
  const warnings = r.warnings.filter((w) => !/ISBN/.test(w));
  return { ok: r.ok, errors: r.errors, warnings, words: lorem.words, chapters: lorem.chapters, outputs: r.outputs };
}

// ---- an omnibus: several manuscripts as one book ----------------------------------------------------------------------------------

/** The name the composed book goes by while it is built; never a file that exists. It sits in the project's folder so relative paths resolve there. */
const OMNIBUS_FILE = '.omnibus.md';

async function readBooks(projectDir: string, files: string[], deps: Pick<ExportDeps, 'readText' | 'loadDetails' | 'chapterLevel'>): Promise<{ books: OmnibusBook[]; errors: string[] }> {
  const books: OmnibusBook[] = [];
  const errors: string[] = [];
  for (const rel of files) {
    const abs = joinParts(projectDir, ...rel.split('/'));
    try {
      books.push({ path: rel, source: await deps.readText(abs), details: await deps.loadDetails(abs), chapterLevel: (await deps.chapterLevel?.(abs)) ?? 1 });
    } catch (e) {
      errors.push(`${rel} could not be read (${e instanceof Error ? e.message : e}).`);
    }
  }
  return { books, errors };
}

/** What the dialog shows for each manuscript: its Book Details (title, subtitle, author) and how much text it has. Files that cannot be read are left out. */
export async function omnibusBooks(projectDir: string, files: string[], deps: Pick<ExportDeps, 'readText' | 'loadDetails' | 'chapterLevel' | 'exists'>): Promise<OmnibusBookInfo[]> {
  const out: OmnibusBookInfo[] = [];
  for (const rel of files) {
    const abs = joinParts(projectDir, ...rel.split('/'));
    try {
      if (!(await deps.exists(abs))) continue;
      const details = await deps.loadDetails(abs);
      out.push(describeBook(rel, await deps.readText(abs), details, (await deps.chapterLevel?.(abs)) ?? 1));
    } catch {
      // a file that cannot be read is not offered
    }
  }
  return out;
}

/** The deps with the composed text and details answering for the omnibus's own file name. */
function omnibusDeps(deps: ExportDeps, file: string, composed: { source: string; details: BookDetails; chapterLevel: number }): ExportDeps {
  return {
    ...deps,
    readText: (p) => (p === file ? Promise.resolve(composed.source) : deps.readText(p)),
    loadDetails: (p) => (p === file ? Promise.resolve(composed.details) : deps.loadDetails(p)),
    // an omnibus has no editions of its own: it makes the outputs its recipe switches on
    loadEditions: (p) => (p === file ? Promise.resolve([]) : (deps.loadEditions?.(p) ?? Promise.resolve([]))),
    chapterLevel: (p) => (p === file ? composed.chapterLevel : deps.chapterLevel?.(p) ?? 1)
  };
}

/**
 * Where the omnibus's files would be written: next to where the first book's own export goes (its Book Details' output folder), named after the
 * omnibus. The output folder is made absolute here, so it does not depend on where the composed book is said to be.
 */
async function composeFor(projectDir: string, recipe: OmnibusRecipe, deps: ExportDeps) {
  const { books, errors } = await readBooks(projectDir, recipe.files, deps);
  const composed = composeOmnibus(recipe, books);
  composed.errors.unshift(...errors);
  if (books[0]) composed.details.export.outputDir = resolveOutputDir(joinParts(projectDir, ...books[0].path.split('/')), books[0].details.export.outputDir);
  return composed;
}

export async function planOmnibus(projectDir: string, recipe: OmnibusRecipe, deps: ExportDeps): Promise<ExportPlan & { errors: string[]; warnings: string[] }> {
  const c = await composeFor(projectDir, recipe, deps);
  const plan = await planExport(joinPath(projectDir, OMNIBUS_FILE), deps, c.details);
  return { ...plan, errors: c.errors, warnings: c.warnings };
}

/** Builds the omnibus's enabled outputs, as one book. */
export async function runOmnibus(
  projectDir: string,
  recipe: OmnibusRecipe,
  deps: ExportDeps,
  onProgress: (p: ExportProgress) => void = () => undefined,
  signal?: AbortSignal
): Promise<ExportResult> {
  onProgress({ kind: 'prepare', message: 'Reading the manuscripts…' });
  const c = await composeFor(projectDir, recipe, deps);
  if (c.errors.length) return { ok: false, errors: c.errors, warnings: c.warnings, outputs: [] };
  const file = joinPath(projectDir, OMNIBUS_FILE);
  const result = await runExport(file, omnibusDeps(deps, file, c), onProgress, signal);
  result.warnings.unshift(...c.warnings);
  return result;
}
