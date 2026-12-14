import type { ImageLookup, ImagePort } from '../../src/shared/export/images';
import { artAssetId, isArtSource } from '../../src/shared/export/images';
import { joinPath } from '../../src/shared/paths';

const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

/** Where the project says which file each Art asset's versions are (written by Art's sync; `file` is relative to the Write folder). */
export interface ArtIndex {
  assets: Record<string, { name?: string; versions: { n: number; file: string; approved?: boolean }[] }>;
}

export const ART_INDEX_FILE = '.cadrel/art.json';

const dirOf = (file: string) => file.replace(/[\\/][^\\/]*$/, '');

/** Finds the pictures a manuscript names: `art:<id>` through the project's Art index, anything else as a path inside the Write folder. */
export function fileImagePort(manuscript: string, io: { readBytes(path: string, max: number): Promise<Uint8Array>; readText(path: string): Promise<string> }): ImagePort {
  const dir = dirOf(manuscript);
  let index: Promise<ArtIndex | null> | null = null;
  const loadIndex = () => (index ??= io.readText(joinPath(dir, ART_INDEX_FILE)).then((t) => JSON.parse(t) as ArtIndex).catch(() => null));
  const read = async (rel: string): Promise<Uint8Array | null> => {
    if (/^(?:[a-z]:|[\\/])/i.test(rel) || rel.split(/[\\/]/).includes('..')) return null; // inside the Write folder only
    return io.readBytes(joinPath(dir, rel), MAX_IMAGE_BYTES).catch(() => null);
  };
  return {
    async find(src): Promise<ImageLookup> {
      if (isArtSource(src)) {
        const id = artAssetId(src);
        const idx = await loadIndex();
        const a = idx?.assets?.[id];
        if (!a?.versions?.length) return { ok: false, reason: 'missing', detail: idx ? 'Art has no asset with that id for this book' : 'this book has no Art index yet' };
        const approved = a.versions.filter((v) => v.approved).sort((x, y) => y.n - x.n)[0];
        const v = approved ?? [...a.versions].sort((x, y) => y.n - x.n)[0]!;
        const bytes = await read(v.file);
        if (!bytes) return { ok: false, reason: 'missing', detail: `the file for version ${v.n} is not in the folder` };
        return { ok: true, file: { mime: 'image/png', bytes, version: v.n, approved: !!approved, label: a.name || id } };
      }
      const bytes = await read(src.replace(/^\.\//, ''));
      return bytes ? { ok: true, file: { mime: 'image/png', bytes, version: null, approved: true, label: src } } : { ok: false, reason: 'missing' };
    }
  };
}
