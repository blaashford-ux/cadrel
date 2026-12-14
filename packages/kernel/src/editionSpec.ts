/**
 * What each print edition laid out as (docs/FORMAT-PLAN.md, F7). After an export Write publishes an edition's final page count, trim, paper, bleed
 * and ISBN here, so the Cover Designer takes its wrap size and spine from the real book instead of a hand-imported template, and can say when a
 * cover was made for a book that has since changed. Pure rules (spine, wrap, stale) plus records over the kernel's `Db`.
 *
 * The paper thicknesses and the spine tolerance below are KDP's published figures as the author of this module knew them; they were not read from
 * KDP's pages when this was written (no network), so they are named constants a person can check and change in one place.
 */
import type { Db } from './vault';

export class EditionSpecError extends Error {
  constructor(readonly code: 'invalid', message: string) {
    super(message);
  }
}

export const SPEC_KINDS = ['paperback', 'hardcover', 'largePrint'] as const;
export type SpecKind = (typeof SPEC_KINDS)[number];

/** Inches of spine per page. KDP: white 0.002252, cream 0.0025, standard colour 0.002252, premium colour 0.002347. */
export const PAPER_THICKNESS: Record<string, number> = { white: 0.002252, cream: 0.0025, colourStandard: 0.002252, colourPremium: 0.002347 };
/** How far a spine may differ from the one a cover was made for before the cover is called stale (inches). */
export const SPINE_TOLERANCE = 0.0625;
/** Bleed on each outside edge of a wrap (inches). */
export const COVER_BLEED = 0.125;
/** A hardcover's wrap also takes this much for the board, hinge and turn-in on each side (inches). */
export const HARDCOVER_WRAP_EXTRA = 0.6;

export interface EditionSpec {
  bookKey: string;
  editionId: string;
  title: string;
  name: string;
  kind: SpecKind;
  channel: string;
  /** "6x9": width by height in inches. */
  trim: string;
  paper: string;
  bleed: boolean;
  pages: number | null;
  isbn: string;
  madeAt: string;
  publishedAt?: string;
  publishedBy?: string;
}

