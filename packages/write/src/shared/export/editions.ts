/**
 * Editions (FORMAT-PLAN.md, F1): one Book, many outputs. An edition is a kind (ebook, paperback, hardcover, large print, Word), a
 * channel, an ISBN and, for print, a trim and paper. Books saved before editions get one per output they already make, so nothing
 * changes for them: `editionsFromOutputs` is that migration, and `outputsFromEditions` is its inverse for the existing export code.
 */
import type { ExportSettings } from './model';

export const EDITION_KINDS = ['ebook', 'paperback', 'hardcover', 'largePrint', 'word'] as const;
export type EditionKind = (typeof EDITION_KINDS)[number];
export const CHANNELS = ['kdp', 'apple', 'kobo', 'google', 'bn', 'd2d', 'universal'] as const;
export type Channel = (typeof CHANNELS)[number];
export const PAPERS = ['white', 'cream', 'colourStandard', 'colourPremium'] as const;
export type Paper = (typeof PAPERS)[number];

export interface Edition {
  id: string;
  name: string;
  kind: EditionKind;
  channel: Channel;
  isbn: string;
  /** Print and Word only; empty for an ebook. */
  trim: string;
  paper: Paper;
  bleed: boolean;
  /** Field path → value, laid over the Book's design as the last layer. */
  overrides: Record<string, unknown>;
  /** For an overridden matter page: what the Book's page said when the override was written, to say when the Book's is newer. */
  base?: Record<string, unknown>;
}

/** A reusable edition without the Book-specific parts (no ISBN). */
export type EditionTemplate = Omit<Edition, 'id' | 'isbn'> & { id: string };

export const isPrint = (k: EditionKind): boolean => k === 'paperback' || k === 'hardcover' || k === 'largePrint';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : d);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Shipped templates. *Add edition* lists these. */
export const EDITION_TEMPLATES: readonly EditionTemplate[] = [
  { id: 'kindle', name: 'Kindle eBook', kind: 'ebook', channel: 'kdp', trim: '', paper: 'white', bleed: false, overrides: {} },
  { id: 'wide', name: 'Wide eBook', kind: 'ebook', channel: 'universal', trim: '', paper: 'white', bleed: false, overrides: {} },
  { id: 'apple', name: 'Apple Books', kind: 'ebook', channel: 'apple', trim: '', paper: 'white', bleed: false, overrides: {} },
  { id: 'kobo', name: 'Kobo', kind: 'ebook', channel: 'kobo', trim: '', paper: 'white', bleed: false, overrides: {} },
  { id: 'google', name: 'Google Play Books', kind: 'ebook', channel: 'google', trim: '', paper: 'white', bleed: false, overrides: {} },
  { id: 'bn', name: 'Barnes & Noble Press', kind: 'ebook', channel: 'bn', trim: '', paper: 'white', bleed: false, overrides: {} },
  { id: 'pb-5x8', name: 'Paperback 5 × 8 (KDP)', kind: 'paperback', channel: 'kdp', trim: '5x8', paper: 'cream', bleed: false, overrides: {} },
  { id: 'pb-5-5x8-5', name: 'Paperback 5.5 × 8.5 (KDP)', kind: 'paperback', channel: 'kdp', trim: '5.5x8.5', paper: 'cream', bleed: false, overrides: {} },
  { id: 'pb-6x9', name: 'Paperback 6 × 9 (KDP)', kind: 'paperback', channel: 'kdp', trim: '6x9', paper: 'cream', bleed: false, overrides: {} },
  { id: 'hc-5-5x8-5', name: 'Hardcover 5.5 × 8.5 (KDP)', kind: 'hardcover', channel: 'kdp', trim: '5.5x8.5', paper: 'cream', bleed: false, overrides: {} },
  { id: 'hc-6x9', name: 'Hardcover 6 × 9 (KDP)', kind: 'hardcover', channel: 'kdp', trim: '6x9', paper: 'cream', bleed: false, overrides: {} },
  { id: 'lp-5-5x8-5', name: 'Large print 5.5 × 8.5 (KDP)', kind: 'largePrint', channel: 'kdp', trim: '5.5x8.5', paper: 'white', bleed: false, overrides: {} },
  { id: 'lp-6x9', name: 'Large print 6 × 9 (KDP)', kind: 'largePrint', channel: 'kdp', trim: '6x9', paper: 'white', bleed: false, overrides: {} },
  { id: 'lp-7x10', name: 'Large print 7 × 10 (KDP)', kind: 'largePrint', channel: 'kdp', trim: '7x10', paper: 'white', bleed: false, overrides: {} },
  { id: 'docx', name: 'Word (DOCX)', kind: 'word', channel: 'universal', trim: '', paper: 'white', bleed: false, overrides: {} }
];

