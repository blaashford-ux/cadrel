import { getPath } from '../src/shared/export/layers';
import { MATTER_PATHS } from '../src/shared/matterSets';
/**
 * What the AI server does about formatting a Book (FORMAT-PLAN.md, F1.5): look up what exists, read a Book's format, apply a profile or sets,
 * change named settings, make the files and undo. No Electron: the same layers, profiles and export code the Format page uses, so a Book
 * formatted by an assistant and by hand get the same files. The print PDF needs Chromium, so it is made only when a `buildPdf` is given.
 */
import { scanCleanup, cleanupNotes, cleanupSummary } from '../src/shared/export/cleanup';
import { reviewFormat } from '../src/shared/export/formatReview';
import { checkStoreCopy, storeCopyFacts, type KnownLink } from '../src/shared/export/storeCopy';
import type { PrintTweak } from '../src/shared/export/model';
import type { PrintProblem } from '../src/shared/export/printProblems';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { defaultAppDefaults, sanitizeAppDefaults } from '../src/shared/appDefaults';
import { applyEditions } from '../src/shared/export/applyEditions';
import { DesignStore } from './designSets';
import { MatterStore } from './matterSets';
import { ProfileStore } from './formatProfiles';
import { createBookLayers, projectDirOf } from './bookLayers';
import { applyProfile, firstVisit, bookState, defaultProfileFor, findProfile, NeedsConfirmation, undoFormat, type FormatSources } from './formatApply';
import { makeNodeExportDeps } from './export/nodeDeps';
import { FontLibrary, FONT_LIBRARY_DIR } from './fontLibrary';
import { EPUBCHECK_NOT_RUN, runExport, runLorem, runOmnibus, planOmnibus, validationMessage, type ExportDeps } from './export/run';
import { locateEpubCheck, runEpubCheck } from './export/epubcheck';
import type { ExportOutput, ExportValidation } from '../src/shared/api';
import { BOX_CONTENTS, BOX_NUMBERING, defaultOmnibusRecipe, sanitizeOmnibusRecipe, type OmnibusRecipe } from '../src/shared/export/omnibus';
import { loadDetails, saveDetails, saveEditions, snapshotSettings } from './export/sidecar';
import { CHANNELS, EDITION_TEMPLATES, editionFromTemplate, isPrint, outputsFromEditions, PAPERS, type Edition, type EditionKind } from '../src/shared/export/editions';
import { STARTER_DESIGNS, findByName, starterMatter, type FormatProfile } from '../src/shared/formatProfiles';
import { makeProjects } from '../src/shared/backend/projects';
import { sanitizeSettings } from '../src/shared/backend/settings';
import { sidecarPathFor } from '../src/shared/export/sidecar';
import { sanitizeFileName } from '../src/shared/export/outputs';
import { safeUrl } from '../src/shared/export/matter';
import { hardcoverTrims, PAPERBACK_TRIMS, TRIM_SIZES } from '../src/shared/export/trim';
import { RUNNING_HEADS, STORE_KEYS, type StoreKey } from '../src/shared/export/model';
import { nodeFs } from './nodeFs';
import type { BookBuild } from '../src/shared/export/assemble';

export const INGRAM_NOTE = 'Cadrel doesn’t make IngramSpark print files (they need PDF/X). Use a KDP paperback or hardcover edition, or convert the PDF with another tool.';

export interface FormatToolsOptions {
  /** The folder of projects. */
  root: string;
  /** Write's data folder (settings, design sets, matter sets, profiles). */
  dataDir: string;
  /** The bundled font folders. */
  fontsDir: string;
  /** Makes the print PDF. Absent where Chromium is not available (the AI server on its own). */
  buildPdf?: ExportDeps['buildPdf'];
  /** Told what an export made, so the Studio learns each print edition's size (docs/UX-PLAN.md step 21). */
  onExported?: (file: string, projectDir: string, outputs: ExportOutput[]) => Promise<void>;
  /** Store links for a Book's back-matter titles found in Market and Launch records (the Cadrel app has them; Write on its own does not). */
  knownLinks?: (project: string, book: string) => Promise<KnownLink[]>;
  /** Lays the book out and returns images of chosen pages (the app's layout). Absent where the app is not reachable. */
  previewPages?: (book: BookBuild, pages: number[]) => Promise<{ images: Uint8Array[]; pages: number; problems?: PrintProblem[]; staleTweaks?: PrintTweak[] }>;
}

export interface BookRef {
  project: string;
  /** Relative to the project, "/" separated. */
  rel: string;
  file: string;
  title: string;
}

