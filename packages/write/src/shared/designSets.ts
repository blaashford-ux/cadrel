/**
 * Design sets: whole-book looks as saved, reusable sets (FORMAT-PLAN.md, F1). Same pattern as matter sets: named, Studio-wide, linked by
 * a book, laid under the book's own choices. A set holds every "look" field (fonts, body, headings, scene break, drop caps) as an
 * overrides map. Page size, margins, ISBN, language, description and the cover are never in a set; they belong to the book or an edition.
 */
import { applyOverrides, getPath, isLayerPath, LEAF_PATHS, sanitizeOverrides, type Overrides } from './export/layers';
import type { BookDetails } from './export/model';

/** Fields that are each edition's or book's own, not part of a look. */
const NOT_LOOK = new Set([
  'export.outputDir', 'export.outputs.epub', 'export.outputs.pdf', 'export.outputs.docx', 'export.excludedChapters', 'export.chapterOverrides', 'export.printTweaks', 'export.contentsNested', 'export.validate', 'export.pdf.bleed', 'export.pdf.colour', 'export.smartQuotes',
  'export.epub.language', 'export.epub.description', 'export.epub.coverImage',
  'export.pdf.trim', 'export.pdf.gutter', 'export.pdf.gutterExtra', 'export.pdf.links', 'export.pdf.outerMargin', 'export.pdf.topMargin', 'export.pdf.bottomMargin', 'export.pdf.rectoStarts',
  'export.pdf.pageNumbers', 'export.pdf.runningHead', 'export.pdf.frontNumbers', 'export.pdf.startPage', 'export.pdf.openerFolios', 'export.docx.trim'
]);

/** The fields a design set carries. */
export const DESIGN_PATHS: readonly string[] = LEAF_PATHS.filter((p) => p.startsWith('export.') && !NOT_LOOK.has(p));
const DESIGN_SET = new Set(DESIGN_PATHS);
export const isDesignPath = (p: string): boolean => isLayerPath(p) && DESIGN_SET.has(p);

export interface DesignSet {
  id: string;
  name: string;
  /** Every design field, so a set reads the same whatever the project or app settings are. */
  overrides: Overrides;
  updated: string;
}

/** Which design set a book uses; null = the book's own. */
export interface DesignLink {
  design: string | null;
}
export const NO_DESIGN: DesignLink = { design: null };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function sanitizeDesignLink(raw: unknown): DesignLink {
  return { design: isObj(raw) && typeof raw.design === 'string' && ID.test(raw.design) ? raw.design : null };
}

/** Only the design fields, validated. */
export function designOverrides(raw: unknown): Overrides {
  return Object.fromEntries(Object.entries(sanitizeOverrides(raw)).filter(([p]) => DESIGN_SET.has(p)));
}

/** The values of the design fields in `details`, as a full overrides map. */
export function designFrom(details: BookDetails): Overrides {
  return Object.fromEntries(DESIGN_PATHS.map((p) => [p, structuredClone(getPath(details, p))]));
}

export function sanitizeDesignSet(raw: unknown): DesignSet | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !ID.test(raw.id)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  if (!name) return null;
  return { id: raw.id, name, overrides: designOverrides(raw.overrides), updated: typeof raw.updated === 'string' ? raw.updated.slice(0, 40) : '' };
}

export function sanitizeDesignSets(raw: unknown): DesignSet[] {
  const list = isObj(raw) && Array.isArray(raw.sets) ? raw.sets : Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const out: DesignSet[] = [];
  for (const r of list) {
    const s = sanitizeDesignSet(r);
    if (s && !seen.has(s.id)) {
      seen.add(s.id);
      out.push(s);
    }
  }
  return out;
}

/** The overrides the linked set supplies. A link to a set that no longer exists is ignored. */
export function linkedDesign(link: DesignLink, sets: readonly DesignSet[]): Overrides {
  const set = link.design ? sets.find((s) => s.id === link.design) : undefined;
  return set ? { ...set.overrides } : {};
}

/** `base` with the linked design set laid over it. */
export function applyDesign(base: BookDetails, link: DesignLink, sets: readonly DesignSet[]): BookDetails {
  const o = linkedDesign(link, sets);
  return Object.keys(o).length ? applyOverrides(base, o) : base;
}

/** A saved or changed set: a new id when none is given. */
export function upsertDesignSet(
  sets: readonly DesignSet[],
  input: { id?: unknown; name?: unknown; overrides?: unknown },
  now: string,
  newId: () => string
): { sets: DesignSet[]; saved: DesignSet } {
  const existing = typeof input.id === 'string' ? sets.find((s) => s.id === input.id) : undefined;
  const name = (typeof input.name === 'string' ? input.name : existing?.name ?? '').trim().slice(0, 120);
  if (!name) throw new Error('Give the design set a name.');
  if (sets.some((s) => s.id !== existing?.id && s.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is already a design set called “${name}”.`);
  const overrides = input.overrides === undefined && existing ? existing.overrides : designOverrides(input.overrides);
  const saved: DesignSet = { id: existing?.id ?? newId(), name, overrides, updated: now };
  return { sets: existing ? sets.map((s) => (s.id === saved.id ? saved : s)) : [...sets, saved], saved };
}