/** "6x9" or "5.5x8.5" as inches, or null. */
export function parseTrim(trim: string): { width: number; height: number } | null {
  const m = /^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/i.exec(trim.trim());
  if (!m) return null;
  const width = Number(m[1]);
  const height = Number(m[2]);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** The spine's width in inches for this many pages on this paper; null when the paper is unknown. */
export function spineInches(pages: number, paper: string): number | null {
  const t = PAPER_THICKNESS[paper];
  return t && pages > 0 ? Math.round(pages * t * 10000) / 10000 : null;
}

export interface WrapSize {
  width: number;
  height: number;
  spine: number;
  /** The trim and bleed it was worked out from. */
  trim: { width: number; height: number };
  bleed: number;
}
/** The size of the whole cover (back, spine and front, with bleed) for an edition, or null when its trim, paper or page count is unknown. */
export function wrapSize(spec: Pick<EditionSpec, 'kind' | 'trim' | 'paper' | 'pages'>): WrapSize | null {
  const trim = parseTrim(spec.trim);
  const spine = spec.pages ? spineInches(spec.pages, spec.paper) : null;
  if (!trim || spine === null) return null;
  const extra = spec.kind === 'hardcover' ? HARDCOVER_WRAP_EXTRA : 0;
  return {
    width: round(2 * trim.width + spine + 2 * COVER_BLEED + 2 * extra),
    height: round(trim.height + 2 * COVER_BLEED + 2 * extra),
    spine,
    trim,
    bleed: COVER_BLEED
  };
}
const round = (n: number) => Math.round(n * 10000) / 10000;

/** What a cover was made for. */
export interface CoverSpec {
  pages: number;
  trim: string;
  paper: string;
}
export interface StaleVerdict {
  stale: boolean;
  /** Plain sentences, one for each way the cover no longer fits. */
  reasons: string[];
}
/**
 * Whether a cover made for `cover` still fits the edition as it now lays out. Stale when the trim or paper differs, or the spine differs by more
 * than the tolerance. A page count that cannot be turned into a spine (unknown paper) compares pages instead.
 */
export function coverStale(cover: CoverSpec, now: Pick<EditionSpec, 'pages' | 'trim' | 'paper'>): StaleVerdict {
  const reasons: string[] = [];
  if (cover.trim.trim().toLowerCase() !== now.trim.trim().toLowerCase()) reasons.push(`The cover was made for a ${cover.trim} book; the edition is now ${now.trim}.`);
  if (cover.paper !== now.paper) reasons.push(`The cover was made for ${cover.paper} paper; the edition is now on ${now.paper}.`);
  if (now.pages) {
    const was = spineInches(cover.pages, cover.paper);
    const is = spineInches(now.pages, now.paper);
    if (was !== null && is !== null) {
      if (Math.abs(is - was) > SPINE_TOLERANCE) reasons.push(`The spine was ${was.toFixed(3)} in for ${cover.pages} pages; the book now lays out at ${now.pages} pages, a ${is.toFixed(3)} in spine.`);
    } else if (cover.pages !== now.pages) reasons.push(`The cover was made for ${cover.pages} pages; the edition now lays out at ${now.pages}.`);
  }
  return { stale: reasons.length > 0, reasons };
}

const KEY = /^[^\u0000-\u001f]{1,400}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');

export interface EditionSpecInput {
  bookKey: unknown;
  editionId: unknown;
  title?: unknown;
  name?: unknown;
  kind: unknown;
  channel?: unknown;
  trim?: unknown;
  paper?: unknown;
  bleed?: unknown;
  pages?: unknown;
  isbn?: unknown;
  madeAt?: unknown;
}

/** Replaces what is published for each of these editions (a later export of the same edition replaces its row). */
export async function publishEditionSpecs(db: Db, c: { studioId: string; actor: string; now: string }, inputs: EditionSpecInput[]): Promise<{ published: number }> {
  if (!Array.isArray(inputs) || inputs.length === 0 || inputs.length > 50) throw new EditionSpecError('invalid', 'Publish between 1 and 50 editions at a time.');
  const rows = inputs.map((i) => {
    const bookKey = text(i?.bookKey, 400);
    const editionId = text(i?.editionId, 64);
    if (!KEY.test(bookKey) || !bookKey) throw new EditionSpecError('invalid', 'An edition names its book.');
    if (!ID.test(editionId)) throw new EditionSpecError('invalid', 'An edition has an id of letters, digits, - and _.');
    if (!(SPEC_KINDS as readonly string[]).includes(String(i.kind))) throw new EditionSpecError('invalid', 'Only print editions are published (paperback, hardcover or large print).');
    const pages = i.pages === null || i.pages === undefined ? null : Number(i.pages);
    if (pages !== null && (!Number.isInteger(pages) || pages < 1 || pages > 5000)) throw new EditionSpecError('invalid', 'A page count is a whole number from 1 to 5000.');
    const trim = text(i.trim, 20);
    if (trim && !parseTrim(trim)) throw new EditionSpecError('invalid', `“${trim}” is not a trim size (write 6x9).`);
    return { bookKey, editionId, title: text(i.title, 300), name: text(i.name, 120), kind: String(i.kind), channel: text(i.channel, 30), trim, paper: text(i.paper, 30), bleed: i.bleed === true ? 1 : 0, pages, isbn: text(i.isbn, 40), madeAt: text(i.madeAt, 40) || c.now };
  });
  await db.batch([
    ...rows.map((r) => ({
      sql: `INSERT INTO edition_spec (studio_id, book_key, edition_id, title, name, kind, channel, trim, paper, bleed, pages, isbn, made_at, published_at, published_by)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT (studio_id, book_key, edition_id) DO UPDATE SET title = excluded.title, name = excluded.name, kind = excluded.kind, channel = excluded.channel, trim = excluded.trim,
              paper = excluded.paper, bleed = excluded.bleed, pages = excluded.pages, isbn = excluded.isbn, made_at = excluded.made_at, published_at = excluded.published_at, published_by = excluded.published_by`,
      params: [c.studioId, r.bookKey, r.editionId, r.title, r.name, r.kind, r.channel, r.trim, r.paper, r.bleed, r.pages, r.isbn, r.madeAt, c.now, c.actor]
    })),
    { sql: 'INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)', params: [c.now, c.actor, 'edition.publish', rows[0]!.bookKey, JSON.stringify({ editions: rows.map((r) => r.editionId) })] }
  ]);
  return { published: rows.length };
}

interface Row {
  book_key: string;
  edition_id: string;
  title: string;
  name: string;
  kind: SpecKind;
  channel: string;
  trim: string;
  paper: string;
  bleed: number;
  pages: number | null;
  isbn: string;
  made_at: string;
  published_at: string;
  published_by: string;
}
const fromRow = (r: Row): EditionSpec => ({ bookKey: r.book_key, editionId: r.edition_id, title: r.title, name: r.name, kind: r.kind, channel: r.channel, trim: r.trim, paper: r.paper, bleed: r.bleed === 1, pages: r.pages, isbn: r.isbn, madeAt: r.made_at, publishedAt: r.published_at, publishedBy: r.published_by });

/** The published print editions, newest export first; of one book, or of the editions with this ISBN, or all. */
export async function listEditionSpecs(db: Db, studioId: string, filter: { bookKey?: string; isbn?: string } = {}): Promise<EditionSpec[]> {
  const where = ['studio_id = ?'];
  const params: unknown[] = [studioId];
  if (filter.bookKey) (where.push('book_key = ?'), params.push(filter.bookKey));
  if (filter.isbn) (where.push('isbn = ?'), params.push(filter.isbn));
  return (await db.all<Row>(`SELECT * FROM edition_spec WHERE ${where.join(' AND ')} ORDER BY made_at DESC, book_key, edition_id`, params)).map(fromRow);
}