/** The settings a person may name in `set`, with the Book field each one changes. */
const matterKindOfField = (p: string): boolean => MATTER_PATHS.front.includes(p) || MATTER_PATHS.back.includes(p);
const SETTABLE: Record<string, { path: string; kind: 'text' | 'bool' | 'number' | 'choice'; choices?: readonly string[]; note: string }> = {
  title: { path: 'title', kind: 'text', note: 'The book’s title' },
  subtitle: { path: 'subtitle', kind: 'text', note: 'The subtitle' },
  author: { path: 'author', kind: 'text', note: 'The author or pen name' },
  publisher: { path: 'copyright.publisher', kind: 'text', note: 'The publisher on the copyright page' },
  year: { path: 'copyright.year', kind: 'text', note: 'The copyright year' },
  edition_line: { path: 'copyright.edition', kind: 'text', note: 'The edition line on the copyright page, e.g. First Edition' },
  language: { path: 'export.epub.language', kind: 'text', note: 'The ebook’s language code, e.g. en' },
  description: { path: 'export.epub.description', kind: 'text', note: 'The ebook’s description' },
  scene_break: { path: 'export.sceneBreak', kind: 'text', note: 'The scene-break symbol' },
  validate: { path: 'export.validate', kind: 'bool', note: 'Check each export: EPUBCheck, the store’s rules and accessibility on an EPUB; the print preflight on a print PDF (on by default)' },
  contents_nested: { path: 'export.contentsNested', kind: 'bool', note: 'The Contents lists each part (or box-set book) with its chapters indented under it' },
  smart_quotes: { path: 'export.smartQuotes', kind: 'choice', choices: ['auto', 'always', 'never'], note: 'Typographic quotes' },
  drop_caps: { path: 'export.epub.dropCaps', kind: 'bool', note: 'A drop cap on each chapter’s first paragraph (ebook)' },
  drop_cap_lines: { path: 'export.design.firstParagraph.dropLines', kind: 'number', note: 'The drop cap’s height in lines (2 to 5)' },
  drop_cap_size: { path: 'export.design.firstParagraph.dropSize', kind: 'number', note: 'The drop cap’s size as a multiple of the usual (0.7 to 1.4)' },
  drop_cap_gap: { path: 'export.design.firstParagraph.dropGap', kind: 'number', note: 'The gap between the drop cap and the text, in em (0 to 0.5)' },
  drop_cap_colour: { path: 'export.design.firstParagraph.dropColour', kind: 'text', note: 'The drop cap’s colour as #rrggbb; empty for the text colour' },
  drop_cap_font: { path: 'export.design.firstParagraph.dropFont', kind: 'text', note: 'The drop cap’s font family; empty for the text font' },
  heading_space_before: { path: 'export.design.heading.spaceBefore', kind: 'number', note: 'Extra space above a chapter heading, in em (0 to 4)' },
  heading_space_after: { path: 'export.design.heading.spaceAfter', kind: 'number', note: 'Extra space below a chapter heading, in em (0 to 4)' },
  figures: { path: 'export.design.type.figures', kind: 'choice', choices: ['default', 'oldstyle', 'lining'], note: 'Number style in the text, where the font has it' },
  ligatures: { path: 'export.design.type.ligatures', kind: 'bool', note: 'Ligatures such as fi and fl, where the font has them' },
  kerning: { path: 'export.design.type.kerning', kind: 'bool', note: 'Kerning (pair spacing) in the text' },
  hyphenate: { path: 'export.pdf.hyphenate', kind: 'bool', note: 'Hyphenate long words in the print PDF (the book’s language needs hyphenation patterns)' },
  word_spacing: { path: 'export.pdf.wordSpacing', kind: 'number', note: 'Print space between words, in em added to each space (-0.1 to 0.1; -0.03 is the default, 0 is normal; small negative values even out justified lines)' },
  balance_last_lines: { path: 'export.pdf.balanceLastLines', kind: 'bool', note: 'Print: avoid a last line of one short word' },
  running_head: { path: 'export.pdf.runningHead', kind: 'choice', choices: RUNNING_HEADS, note: 'The print running head: none, author, title, authorTitle (author on left pages, title on right), chapter, authorChapter, titleChapter' },
  front_numbers: { path: 'export.pdf.frontNumbers', kind: 'choice', choices: ['none', 'roman'], note: 'Print page numbers in the front matter: none, or Roman numerals on the Contents page' },
  start_page: { path: 'export.pdf.startPage', kind: 'number', note: 'The print page number of the first chapter’s first page (1 to 999; usually 1)' },
  opener_folios: { path: 'export.pdf.openerFolios', kind: 'bool', note: 'Print a page number on a chapter’s first page' },
  widow_lines: { path: 'export.pdf.widows', kind: 'number', note: 'The fewest lines of a paragraph left at the top of a print page (1 to 4)' },
  orphan_lines: { path: 'export.pdf.orphans', kind: 'number', note: 'The fewest lines of a paragraph left at the foot of a print page (1 to 4)' },
  print_font_size: { path: 'export.pdf.fontSize', kind: 'number', note: 'The print type size in points (8 to 28; a large print edition starts at 16)' },
  line_height: { path: 'export.pdf.lineHeight', kind: 'number', note: 'Print line spacing as a multiple of the type size (1 to 2.2; 1.25 is the default, large print uses 1.5)' },
  extra_inside_margin: { path: 'export.pdf.gutterExtra', kind: 'number', note: 'Print: inches added to KDP’s inside margin when it is automatic (0 to 0.5; 0.0625 is the default). Raise it if KDP says text is outside the margins' },
  print_links: { path: 'export.pdf.links', kind: 'bool', note: 'Keep web addresses clickable in the print PDF (off by default: KDP removes them as non-printable markup)' },
  print_footnotes: { path: 'export.pdf.footnotes', kind: 'choice', choices: ['page', 'endnotes'], note: 'Print footnotes at the foot of the page, or as endnotes at the end of each chapter' },
  ...Object.fromEntries(
    (['stats', 'system', 'notice', 'texts', 'letter', 'handwritten'] as const).map((k) => [`usual_title_${k}`, { path: `export.design.elements.titles.${k}`, kind: 'text' as const, note: `The title a “${k}” block prints when it has none of its own (empty: none)` }])
  ),
  output_folder: { path: 'export.outputDir', kind: 'text', note: 'Where the files go, relative to the manuscript’s folder' }
};
const EDITION_SETTABLE = ['name', 'isbn', 'trim', 'paper', 'bleed', 'store'] as const;

/**
 * What the export's validators found, for a tool's answer. EPUBCheck's line says whether it ran: "could not run" is never "passed", and the
 * pack's `verified` date is empty when its limits were never read from the store's own pages.
 */
function checksOf(v: ExportValidation) {
  const e = v.epubcheck;
  return {
    epubcheck: e.status === 'ran' ? `ran (EPUBCheck ${e.version}): ${e.errors} error${e.errors === 1 ? '' : 's'}, ${e.warnings} warning${e.warnings === 1 ? '' : 's'}` : e.status === 'not run' ? `${EPUBCHECK_NOT_RUN}: ${e.reason}` : 'not applicable',
    ...(v.pack ? { rules: `${v.pack.title}${v.pack.verified ? ` (limits read from the store on ${v.pack.verified})` : ' (limits NOT verified against the store’s pages)'}` } : {}),
    problems: v.problems.map((p) => ({ grade: p.grade, source: p.source, message: validationMessage(p) }))
  };
}

const lower = (s: string) => s.trim().toLowerCase();
const fail = (m: string): never => {
  throw new Error(m);
};

export class FormatTools {
  readonly designs: DesignStore;
  readonly matter: MatterStore;
  readonly profiles: ProfileStore;
  private readonly projects = makeProjects(nodeFs);
  private readonly sources: FormatSources;

  constructor(private readonly o: FormatToolsOptions) {
    this.designs = new DesignStore(path.join(o.dataDir, 'design-sets.json'), undefined, STARTER_DESIGNS);
    this.matter = new MatterStore(path.join(o.dataDir, 'matter-sets.json'), undefined, () => starterMatter(null));
    this.profiles = new ProfileStore(path.join(o.dataDir, 'format-profiles.json'));
    const layers = createBookLayers({ appDefaults: () => this.appDefaults(), matterSets: () => this.matter.list(), designSets: () => this.designs.list() });
    this.sources = { designSets: () => this.designs.list(), matterSets: () => this.matter.list(), profiles: () => this.profiles.list(), defaultProfileFor: (p) => this.profiles.defaultFor(p), defaultsFor: layers.defaultsFor };
    this.cachedApp = defaultAppDefaults();
    void this.refreshApp();
  }

