/**
 * Sizing a paperback wrap from a published print edition (docs/FORMAT-PLAN.md, F7), and saying when a wrap no longer fits the book. The numbers
 * (spine from pages and paper, wrap size, the stale tolerance) are the kernel's `editionSpec`; this turns them into a design.
 */
import { coverStale, HARDCOVER_WRAP_EXTRA, wrapSize, type EditionSpec, type StaleVerdict } from '@cadrel/kernel';
import { clamp, round, type Design, type EditionRef } from './doc';

/** The wrap is drawn at this many pixels to the inch. */
export const WRAP_DPI = 300;

export const refOf = (s: EditionSpec): EditionRef => ({ bookKey: s.bookKey, editionId: s.editionId, name: s.name, pages: s.pages ?? 0, trim: s.trim, paper: s.paper, bleed: s.bleed, ...(s.kind === 'hardcover' ? { binding: 'hardcover' as const } : {}) });

/** Where the back cover ends and the front cover starts, as fractions of the wrap's width. Null when the edition cannot give a wrap. */
export function spineFractions(s: Pick<EditionSpec, 'kind' | 'trim' | 'paper' | 'pages'>): { back: number; front: number } | null {
  const w = wrapSize(s);
  if (!w) return null;
  // a hardcover's board and turn-in come before the back cover
  const back = (w.bleed + (s.kind === 'hardcover' ? HARDCOVER_WRAP_EXTRA : 0) + w.trim.width) / w.width;
  return { back: round(back), front: round(back + w.spine / w.width) };
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.0006;

/**
 * The design resized to the edition's wrap, with a guide at each edge of the spine. Layers are placed as fractions of the canvas, so they stretch
 * with it: a wrap sized again for a different page count keeps its layout, and the spine needs a look. Null when the edition cannot give a wrap
 * (no page count, trim or paper it knows).
 */
export function applyEditionSpec(d: Design, s: EditionSpec): Design | null {
  const w = wrapSize(s);
  const f = spineFractions(s);
  if (!w || !f || d.kind !== 'paperback') return null;
  // the guides a former edition put on the spine are replaced, the person's own stay
  const old = d.edition ? (() => { const o = spineFractions({ kind: d.edition!.binding ?? 'paperback', trim: d.edition!.trim, paper: d.edition!.paper, pages: d.edition!.pages }); return o ? [o.back, o.front] : []; })() : [];
  const guides = d.guides.filter((g) => !(g.axis === 'x' && old.some((o) => near(g.at, o))));
  guides.push({ axis: 'x', at: clamp(f.back, 0, 1) }, { axis: 'x', at: clamp(f.front, 0, 1) });
  return { ...d, canvas: { w: Math.round(w.width * WRAP_DPI), h: Math.round(w.height * WRAP_DPI) }, guides, edition: refOf(s) };
}

/** Whether this design's wrap still fits the edition as it now lays out (null when it was not sized from an edition). */
export function coverVerdict(d: Design, specs: readonly EditionSpec[]): (StaleVerdict & { edition: EditionSpec }) | null {
  const ref = d.edition;
  if (!ref) return null;
  const now = specs.find((s) => s.bookKey === ref.bookKey && s.editionId === ref.editionId);
  if (!now) return null;
  return { ...coverStale({ pages: ref.pages, trim: ref.trim, paper: ref.paper }, now), edition: now };
}

/** Where the front cover starts (a fraction of the wrap's width): from the marked template, else from the edition the wrap was sized for. Null when neither says. */
export function frontStart(d: Design): number | null {
  if (d.template && d.template.front !== null) return d.template.front;
  const e = d.edition;
  return e ? (spineFractions({ kind: e.binding ?? 'paperback', trim: e.trim, paper: e.paper, pages: e.pages })?.front ?? null) : null;
}
