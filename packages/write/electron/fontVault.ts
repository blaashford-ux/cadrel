import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { faceFile, type LibraryFace } from '../src/shared/export/fontLibrary';
import type { FontVault } from './fontLibrary';

/** What the library needs of the Studio's vault (the store package's `LocalVault` has all of it). */
export interface VaultLike {
  list(): Promise<{ path: string; fileId: string | null }[]>;
  read(rel: string): Promise<Uint8Array>;
  add(rel: string, comment?: string): Promise<unknown>;
}

/** The folder in the vault where the Studio's fonts are kept, each as the font file and a small JSON file naming it. */
export const FONT_FOLDER = 'Studio Fonts';

const faceFrom = (raw: unknown): LibraryFace | null => {
  const f = raw as Partial<LibraryFace> | null;
  if (!f || typeof f.id !== 'string' || !/^[0-9a-f]{64}$/.test(f.id) || (f.ext !== 'ttf' && f.ext !== 'otf')) return null;
  return { id: f.id, family: String(f.family ?? ''), subfamily: String(f.subfamily ?? ''), weight: Number(f.weight) || 400, italic: f.italic === true, ext: f.ext, use: f.use === 'print' ? 'print' : 'all', fsType: Number(f.fsType) || 0, size: Number(f.size) || 0, addedAt: String(f.addedAt ?? '') };
};

/** The Studio's fonts, kept in its vault so every member's computer receives them with the rest of the Studio's files. */
export function vaultFonts(vault: VaultLike | null, workingDir: string): FontVault | null {
  if (!vault) return null;
  // a file already in the vault (a put that stopped halfway, retried) is fine
  const addOnce = (rel: string, comment: string) => vault.add(rel, comment).catch((e: unknown) => { if (!/already in the vault/i.test(e instanceof Error ? e.message : '')) throw e; });
  const abs = (rel: string) => path.join(workingDir, ...rel.split('/'));
  return {
    async list() {
      const metas = (await vault.list()).filter((e) => e.fileId && e.path.startsWith(`${FONT_FOLDER}/`) && e.path.endsWith('.json'));
      const out: LibraryFace[] = [];
      for (const m of metas) {
        try {
          const face = faceFrom(JSON.parse(new TextDecoder().decode(await vault.read(m.path))));
          if (face) out.push(face);
        } catch {
          /* a meta file that can't be read is skipped */
        }
      }
      return out;
    },
    get: (face) => vault.read(`${FONT_FOLDER}/${faceFile(face)}`),
    async put(face, bytes) {
      const dir = abs(FONT_FOLDER);
      await fsp.mkdir(dir, { recursive: true });
      // the font goes in first: a meta file is what makes it visible to others, so it must never be there without its font
      await fsp.writeFile(path.join(dir, faceFile(face)), bytes);
      await addOnce(`${FONT_FOLDER}/${faceFile(face)}`, `Font: ${face.family}`);
      await fsp.writeFile(path.join(dir, `${face.id}.json`), JSON.stringify(face));
      await addOnce(`${FONT_FOLDER}/${face.id}.json`, `Font: ${face.family}`);
    }
  };
}