  // The app's own defaults live in Write's settings file. They are read before each call so a change made in the app is seen.
  private cachedApp;
  private async refreshApp(): Promise<void> {
    try {
      const raw = JSON.parse(await fsp.readFile(path.join(this.o.dataDir, 'settings.json'), 'utf8'));
      this.cachedApp = sanitizeSettings(raw).appDefaults ?? defaultAppDefaults();
    } catch {
      this.cachedApp = defaultAppDefaults();
    }
  }
  private appDefaults() {
    return this.cachedApp;
  }
  private async ready() {
    await this.refreshApp();
    return this;
  }

  // ---- finding a Book ------------------------------------------------------------------------

  async books(): Promise<BookRef[]> {
    const { projects } = await this.projects.listProjects(this.o.root);
    const out: BookRef[] = [];
    for (const p of projects) {
      const meta = await this.projects.readMeta(p.path);
      for (const rel of meta?.manuscripts ?? []) {
        const file = path.join(p.path, ...rel.split('/'));
        if (!/\.(md|markdown)$/i.test(file) || !(await fsp.stat(file).then((s) => s.isFile(), () => false))) continue;
        const title = (await loadDetails(file, await this.sources.defaultsFor(file)).catch(() => null))?.details.title || path.basename(rel, path.extname(rel));
        out.push({ project: p.name, rel, file, title });
      }
    }
    return out;
  }

  /** The one Book meant by a name: its title, its file name, its project's name, or "project / file". Unknown or ambiguous names are refused with the candidates. */
  async locate(ref: string): Promise<BookRef> {
    const all = await this.books();
    const r = lower(ref);
    const label = (b: BookRef) => `“${b.title}” (${b.project} / ${b.rel})`;
    const tries: ((b: BookRef) => boolean)[] = [
      (b) => lower(`${b.project} / ${b.rel}`) === r || lower(`${b.project}/${b.rel}`) === r,
      (b) => lower(b.title) === r,
      (b) => lower(path.basename(b.rel, path.extname(b.rel))) === r,
      (b) => lower(b.project) === r,
      (b) => lower(b.title).startsWith(r)
    ];
    for (const t of tries) {
      const hit = all.filter(t);
      if (hit.length === 1) return hit[0]!;
      if (hit.length > 1) return fail(`More than one book matches “${ref}”: ${hit.map(label).join('; ')}. Use “project / file”.`);
    }
    return fail(`There is no book “${ref}”. These exist: ${all.map(label).join('; ') || 'none'}.`);
  }

  // ---- format_options -------------------------------------------------------------------------

  async options() {
    await this.ready();
    const [profiles, designs, matter] = await Promise.all([this.profiles.list(), this.designs.list(), this.matter.list()]);
    return {
      profiles: profiles.map((p) => ({ id: p.id, name: p.name, summary: this.describe(p, designs, matter) })),
      design_sets: designs.map((d) => ({ id: d.id, name: d.name })),
      front_matter_sets: matter.filter((m) => m.kind === 'front').map((m) => ({ id: m.id, name: m.name })),
      back_matter_sets: matter.filter((m) => m.kind === 'back').map((m) => ({ id: m.id, name: m.name })),
      edition_templates: EDITION_TEMPLATES.map((t) => ({ id: t.id, name: t.name, kind: t.kind, channel: t.channel, trim: t.trim || undefined })),
      settable_fields: Object.fromEntries(Object.entries(SETTABLE).map(([k, v]) => [k, v.note + (v.choices ? ` (${v.choices.join(' | ')})` : '')])),
      settable_edition_fields: [...EDITION_SETTABLE]
    };
  }
  private describe(p: FormatProfile, designs: { id: string; name: string }[], matter: { id: string; name: string }[]): string {
    const bits = [p.design ? `${designs.find((d) => d.id === p.design)?.name ?? 'a design set'} design` : 'own design'];
    if (p.front) bits.push(`front: ${matter.find((m) => m.id === p.front)?.name ?? p.front}`);
    if (p.back) bits.push(`back: ${matter.find((m) => m.id === p.back)?.name ?? p.back}`);
    bits.push(p.editions.map((e) => EDITION_TEMPLATES.find((t) => t.id === e)?.name ?? e).join(', ') || 'no editions');
    return bits.join('; ');
  }

  // ---- format_status ---------------------------------------------------------------------------

  async status(ref: string) {
    await this.ready();
    const b = await this.locate(ref);
    const defaults = await this.sources.defaultsFor(b.file);
    const loaded = await loadDetails(b.file, defaults);
    const [designs, matter] = await Promise.all([this.designs.list(), this.matter.list()]);
    const problems: { severity: 'error' | 'warning'; message: string; fix: string }[] = [];
    if (!loaded.details.title.trim()) problems.push({ severity: 'error', message: 'The book has no title.', fix: 'format_set with title' });
    if (!loaded.details.author.trim()) problems.push({ severity: 'error', message: 'The book has no author.', fix: 'format_set with author' });
    if (loaded.editions.length === 0) problems.push({ severity: 'error', message: 'The book has no editions, so nothing would be made.', fix: 'format_apply with a profile or editions' });
    const dir = path.resolve(path.dirname(b.file), loaded.details.export.outputDir);
    const files = await fsp.readdir(dir).catch(() => [] as string[]);
    const settingsM = await fsp.stat(sidecarPathFor(b.file)).then((s) => s.mtimeMs, () => 0);
    const textM = await fsp.stat(b.file).then((s) => s.mtimeMs, () => 0);
    const exports = await Promise.all(
      files
        .filter((f) => /\.(epub|pdf|docx)$/i.test(f) && f.startsWith(sanitizeFileName(loaded.details.title)))
        .map(async (f) => {
          const m = (await fsp.stat(path.join(dir, f))).mtimeMs;
          return { file: path.join(dir, f), made: new Date(m).toISOString(), out_of_date: m < Math.max(settingsM, textM) };
        })
    );
    return {
      book: { title: b.title, project: b.project, file: b.rel },
      design_set: designs.find((d) => d.id === loaded.design.design)?.name ?? null,
      front_matter_set: matter.find((m) => m.id === loaded.matter.front)?.name ?? null,
      back_matter_set: matter.find((m) => m.id === loaded.matter.back)?.name ?? null,
      default_profile: (await defaultProfileFor(this.sources, b.file)).name,
      has_settings: loaded.exists,
      editions_saved: loaded.editionsSaved,
      editions: loaded.editions.map((e) => ({ id: e.id, name: e.name, kind: e.kind, channel: e.channel, isbn: e.isbn || undefined, trim: e.trim || undefined, paper: isPrint(e.kind) ? e.paper : undefined })),
      problems,
      last_exports: exports
    };
  }

