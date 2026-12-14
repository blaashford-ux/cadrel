/**
 * The Studio font library's pure half (FORMAT-PLAN.md, F3): reading an uploaded TrueType/OpenType file's names, weight and OS/2 `fsType`
 * licence flags, deciding where the licence lets the font be used, and shaping a family's faces for the export. No file system here.
 */
import type { BundledFont, FontFile } from './fonts';

export type FontUse = 'all' | 'print';

export interface FontInfo {
  family: string;
  subfamily: string;
  weight: number;
  italic: boolean;
  /** The OS/2 fsType, 0 when the font has no OS/2 table (it then states no restriction). */
  fsType: number;
  ext: 'ttf' | 'otf';
  /** The name table's licence text, if any (shown to the person, never interpreted). */
  licence: string;
}

export type FontCheck =
  | { ok: true; info: FontInfo; use: FontUse; note: string }
  | { ok: false; reason: string };

const u16 = (v: DataView, o: number) => v.getUint16(o, false);
const u32 = (v: DataView, o: number) => v.getUint32(o, false);
const tag = (v: DataView, o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

function decodeName(v: DataView, start: number, len: number, platform: number): string {
  let out = '';
  if (platform === 3 || platform === 0) for (let i = 0; i + 1 < len; i += 2) out += String.fromCharCode(u16(v, start + i));
  else for (let i = 0; i < len; i++) out += String.fromCharCode(v.getUint8(start + i));
  return out.replace(/\s+/g, ' ').trim();
}

/** The names of a font by name id, preferring Windows (UTF-16) English entries. */
function readNames(v: DataView, off: number, length: number): Map<number, string> {
  const out = new Map<number, { text: string; rank: number }>();
  if (length < 6 || off + length > v.byteLength) return new Map();
  const count = u16(v, off + 2);
  const strings = off + u16(v, off + 4);
  for (let i = 0; i < count; i++) {
    const r = off + 6 + i * 12;
    if (r + 12 > v.byteLength) break;
    const platform = u16(v, r);
    const lang = u16(v, r + 4);
    const id = u16(v, r + 6);
    const len = u16(v, r + 8);
    const at = strings + u16(v, r + 10);
    if (at + len > v.byteLength) continue;
    const rank = platform === 3 && lang === 0x409 ? 3 : platform === 3 ? 2 : platform === 1 ? 1 : 0;
    const text = decodeName(v, at, len, platform);
    if (!text) continue;
    const have = out.get(id);
    if (!have || rank > have.rank) out.set(id, { text, rank });
  }
  return new Map([...out].map(([k, x]) => [k, x.text]));
}

/** Reads a font file, or says why it isn't one this library takes. Never throws on a damaged file. */
export function readFontInfo(bytes: Uint8Array): FontInfo | { error: string } {
  if (bytes.length < 12) return { error: 'That file is too small to be a font.' };
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const head = tag(v, 0);
  if (head === 'wOFF' || head === 'wOF2') return { error: 'Web fonts (.woff, .woff2) can’t be added. Upload the .ttf or .otf file.' };
  if (head === 'ttcf') return { error: 'Font collections (.ttc) can’t be added. Upload a single .ttf or .otf file.' };
  const ext = head === 'OTTO' ? 'otf' : head === '\u0000\u0001\u0000\u0000' || head === 'true' ? 'ttf' : null;
  if (!ext) return { error: 'That isn’t a TrueType or OpenType font file.' };
  try {
    const n = u16(v, 4);
    if (n === 0 || n > 200 || 12 + n * 16 > bytes.length) return { error: 'That font file is damaged.' };
    const tables = new Map<string, { off: number; len: number }>();
    for (let i = 0; i < n; i++) {
      const r = 12 + i * 16;
      const off = u32(v, r + 8);
      const len = u32(v, r + 12);
      if (off > bytes.length || off + len > bytes.length) return { error: 'That font file is damaged (a table runs past the end of the file).' };
      tables.set(tag(v, r), { off, len });
    }
    const name = tables.get('name');
    if (!name || !tables.get('cmap') || !tables.get('head')) return { error: 'That font file is missing parts every font needs (name, cmap, head).' };
    const names = readNames(v, name.off, name.len);
    const family = names.get(16) || names.get(1) || '';
    if (!family) return { error: 'That font has no family name.' };
    const subfamily = names.get(17) || names.get(2) || 'Regular';
    const os2 = tables.get('OS/2');
    let fsType = 0;
    let weight = 400;
    let italic = /italic|oblique/i.test(subfamily);
    if (os2 && os2.len >= 10) {
      weight = u16(v, os2.off + 4) || 400;
      fsType = u16(v, os2.off + 8);
      if (os2.len >= 64) italic = italic || (u16(v, os2.off + 62) & 1) === 1;
    }
    return { family, subfamily, weight: Math.min(900, Math.max(100, weight)), italic, fsType, ext, licence: names.get(13) || '' };
  } catch {
    return { error: 'That font file is damaged.' };
  }
}

/**
 * Where a font's embedding flags let it be used. Restricted-licence and bitmap-only fonts are refused (they forbid putting the font in a
 * file someone else opens); a preview-and-print font is allowed for the print PDF only, because an ebook carries the font file itself.
 */
export function checkFont(bytes: Uint8Array): FontCheck {
  const info = readFontInfo(bytes);
  if ('error' in info) return { ok: false, reason: info.error };
  const f = info.fsType;
  const who = `“${info.family}${info.subfamily && !/^regular$/i.test(info.subfamily) ? ` ${info.subfamily}` : ''}”`;
  if (f & 0x0002)
    return { ok: false, reason: `${who} can’t be added: its licence is marked Restricted (embedding is forbidden, OS/2 fsType ${f}), so it can’t be put into an ebook or a PDF. Ask the font’s maker for a licence that allows embedding, or use a different font.` };
  if (f & 0x0200)
    return { ok: false, reason: `${who} can’t be added: its licence allows only bitmap embedding (OS/2 fsType ${f}), which an ebook or a PDF can’t use. Ask the font’s maker for an embeddable licence.` };
  if (f & 0x0004)
    return { ok: true, info, use: 'print', note: `${who} is licensed for preview and print only (OS/2 fsType ${f}). It is used in the print PDF but not embedded in ebooks, which use a fallback font.` };
  return { ok: true, info, use: 'all', note: f & 0x0100 ? `${who} asks not to be subset (OS/2 fsType ${f}). It is embedded whole in ebooks; a print PDF may embed only the characters used.` : '' };
}

/** One stored face. */
export interface LibraryFace {
  /** Content id (a hash of the file), also the stored file's name without its extension. */
  id: string;
  family: string;
  subfamily: string;
  weight: number;
  italic: boolean;
  ext: 'ttf' | 'otf';
  use: FontUse;
  fsType: number;
  size: number;
  addedAt: string;
}

export const faceFile = (f: LibraryFace): string => `${f.id}.${f.ext}`;

/** The library's faces grouped into families, each shaped like a shipped family so the exporters take it without special cases. */
export function libraryFamilies(faces: readonly LibraryFace[], dir: string): BundledFont[] {
  const by = new Map<string, LibraryFace[]>();
  for (const f of faces) by.set(f.family.toLowerCase(), [...(by.get(f.family.toLowerCase()) ?? []), f]);
  const out: BundledFont[] = [];
  for (const group of by.values()) {
    const sorted = [...group].sort((a, b) => Number(a.italic) - Number(b.italic) || a.weight - b.weight);
    const regular = sorted.find((f) => !f.italic && f.weight === 400) ?? sorted.find((f) => !f.italic) ?? sorted[0];
    const ordered = [regular, ...sorted.filter((f) => f !== regular)];
    const toFile = (f: LibraryFace): FontFile => ({ file: faceFile(f), format: f.ext === 'otf' ? 'opentype' : 'truetype', weight: f.weight, style: f.italic ? 'italic' : 'normal' });
    out.push({
      family: regular.family,
      slug: `library-${regular.id.slice(0, 12)}`,
      note: 'Uploaded to the Studio font library.',
      roles: ['heading', 'body'],
      library: { faces: ordered.map(toFile), dir, use: group.some((f) => f.use === 'print') ? 'print' : 'all' }
    });
  }
  return out.sort((a, b) => a.family.localeCompare(b.family));
}
