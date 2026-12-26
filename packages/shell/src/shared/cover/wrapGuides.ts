/**
 * The wrap drawn from the book's own numbers (docs/UX-PLAN.md step 22): the trim line, each part's safe margin and the space KDP prints the barcode in.
 * Also where an imported KDP template disagrees with those numbers.
 */
import { spineFractions, WRAP_DPI } from './editionSize';
import { wrapParts, type Part } from './snap';
import { round } from './doc';
import { uid, type Design, type Layer } from './doc';

export interface Rect { x: number; y: number; w: number; h: number }
export interface WrapGuides {
  trim: Rect;
  parts: (Part & { safe: Rect })[];
  barcode: Rect;
}

/** All as fractions of the canvas; null unless the design is a wrap with its parts known. */
export function wrapGuides(d: Design): WrapGuides | null {
  const wrap = wrapParts(d);
  if (!wrap) return null;
  const inX = (inches: number) => (inches * WRAP_DPI) / d.canvas.w;
  const inY = (inches: number) => (inches * WRAP_DPI) / d.canvas.h;
  const [back, , front] = wrap.parts as [Part, Part, Part];
  const parts = wrap.parts.map((p) => {
    const m = p.name === 'spine' ? 0.0625 : 0.25;
    return { ...p, safe: { x: p.x0 + inX(m), y: wrap.y0 + inY(0.25), w: Math.max(0, p.x1 - p.x0 - 2 * inX(m)), h: wrap.y1 - wrap.y0 - 2 * inY(0.25) } };
  });
  // KDP prints a 2 × 1.2 inch barcode at the foot of the back cover, beside the spine
  const barcode = { x: back.x1 - inX(0.25 + 2), y: wrap.y1 - inY(0.25 + 1.2), w: inX(2), h: inY(1.2) };
  return { trim: { x: back.x0, y: wrap.y0, w: front.x1 - back.x0, h: wrap.y1 - wrap.y0 }, parts, barcode };
}

/** A sentence when the imported template's marked spine is not where the book's numbers put it, else null. */
export function templateDisagrees(d: Design): string | null {
  const t = d.template;
  const e = d.edition;
  if (!t || !e || t.back === null || t.front === null) return null;
  const f = spineFractions({ kind: e.binding ?? 'paperback', trim: e.trim, paper: e.paper, pages: e.pages });
  if (!f) return null;
  const inches = (a: number, b: number) => (Math.abs(a - b) * d.canvas.w) / WRAP_DPI;
  const off = Math.max(inches(f.back, t.back), inches(f.front, t.front));
  if (off <= 0.04) return null;
  return `The KDP template and the book disagree: the spine is ${inches(t.back, t.front).toFixed(3)} in on the template and ${inches(f.back, f.front).toFixed(3)} in for ${e.pages} pages. Check the template was made for this page count and paper.`;
}

/** An eBook cover copied into a wrap, landing on its front (docs/UX-PLAN.md step 22). Null when the wrap's parts are not known. */
export function ebookIntoWrap(wrap: Design, ebook: Design): Design | null {
  const g = wrapGuides(wrap);
  if (!g) return null;
  const front = g.parts[2]!;
  const fw = front.x1 - front.x0;
  const layers = ebook.layers.map((l): Layer => {
    const f = l.frame;
    // what fills the eBook cover fills the front and its bleed
    const fills = f.x <= 0.01 && f.y <= 0.01 && f.w >= 0.98 && f.h >= 0.98;
    const frame = fills
      ? { ...f, x: round(front.x0), y: 0, w: round(1 - front.x0), h: 1 }
      : { ...f, x: round(front.x0 + f.x * fw), y: round(g.trim.y + f.y * g.trim.h), w: round(f.w * fw), h: round(f.h * g.trim.h) };
    return { ...l, id: uid(l.type[0]), frame, ...(l.type === 'text' ? { size: l.size * g.trim.h } : {}) } as Layer;
  });
  return { ...wrap, background: ebook.background, layers: [...wrap.layers, ...layers] };
}
