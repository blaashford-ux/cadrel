import { promises as fs } from 'node:fs';
import path, { basename } from 'node:path';
import { defaultAppDefaults, type AppDefaults } from '../../src/shared/appDefaults';
import { applyOverrides, BOOK_ONLY, diffOverrides, LEAF_PATHS, pickOverrides, sanitizeOverrides, type Origin } from '../../src/shared/export/layers';
import { sanitizeBookDetails, type BookDetails } from '../../src/shared/export/model';
import { sidecarPathFor, stemOf } from '../../src/shared/export/sidecar';
import { sanitizeLink, type MatterLink } from '../../src/shared/matterSets';
import { NO_DESIGN, sanitizeDesignLink, type DesignLink } from '../../src/shared/designSets';
import { editionsFromOutputs, sanitizeEditions, type Edition } from '../../src/shared/export/editions';
import { writeFileAtomic } from '../files';

export interface LoadedDetails {
  /** The book as it exports: the app's settings, the project's, then this book's own. */
  details: BookDetails;
  /** What the book would be with none of its own settings (no title yet). */
  inherited: BookDetails;
  /** For each field the book does not set itself: whether the project or the app supplies it. */
  origins: Record<string, Origin>;
  /** The fields this book sets itself (paths into BookDetails). */
  overrides: string[];
  /** False when no sidecar exists yet (the details are fresh defaults). */
  exists: boolean;
  /** True when the file was unreadable/corrupt; it is backed up before the next save. */
  damaged: boolean;
  /** The saved front and back matter sets this book uses (null = its own). */
  matter: MatterLink;
  /** The saved design set this book uses (null = its own). */
  design: DesignLink;
  /** The book's editions: the saved list, or one per output it already makes when none is saved. */
  editions: Edition[];
  /** Whether the editions are saved in the settings file (false = derived from the outputs). */
  editionsSaved: boolean;
}

/** What a settings file holds beside the book's own fields: its links and editions. */
export interface Extras {
  matter?: MatterLink;
  design?: DesignLink;
  editions?: Edition[];
}

/** Which inherited fields the project sets, and which a linked matter set supplies (a set's win over the project's). */
export type FieldSources = readonly string[] | { project: readonly string[]; set: readonly string[]; design?: readonly string[] };

/**
 * What is on disk: the book's identity, and only the fields it sets itself. Everything else is read from
 * the project and the app each time, so changing those reaches the book. (Files written before layering
 * held a whole book; they are converted on first read.)
 */
interface SidecarFile {
  version: 1;
  marked: boolean;
  title: string;
  subtitle: string;
  overrides: Record<string, unknown>;
  /** Only present when the book uses a saved set. */
  matter?: MatterLink;
  design?: DesignLink;
  editions?: Edition[];
}

const seedFor = (mdPath: string) => ({ title: stemOf(basename(mdPath)) });
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The app's settings with the project's laid over them (already merged in `defaults`), made ready for one book. */
function inheritedFor(defaults: AppDefaults, now: Date): BookDetails {
  const d = structuredClone(defaults.book);
  d.title = '';
  d.subtitle = '';
  d.marked = true;
  if (!d.copyright.year.trim()) d.copyright.year = String(now.getFullYear());
  return d;
}

function originsFor(sources: FieldSources): Record<string, Origin> {
  const { project, set, design } = Array.isArray(sources) ? { project: sources as readonly string[], set: [] as readonly string[], design: [] as readonly string[] } : (sources as { project: readonly string[]; set: readonly string[]; design?: readonly string[] });
  const fromProject = new Set(project);
  const fromSet = new Set(set);
  const fromDesign = new Set(design ?? []);
  return Object.fromEntries(LEAF_PATHS.map((p) => [p, fromSet.has(p) ? 'set' : fromDesign.has(p) ? 'design' : fromProject.has(p) ? 'project' : 'app'] as const));
}

