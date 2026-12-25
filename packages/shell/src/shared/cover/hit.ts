/** Picking and handles for the editor: which layer is under a point, where the handles are, and the palette of a picture. Pure. */
import type { Design, Frame, Layer } from './doc';
import { libraryItem } from './library';
import type { Handle } from './snap';

/** A point (fractions of the canvas) expressed in a frame's own, unrotated space; inside the frame it is within 0..1 on each axis. */
export function toLocal(f: Frame, canvas: { w: number; h: number }, x: number, y: number): { u: number; v: number } {
  const cx = (f.x + f.w / 2) * canvas.w;
  const cy = (f.y + f.h / 2) * canvas.h;
  const a = (-f.rot * Math.PI) / 180;
  const dx = x * canvas.w - cx;
  const dy = y * canvas.h - cy;
  const rx = dx * Math.cos(a) - dy * Math.sin(a);
  const ry = dx * Math.sin(a) + dy * Math.cos(a);
  return { u: rx / (f.w * canvas.w) + 0.5, v: ry / (f.h * canvas.h) + 0.5 };
}

/** Whether a point is in the open middle of a border or a ring, where what you see is what lies behind it. */
function inHollow(l: Layer, canvas: { w: number; h: number }, x: number, y: number, slack: number): boolean {
  if (l.type !== 'shape') return false;
  const { u, v } = toLocal(l.frame, canvas, x, y);
  const w = l.frame.w * canvas.w;
  const h = l.frame.h * canvas.h;
  const short = Math.min(w, h);
  if (l.shape === 'ring') return Math.hypot(u - 0.5, v - 0.5) * 2 < 1 - 2 * l.thick - (2 * slack) / short;
  if (l.shape !== 'symbol' || libraryItem(l.symbol ?? '')?.group !== 'frames') return false;
  return Math.min(u * w, (1 - u) * w, v * h, (1 - v) * h) > short * 0.09 + slack;
}

/**
 * The topmost layer you can pick at a point: visible and not locked. A darkening band, and the open middle of a border or ring, are picked
 * only when nothing else is there.
 */
export function hitTest(d: Design, x: number, y: number, slack = 0): Layer | null {
  const pick = (l: Layer) => {
    if (l.hidden || l.locked) return false;
    const { u, v } = toLocal(l.frame, d.canvas, x, y);
    const sx = slack / (l.frame.w * d.canvas.w);
    const sy = slack / (l.frame.h * d.canvas.h);
    return u >= -sx && u <= 1 + sx && v >= -sy && v <= 1 + sy;
  };
  const stack = [...d.layers].reverse();
  return stack.find((l) => l.type !== 'scrim' && pick(l) && !inHollow(l, d.canvas, x, y, slack)) ?? stack.find((l) => l.type !== 'scrim' && pick(l)) ?? stack.find((l) => l.type === 'scrim' && pick(l)) ?? null;
}

/** Whether a point is inside a layer's frame. */
export function inFrame(f: Frame, canvas: { w: number; h: number }, x: number, y: number): boolean {
  const { u, v } = toLocal(f, canvas, x, y);
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}

/** The layers wholly or partly inside a rectangle (fractions), for marquee selection. */
export function inRect(d: Design, r: { x: number; y: number; w: number; h: number }): Layer[] {
  return d.layers.filter((l) => !l.hidden && !l.locked && l.type !== 'scrim' && l.frame.x < r.x + r.w && l.frame.x + l.frame.w > r.x && l.frame.y < r.y + r.h && l.frame.y + l.frame.h > r.y);
}

export const HANDLES: readonly { id: Handle; u: number; v: number }[] = [
  { id: 'nw', u: 0, v: 0 }, { id: 'n', u: 0.5, v: 0 }, { id: 'ne', u: 1, v: 0 },
  { id: 'e', u: 1, v: 0.5 }, { id: 'se', u: 1, v: 1 }, { id: 's', u: 0.5, v: 1 },
  { id: 'sw', u: 0, v: 1 }, { id: 'w', u: 0, v: 0.5 }
];

/** A handle where it is drawn and grabbed, in canvas pixels. */
export interface HandleSpot {
  id: Handle | 'rotate';
  x: number;
  y: number;
}

/**
 * Where a layer's handles are, in canvas pixels. `reach` is how near counts as on one, and `margin` how far past the cover the pointer still
 * works. A handle that would be further out than that is brought in to the edge, so a picture larger than the cover can still be resized, and
 * the rotation knob goes where there is room for it. A small element has fewer handles, so there is somewhere left to move it by.
 */
