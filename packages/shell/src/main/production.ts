/**
 * The production template as the pages see it (docs/OVERHAUL-PLAN.md section 5). The Studio's records say most of what is done; what lives on this
 * computer is gathered here: the Book's Write folder (linked by name in the project tree), its word count and goal, whether it has a chapter outline,
 * and the Market categories and comps linked to it or its Series. Electron-free; tested in test/production.test.ts.
 */
import { ancestorsOf, getProject, linksOf, viewLevel, type ProjectTree } from '@cadrel/kernel';

export interface LocalFacts { hasManuscript: boolean; hasOutline: boolean; words: number; goalWords: number | null; marketLinks: number; comps: number; docs: string[]; exports: string[]; matter?: string[]; sheets?: Record<string, number> }
export interface LocalSources {
  /** The Write projects in the Projects folder: name (the folder), words and goal. */
  write(): Promise<{ name: string; words: number | null; goalWords: number | null }[]>;
  /** Whether a Write folder has an outline document. */
  hasOutline(folder: string): Promise<boolean>;
  /** The project documents written in a Write folder (blurb, keywords…) and the export formats in it; absent, none. */
  docs?(folder: string): Promise<{ docs: string[]; exports: string[] }>;
  /** The matter pages a Write folder's manuscript has, filled in or written as chapters. */
  matter?(folder: string): Promise<string[]>;
  /** The character and location sheets with something written in them, by kind. */
  sheets?(folder: string): Promise<Record<string, number>>;
}

/** What this computer knows about a project. A Book counts the Market links of its Series too, since categories are usually picked once per Series. */
export async function localFacts(tree: ProjectTree, projectId: string, src: LocalSources): Promise<LocalFacts> {
  const folder = linksOf(tree, projectId, 'write')[0]?.ref ?? null;
  const row = folder ? (await src.write().catch(() => [])).find((w) => w.name === folder) : undefined;
  const scope = [projectId, ...ancestorsOf(tree, projectId).map((a) => a.id)];
  const count = (module: string) => new Set(scope.flatMap((id) => linksOf(tree, id, module).map((l) => l.ref))).size;
  const docs = folder && src.docs ? await src.docs(folder).catch(() => ({ docs: [], exports: [] })) : { docs: [], exports: [] };
  return {
    // a folder with nothing written in it is not a started manuscript
    hasManuscript: !!folder && (row?.words ?? 0) > 0,
    hasOutline: folder ? await src.hasOutline(folder).catch(() => false) : false,
    words: row?.words ?? 0,
    goalWords: row?.goalWords ?? null,
    marketLinks: count('market'),
    comps: count('comp'),
    docs: docs.docs,
    exports: docs.exports,
    matter: folder && src.matter ? await src.matter(folder).catch(() => []) : [],
    ...(folder && src.sheets ? { sheets: await src.sheets(folder).catch(() => ({})) } : {})
  };
}

/** A Series is a top-level project; anything under one is planned as a Book. */
export const planLevelOf = (tree: ProjectTree, projectId: string): 'series' | 'book' => (getProject(tree, projectId) && viewLevel(tree, projectId) === 'project' ? 'series' : 'book');

/**
 * Runs `fn` for a key at most once in `ms`: opening the Overview again and again does not ask the Studio's server each time (the free Cloudflare
 * allowance, docs/OVERHAUL-PLAN.md section 11). `force` runs it anyway.
 */
export function throttle<T>(ms: number, now: () => number = Date.now) {
  const last = new Map<string, number>();
  return async (key: string, fn: () => Promise<T>, force = false): Promise<T | null> => {
    const t = now();
    if (!force && t - (last.get(key) ?? -Infinity) < ms) return null;
    last.set(key, t);
    return fn();
  };
}