/** The extras worth writing: a link only when something is linked, editions only when saved. */
const extrasOut = (e: Extras | undefined): Pick<SidecarFile, 'matter' | 'design' | 'editions'> => ({
  ...(e?.matter && (e.matter.front || e.matter.back) ? { matter: { front: e.matter.front, back: e.matter.back } } : {}),
  ...(e?.design?.design ? { design: { design: e.design.design } } : {}),
  ...(e?.editions && e.editions.length ? { editions: e.editions } : {})
});

/** The links and editions in a parsed settings file, each validated. */
const extrasIn = (parsed: unknown): Extras =>
  isObj(parsed)
    ? { matter: sanitizeLink(parsed.matter), design: sanitizeDesignLink(parsed.design), editions: Array.isArray(parsed.editions) ? sanitizeEditions(parsed.editions) : undefined }
    : {};

function resolve(inherited: BookDetails, file: SidecarFile): BookDetails {
  return { ...applyOverrides(inherited, file.overrides), marked: file.marked, title: file.title, subtitle: file.subtitle };
}

/** The fields to store for `details`: the listed ones, plus anything book-only that differs from the blank starting point. */
function toSidecar(details: BookDetails, paths: readonly string[], inherited: BookDetails, extras?: Extras): SidecarFile {
  const all = new Set(paths);
  for (const p of Object.keys(diffOverrides(inherited, details))) if (BOOK_ONLY.has(p)) all.add(p);
  return { version: 1, marked: details.marked, title: details.title, subtitle: details.subtitle, overrides: pickOverrides(details, [...all]), ...extrasOut(extras) };
}

const stringify = (f: SidecarFile) => JSON.stringify(f, null, 2) + '\n';

/**
 * `defaults` is the app's settings with the enclosing project's laid over them; `projectFields` names the fields
 * the project sets (so the book can show where each inherited value comes from).
 */
export async function loadDetails(
  mdPath: string,
  defaults: AppDefaults = defaultAppDefaults(),
  projectFields: FieldSources = [],
  now: Date = new Date()
): Promise<LoadedDetails> {
  const file = sidecarPathFor(mdPath);
  const inherited = inheritedFor(defaults, now);
  const origins = originsFor(projectFields);
  const freshFile = (): SidecarFile => ({
    version: 1,
    marked: true,
    ...seedFor(mdPath),
    subtitle: '',
    // the year is pinned when a book is first set up, so it doesn't change when the calendar does
    overrides: { 'copyright.year': inherited.copyright.year }
  });
  const result = (f: SidecarFile, exists: boolean, damaged: boolean): LoadedDetails => {
    const details = resolve(inherited, f);
    const editionsSaved = !!f.editions && f.editions.length > 0;
    return {
    details,
    inherited,
    origins,
    overrides: Object.keys(f.overrides),
    exists,
    damaged,
    matter: { front: f.matter?.front ?? null, back: f.matter?.back ?? null },
    design: { design: f.design?.design ?? NO_DESIGN.design },
    editions: editionsSaved ? f.editions! : editionsFromOutputs(details.export, details.copyright.isbn),
    editionsSaved
    };
  };

  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return result(freshFile(), false, false);
    throw e;
  }
  try {
    const parsed = JSON.parse(text);
    let stored: SidecarFile;
    if (isObj(parsed) && isObj(parsed.overrides)) {
      stored = {
        version: 1,
        marked: typeof parsed.marked === 'boolean' ? parsed.marked : true,
        title: typeof parsed.title === 'string' ? parsed.title.slice(0, 500) : seedFor(mdPath).title,
        subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle.slice(0, 500) : '',
        overrides: sanitizeOverrides(parsed.overrides),
        ...extrasOut(extrasIn(parsed))
      };
    } else {
      // A file from before layering: keep what differs from what the book would inherit, and pin the year.
      const whole = sanitizeBookDetails(parsed, seedFor(mdPath));
      stored = toSidecar(whole, ['copyright.year', ...Object.keys(diffOverrides(inherited, whole))], inherited);
      await fs.copyFile(file, file + '.v1.bak', fs.constants.COPYFILE_EXCL).catch(() => undefined);
    }
    // Tidy up files written by older versions (renamed or dropped keys, missing new ones) the first time they are read.
    if (JSON.stringify(parsed) !== JSON.stringify(stored)) await writeFileAtomic(file, stringify(stored)).catch(() => undefined);
    return result(stored, true, false);
  } catch {
    return result(freshFile(), true, true);
  }
}