  // ---- format_apply ----------------------------------------------------------------------------

  /** Applies a profile, or individual sets and editions, to a Book. Returns what changed and an `undo` id. */
  async apply(ref: string, req: { profile?: string; design?: string; front?: string; back?: string; editions?: string[]; replace_own?: boolean }) {
    await this.ready();
    const b = await this.locate(ref);
    const base = req.profile ? await findProfile(this.sources, req.profile) : null;
    const [designs, matter] = await Promise.all([this.designs.list(), this.matter.list()]);
    const profile: FormatProfile = {
      id: 'adhoc',
      name: base?.name ?? 'Chosen sets',
      design: req.design ? findByName(designs, req.design, 'design set').id : base?.design ?? null,
      front: req.front ? findByName(matter.filter((m) => m.kind === 'front'), req.front, 'front matter set').id : base?.front ?? null,
      back: req.back ? findByName(matter.filter((m) => m.kind === 'back'), req.back, 'back matter set').id : base?.back ?? null,
      editions: [...new Set([...(base?.editions ?? []), ...(req.editions ?? []).map((e) => this.template(e).id)])],
      updated: ''
    };
    try {
      const r = await applyProfile(this.sources, b.file, profile, { replaceOwn: req.replace_own === true, matter: [...(req.front ? ['front' as const] : []), ...(req.back ? ['back' as const] : [])] });
      return {
        book: b.title,
        applied: profile.name,
        changed: r.plan.links.map((l) => `${l.kind}: ${l.from ?? 'own'} → ${l.to}`).concat(r.plan.addedEditions.map((e) => `added edition ${e.name}`)),
        nothing_to_change: r.undo === null,
        replaced_own_fields: r.plan.replacedFields,
        // a profile's matter sets are only offered: apply one by naming it in front or back
        suggested_matter: (['front', 'back'] as const).flatMap((k) => (profile[k] && !(k === 'front' ? req.front : req.back) ? matter.filter((m) => m.id === profile[k]).map((m) => `${k}: ${m.name}`) : [])),
        skipped: r.plan.missing,
        undo: r.undo ?? undefined
      };
    } catch (e) {
      if (e instanceof NeedsConfirmation) return fail(`${e.message} Call again with replace_own: true to replace them.`);
      throw e;
    }
  }

  /** An edition template named by id, name, or kind (ebook → the Kindle one, paperback → 5.5 × 8.5, …), unique prefix allowed. */
  private template(name: string) {
    const kinds: Record<string, string> = { epub: 'wide', ebook: 'wide', kindle: 'kindle', paperback: 'pb-5-5x8-5', print: 'pb-5-5x8-5', hardcover: 'hc-6x9', 'large print': 'lp-6x9', docx: 'docx', word: 'docx' };
    return findByName(EDITION_TEMPLATES, kinds[lower(name)] ?? name, 'edition template');
  }

  // ---- format_set ------------------------------------------------------------------------------

  /** Sets named fields on a Book, or on one of its editions. Unknown names are refused with the valid ones. */
  async set(ref: string, fields: Record<string, unknown>, edition?: string) {
    await this.ready();
    const b = await this.locate(ref);
    const defaults = await this.sources.defaultsFor(b.file);
    const loaded = await loadDetails(b.file, defaults);
    const names = edition ? [...EDITION_SETTABLE] : Object.keys(SETTABLE);
    const unknown = Object.keys(fields).filter((k) => !names.includes(k));
    if (unknown.length) fail(`${edition ? 'An edition has' : 'A book has'} no setting “${unknown.join('”, “')}”. Valid: ${names.join(', ')}.`);
    if (Object.keys(fields).length === 0) fail('Nothing to set.');
    const undo = await snapshotSettings(b.file);
    const changed: string[] = [];
    if (edition) {
      const eds = loaded.editions.map((e) => ({ ...e }));
      const target = findByName(eds.map((e) => ({ id: e.id, name: e.name })), edition, 'edition');
      const e = eds.find((x) => x.id === target.id)!;
      for (const [k, v] of Object.entries(fields)) {
        if (k === 'bleed') e.bleed = v === true;
        else if (k === 'paper') {
          if (!(PAPERS as readonly string[]).includes(String(v))) fail(`paper must be one of ${PAPERS.join(', ')}.`);
          e.paper = v as Edition['paper'];
        } else if (k === 'store') {
          if (e.kind !== 'ebook') fail('Only an ebook edition has a store.');
          if (!(CHANNELS as readonly string[]).includes(String(v))) fail(`store must be one of ${CHANNELS.join(', ')}.`);
          e.channel = v as Edition['channel'];
        } else if (k === 'trim') {
          const allowed = e.kind === 'hardcover' ? hardcoverTrims() : e.kind === 'paperback' || e.kind === 'largePrint' ? PAPERBACK_TRIMS : TRIM_SIZES;
          if (!allowed.some((t) => t.key === String(v))) fail(`trim must be one of ${allowed.map((t) => t.key).join(', ')}${e.kind === 'hardcover' ? ' for a hardcover' : ''}.`);
          e.trim = String(v);
        } else (e as unknown as Record<string, unknown>)[k] = String(v);
        changed.push(`${e.name}: ${k} = ${String(v)}`);
      }
      const details = structuredClone(loaded.details);
      applyEditions(details, eds);
      const next = await saveEditions(b.file, eds, defaults);
      await saveDetails(b.file, details, [...loaded.overrides, ...(details.export.pdf.trim !== loaded.details.export.pdf.trim ? ['export.pdf.trim'] : []), ...(JSON.stringify(details.export.outputs) !== JSON.stringify(loaded.details.export.outputs) ? ['export.outputs.epub', 'export.outputs.pdf', 'export.outputs.docx'] : [])], defaults);
      void next;
    } else {
      const details = structuredClone(loaded.details) as unknown as Record<string, unknown>;
      const own = new Set(loaded.overrides);
      for (const [k, v] of Object.entries(fields)) {
        const s = SETTABLE[k]!;
        let value: unknown = v;
        if (s.kind === 'bool') value = v === true;
        else if (s.kind === 'choice') {
          if (!s.choices!.includes(String(v))) fail(`${k} must be one of ${s.choices!.join(', ')}.`);
        } else if (s.kind === 'number') {
          value = Number(v);
          if (!Number.isFinite(value as number)) fail(`${k} must be a number.`);
        } else value = String(v);
        const keys = s.path.split('.');
        let cur = details;
        for (const key of keys.slice(0, -1)) cur = cur[key] as Record<string, unknown>;
        cur[keys[keys.length - 1]!] = value;
        if (!['title', 'subtitle'].includes(k)) own.add(s.path);
        changed.push(`${k} = ${String(value)}`);
      }
      await saveDetails(b.file, details as never, [...own], defaults);
    }
    return { book: b.title, changed, undo };
  }

