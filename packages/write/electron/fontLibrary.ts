import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { checkFont, faceFile, libraryFamilies, type LibraryFace } from '../src/shared/export/fontLibrary';
import type { BundledFont } from '../src/shared/export/fonts';

/** The library's folder inside Write's data folder. */
export const FONT_LIBRARY_DIR = 'font-library';

/** An upload the library refused; `reason` is what the person is told. */
export class FontRefused extends Error {}

/**
 * Where the Studio keeps fonts everyone shares: the Studio's vault. Write only needs these three calls; the shell supplies one over the
 * vault (see fontVault.ts), and tests supply one that two computers share.
 */
export interface FontVault {
  /** Every face in the vault, as its meta says. */
  list(): Promise<LibraryFace[]>;
  get(face: LibraryFace): Promise<Uint8Array>;
  put(face: LibraryFace, bytes: Uint8Array): Promise<void>;
}

export interface FontSyncResult {
  pushed: string[];
  pulled: string[];
  /** Faces that came from the vault and were not taken, with why (a licence that forbids embedding, a damaged file). */
  refused: { family: string; reason: string }[];
  errors: string[];
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** The fonts uploaded to the Studio, on this computer: an index and the font files, in Write's data folder. */
export class FontLibrary {
  private faces: LibraryFace[] | null = null;
  private removed: string[] = [];
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private readonly dir: string, private readonly now: () => Date = () => new Date()) {}

  private get index() {
    return path.join(this.dir, 'index.json');
  }
  private async load(): Promise<LibraryFace[]> {
    if (this.faces) return this.faces;
    let faces: LibraryFace[] = [];
    try {
      const raw = JSON.parse(await fsp.readFile(this.index, 'utf8'));
      faces = Array.isArray(raw?.faces) ? raw.faces.filter((f: unknown): f is LibraryFace => !!f && typeof (f as LibraryFace).id === 'string' && /^[0-9a-f]{64}$/.test((f as LibraryFace).id)) : [];
      this.removed = Array.isArray(raw?.removed) ? raw.removed.filter((x: unknown): x is string => typeof x === 'string') : [];
    } catch {
      /* none yet, or damaged: start empty */
    }
    // a face whose file has gone is dropped rather than failing every export
    const kept: LibraryFace[] = [];
    for (const f of faces) if (await fsp.stat(path.join(this.dir, faceFile(f))).then(() => true, () => false)) kept.push(f);
    return (this.faces = kept);
  }
  private async persist(faces: LibraryFace[]): Promise<void> {
    await fsp.mkdir(this.dir, { recursive: true });
    const tmp = `${this.index}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify({ version: 1, faces, removed: this.removed }, null, 2));
    await fsp.rename(tmp, this.index);
    this.faces = faces;
  }
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(job, job);
    this.chain = run.catch(() => undefined);
    return run;
  }

  list(): Promise<LibraryFace[]> {
    return this.serial(() => this.load());
  }
  /** The families, shaped for the exporters. */
  async families(): Promise<BundledFont[]> {
    return libraryFamilies(await this.list(), this.dir);
  }

  /** Adds a font file, or refuses it with the reason. Returns the face and a note about where it may be used. */
  add(bytes: Uint8Array, expectedId?: string): Promise<{ face: LibraryFace; note: string; already: boolean }> {
    return this.serial(async () => {
      const check = checkFont(bytes);
      if (!check.ok) throw new FontRefused(check.reason);
      const id = sha(bytes);
      if (expectedId && expectedId !== id) throw new FontRefused('The font file does not match what the Studio recorded for it, so it was not taken.');
      const faces = await this.load();
      const have = faces.find((f) => f.id === id);
      if (have) return { face: have, note: check.note, already: true };
      const i = check.info;
      const face: LibraryFace = { id, family: i.family, subfamily: i.subfamily, weight: i.weight, italic: i.italic, ext: i.ext, use: check.use, fsType: i.fsType, size: bytes.length, addedAt: this.now().toISOString() };
      await fsp.mkdir(this.dir, { recursive: true });
      await fsp.writeFile(path.join(this.dir, faceFile(face)), bytes);
      this.removed = this.removed.filter((x) => x !== id);
      await this.persist([...faces, face]);
      return { face, note: check.note, already: false };
    });
  }

  /** Takes a face off this computer (it stays in the Studio vault, and is not fetched back here). */
  remove(id: string): Promise<void> {
    return this.serial(async () => {
      const faces = await this.load();
      const f = faces.find((x) => x.id === id);
      if (!f) return;
      this.removed = [...new Set([...this.removed, id])];
      await this.persist(faces.filter((x) => x.id !== id));
      await fsp.rm(path.join(this.dir, faceFile(f)), { force: true });
    });
  }

  /** The bytes of a stored face. */
  async read(face: LibraryFace): Promise<Uint8Array> {
    return new Uint8Array(await fsp.readFile(path.join(this.dir, faceFile(face))));
  }

  /** Brings this computer and the Studio vault level: new local fonts go up; new vault fonts come down, checked again on arrival. */
  async sync(vault: FontVault): Promise<FontSyncResult> {
    const out: FontSyncResult = { pushed: [], pulled: [], refused: [], errors: [] };
    const remote = await vault.list();
    const local = await this.list();
    const removed = new Set(this.removed);
    const remoteIds = new Set(remote.map((f) => f.id));
    for (const f of local) {
      if (remoteIds.has(f.id)) continue;
      try {
        await vault.put(f, await this.read(f));
        out.pushed.push(f.family);
      } catch (e) {
        out.errors.push(`“${f.family}” could not be shared with the Studio: ${e instanceof Error ? e.message : e}`);
      }
    }
    const have = new Set(local.map((f) => f.id));
    for (const f of remote) {
      if (have.has(f.id) || removed.has(f.id)) continue;
      try {
        const bytes = await vault.get(f);
        const r = await this.add(bytes, f.id);
        if (!r.already) out.pulled.push(r.face.family);
      } catch (e) {
        if (e instanceof FontRefused) out.refused.push({ family: f.family, reason: e.message });
        else out.errors.push(`“${f.family}” could not be fetched from the Studio: ${e instanceof Error ? e.message : e}`);
      }
    }
    return out;
  }
}