/**
 * Saves atomically. `overrides` names the fields this book sets itself (default: those already set, plus any
 * that differ from what it inherits). A damaged existing file is kept as `.bak` first, never silently overwritten.
 */
export async function saveDetails(mdPath: string, details: BookDetails, overrides?: readonly string[], defaults: AppDefaults = defaultAppDefaults()): Promise<void> {
  const file = sidecarPathFor(mdPath);
  let extras: Extras | undefined;
  try {
    extras = extrasIn(JSON.parse(await fs.readFile(file, 'utf8')));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') await fs.copyFile(file, file + '.bak').catch(() => undefined);
  }
  const clean = sanitizeBookDetails(details, seedFor(mdPath));
  const inherited = inheritedFor(defaults, new Date());
  const paths = overrides
    ? overrides.filter((p) => LEAF_PATHS.includes(p))
    : [...new Set([...(await loadDetails(mdPath, defaults)).overrides, ...Object.keys(diffOverrides(inherited, clean))])];
  // A vault older than this one made the settings file read-only while checked in, and Windows refuses to rename over such a file.
  await fs.chmod(file, 0o666).catch(() => undefined);
  await writeFileAtomic(file, stringify(toSidecar(clean, paths, inherited, extras)));
}

/** The saved sets a book uses, read straight from its settings file (no settings file, or none linked: both null). */
export async function readMatterLink(mdPath: string): Promise<MatterLink> {
  try {
    const parsed = JSON.parse(await fs.readFile(sidecarPathFor(mdPath), 'utf8'));
    return sanitizeLink(isObj(parsed) ? parsed.matter : null);
  } catch {
    return { front: null, back: null };
  }
}

/**
 * Points a book at saved sets. `clear` names the book's own fields to drop (so a newly linked set shows through); `keep` gives values to
 * make the book's own (a set's contents, when the book is detached from it). `defaults` must be what the book inherits under the NEW link.
 */
export async function writeMatterLink(
  mdPath: string,
  link: MatterLink,
  defaults: AppDefaults,
  opts: { clear?: readonly string[]; keep?: Record<string, unknown> } = {}
): Promise<void> {
  await rewrite(mdPath, { ...(await readExtras(mdPath)), matter: link }, defaults, opts);
}

/** Returns whether unreadable existing settings were replaced (their content is kept as `.bak`). */
export async function setMarked(mdPath: string, marked: boolean, defaults?: AppDefaults, projectFields?: FieldSources): Promise<{ backedUp: boolean }> {
  const loaded = await loadDetails(mdPath, defaults, projectFields);
  if (!marked && !loaded.exists) return { backedUp: false }; // nothing to unmark
  await saveDetails(mdPath, { ...loaded.details, marked }, loaded.overrides, defaults);
  return { backedUp: loaded.damaged };
}

/** Keeps the sidecar with its manuscript when the file is renamed in the app. */
export async function renameSidecar(oldMd: string, newMd: string): Promise<void> {
  const from = sidecarPathFor(oldMd);
  const to = sidecarPathFor(newMd);
  if (from === to) return;
  try {
    await fs.lstat(from);
  } catch {
    return; // no sidecar
  }
  try {
    await fs.lstat(to);
    return; // never overwrite someone else's export settings
  } catch {
    await fs.rename(from, to);
  }
}

/** Path of the sidecar if one exists (so it can be moved to the Recycle Bin with its manuscript). */
export async function existingSidecar(mdPath: string): Promise<string | null> {
  const p = sidecarPathFor(mdPath);
  try {
    await fs.lstat(p);
    return p;
  } catch {
    return null;
  }
}