  // ---- format_override ---------------------------------------------------------------------------

  /**
   * Gives one edition (or every one) its own words on a front or back matter page. The Book's pages are not touched: format_set changes
   * those. With `remove`, the editions go back to the Book's pages.
   */
  async override(ref: string, fields: Record<string, unknown>, edition?: string, remove?: boolean) {
    await this.ready();
    const b = await this.locate(ref);
    const defaults = await this.sources.defaultsFor(b.file);
    const loaded = await loadDetails(b.file, defaults);
    const names = Object.keys(SETTABLE).filter((k) => matterKindOfField(SETTABLE[k]!.path));
    const unknown = Object.keys(fields).filter((k) => !names.includes(k));
    if (unknown.length) fail(`Only front and back matter can be overridden, not “${unknown.join('”, “')}”. Valid: ${names.join(', ')}.`);
    if (!remove && Object.keys(fields).length === 0) fail('Nothing to set.');
    const eds = loaded.editions.map((e) => ({ ...e }));
    const chosen = edition ? [eds.find((x) => x.id === findByName(eds.map((e) => ({ id: e.id, name: e.name })), edition, 'edition').id)!] : eds;
    const undo = await snapshotSettings(b.file);
    const changed: string[] = [];
    for (const e of chosen) {
      if (remove) {
        const gone = Object.keys(fields).length ? Object.keys(fields).map((k) => SETTABLE[k]!.path) : names.map((k) => SETTABLE[k]!.path);
        e.overrides = Object.fromEntries(Object.entries(e.overrides).filter(([p]) => !gone.includes(p)));
        changed.push(`${e.name}: the Book’s pages again`);
        continue;
      }
      for (const [k, v] of Object.entries(fields)) {
        const s = SETTABLE[k]!;
        const value = s.kind === 'bool' ? v === true : String(v);
        e.overrides = { ...e.overrides, [s.path]: value };
        e.base = { ...e.base, [s.path]: getPath(loaded.details, s.path) };
        changed.push(`${e.name}: ${k} = ${String(value)}`);
      }
    }
    await saveEditions(b.file, eds, defaults);
    return { book: b.title, changed, undo };
  }

  // ---- format_store_links ----------------------------------------------------------------------

  /**
   * Sets a title's link for each store on a book's back matter (a title on its Also-by page, or a link on its Continue-the-story page). A store's edition
   * uses its own link, else the title's universal link. An empty address clears that store's link.
   */
  async storeLinks(ref: string, title: string, links: Record<string, string>) {
    await this.ready();
    const b = await this.locate(ref);
    const defaults = await this.sources.defaultsFor(b.file);
    const loaded = await loadDetails(b.file, defaults);
    const bad = Object.keys(links).filter((k) => !(STORE_KEYS as readonly string[]).includes(k));
    if (bad.length) fail(`No store “${bad.join('”, “')}”. The stores are ${STORE_KEYS.join(', ')}.`);
    if (Object.keys(links).length === 0) fail('Nothing to set.');
    for (const [k, v] of Object.entries(links)) if (v.trim() && !safeUrl(v)) fail(`The ${k} link isn’t a web address (http or https).`);
    const details = structuredClone(loaded.details);
    const want = lower(title);
    const hits: { stores?: Partial<Record<StoreKey, string>> }[] = [
      ...details.back.alsoBy.items.filter((it) => lower(it.title) === want),
      ...details.back.links.items.filter((it) => lower(it.label) === want)
    ];
    if (hits.length === 0) fail(`“${b.title}” has no title or link called “${title}” in its back matter. Add it first, or use the exact title.`);
    const undo = await snapshotSettings(b.file);
    const changed: string[] = [];
    for (const it of hits) {
      const stores = { ...(it.stores ?? {}) };
      for (const [k, v] of Object.entries(links)) {
        if (v.trim()) stores[k as StoreKey] = v.trim();
        else delete stores[k as StoreKey];
        changed.push(`${title}: ${k} = ${v.trim() || '(cleared)'}`);
      }
      if (Object.keys(stores).length) it.stores = stores;
      else delete it.stores;
    }
    const own = new Set(loaded.overrides);
    own.add('back.alsoBy.items');
    own.add('back.links.items');
    await saveDetails(b.file, details, [...own], defaults);
    return { book: b.title, changed, undo };
  }

  // ---- format_boxset ---------------------------------------------------------------------------

  private async projectNamed(name: string) {
    const { projects } = await this.projects.listProjects(this.o.root);
    const hit = projects.filter((p) => lower(p.name) === lower(name));
    if (hit.length !== 1) fail(hit.length === 0 ? `No project called “${name}”. Projects: ${projects.map((p) => p.name).join(', ') || 'none'}.` : `More than one project is called “${name}”.`);
    return hit[0]!;
  }

