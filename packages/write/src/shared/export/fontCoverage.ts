/**
 * Which characters a font file can draw: its `cmap` table, as sorted ranges of code points. Pure (bytes in, ranges out), so the print layout
 * can name the characters a book uses that its font lacks. Reads cmap formats 4 and 12 (every TrueType and OpenType font has one of them);
 * a font with neither gives null, and nothing is claimed about it.
 */
export type Ranges = readonly (readonly [number, number])[];

export function fontCoverage(bytes: Uint8Array): Ranges | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => v.getUint16(o);
  const u32 = (o: number) => v.getUint32(o);
  try {
    // a TrueType collection: use its first font
    const base = u32(0) === 0x74746366 ? u32(12) : 0;
    const n = u16(base + 4);
    let cmap = -1;
    for (let i = 0; i < n; i++) {
      const rec = base + 12 + i * 16;
      if (String.fromCharCode(v.getUint8(rec), v.getUint8(rec + 1), v.getUint8(rec + 2), v.getUint8(rec + 3)) === 'cmap') cmap = u32(rec + 8);
    }
    if (cmap < 0) return null;
    const count = u16(cmap + 2);
    // prefer a full Unicode table (format 12), else the Basic Multilingual Plane one (format 4)
    let best: { off: number; format: number } | null = null;
    for (let i = 0; i < count; i++) {
      const plat = u16(cmap + 4 + i * 8);
      const enc = u16(cmap + 6 + i * 8);
      const off = cmap + u32(cmap + 8 + i * 8);
      const format = u16(off);
      const unicode = plat === 0 || (plat === 3 && (enc === 1 || enc === 10));
      if (!unicode || (format !== 4 && format !== 12)) continue;
      if (!best || (format === 12 && best.format !== 12)) best = { off, format };
    }
    if (!best) return null;
    const out: [number, number][] = [];
    if (best.format === 12) {
      const groups = u32(best.off + 12);
      for (let g = 0; g < groups; g++) out.push([u32(best.off + 16 + g * 12), u32(best.off + 20 + g * 12)]);
    } else {
      const segX2 = u16(best.off + 6);
      const seg = segX2 / 2;
      const ends = best.off + 14;
      const starts = ends + segX2 + 2;
      const deltas = starts + segX2;
      const offs = deltas + segX2;
      for (let s = 0; s < seg; s++) {
        const end = u16(ends + s * 2);
        const start = u16(starts + s * 2);
        if (start === 0xffff) continue;
        const rangeOffset = u16(offs + s * 2);
        if (rangeOffset === 0) {
          out.push([start, end]);
          continue;
        }
        // the glyph index is looked up per character; a character mapped to glyph 0 is not covered
        let from = -1;
        for (let c = start; c <= end; c++) {
          const gi = u16(offs + s * 2 + rangeOffset + (c - start) * 2);
          if (gi !== 0) {
            if (from < 0) from = c;
          } else if (from >= 0) {
            out.push([from, c - 1]);
            from = -1;
          }
        }
        if (from >= 0) out.push([from, end]);
      }
    }
    out.sort((a, b) => a[0] - b[0]);
    return out;
  } catch {
    return null;
  }
}

export function covers(ranges: Ranges, cp: number): boolean {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [a, b] = ranges[mid]!;
    if (cp < a) hi = mid - 1;
    else if (cp > b) lo = mid + 1;
    else return true;
  }
  return false;
}

/** Characters that need no glyph of their own (controls, no-break and soft hyphens, joiners, line separators, variation selectors): never reported. */
export const NO_GLYPH_RANGES: Ranges = [[0, 0x20], [0x7f, 0xa0], [0xad, 0xad], [0x200b, 0x200f], [0x2028, 0x202f], [0xfe00, 0xfe0f], [0xfeff, 0xfeff], [0xfffc, 0xfffc]];
export const needsNoGlyph = (cp: number): boolean => covers(NO_GLYPH_RANGES, cp);
