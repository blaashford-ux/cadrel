/**
 * Front and back matter as saved, reusable sets. A set holds the pages that come before or after the story (the copyright wording,
 * the dedication and epigraph; or the back pages: links, also-by, community, Patreon, about the author, a custom page) as an
 * overrides map over those fields only. A book links to at most one front set and one back set; the linked set's values are laid
 * over the project's settings, and the book's own settings still win. Editing a set reaches every book that uses it.
 *
 * What is never in a set: the title, subtitle and author, and the copyright year, edition and ISBN. Those belong to each book.
 */
import { applyOverrides, getPath, isLayerPath, LEAF_PATHS, sanitizeOverrides, type Overrides } from './export/layers';
import type { BookDetails } from './export/model';

export type MatterKind = 'front' | 'back';
export const MATTER_KINDS: readonly MatterKind[] = ['front', 'back'];
export const MATTER_LABEL: Record<MatterKind, string> = { front: 'Front matter', back: 'Back matter' };

/** Fields of the copyright page that are each book's own. */
const PER_BOOK_COPYRIGHT = new Set(['copyright.year', 'copyright.edition', 'copyright.isbn']);

/** The fields a set of each kind carries. */
export const MATTER_PATHS: Record<MatterKind, readonly string[]> = {
  front: LEAF_PATHS.filter(
    (p) => (p.startsWith('copyright.') && !PER_BOOK_COPYRIGHT.has(p)) || p.startsWith('dedication.') || p.startsWith('epigraph.')
  ),
  back: LEAF_PATHS.filter((p) => p.startsWith('back.'))
};

export const matterKindOf = (path: string): MatterKind | null =>
  MATTER_PATHS.front.includes(path) ? 'front' : MATTER_PATHS.back.includes(path) ? 'back' : null;

/** The pages of each kind, each a group of fields: what *From the Series* and *This book's own* are decided by. */
export const PAGE_GROUPS: Record<MatterKind, { id: string; label: string; prefix: string }[]> = {
  front: [
    { id: 'copyright', label: 'Copyright page', prefix: 'copyright.' },
    { id: 'dedication', label: 'Dedication', prefix: 'dedication.' },
    { id: 'epigraph', label: 'Epigraph', prefix: 'epigraph.' }
  ],
  back: [
    { id: 'links', label: 'Links', prefix: 'back.links.' },
    { id: 'alsoBy', label: 'Also by', prefix: 'back.alsoBy.' },
    { id: 'community', label: 'Community', prefix: 'back.community.' },
    { id: 'patreon', label: 'Patreon', prefix: 'back.patreon.' },
    { id: 'about', label: 'About the author', prefix: 'back.about.' },
    { id: 'custom', label: 'Custom page', prefix: 'back.custom.' }
  ]
};
export const pagePaths = (kind: MatterKind, prefix: string): string[] => MATTER_PATHS[kind].filter((p) => p.startsWith(prefix));
/** A set that holds a Series' own pages (made on the Series tab): a Book that takes it keeps what it types as its own. */
export const SERIES_SET = 'Series: ';
export const isSeriesSet = (s: Pick<MatterSet, 'name'>): boolean => s.name.startsWith(SERIES_SET);

export interface MatterSet {
  id: string;
  kind: MatterKind;
  name: string;
  /** Every field of the kind, so a set reads the same whatever the project or app settings are. */
  overrides: Overrides;
  updated: string;
}

/** Which sets a book uses; null = the book's own (from the project and app settings, and its own changes). */
export interface MatterLink {
  front: string | null;
  back: string | null;
}
export const NO_LINK: MatterLink = { front: null, back: null };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function sanitizeLink(raw: unknown): MatterLink {
  if (!isObj(raw)) return { ...NO_LINK };
  const id = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : null);
  return { front: id(raw.front), back: id(raw.back) };
}

/** Only the fields of `kind`, validated. */
export function matterOverrides(kind: MatterKind, raw: unknown): Overrides {
  const allowed = new Set(MATTER_PATHS[kind]);
  const clean = sanitizeOverrides(raw);
  return Object.fromEntries(Object.entries(clean).filter(([p]) => allowed.has(p)));
}

/** The values of `kind`'s fields in `details`, as a full overrides map. */
export function matterFrom(kind: MatterKind, details: BookDetails): Overrides {
  return Object.fromEntries(MATTER_PATHS[kind].map((p) => [p, structuredClone(getPath(details, p))]));
}

export function sanitizeMatterSet(raw: unknown): MatterSet | null {
  if (!isObj(raw)) return null;
  const kind = raw.kind === 'front' || raw.kind === 'back' ? raw.kind : null;
  if (!kind || typeof raw.id !== 'string' || !ID.test(raw.id)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  if (!name) return null;
  return { id: raw.id, kind, name, overrides: matterOverrides(kind, raw.overrides), updated: typeof raw.updated === 'string' ? raw.updated.slice(0, 40) : '' };
}

export function sanitizeMatterSets(raw: unknown): MatterSet[] {
  const list = isObj(raw) && Array.isArray(raw.sets) ? raw.sets : Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: MatterSet[] = [];
  for (const r of list) {
    const s = sanitizeMatterSet(r);
    if (s && !seen.has(s.id)) {
      seen.add(s.id);
      out.push(s);
    }
  }
  return out;
}

/** The overrides the linked sets supply, and which fields they cover. Links to sets that no longer exist are ignored. */
export function linkedOverrides(link: MatterLink, sets: readonly MatterSet[]): Overrides {
  const out: Overrides = {};
  for (const kind of MATTER_KINDS) {
    const id = link[kind];
    const set = id ? sets.find((s) => s.id === id && s.kind === kind) : undefined;
    if (set) Object.assign(out, set.overrides);
  }
  return out;
}

/** `base` with the linked sets laid over it. */
export function applyMatter(base: BookDetails, link: MatterLink, sets: readonly MatterSet[]): BookDetails {
  const o = linkedOverrides(link, sets);
  return Object.keys(o).length ? applyOverrides(base, o) : base;
}

/** A saved or changed set: a new id when none is given. */
export function upsertMatterSet(
  sets: readonly MatterSet[],
  input: { id?: unknown; kind?: unknown; name?: unknown; overrides?: unknown },
  now: string,
  newId: () => string
): { sets: MatterSet[]; saved: MatterSet } {
  const existing = typeof input.id === 'string' ? sets.find((s) => s.id === input.id) : undefined;
  const kind = existing?.kind ?? (input.kind === 'front' || input.kind === 'back' ? input.kind : null);
  if (!kind) throw new Error('A set is front matter or back matter.');
  const name = (typeof input.name === 'string' ? input.name : existing?.name ?? '').trim().slice(0, 120);
  if (!name) throw new Error('Give the set a name.');
  if (sets.some((s) => s.kind === kind && s.id !== existing?.id && s.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is already a ${MATTER_LABEL[kind].toLowerCase()} set called “${name}”.`);
  const overrides = input.overrides === undefined && existing ? existing.overrides : matterOverrides(kind, input.overrides);
  const saved: MatterSet = { id: existing?.id ?? newId(), kind, name, overrides, updated: now };
  return { sets: existing ? sets.map((s) => (s.id === saved.id ? saved : s)) : [...sets, saved], saved };
}

export const isMatterPath = (p: string): boolean => isLayerPath(p) && matterKindOf(p) !== null;
