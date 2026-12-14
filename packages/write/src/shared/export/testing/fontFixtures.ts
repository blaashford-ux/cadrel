/**
 * Real font files for tests, made from a shipped OFL font: the licence flags (OS/2 fsType) and the family name are patched in a copy,
 * so a test can stand in for "a font someone uploaded" without a font file of its own.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const FONTS = path.join(__dirname, '..', '..', '..', '..', 'assets', 'fonts');
export const shippedFontBytes = (slug: string, file = 'Regular.ttf'): Uint8Array => new Uint8Array(readFileSync(path.join(FONTS, slug, file)));

/** The offset of an sfnt table, or -1. */
function tableAt(b: Uint8Array, name: string): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = v.getUint16(4);
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    if (String.fromCharCode(b[r], b[r + 1], b[r + 2], b[r + 3]) === name) return v.getUint32(r + 8);
  }
  return -1;
}

/** A copy of the font with its OS/2 fsType set. */
export function withFsType(bytes: Uint8Array, fsType: number): Uint8Array {
  const out = new Uint8Array(bytes);
  const at = tableAt(out, 'OS/2');
  if (at < 0) throw new Error('no OS/2 table');
  new DataView(out.buffer).setUint16(at + 8, fsType);
  return out;
}

/** The fsType a font file carries. */
export function fsTypeOf(bytes: Uint8Array): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(tableAt(bytes, 'OS/2') + 8);
}

/** A copy with every occurrence of a name (as UTF-16 and as ASCII) replaced by another of the same length. */
export function withFamilyName(bytes: Uint8Array, from: string, to: string): Uint8Array {
  if (from.length !== to.length) throw new Error('names must be the same length');
  const out = new Uint8Array(bytes);
  const swap = (a: number[], b: number[]) => {
    for (let i = 0; i + a.length <= out.length; i++) {
      let ok = true;
      for (let j = 0; j < a.length && ok; j++) ok = out[i + j] === a[j];
      if (ok) out.set(b, i);
    }
  };
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
  const utf16 = (s: string) => [...s].flatMap((c) => [0, c.charCodeAt(0)]);
  swap(ascii(from), ascii(to));
  swap(utf16(from), utf16(to));
  return out;
}