export function sanitizeEdition(raw: unknown): Edition | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !ID.test(raw.id)) return null;
  const name = text(raw.name, 120);
  if (!name) return null;
  const kind = oneOf(raw.kind, EDITION_KINDS, 'ebook');
  return {
    id: raw.id,
    name,
    kind,
    channel: oneOf(raw.channel, CHANNELS, 'universal'),
    isbn: text(raw.isbn, 40),
    trim: kind === 'ebook' ? '' : text(raw.trim, 20),
    paper: oneOf(raw.paper, PAPERS, 'white'),
    bleed: isPrint(kind) && raw.bleed === true,
    overrides: isObj(raw.overrides) ? structuredClone(raw.overrides) : {},
    ...(isObj(raw.base) && Object.keys(raw.base).length ? { base: structuredClone(raw.base) } : {})
  };
}

/** Valid editions with unique ids and names, in order; at most 20. */
export function sanitizeEditions(raw: unknown): Edition[] {
  const ids = new Set<string>();
  const names = new Set<string>();
  const out: Edition[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const e = sanitizeEdition(r);
    if (!e || ids.has(e.id) || names.has(e.name.toLowerCase()) || out.length >= 20) continue;
    ids.add(e.id);
    names.add(e.name.toLowerCase());
    out.push(e);
  }
  return out;
}

/** The migration: one edition per output a Book already makes (EPUB → Kindle-less "eBook", PDF → paperback, DOCX → Word). */
export function editionsFromOutputs(ex: ExportSettings, isbn = ''): Edition[] {
  const out: Edition[] = [];
  if (ex.outputs.epub) out.push({ id: 'ebook', name: 'eBook', kind: 'ebook', channel: 'universal', isbn: '', trim: '', paper: 'white', bleed: false, overrides: {} });
  if (ex.outputs.pdf) out.push({ id: 'paperback', name: 'Paperback (KDP)', kind: 'paperback', channel: 'kdp', isbn, trim: ex.pdf.trim, paper: 'cream', bleed: false, overrides: {} });
  if (ex.outputs.docx) out.push({ id: 'word', name: 'Word (DOCX)', kind: 'word', channel: 'universal', isbn: '', trim: ex.docx.trim, paper: 'white', bleed: false, overrides: {} });
  return out;
}

/** Which of today's three outputs a list of editions asks for, so the existing export code keeps working until it reads editions. */
export function outputsFromEditions(editions: readonly Edition[]): ExportSettings['outputs'] {
  return { epub: editions.some((e) => e.kind === 'ebook'), pdf: editions.some((e) => isPrint(e.kind)), docx: editions.some((e) => e.kind === 'word') };
}

/** A new edition from a template: a fresh id (not in `taken`), the template's name made unique, and the given ISBN. */
export function editionFromTemplate(t: EditionTemplate, existing: readonly Edition[], isbn = ''): Edition {
  const ids = new Set(existing.map((e) => e.id));
  const names = new Set(existing.map((e) => e.name.toLowerCase()));
  let id = t.id;
  for (let i = 2; ids.has(id); i++) id = `${t.id}-${i}`;
  let name = t.name;
  for (let i = 2; names.has(name.toLowerCase()); i++) name = `${t.name} ${i}`;
  return { id, name, kind: t.kind, channel: t.channel, isbn, trim: t.trim, paper: t.paper, bleed: t.bleed, overrides: structuredClone(t.overrides) };
}
