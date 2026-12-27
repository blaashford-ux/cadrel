// What the cover's right-click menu does to layers: copy, cut, paste (between covers too) and placing on the cover or one part of a wrap.
import { addLayer, clamp, round, syncScrims, uid, type Design, type Layer } from './doc';
import { wrapParts, type Part } from './snap';

export const CLIP_KEY = 'cadrel.cover.clip';

export function copyText(d: Design, ids: readonly string[]): string {
  return JSON.stringify({ cadrelLayers: 1, canvas: d.canvas, layers: d.layers.filter((l) => ids.includes(l.id)) });
}

/** Pastes copied layers on top, keeping each item's shape when the other cover has another. Returns the design unchanged for any other text. */
export function paste(d: Design, clip: string | null): { design: Design; ids: string[] } {
  let data: { cadrelLayers?: number; canvas?: Design['canvas']; layers?: Layer[] };
  try {
    data = JSON.parse(clip ?? '');
  } catch {
    return { design: d, ids: [] };
  }
  if (data?.cadrelLayers !== 1 || !data.layers?.length || !data.canvas) return { design: d, ids: [] };
  const shape = data.canvas.w / data.canvas.h / (d.canvas.w / d.canvas.h);
  let design = d;
  const ids: string[] = [];
  for (const old of data.layers) {
    const l = structuredClone(old);
    l.id = uid();
    if (l.type === 'scrim') l.boundTo = null;
    // the same height of the cover, and the width that keeps the proportions
    const w = l.frame.w * shape;
    l.frame = { ...l.frame, w: round(w), x: round(clamp(l.frame.x + (l.frame.w - w) / 2, -w / 2, 1 - w / 2)) };
    design = addLayer(design, l);
    ids.push(l.id);
  }
  return { design, ids };
}

export type Where = 'cover' | Part['name'];

/** Puts each item's middle in the middle of the cover or of one part of a wrap, one way or both. Locked items stay. */
export function centreIn(d: Design, ids: readonly string[], axis: 'x' | 'y', where: Where = 'cover'): Design {
  const wrap = where === 'cover' ? null : wrapParts(d);
  const part = wrap?.parts.find((p) => p.name === where);
  const at = axis === 'x' ? (part ? (part.x0 + part.x1) / 2 : 0.5) : wrap ? (wrap.y0 + wrap.y1) / 2 : 0.5;
  return syncScrims({ ...d, layers: d.layers.map((l) => (ids.includes(l.id) && !l.locked ? { ...l, frame: { ...l.frame, [axis]: round(at - (axis === 'x' ? l.frame.w : l.frame.h) / 2) } } : l)) });
}

/** The look of an item, without where it is or what it holds. */
export function styleOf(layer: Layer): Record<string, unknown> {
  const { id: _i, name: _n, locked: _l, hidden: _h, frame: _f, type, ...rest } = layer as Layer & Record<string, unknown>;
  for (const own of ['text', 'src', 'natural', 'focus', 'zoom', 'shape', 'symbol', 'boundTo']) delete (rest as Record<string, unknown>)[own];
  return { type, ...rest };
}
/** A look put on an item: all of it on one of the same kind, and the effects alone on another. */
export function stylePatch(layer: Layer, style: Record<string, unknown>): Partial<Layer> {
  const { type, ...all } = style;
  return (type === layer.type ? all : { fx: all.fx }) as Partial<Layer>;
}
