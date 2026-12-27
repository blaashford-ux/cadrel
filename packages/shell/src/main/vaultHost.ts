/**
 * The vault as the Files page sees it: the local vault for the active Studio, with people's names, what the person may do, and the lock
 * removals that were kept aside. Electron-free; tested in test/vaultHost.test.ts.
 */
import path from 'node:path';
import { carryWith } from '@cadrel/write/src/shared/backend/carry';
import { nodeFs } from '@cadrel/write/electron/nodeFs';
import { promises as fsp } from 'node:fs';
import type { DataCard, FileRef, FileVersion } from '@cadrel/kernel';
import type { LocalVault } from '@cadrel/store';
import type { VaultState } from '../shared/api';
import type { PeopleHost } from './people';

export class VaultHostError extends Error {}

/** The changes the page may ask for, by name. A list, so inherited names such as `constructor` are not reachable. */
export const VAULT_CALL_NAMES = ['add', 'checkOut', 'checkIn', 'undoCheckOut', 'discardLocalChanges', 'getLatest', 'forceRelease', 'saveVersionAs', 'addReference', 'setReferenceVersion', 'removeReference', 'setCard', 'remove', 'restore', 'move'] as const;

/**
 * Which files are manuscripts: a setting each project keeps in its own metadata (Write's "Set as Manuscript"), read and changed here so the Files
 * page and the pages that offer a manuscript agree with Write. Absent where Write's projects cannot be read.
 */
export interface ManuscriptSource {
  /** Every project folder in the Projects folder, its name, and its manuscripts (relative to it, "/" separated; the active manuscript is one). */
  projects(): Promise<{ folder: string; name: string; manuscripts: string[] }[]>;
  set(folder: string, rel: string, on: boolean): Promise<void>;
}

/** The project folder a vault path is in (its first part), or '' for a file in the Projects folder itself. */
export const folderOf = (rel: string): string => (rel.includes('/') ? rel.slice(0, rel.indexOf('/')) : '');

export class VaultHost {
  constructor(private readonly people: PeopleHost, private readonly where: { dir: string; blobsDir: string; machine: string; stateDir?: string; ignore?: (rel: string) => boolean; alwaysWritable?: (rel: string) => boolean; writableWhenIdle?: boolean }, private readonly source: ManuscriptSource | null = null) {}

  /** What each project says its manuscripts are; nothing when it cannot be read. */
  private async designations(): Promise<{ projects: { folder: string; name: string }[]; manuscripts: string[]; withAny: Set<string> }> {
    const list = (await this.source?.projects().catch(() => [])) ?? [];
    const manuscripts = list.flatMap((p) => p.manuscripts.map((m) => `${p.folder}/${m}`));
    return { projects: list.map((p) => ({ folder: p.folder, name: p.name })), manuscripts, withAny: new Set(list.filter((p) => p.manuscripts.length > 0).map((p) => p.folder)) };
  }

  /** Sets a file as a manuscript of its project, or takes it back out. */
  async setManuscript(rel: string, on: boolean): Promise<void> {
    const folder = folderOf(rel);
    if (!folder || !this.source) throw new VaultHostError('Only a file inside a project can be set as a manuscript.');
    if (!/\.(md|markdown)$/i.test(rel)) throw new VaultHostError('Only a Markdown file can be set as a manuscript.');
    await this.source.set(folder, rel.slice(folder.length + 1), on);
  }

  /** The vault itself, for what keeps the folder and the Studio in step. */
  get localVault(): LocalVault | null {
    return this.people.vault(this.where);
  }

  private vault(): LocalVault {
    return this.people.vault(this.where) ?? (() => { throw new VaultHostError('The files of this Studio are kept by its owner.'); })();
  }

