import type { AuthorLinks } from '../../src/shared/export/matter';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { bundledFont, fontFiles, LICENCE_FILE, type BundledFont } from '../../src/shared/export/fonts';
import { writeBytesAtomic } from '../files';
import { listInstalledFonts } from '../fonts';
import type { ExportDeps } from './run';
import { defaultAppDefaults, type AppDefaults } from '../../src/shared/appDefaults';
import { loadDetails } from './sidecar';

/**
 * Everything the export needs from the file system except the print PDF, which needs Chromium: no Electron here, so Write's window and the
 * AI server build the EPUB and the Word file with the same code. `fontsDir` holds the bundled font folders.
 */
export function makeNodeExportDeps(
  fontsDir: string,
  getDefaults: (file: string) => AppDefaults | Promise<AppDefaults> = () => defaultAppDefaults(),
  author?: () => Promise<AuthorLinks | null>,
  libraryFonts?: () => Promise<BundledFont[]>
): Omit<ExportDeps, 'buildPdf'> {
  return {
    ...(libraryFonts ? { libraryFonts } : {}),
    ...(author ? { author } : {}),
    chapterLevel: async (file) => (await getDefaults(file)).chapterLevel,
    readText: (p) => fsp.readFile(p, 'utf8'),
    readBytes: async (p, max) => {
      const st = await fsp.stat(p);
      if (st.size > max) throw new Error('file too large');
      return new Uint8Array(await fsp.readFile(p));
    },
    writeBytes: writeBytesAtomic,
    loadBundledFont: async (family) => {
      const b = bundledFont(family);
      if (!b) return null;
      const out: Record<string, Uint8Array> = {};
      const dir = b.library?.dir ?? path.join(fontsDir, b.slug);
      for (const f of fontFiles(b)) out[f.file] = new Uint8Array(await fsp.readFile(path.join(dir, f.file)));
      // The licence travels with a shipped font: it is read here and must be present, or the font is not embedded. A library font's licence is its owner's.
      if (!b.library) out[LICENCE_FILE] = new Uint8Array(await fsp.readFile(path.join(dir, LICENCE_FILE)));
      return out;
    },
    installedFonts: listInstalledFonts,
    mkdirp: (d) => fsp.mkdir(d, { recursive: true }).then(() => undefined),
    exists: (p) => fsp.lstat(p).then(() => true, () => false),
    loadDetails: async (p) => (await loadDetails(p, await getDefaults(p))).details,
    // only editions the Book saved: until then it makes one file per output its details switch on, as before
    loadEditions: async (p) => {
      const r = await loadDetails(p, await getDefaults(p));
      return r.editionsSaved ? r.editions : [];
    }
  };
}