  /**
   * Reads, or changes, a project's box set: the books it links (by title or file name, in reading order), its title and author, how the Contents lists
   * the books, whether chapter numbers run on, and which book supplies the front and back matter. The books are read each time it is made, so a change
   * to any book reaches the box set.
   */
  async boxSet(project: string, change: { books?: string[]; title?: string; subtitle?: string; author?: string; isbn?: string; contents?: string; numbering?: string; matter_from?: string; outputs?: string[] } = {}) {
    await this.ready();
    const p = await this.projectNamed(project);
    const meta = await this.projects.readMeta(p.path);
    let recipe: OmnibusRecipe = meta?.omnibus ?? defaultOmnibusRecipe();
    const changed: string[] = [];
    const all = (await this.books()).filter((b) => b.project === p.name);
    const bookRel = (ref: string): string => {
      const r = lower(ref);
      const hit = all.filter((b) => lower(b.title) === r || lower(b.rel) === r || lower(path.basename(b.rel, path.extname(b.rel))) === r);
      if (hit.length !== 1) fail(hit.length === 0 ? `“${ref}” is not a manuscript of ${p.name}. Its manuscripts: ${all.map((b) => `“${b.title}”`).join(', ') || 'none'}.` : `“${ref}” names more than one book; use its file name.`);
      return hit[0]!.rel;
    };
    if (change.books) {
      recipe = { ...recipe, files: change.books.map(bookRel) };
      changed.push(`books = ${recipe.files.join(', ')}`);
    }
    for (const k of ['title', 'subtitle', 'author', 'isbn'] as const) {
      if (change[k] !== undefined) {
        recipe = { ...recipe, [k]: change[k] };
        changed.push(`${k} = ${change[k]}`);
      }
    }
    if (change.contents !== undefined) {
      if (!(BOX_CONTENTS as readonly string[]).includes(change.contents)) fail(`contents must be one of ${BOX_CONTENTS.join(', ')} (flat: one list; nested: each book's chapters under it; books: one line per book).`);
      recipe = { ...recipe, contents: change.contents as OmnibusRecipe['contents'] };
      changed.push(`contents = ${change.contents}`);
    }
    if (change.numbering !== undefined) {
      if (!(BOX_NUMBERING as readonly string[]).includes(change.numbering)) fail(`numbering must be one of ${BOX_NUMBERING.join(', ')}.`);
      recipe = { ...recipe, numbering: change.numbering as OmnibusRecipe['numbering'] };
      changed.push(`numbering = ${change.numbering}`);
    }
    if (change.matter_from !== undefined) {
      recipe = { ...recipe, matterFrom: change.matter_from === '' ? '' : bookRel(change.matter_from) };
      changed.push(`matter_from = ${recipe.matterFrom || 'the last book'}`);
    }
    if (change.outputs) {
      const bad = change.outputs.filter((o) => !['epub', 'pdf', 'docx'].includes(o));
      if (bad.length) fail(`No output “${bad.join('”, “')}”. Use epub, pdf or docx.`);
      recipe = { ...recipe, outputs: { epub: change.outputs.includes('epub'), pdf: change.outputs.includes('pdf'), docx: change.outputs.includes('docx') } };
      changed.push(`outputs = ${change.outputs.join(', ')}`);
    }
    const clean = sanitizeOmnibusRecipe(recipe);
    if (!clean) fail('That box set could not be read.');
    if (changed.length) await this.projects.updateMeta(p.path, { omnibus: clean });
    const plan = clean!.files.length ? await planOmnibus(p.path, clean!, this.exportDepsFor()).catch(() => null) : null;
    return { project: p.name, boxSet: clean, changed, problems: plan?.errors ?? [], notes: plan?.warnings ?? [], will_make: plan?.outputs.map((o) => o.path) ?? [] };
  }

  private exportDepsFor(): ExportDeps {
    return {
      ...makeNodeExportDeps(this.o.fontsDir, (f) => this.sources.defaultsFor(f), undefined, () => new FontLibrary(path.join(this.o.dataDir, FONT_LIBRARY_DIR)).families()),
      buildPdf: this.o.buildPdf ?? (async () => fail('no PDF'))
    };
  }

  /** Makes the box set's files from the books as they are now. The print PDF is made only where the app's layout is available. */
  async boxSetExport(project: string) {
    const { boxSet, problems } = await this.boxSet(project);
    const p = await this.projectNamed(project);
    if (!boxSet || boxSet.files.length < 2) fail('This project has no box set yet. Use format_boxset with books (two or more) and a title first.');
    if (problems.length) return { project: p.name, made: [], not_made: problems, warnings: [] as string[] };
    let recipe: OmnibusRecipe = defaultOmnibusRecipe(boxSet ?? {});
    const skipped: string[] = [];
    if (recipe.outputs.pdf && !this.o.buildPdf) {
      recipe = { ...recipe, outputs: { ...recipe.outputs, pdf: false } };
      skipped.push('The print PDF needs Cadrel’s page layout, which is not available to this connection yet. Make it from the Format page in Cadrel.');
    }
    const r = await runOmnibus(p.path, recipe, this.exportDepsFor());
    return { project: p.name, made: r.outputs.map((o) => ({ file: o.path, bytes: o.bytes, ...(o.pages ? { pages: o.pages } : {}) })), not_made: [...r.errors, ...skipped], warnings: r.warnings };
  }

  // ---- format_undo -----------------------------------------------------------------------------

  async undo(ref: string, id: string) {
    const b = await this.locate(ref);
    if (!(await undoFormat(b.file, id))) fail(`There is no saved state “${id}” for “${b.title}”. Only the \`undo\` ids returned by format_apply and format_set work.`);
    return { book: b.title, restored: id };
  }

  // ---- format_preview --------------------------------------------------------------------------

  /** Page images of a print edition (the first print edition unless one is named), so the look can be checked. */
  /** Assembles a print edition the way the preview and the review lay it out: the Book, its details, the chosen edition and the book to lay out. */
  private async printLayout(ref: string, editionName?: string) {
    await this.ready();
    if (!this.o.previewPages) fail('Page previews need the Cadrel app, which is not available to this connection. Open Cadrel, or look at the Format page.');
    const b = await this.locate(ref);
    const defaults = await this.sources.defaultsFor(b.file);
    const loaded = await loadDetails(b.file, defaults);
    const print = loaded.editions.filter((e) => isPrint(e.kind));
    const chosen = editionName ? print.find((e) => lower(e.name) === lower(editionName) || e.id === editionName) ?? print.find((e) => lower(e.name).startsWith(lower(editionName))) : print[0];
    if (!chosen) fail(editionName ? `“${b.title}” has no print edition “${editionName}”. Its print editions: ${print.map((e) => `“${e.name}”`).join(', ') || 'none'}.` : `“${b.title}” has no print edition to preview. Apply a profile with a paperback or hardcover first.`);
    const details = structuredClone(loaded.details);
    if (!details.title.trim() || !details.author.trim()) fail('The book needs a title and an author before it can be laid out. Use format_set.');
    let captured: BookBuild | null = null;
    const deps: ExportDeps = {
      ...makeNodeExportDeps(this.o.fontsDir, (f) => this.sources.defaultsFor(f), undefined, () => new FontLibrary(path.join(this.o.dataDir, FONT_LIBRARY_DIR)).families()),
      loadDetails: async () => details,
      loadEditions: async () => [chosen!],
      writeBytes: async () => undefined,
      mkdirp: async () => undefined,
      buildPdf: async (book) => ((captured = book), { bytes: new Uint8Array(), pages: 0, gutter: 0, warnings: [] })
    };
    const r = await runExport(b.file, deps);
    if (!captured) fail(r.errors.join(' ') || 'The book could not be assembled.');
    return { b, loaded, details, chosen: chosen!, book: captured! as BookBuild, deps };
  }