/** The links and saved editions in a book's settings file (empty when there is none). */
export async function readExtras(mdPath: string): Promise<Extras> {
  try {
    return extrasIn(JSON.parse(await fs.readFile(sidecarPathFor(mdPath), 'utf8')));
  } catch {
    return {};
  }
}

/** The design set a book uses, read straight from its settings file. */
export async function readDesignLink(mdPath: string): Promise<DesignLink> {
  return { design: (await readExtras(mdPath)).design?.design ?? null };
}

/** Rewrites a book's settings with other links or editions, keeping its own fields (less `clear`, plus `keep`). `defaults` must be what it inherits under the NEW links. */
async function rewrite(mdPath: string, extras: Extras, defaults: AppDefaults, opts: { clear?: readonly string[]; keep?: Record<string, unknown> }): Promise<void> {
  const loaded = await loadDetails(mdPath, defaults);
  const file = sidecarPathFor(mdPath);
  if (loaded.damaged) await fs.copyFile(file, file + '.bak').catch(() => undefined);
  const drop = new Set(opts.clear ?? []);
  const own = Object.fromEntries(Object.entries(pickOverrides(loaded.details, loaded.overrides)).filter(([p]) => !drop.has(p)));
  Object.assign(own, sanitizeOverrides(opts.keep ?? {}));
  const stored: SidecarFile = { version: 1, marked: loaded.details.marked, title: loaded.details.title, subtitle: loaded.details.subtitle, overrides: own, ...extrasOut(extras) };
  await fs.chmod(file, 0o666).catch(() => undefined);
  await writeFileAtomic(file, stringify(stored));
}

/** Points a book at a saved design set (or off one). Same `clear` and `keep` as `writeMatterLink`. */
export async function writeDesignLink(mdPath: string, link: DesignLink, defaults: AppDefaults, opts: { clear?: readonly string[]; keep?: Record<string, unknown> } = {}): Promise<void> {
  await rewrite(mdPath, { ...(await readExtras(mdPath)), design: link }, defaults, opts);
}

/** Saves a book's editions, leaving everything else as it is. An empty list goes back to one edition per output. */
export async function saveEditions(mdPath: string, editions: readonly Edition[], defaults: AppDefaults = defaultAppDefaults()): Promise<Edition[]> {
  const clean = sanitizeEditions(editions);
  await rewrite(mdPath, { ...(await readExtras(mdPath)), editions: clean }, defaults, { keep: undefined });
  return clean;
}

// ---- undo: the settings as they were before a change made on someone's behalf ----------------------------

const previousDir = (mdPath: string) => path.join(path.dirname(sidecarPathFor(mdPath)), '.cadrel', 'previous');

/** Keeps a copy of the book's settings file (or the fact that there was none) and returns an id to undo with. */
export async function snapshotSettings(mdPath: string, now: Date = new Date()): Promise<string> {
  const id = now.toISOString().replace(/[-:.TZ]/g, '').slice(0, 17) + '-' + Math.random().toString(36).slice(2, 6);
  const file = sidecarPathFor(mdPath);
  let text: string | null = null;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  await fs.mkdir(previousDir(mdPath), { recursive: true });
  await writeFileAtomic(path.join(previousDir(mdPath), `${basename(file)}.${id}.json`), JSON.stringify({ existed: text !== null, text }));
  return id;
}

/** Puts the settings back as they were at `id`. Returns false when there is no such snapshot. */
export async function restoreSettings(mdPath: string, id: string): Promise<boolean> {
  if (!/^[0-9]{17}-[a-z0-9]{1,4}$/.test(id)) return false;
  const file = sidecarPathFor(mdPath);
  let snap: { existed: boolean; text: string | null };
  try {
    snap = JSON.parse(await fs.readFile(path.join(previousDir(mdPath), `${basename(file)}.${id}.json`), 'utf8'));
  } catch {
    return false;
  }
  await fs.chmod(file, 0o666).catch(() => undefined);
  if (snap.existed && typeof snap.text === 'string') await writeFileAtomic(file, snap.text);
  else await fs.rm(file, { force: true });
  return true;
}