  async state(): Promise<VaultState> {
    const v = this.people.vault(this.where);
    if (!v) return { available: false, reason: 'The files of this Studio are kept by its owner.' };
    await fsp.mkdir(this.where.dir, { recursive: true });
    const kept = await v.keepOrphansAside().catch(() => []); // a lock removed from under this person: their copy is put aside before anything else (needs the server)
    const entries = (await v.list()).filter((e) => !/(^|\/)\.cadrel\//.test(e.path)); // a project's notes travel with its files but are not files to manage here
    // when the Studio's server cannot be reached this is what was last known, and `offline` says so
    const away = () => this.people.offline;
    // the rest also comes from the server: when it is away they are empty, not an error
    const [people, force, orphans, staleDays] = await Promise.all([this.people.peopleList().catch(() => []), this.people.may('vault.force').catch(() => false), v.orphans(), this.people.staleCheckoutDays()]);
    const d = await this.designations();
    const removed = (await v.removed().catch(() => [])).map((f) => ({ id: f.id, path: f.path, by: f.deletedBy, at: f.deletedAt }));
    const duplicates = await v.duplicates().catch(() => []);
    return { removed, duplicates, available: true, dir: this.where.dir, machine: this.where.machine, me: this.people.me, people, may: { force }, staleDays, entries, kept, orphans, sync: null, projects: d.projects, manuscripts: d.manuscripts, ...(away() ? { offline: true } : {}) };
  }

  async call(name: string, args: unknown[]): Promise<unknown> {
    if (!(VAULT_CALL_NAMES as readonly string[]).includes(name)) throw new VaultHostError('That is not something the Files page can do.');
    const v = this.vault();
    await fsp.mkdir(this.where.dir, { recursive: true });
    if (name === 'move') return this.move(args[0] as string[], String(args[1]), args[2] === true);
    return (v as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name]!(...args);
  }

  /**
   * Moves files into another project's folder, keeping their place inside it, their history and their export settings. All are checked first, so a
   * name already taken stops the lot. Returns where each went, for Undo.
   */
  private async move(paths: string[], to: string, keepBoth = false): Promise<{ from: string; to: string }[]> {
    const v = this.vault();
    const entries = await v.list();
    const known = new Set(entries.map((e) => e.path));
    const folder = to.replace(/\/+$/, '');
    const planned = paths.map((p) => ({ from: p, to: p.includes('/') ? `${folder}/${p.slice(p.indexOf('/') + 1)}` : `${folder}/${p}` })).filter((m) => m.from !== m.to);
    // the export settings of a manuscript go with it
    for (const m of [...planned]) {
      const side = (x: string) => x.replace(/\.(md|markdown)$/i, '.export.json');
      if (side(m.from) !== m.from && known.has(side(m.from)) && !paths.includes(side(m.from))) planned.push({ from: side(m.from), to: side(m.to) });
    }
    if (keepBoth)
      for (const m of planned) {
        const dot = m.to.lastIndexOf('.');
        const [stem, ext] = dot > m.to.lastIndexOf('/') ? [m.to.slice(0, dot), m.to.slice(dot)] : [m.to, ''];
        for (let n = 2; known.has(m.to); n++) m.to = `${stem} (${n})${ext}`;
      }
    const taken = planned.find((m) => known.has(m.to));
    if (taken) throw new VaultHostError(`There is already a “${taken.to}”. Nothing was moved.`);
    const project = entries.find((e) => folderOf(e.path) === folderOf(`${folder}/x`) && e.projectId)?.projectId;
    const done: { from: string; to: string }[] = [];
    try {
      for (const m of planned) {
        await v.move(m.from, m.to, project ? { projectId: project } : {});
        done.push(m);
      }
    } catch (e) {
      for (const m of done.reverse()) await v.move(m.to, m.from).catch(() => undefined);
      throw e;
    }
    // review notes, the manuscript mark, goals and links follow the words
    for (const m of planned) {
      if (!/\.(md|markdown)$/i.test(m.from)) continue;
      const at = (p: string) => ({ dir: path.join(this.where.dir, p.slice(0, p.indexOf('/'))), rel: p.slice(p.indexOf('/') + 1) });
      const [a, b] = [at(m.from), at(m.to)];
      await carryWith(nodeFs, { fromDir: a.dir, fromRel: a.rel, toDir: b.dir, toRel: b.rel }).catch(() => undefined);
    }
    return planned;
  }

  history(path: string): Promise<FileVersion[]> {
    return this.vault().history(path);
  }

  /** The manuscripts in the vault (with at least one version): what an editorial pass can be planned over. */
  async manuscripts(): Promise<{ fileId: string; path: string; version: number; projectId: string | null }[]> {
    const d = await this.designations();
    const set = new Set(d.manuscripts);
    return (await this.vault().list())
      .filter((e) => e.kind === 'manuscript' && e.fileId !== null && (e.version ?? 0) > 0)
      // once a project has set any file as a manuscript, only those are offered; until then every text file is, as before
      .filter((e) => !d.withAny.has(folderOf(e.path)) || set.has(e.path))
      .map((e) => ({ fileId: e.fileId!, path: e.path, version: e.version!, projectId: e.projectId ?? null }));
  }

  private async pathOf(fileId: string): Promise<string> {
    const e = (await this.vault().list()).find((x) => x.fileId === fileId);
    if (!e) throw new VaultHostError('That file is not among the Studio’s files, or your role cannot see it.');
    return e.path;
  }

  /** The text of one version of a file, without touching the working folder. */
  /** Every file in the vault with at least one version, with the project its data card names: what the Art and Preflight pages choose from. */
  async files(): Promise<{ fileId: string; path: string; version: number; projectId: string | null; size: number | null }[]> {
    return (await this.vault().list())
      .filter((e) => e.fileId !== null && (e.version ?? 0) > 0 && !/(^|\/)\.cadrel\//.test(e.path))
      .map((e) => ({ fileId: e.fileId!, path: e.path, version: e.version!, projectId: e.projectId ?? null, size: e.size }));
  }
  /** The bytes of one version of a file. */
  async bytesOf(fileId: string, version: number): Promise<Uint8Array> {
    return this.vault().read(await this.pathOf(fileId), version);
  }
  async textOf(fileId: string, version: number): Promise<string> {
    return new TextDecoder().decode(await this.vault().read(await this.pathOf(fileId), version));
  }

  /** A file's versions, newest first. */
  async versionsOf(fileId: string): Promise<FileVersion[]> {
    return this.vault().history(await this.pathOf(fileId));
  }

  async heldBy(path: string): Promise<{ checkedOut: boolean; usedBy: string[] }> {
    const v = this.vault();
    const [list, usedBy] = await Promise.all([v.list(), v.whereUsed(path)]);
    return { checkedOut: !!(list.find((e) => e.path === path) as { lock?: unknown } | undefined)?.lock, usedBy: usedBy.map((u) => u.path) };
  }

  /** One file's versions, what it uses, where it is used and its data card. */
  async detail(path: string): Promise<{ versions: FileVersion[]; uses: FileRef[]; usedBy: FileRef[]; card: DataCard }> {
    const v = this.vault();
    const [versions, uses, usedBy, card] = await Promise.all([v.history(path), v.references(path), v.whereUsed(path), v.card(path)]);
    return { versions, uses, usedBy, card };
  }
}