  /** The heading level that starts a chapter in a manuscript, as the export reads it. */
  private async level(file: string): Promise<number> {
    return (await makeNodeExportDeps(this.o.fontsDir, (f) => this.sources.defaultsFor(f)).chapterLevel?.(file)) ?? 1;
  }

  async preview(ref: string, req: { edition?: string; pages?: number[] } = {}) {
    const { b, chosen, book } = await this.printLayout(ref, req.edition);
    const out = await this.o.previewPages!(book, req.pages?.length ? req.pages : [1]);
    return { book: b.title, edition: chosen.name, pageCount: out.pages, shown: (req.pages?.length ? req.pages : [1]).slice(0, out.images.length), images: out.images, problems: (out.problems ?? []).slice(0, 100), staleTweaks: out.staleTweaks ?? [] };
  }

  // ---- format_lorem ----------------------------------------------------------------------------

  /**
   * A page count from Lorem Ipsum: each print edition laid out with stand-in chapters of 2,500 words (up to `words`) between the Book's real front and
   * back matter. Nothing is written and the manuscript is untouched. The counts are returned, not sent to Art: the Format page's “Count pages” does that.
   */
  async lorem(ref: string, req: { words: number }) {
    await this.ready();
    const buildPdf = this.o.buildPdf;
    if (!buildPdf) fail('Page counts need Cadrel’s page layout, which is not available to this connection. Open Cadrel and use “Page count for the cover” on the Format page.');
    const b = await this.locate(ref);
    const loaded = await loadDetails(b.file, await this.sources.defaultsFor(b.file));
    const details = structuredClone(loaded.details);
    if (!details.title.trim() || !details.author.trim()) fail('The book needs a title and an author before it can be laid out. Use format_set.');
    const deps: ExportDeps = {
      ...makeNodeExportDeps(this.o.fontsDir, (f) => this.sources.defaultsFor(f), undefined, () => new FontLibrary(path.join(this.o.dataDir, FONT_LIBRARY_DIR)).families()),
      loadDetails: async () => details,
      loadEditions: async () => loaded.editions,
      buildPdf: buildPdf ?? (async () => fail('no PDF'))
    };
    const r = await runLorem(b.file, req.words, deps);
    if (!r.ok) fail(r.errors.join(' ') || 'The book could not be laid out.');
    return {
      book: b.title,
      lorem_words: r.words,
      chapters: r.chapters,
      editions: r.outputs.map((o) => ({ edition: o.edition ?? 'Print PDF', pages: o.pages, trim: o.spec?.trim, paper: o.spec?.paper })),
      note: 'Stand-in text in chapters of 2,500 words with the book’s real front and back matter; no file was made. To give these counts to Art for the paperback cover, use “Page count for the cover” on the Format page.',
      ...(r.warnings.length ? { warnings: r.warnings } : {})
    };
  }

  // ---- format_review (F8) ----------------------------------------------------------------------

  /**
   * What the assistant needs to review a Book's formatting: the laid-out print edition's problem pages, element use that is inconsistent across the
   * book, and missing matter, with the notes ready to send (each quoting the paragraph it is about). The layout is the app's, as `format_preview`.
   */
  async review(ref: string, req: { edition?: string } = {}) {
    const { b, loaded, chosen, book } = await this.printLayout(ref, req.edition);
    const out = await this.o.previewPages!(book, [1]);
    const markdown = await fsp.readFile(b.file, 'utf8');
    const level = await this.level(b.file);
    const r = reviewFormat({ file: b.rel, markdown, level, problems: out.problems ?? [], details: loaded.details, editions: loaded.editions, editionName: chosen.name, headingWords: (await this.sources.defaultsFor(b.file)).headingWords });
    return { book: b.title, edition: chosen.name, pages: out.pages, problems: (out.problems ?? []).length, notes: r.notes, unplaced: r.unplaced, missing: r.missing, summary: r.summary };
  }

  // ---- format_cleanup (F8) ---------------------------------------------------------------------

  /**
   * Finds, in the Book's manuscript, what Format could lay out as book elements and the typing habits that stop it (stat sheets, system messages,
   * texts and letters written as plain lines, scene breaks typed as glyphs, chapter titles that are not headings), as notes ready to send. A note
   * with a `fence` is a suggestion that wraps those paragraphs in the element when the author accepts it. Changes nothing.
   */
  async cleanup(ref: string) {
    await this.ready();
    const b = await this.locate(ref);
    const markdown = await fsp.readFile(b.file, 'utf8');
    const level = await this.level(b.file);
    const found = scanCleanup(b.rel, markdown, level);
    return { book: b.title, file: b.rel, found: found.length, notes: cleanupNotes(found), summary: cleanupSummary(found) };
  }

  /** Store links the Book's other books already hold for a title in their own back matter (a series' books list each other), as links this Book could use. */
  private async siblingLinks(except: BookRef): Promise<KnownLink[]> {
    const out: KnownLink[] = [];
    for (const other of await this.books().catch(() => [] as BookRef[])) {
      if (other.file === except.file) continue;
      const d = (await loadDetails(other.file, await this.sources.defaultsFor(other.file)).catch(() => null))?.details;
      if (!d) continue;
      for (const it of [...d.back.alsoBy.items.map((i) => ({ title: i.title, stores: i.stores })), ...d.back.links.items.map((i) => ({ title: i.label, stores: i.stores }))]) {
        for (const [store, url] of Object.entries(it.stores ?? {})) if (url?.trim() && it.title.trim()) out.push({ title: it.title, store: store as KnownLink['store'], url: url.trim(), from: `the back matter of “${other.title}”` });
      }
    }
    return out;
  }

  // ---- format_store_copy (F8) ------------------------------------------------------------------

