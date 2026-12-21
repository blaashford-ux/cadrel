/**
 * Pictures inside the manuscript. `![alt](art:<assetId>)` names an Art asset and prints its approved version (or the latest version, with a
 * warning, when none is approved); `![alt](path/in/the/write/folder.png)` is a file. Which file an id means is the host's job (an `ImagePort`),
 * so the same rules run in the app, the headless export and the tests.
 */
import type { Block, ManuscriptChapter } from './manuscript';

export type ImageMime = 'image/jpeg' | 'image/png' | 'image/svg+xml';

export interface ImageFile {
  mime: ImageMime;
  bytes: Uint8Array;
  /** Which version of the asset this is; null for a plain file. */
  version: number | null;
  /** True when the version is approved in Art (a plain file is never "approved": it is not in Art). */
  approved: boolean;
  /** What to call it in a message. */
  label: string;
}

export type ImageLookup = { ok: true; file: ImageFile } | { ok: false; reason: 'missing' | 'unsupported'; detail?: string };

export interface ImagePort {
  /** Finds the picture a source names: `art:<id>` or a path. Never throws for a picture that is merely absent. */
  find(src: string): Promise<ImageLookup>;
}

export interface BookImage {
  /** The `src` as written in the manuscript. */
  src: string;
  /** A stable name for the file inside an ebook: `images/img1.jpg`. */
  path: string;
  mime: ImageMime;
  bytes: Uint8Array;
  width: number;
  height: number;
  version: number | null;
  approved: boolean;
}

export type ImageStore = Map<string, BookImage>;

export type ImageProblemKind = 'noAlt' | 'missing' | 'unsupported' | 'unapproved';
export interface ImageProblem {
  kind: ImageProblemKind;
  src: string;
  chapter: string;
  message: string;
}

export const isArtSource = (src: string): boolean => /^art:/i.test(src);
export const artAssetId = (src: string): string => src.replace(/^art:/i, '').trim();

/** Every picture block in a chapter, however deeply it sits. */
export function imagesIn(blocks: Block[]): Extract<Block, { t: 'image' }>[] {
  const out: Extract<Block, { t: 'image' }>[] = [];
  const walk = (bs: Block[]) => {
    for (const b of bs) {
      if (b.t === 'image') out.push(b);
      else if (b.t === 'quote' || b.t === 'box' || b.t === 'letter') walk(b.blocks);
      else if (b.t === 'list') b.items.forEach(walk);
    }
  };
  walk(blocks);
  return out;
}

export function chapterImages(c: ManuscriptChapter): Extract<Block, { t: 'image' }>[] {
  return [...imagesIn(c.blocks), ...(c.epigraph ? imagesIn(c.epigraph.blocks) : []), ...(c.footnotes ?? []).flatMap((f) => imagesIn(f.blocks))];
}

/** The pixel size of a JPEG or PNG from its header, or null if the bytes are neither. */
export function imageSize(b: Uint8Array): { mime: ImageMime; width: number; height: number } | null {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { mime: 'image/png', width: dv.getUint32(16), height: dv.getUint32(20) };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const m = b[i + 1]!;
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = (b[i + 2]! << 8) | b[i + 3]!;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { mime: 'image/jpeg', height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]! };
      i += 2 + len;
    }
  }
  return null;
}

export interface ResolvedImages {
  store: ImageStore;
  problems: ImageProblem[];
}

/** Looks up every picture the chapters use. Alt text is checked here too, so one list holds everything wrong with the pictures. */
export async function resolveImages(chapters: ManuscriptChapter[], port: ImagePort | null | undefined, extra: { src: string; where: string }[] = []): Promise<ResolvedImages> {
  const store: ImageStore = new Map();
  const problems: ImageProblem[] = [];
  const jobs = [...chapters.flatMap((c) => chapterImages(c).map((img) => ({ src: img.src, alt: img.alt || (img.decorative ? 'decorative' : ''), where: c.title || '(untitled)' }))), ...extra.map((e) => ({ src: e.src, alt: 'decorative', where: e.where }))];
  {
    for (const img of jobs) {
      const where = img.where;
      if (!img.alt) problems.push({ kind: 'noAlt', src: img.src, chapter: where, message: `“${where}”: the picture ${describe(img.src)} has no alt text.` });
      if (store.has(img.src)) continue;
      const found: ImageLookup = port ? await port.find(img.src).catch((): ImageLookup => ({ ok: false, reason: 'missing' })) : { ok: false, reason: 'missing', detail: 'no pictures are available here' };
      if (!found.ok) {
        problems.push({
          kind: found.reason,
          src: img.src,
          chapter: where,
          message: found.reason === 'unsupported' ? `“${where}”: the picture ${describe(img.src)} is not a JPEG or PNG${found.detail ? ` (${found.detail})` : ''}, so it was left out.` : `“${where}”: the picture ${describe(img.src)} could not be found${found.detail ? ` (${found.detail})` : ''}, so it was left out.`
        });
        continue;
      }
      const size = imageSize(found.file.bytes);
      if (!size) {
        problems.push({ kind: 'unsupported', src: img.src, chapter: where, message: `“${where}”: the picture ${describe(img.src)} is not a readable JPEG or PNG, so it was left out.` });
        continue;
      }
      const n = store.size + 1;
      store.set(img.src, { src: img.src, path: `images/img${n}.${size.mime === 'image/png' ? 'png' : 'jpg'}`, mime: size.mime, bytes: found.file.bytes, width: size.width, height: size.height, version: found.file.version, approved: found.file.approved });
      if (isArtSource(img.src) && !found.file.approved) {
        problems.push({ kind: 'unapproved', src: img.src, chapter: where, message: `“${where}”: the picture ${found.file.label} is not approved in Art${found.file.version ? `; version ${found.file.version} (the latest) was used` : ''}.` });
      }
    }
  }
  return { store, problems };
}

function describe(src: string): string {
  return `“${src}”`;
}

/** The bytes, type and size of a JPEG or PNG held as a `data:` URL (an Also By cover), or null if it is not a readable one. */
export function parseImageDataUrl(src: string): { mime: ImageMime; bytes: Uint8Array; width: number; height: number } | null {
  const m = /^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(src);
  if (!m) return null;
  let bin: string;
  try {
    bin = atob(m[1]!);
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const size = imageSize(bytes);
  return size ? { ...size, bytes } : null;
}

/** `data:` URL for the print layout, which loads from a string. */
export function imageDataUrl(i: BookImage): string {
  let bin = '';
  for (let k = 0; k < i.bytes.length; k += 0x8000) bin += String.fromCharCode(...i.bytes.subarray(k, k + 0x8000));
  return `data:${i.mime};base64,${typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64')}`;
}
