/**
 * What the AI server does about formatting a Book (FORMAT-PLAN.md, F1.5): look up what exists, read a Book's format, apply a profile or sets,
 * change named settings, make the files and undo. No Electron: the same layers, profiles and export code the Format page uses, so a Book
 * formatted by an assistant and by hand get the same files. The print PDF needs Chromium, so it is made only when a `buildPdf` is given.
 */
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
import { runExport, type ExportDeps } from './export/run';
import { loadDetails, saveDetails, saveEditions, snapshotSettings } from './export/sidecar';
import { EDITION_TEMPLATES, editionFromTemplate, isPrint, outputsFromEditions, PAPERS, type Edition, type EditionKind } from '../src/shared/export/editions';
import { STARTER_DESIGNS, findByName, starterMatter, type FormatProfile } from '../src/shared/formatProfiles';
import { makeProjects } from '../src/shared/backend/projects';
import { sanitizeSettings } from '../src/shared/backend/settings';
import { sidecarPathFor } from '../src/shared/export/sidecar';
import { sanitizeFileName } from '../src/shared/export/outputs';
import { TRIM_SIZES } from '../src/shared/export/trim';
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
  smart_quotes: { path: 'export.smartQuotes', kind: 'choice', choices: ['auto', 'always', 'never'], note: 'Typographic quotes' },
  drop_caps: { path: 'export.epub.dropCaps', kind: 'bool', note: 'A drop cap on each chapter’s first paragraph (ebook)' },
  hyphenate: { path: 'export.pdf.hyphenate', kind: 'bool', note: 'Hyphenate long words in the print PDF (the book’s language needs hyphenation patterns)' },
  widow_lines: { path: 'export.pdf.widows', kind: 'number', note: 'The fewest lines of a paragraph left at the top of a print page (1 to 4)' },
  orphan_lines: { path: 'export.pdf.orphans', kind: 'number', note: 'The fewest lines of a paragraph left at the foot of a print page (1 to 4)' },
  print_footnotes: { path: 'export.pdf.footnotes', kind: 'choice', choices: ['page', 'endnotes'], note: 'Print footnotes at the foot of the page, or as endnotes at the end of each chapter' },
  output_folder: { path: 'export.outputDir', kind: 'text', note: 'Where the files go, relative to the manuscript’s folder' }
};
const EDITION_SETTABLE = ['name', 'isbn', 'trim', 'paper', 'bleed'] as const;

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
      const r = await applyProfile(this.sources, b.file, profile, { replaceOwn: req.replace_own === true });
      return {
        book: b.title,
        applied: profile.name,
        changed: r.plan.links.map((l) => `${l.kind}: ${l.from ?? 'own'} → ${l.to}`).concat(r.plan.addedEditions.map((e) => `added edition ${e.name}`)),
        nothing_to_change: r.undo === null,
        replaced_own_fields: r.plan.replacedFields,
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
        } else if (k === 'trim') {
          if (!TRIM_SIZES.some((t) => t.key === String(v))) fail(`trim must be one of ${TRIM_SIZES.map((t) => t.key).join(', ')}.`);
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

  // ---- format_undo -----------------------------------------------------------------------------

  async undo(ref: string, id: string) {
    const b = await this.locate(ref);
    if (!(await undoFormat(b.file, id))) fail(`There is no saved state “${id}” for “${b.title}”. Only the \`undo\` ids returned by format_apply and format_set work.`);
    return { book: b.title, restored: id };
  }

  // ---- format_preview --------------------------------------------------------------------------

  /** Page images of a print edition (the first print edition unless one is named), so the look can be checked. */
  async preview(ref: string, req: { edition?: string; pages?: number[] } = {}) {
    await this.ready();
    if (!this.o.previewPages) fail('Page previews need the Cadrel app, which is not available to this connection. Open Cadrel, or look at the Format page.');
    const b = await this.locate(ref);
    const defaults = await this.sources.defaultsFor(b.file);
    const loaded = await loadDetails(b.file, defaults);
    const print = loaded.editions.filter((e) => isPrint(e.kind));
    const chosen = req.edition ? print.find((e) => lower(e.name) === lower(req.edition!) || e.id === req.edition) ?? print.find((e) => lower(e.name).startsWith(lower(req.edition!))) : print[0];
    if (!chosen) fail(req.edition ? `“${b.title}” has no print edition “${req.edition}”. Its print editions: ${print.map((e) => `“${e.name}”`).join(', ') || 'none'}.` : `“${b.title}” has no print edition to preview. Apply a profile with a paperback or hardcover first.`);
    const details = structuredClone(loaded.details);
    if (!details.title.trim() || !details.author.trim()) fail('The book needs a title and an author before it can be laid out. Use format_set.');
    applyEditions(details, [chosen!]);
    details.export.outputs = { epub: false, pdf: true, docx: false };
    let captured: BookBuild | null = null;
    const deps: ExportDeps = {
      ...makeNodeExportDeps(this.o.fontsDir, (f) => this.sources.defaultsFor(f), undefined, () => new FontLibrary(path.join(this.o.dataDir, FONT_LIBRARY_DIR)).families()),
      loadDetails: async () => details,
      writeBytes: async () => undefined,
      mkdirp: async () => undefined,
      buildPdf: async (book) => ((captured = book), { bytes: new Uint8Array(), pages: 0, gutter: 0, warnings: [] })
    };
    const r = await runExport(b.file, deps);
    if (!captured) fail(r.errors.join(' ') || 'The book could not be assembled.');
    const out = await this.o.previewPages!(captured!, req.pages?.length ? req.pages : [1]);
    return { book: b.title, edition: chosen!.name, pageCount: out.pages, shown: (req.pages?.length ? req.pages : [1]).slice(0, out.images.length), images: out.images, problems: (out.problems ?? []).slice(0, 100), staleTweaks: out.staleTweaks ?? [] };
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
    const results: { edition: string; kind: EditionKind; status: 'made' | 'made with warnings' | 'not made'; file?: string; bytes?: number; warnings?: string[]; reason?: string; fix?: string; note?: string }[] = [];
    if (wantsIngram) results.push({ edition: 'IngramSpark print', kind: 'paperback', status: 'not made', reason: INGRAM_NOTE, fix: 'Ask for a KDP paperback or hardcover edition instead.' });

    // which editions: the named ones among the Book's, else all of them
    let chosen = loaded.editions;
    if (rest.length && applied) {
      const named = rest.map((e) => this.template(e));
      chosen = loaded.editions.filter((e) => named.some((t) => t.kind === e.kind && t.channel === e.channel && (t.trim || '') === (e.trim || '')) || named.some((t) => t.kind === e.kind));
    }
    if (chosen.length === 0 && !wantsIngram) fail('The book has no editions to make. Name some, or apply a profile.');

    // one output per kind of file: the first edition of each kind is made; the Book's format code makes one print PDF
    const seen = new Set<string>();
    const shares: { e: Edition; sibling: Edition }[] = [];
    const runnable: Edition[] = [];
    for (const e of chosen) {
      const out = e.kind === 'ebook' ? 'epub' : e.kind === 'word' ? 'docx' : 'pdf';
      if (seen.has(out) && out !== 'pdf') {
        shares.push({ e, sibling: runnable.find((r) => (r.kind === 'ebook' ? 'epub' : 'docx') === out)! });
        continue;
      }
      if (seen.has(out)) {
        results.push({ edition: e.name, kind: e.kind, status: 'not made', reason: `Only one ${out.toUpperCase()} is made per run for now; “${e.name}” would need its own layout.`, fix: 'Export it on its own by naming only this edition.' });
        continue;
      }
      seen.add(out);
      runnable.push(e);
    }
    const details = structuredClone(loaded.details);
    const problems = [!details.title.trim() && 'The book has no title.', !details.author.trim() && 'The book has no author.'].filter(Boolean) as string[];
    if (problems.length) {
      for (const e of runnable) results.push({ edition: e.name, kind: e.kind, status: 'not made', reason: problems.join(' '), fix: 'format_set with title and author' });
      return { book: b.title, applied: applied ?? undefined, ...(firstSetup ? { first_setup: { profile: firstSetup.profile.name, undo: firstSetup.undo } } : {}), results };
    }
    applyEditions(details, runnable);
    const noPdf = !this.o.buildPdf;
    if (noPdf) {
      for (const e of runnable.filter((x) => isPrint(x.kind))) results.push({ edition: e.name, kind: e.kind, status: 'not made', reason: 'The print PDF needs Cadrel’s page layout, which is not available to this connection yet.', fix: 'Make it from the Format page in Cadrel.' });
      details.export.outputs = { ...details.export.outputs, pdf: false };
    }
    const kinds = outputsFromEditions(runnable.filter((e) => !(noPdf && isPrint(e.kind))));
    details.export.outputs = { epub: kinds.epub, pdf: kinds.pdf && !noPdf, docx: kinds.docx };
    if (!details.export.outputs.epub && !details.export.outputs.pdf && !details.export.outputs.docx) return { book: b.title, applied: applied ?? undefined, results };
    const deps: ExportDeps = {
      ...makeNodeExportDeps(this.o.fontsDir, (f) => this.sources.defaultsFor(f), undefined, () => new FontLibrary(path.join(this.o.dataDir, FONT_LIBRARY_DIR)).families()),
      loadDetails: async () => details,
      buildPdf: this.o.buildPdf ?? (async () => fail('no PDF'))
    };
    const r = await runExport(b.file, deps);
    for (const e of runnable.filter((x) => !(noPdf && isPrint(x.kind)))) {
      const kind = e.kind === 'ebook' ? 'epub' : e.kind === 'word' ? 'docx' : 'pdf';
      const out = r.outputs.find((o) => o.kind === kind);
      if (!out) results.push({ edition: e.name, kind: e.kind, status: 'not made', reason: r.errors.join(' ') || 'The file was not made.', fix: 'Check format_status for problems.' });
      else results.push({ edition: e.name, kind: e.kind, status: out.warnings.length ? 'made with warnings' : 'made', file: out.path, bytes: out.bytes, ...(out.warnings.length ? { warnings: out.warnings } : {}) });
    }
    // ebook and Word editions of one kind are the same file until their layouts differ: each says which file it is
    for (const { e, sibling } of shares) {
      const done = results.find((x) => x.edition === sibling.name);
      if (done) results.push({ ...done, edition: e.name, note: `Same file as “${sibling.name}”: editions of one kind share a layout for now.` });
    }
    return { book: b.title, applied: applied ?? undefined, ...(firstSetup ? { first_setup: { profile: firstSetup.profile.name, undo: firstSetup.undo } } : {}), results, warnings: r.warnings };
  }
}

export { editionFromTemplate };