  /**
   * The facts for drafting store descriptions: the stores the Book's editions are sold in with each description limit (from memory, flagged as
   * not verified), the Book's blurb and keywords when it has them, and which back-matter titles lack which store links, with the links that Market
   * or Launch records can fill. With `draft` (the text of Marketing/Store Copy.md), each store's section is checked against its limit.
   */
  async storeCopy(ref: string, req: { draft?: string } = {}) {
    await this.ready();
    const b = await this.locate(ref);
    const defaults = await this.sources.defaultsFor(b.file);
    const loaded = await loadDetails(b.file, defaults);
    const known = [...((await this.o.knownLinks?.(b.project, b.title).catch(() => [])) ?? []), ...(await this.siblingLinks(b))];
    const facts = storeCopyFacts(loaded.details, loaded.editions, known);
    const read = (name: string) => fsp.readFile(path.join(this.o.root, b.project, name), 'utf8').catch(() => null);
    // a file chosen as the blurb or the keywords (Files → Use this file as…) wins over the usual one
    const chosen: Record<string, { folder?: string; file?: string }> = await read('.cadrel/designated-docs.json').then((t) => (t ? JSON.parse(t) : {})).catch(() => ({}));
    const doc = async (role: 'blurb' | 'keywords', usual: string) => {
      const r = chosen[role];
      const inside = !!r?.folder && !!r.file && !`${r.folder}/${r.file}`.split(/[\\/]/).includes('..');
      return (inside ? await fsp.readFile(path.join(this.o.root, r!.folder!, r!.file!), 'utf8').catch(() => null) : null) ?? (await read(usual));
    };
    const [blurb, keywords] = await Promise.all([doc('blurb', 'Marketing/Blurb.md'), doc('keywords', 'Marketing/Keywords.md')]);
    return {
      book: b.title,
      ...facts,
      blurb,
      keywords,
      limits_note: 'The description limits are from memory, not read from the stores; confirm them in each store’s dashboard.',
      ...(req.draft !== undefined ? { check: checkStoreCopy(req.draft) } : {}),
      apply_with: facts.plan.length ? 'format_store_links, once the author accepts the proposal' : undefined
    };
  }

  // ---- format_export ---------------------------------------------------------------------------

  /**
   * Makes the files for chosen editions (all by default). Each edition is `made`, `made with warnings` or `not made` with the reason and a fix;
   * one edition failing never stops the others. A request that also names a profile or sets applies them first.
   */
  async export(ref: string, req: { profile?: string; design?: string; front?: string; back?: string; editions?: string[]; replace_own?: boolean } = {}) {
    await this.ready();
    const wantsIngram = (req.editions ?? []).some((e) => /ingram/i.test(e));
    const rest = (req.editions ?? []).filter((e) => !/ingram/i.test(e));
    const applied = req.profile || req.design || req.front || req.back || rest.length ? await this.apply(ref, { ...req, editions: rest }) : null;
    const b = await this.locate(ref);
    // a Book with no settings yet takes its Series' default profile first (zero setup), unless the request names what to use
    const firstSetup = applied ? null : await firstVisit(this.sources, b.file);
    const defaults = await this.sources.defaultsFor(b.file);
    const loaded = await loadDetails(b.file, defaults);
    const results: { edition: string; kind: EditionKind; status: 'made' | 'made with warnings' | 'not made'; file?: string; bytes?: number; pages?: number; warnings?: string[]; checks?: ReturnType<typeof checksOf>; reason?: string; fix?: string; note?: string }[] = [];
    if (wantsIngram) results.push({ edition: 'IngramSpark print', kind: 'paperback', status: 'not made', reason: INGRAM_NOTE, fix: 'Ask for a KDP paperback or hardcover edition instead.' });

    // which editions: the named ones among the Book's, else all of them
    let chosen = loaded.editions;
    if (rest.length && applied) {
      const named = rest.map((e) => this.template(e));
      chosen = loaded.editions.filter((e) => named.some((t) => t.kind === e.kind && t.channel === e.channel && (t.trim || '') === (e.trim || '')) || named.some((t) => t.kind === e.kind));
    }
    if (chosen.length === 0 && !wantsIngram) fail('The book has no editions to make. Name some, or apply a profile.');

    // every edition is its own file, made with its own overrides, trim, paper, ISBN and store
    let runnable: Edition[] = chosen;
    const details = structuredClone(loaded.details);
    const problems = [!details.title.trim() && 'The book has no title.', !details.author.trim() && 'The book has no author.'].filter(Boolean) as string[];
    if (problems.length) {
      for (const e of runnable) results.push({ edition: e.name, kind: e.kind, status: 'not made', reason: problems.join(' '), fix: 'format_set with title and author' });
      return { book: b.title, applied: applied ?? undefined, ...(firstSetup ? { first_setup: { profile: firstSetup.profile.name, undo: firstSetup.undo } } : {}), results };
    }
    const noPdf = !this.o.buildPdf;
    if (noPdf) {
      for (const e of runnable.filter((x) => isPrint(x.kind))) results.push({ edition: e.name, kind: e.kind, status: 'not made', reason: 'The print PDF needs Cadrel’s page layout, which is not available to this connection yet.', fix: 'Make it from the Format page in Cadrel.' });
      runnable = runnable.filter((x) => !isPrint(x.kind));
    }
    if (runnable.length === 0) return { book: b.title, applied: applied ?? undefined, results };
    const deps: ExportDeps = {
      ...makeNodeExportDeps(this.o.fontsDir, (f) => this.sources.defaultsFor(f), undefined, () => new FontLibrary(path.join(this.o.dataDir, FONT_LIBRARY_DIR)).families()),
      epubcheck: async (bytes) => {
        const resourcesPath = (process as { resourcesPath?: string }).resourcesPath;
        const at = locateEpubCheck([path.dirname(this.o.fontsDir), ...(resourcesPath ? [resourcesPath] : [])]);
        return 'found' in at ? runEpubCheck(bytes, at.found) : { status: 'not run', reason: at.reason };
      },
      loadDetails: async () => details,
      loadEditions: async () => runnable,
      buildPdf: this.o.buildPdf ?? (async () => fail('no PDF'))
    };
    const r = await runExport(b.file, deps);
    await this.o.onExported?.(b.file, path.join(this.o.root, b.project), r.outputs).catch(() => undefined);
    for (const e of runnable) {
      const out = r.outputs.find((o) => o.editionId === e.id);
      if (!out) results.push({ edition: e.name, kind: e.kind, status: 'not made', reason: r.errors.filter((m) => m.startsWith(`${e.name}:`)).join(' ') || r.errors.join(' ') || 'The file was not made.', fix: 'Check format_status for problems.' });
      else {
        const checks = out.validation ? checksOf(out.validation) : undefined;
        const flagged = out.warnings.length > 0 || (checks?.problems.some((p) => p.grade !== 'suggestion') ?? false);
        results.push({ edition: e.name, kind: e.kind, status: flagged ? 'made with warnings' : 'made', file: out.path, bytes: out.bytes, ...(out.pages ? { pages: out.pages } : {}), ...(out.warnings.length ? { warnings: out.warnings } : {}), ...(checks ? { checks } : {}) });
      }
    }
    return { book: b.title, applied: applied ?? undefined, ...(firstSetup ? { first_setup: { profile: firstSetup.profile.name, undo: firstSetup.undo } } : {}), results, warnings: r.warnings };
  }
}

export { editionFromTemplate };