export function handleSpots(f: Frame, canvas: { w: number; h: number }, reach: number, margin: number): HandleSpot[] {
  const w = f.w * canvas.w;
  const h = f.h * canvas.h;
  const cx = (f.x + f.w / 2) * canvas.w;
  const cy = (f.y + f.h / 2) * canvas.h;
  const a = (f.rot * Math.PI) / 180;
  const put = (dx: number, dy: number) => ({ x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) });
  const keep = (p: { x: number; y: number }) => ({ x: Math.min(canvas.w + margin, Math.max(-margin, p.x)), y: Math.min(canvas.h + margin, Math.max(-margin, p.y)) });
  const low = h < reach * 2.4;
  const narrow = w < reach * 2.4;
  const out: HandleSpot[] = [];
  for (const k of HANDLES) {
    const corner = k.id.length === 2;
    if ((k.id === 'n' || k.id === 's') && low) continue;
    if ((k.id === 'e' || k.id === 'w') && narrow) continue;
    // a line: only its two ends
    if (corner && ((h < reach && !narrow) || (w < reach && !low))) continue;
    out.push({ id: k.id, ...keep(put((k.u - 0.5) * w, (k.v - 0.5) * h)) });
  }
  const stem = reach * 3.2;
  const fits = (p: { x: number; y: number }) => p.x >= -margin && p.y >= -margin && p.x <= canvas.w + margin && p.y <= canvas.h + margin;
  const places = [put(0, -h / 2 - stem), put(0, h / 2 + stem), ...(h > stem * 3 ? [put(0, -h / 2 + stem)] : [])];
  out.push({ id: 'rotate', ...(places.find(fits) ?? keep(places[places.length - 1]!)) });
  return out;
}

/** The nearest handle a point is on, or null. Inside a small element the handles reach less far, so its middle still moves it. */
export function handleAt(f: Frame, canvas: { w: number; h: number }, x: number, y: number, reach: number, margin = reach): Handle | 'rotate' | null {
  const inside = inFrame(f, canvas, x, y);
  const a = (-f.rot * Math.PI) / 180;
  let best: { id: Handle | 'rotate'; d: number } | null = null;
  for (const s of handleSpots(f, canvas, reach, margin)) {
    const gx = x * canvas.w - s.x;
    const gy = y * canvas.h - s.y;
    const dx = gx * Math.cos(a) - gy * Math.sin(a);
    const dy = gx * Math.sin(a) + gy * Math.cos(a);
    const across = inside && s.id !== 'rotate' && /[ew]/.test(s.id) ? Math.min(reach, (f.w * canvas.w) / 4) : reach;
    const down = inside && s.id !== 'rotate' && /[ns]/.test(s.id) ? Math.min(reach, (f.h * canvas.h) / 4) : reach;
    const d = Math.hypot(dx / across, dy / down);
    if (d <= 1 && (!best || d < best.d)) best = { id: s.id, d };
  }
  return best?.id ?? null;
}

/** Rotation that clings to multiples of 15 degrees when within 4 of one. */
export function snapAngle(deg: number): number {
  const n = ((deg % 360) + 360) % 360;
  const near = Math.round(n / 15) * 15;
  return Math.abs(n - near) <= 4 ? (near === 360 ? 0 : near) : Math.round(n * 10) / 10;
}

/** The union of layers' frames. */
export function unionFrame(ls: Layer[]): Frame | null {
  if (ls.length === 0) return null;
  const x0 = Math.min(...ls.map((l) => l.frame.x));
  const y0 = Math.min(...ls.map((l) => l.frame.y));
  const x1 = Math.max(...ls.map((l) => l.frame.x + l.frame.w));
  const y1 = Math.max(...ls.map((l) => l.frame.y + l.frame.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, rot: 0 };
}

// ---- the palette of a picture --------------------------------------------------------------------------------------------------

const hex = (n: number) => n.toString(16).padStart(2, '0');
/**
 * Up to `n` colours that stand for a picture, from its pixels (RGBA, any size; sample a small copy): pixels are grouped into coarse colour
 * cells and the busiest cells that are not too near each other win. Greys that are nearly black or white come last so colour leads.
 */
export function paletteOf(rgba: Uint8ClampedArray | Uint8Array, n = 6): string[] {
  const cells = new Map<number, { r: number; g: number; b: number; c: number }>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3]! < 128) continue;
    const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const c = cells.get(key) ?? { r: 0, g: 0, b: 0, c: 0 };
    c.r += r; c.g += g; c.b += b; c.c++;
    cells.set(key, c);
  }
  const score = (c: { r: number; g: number; b: number; c: number }) => {
    const r = c.r / c.c, g = c.g / c.c, b = c.b / c.c;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    return c.c * (0.5 + sat / 255);
  };
  const ranked = [...cells.values()].sort((a, b) => score(b) - score(a));
  const out: { r: number; g: number; b: number }[] = [];
  for (const c of ranked) {
    const col = { r: c.r / c.c, g: c.g / c.c, b: c.b / c.c };
    if (out.every((o) => Math.hypot(o.r - col.r, o.g - col.g, o.b - col.b) > 48)) out.push(col);
    if (out.length === n) break;
  }
  return out.map((c) => `#${hex(Math.round(c.r))}${hex(Math.round(c.g))}${hex(Math.round(c.b))}`);
}
