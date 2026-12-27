/**
 * The vault as one person on the Studio's server: the kernel's vault operations (`DbVaultStore`) behind the permission check. Reading or
 * changing a file needs the capability for the kind of thing it is (a manuscript or an asset) where the file lives: on the project its data
 * card names, or at the studio when it names none. So a guest given one project sees that project's files and nothing else, an Author who
 * may write manuscripts cannot change an asset, and only `vault.force` takes a lock from someone. The person is fixed when this is made.
 */
import { DbVaultStore, cleanVaultPath, fileKind, type AddFileResult, type CheckInResult, type CheckOutResult, type BetaRead, type DataCard, type Db, type FileRef, type FileVersion, type ForceResult, type Orphan, type VaultListing, type VaultStore, type MoveResult, type RemovedFile, type VaultMove } from '@cadrel/kernel';
import { PermissionDenied } from './errors';
import type { StudioAs } from './index';

export class VaultAs implements VaultStore {
  private readonly store: DbVaultStore;
  constructor(private readonly o: { db: Db; studioId: string; personId: string; as: StudioAs; now?: () => Date; /** Whether a version's contents are in the store: a record of a version that is not there would be worse than none. */ hasBlob?: (hash: string) => Promise<boolean> }) {
    this.store = new DbVaultStore(o);
  }

  private cap(path: string, level: 'read' | 'write'): string {
    return `${fileKind(path) === 'manuscript' ? 'manuscript' : 'asset'}.${level}`;
  }
  private async may(f: Pick<VaultListing, 'path' | 'projectId'>, level: 'read' | 'write'): Promise<boolean> {
    return this.o.as.canAt(this.cap(f.path, level), f.projectId);
  }
  private async need(f: Pick<VaultListing, 'path' | 'projectId'>, level: 'read' | 'write'): Promise<void> {
    if (!(await this.may(f, level))) throw new PermissionDenied(this.cap(f.path, level), 'no active role grants it here');
  }
  private async stored(hash: string): Promise<void> {
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('That is not a content hash.');
    if (this.o.hasBlob && !(await this.o.hasBlob(hash))) throw new Error('The file’s contents have not been uploaded yet.');
  }
  /** The file, if this person may read it: one they may not read is reported as absent, not as forbidden, so its existence is not given away. */
  private async file(fileId: string, level: 'read' | 'write' = 'read'): Promise<Pick<VaultListing, 'path' | 'projectId'>> {
    // this file's own row, not the whole vault: every call that names a file comes through here, and a vault of a few hundred files made each one slow
    const row = await this.o.db.first<{ path: string; projectId: string | null }>(
      'SELECT f.path AS path, c.project_id AS projectId FROM vault_file f LEFT JOIN file_card c ON c.file_id = f.id WHERE f.studio_id = ? AND f.id = ?',
      [this.o.studioId, fileId]
    );
    if (!row || !(await this.may(row, 'read'))) throw new Error('That file is not among the Studio’s files.');
    if (level === 'write') await this.need(row, 'write');
    return row;
  }

  /** Whether this person may read at least one of these files, looking at those files only (not the whole vault). Used to serve a version's contents. */
  async mayReadAny(fileIds: string[]): Promise<boolean> {
    if (!fileIds.length) return false;
    const mayAt = await this.o.as.checkerAt(); // the tree and the permissions are read once, not once per file
    for (let i = 0; i < fileIds.length; i += 50) {
      const ids = fileIds.slice(i, i + 50); // the database accepts a limited number of values in one query
      const rows = await this.o.db.all<{ path: string; projectId: string | null }>(
        `SELECT f.path AS path, c.project_id AS projectId FROM vault_file f LEFT JOIN file_card c ON c.file_id = f.id WHERE f.studio_id = ? AND f.id IN (${ids.map(() => '?').join(',')})`,
        [this.o.studioId, ...ids]
      );
      if (rows.some((r) => mayAt(this.cap(r.path, 'read'), r.projectId))) return true;
    }
    return false;
  }

  async list(): Promise<VaultListing[]> {
    const mayAt = await this.o.as.checkerAt(); // once for the whole vault: a check per file read the project tree again for every file
    return (await this.store.list()).filter((f) => mayAt(this.cap(f.path, 'read'), f.projectId));
  }
  async versions(fileId: string): Promise<FileVersion[]> {
    await this.file(fileId);
    return this.store.versions(fileId);
  }
  async addFile(a: { path: string; hash: string; size: number; comment: string; machine: string; projectId?: string | null }): Promise<AddFileResult> {
    const c = cleanVaultPath(a.path);
    if (!c.ok) throw new Error(c.reason);
    await this.need({ path: c.path, projectId: a.projectId ?? null }, 'write');
    await this.stored(a.hash);
    return this.store.addFile({ ...a, path: c.path });
  }
  async checkOut(a: { fileId: string; machine: string }): Promise<CheckOutResult> {
    await this.file(a.fileId, 'write');
    return this.store.checkOut(a);
  }
  async checkIn(a: { fileId: string; machine: string; hash: string; size: number; comment: string }): Promise<CheckInResult> {
    await this.file(a.fileId, 'write');
    await this.stored(a.hash);
    return this.store.checkIn(a);
  }
  async undoCheckOut(a: { fileId: string; machine: string }): Promise<boolean> {
    await this.file(a.fileId, 'write');
    return this.store.undoCheckOut(a);
  }
  async forceRelease(a: { fileId: string; reason: string }): Promise<ForceResult> {
    const f = await this.file(a.fileId);
    if (!(await this.o.as.canAt('vault.force', f.projectId))) throw new PermissionDenied('vault.force', 'no active role grants it here');
    return this.store.forceRelease(a);
  }
  orphans(): Promise<Orphan[]> {
    return this.store.orphans();
  }
  acknowledgeOrphans(a: { fileId: string; machine: string }): Promise<void> {
    return this.store.acknowledgeOrphans(a);
  }
  /**
   * Which of these files this person may read, by id: a reference to any other (or to a deleted file) is left out, so its path is not given away.
   * It looks at those files only, not the whole vault: reading the whole vault for every references or where-used call was most of the
   * Studio's database reads.
   */
  private async readableAmong(fileIds: string[]): Promise<Set<string>> {
    const ok = new Set<string>();
    const ids = [...new Set(fileIds)];
    if (!ids.length) return ok;
    const mayAt = await this.o.as.checkerAt(); // the tree and the permissions are read once, not once per file
    for (let i = 0; i < ids.length; i += 50) {
      const part = ids.slice(i, i + 50); // the database accepts a limited number of values in one query
      const rows = await this.o.db.all<{ id: string; path: string; projectId: string | null }>(
        `SELECT f.id AS id, f.path AS path, c.project_id AS projectId FROM vault_file f LEFT JOIN file_card c ON c.file_id = f.id WHERE f.studio_id = ? AND f.deleted_at IS NULL AND f.id IN (${part.map(() => '?').join(',')})`,
        [this.o.studioId, ...part]
      );
      for (const r of rows) if (mayAt(this.cap(r.path, 'read'), r.projectId)) ok.add(r.id);
    }
    return ok;
  }
  async references(fileId: string): Promise<FileRef[]> {
    await this.file(fileId);
    const refs = await this.store.references(fileId);
    const ok = await this.readableAmong(refs.map((r) => r.fileId));
    return refs.filter((r) => ok.has(r.fileId));
  }
  async whereUsed(fileId: string): Promise<FileRef[]> {
    await this.file(fileId);
    const refs = await this.store.whereUsed(fileId);
    const ok = await this.readableAmong(refs.map((r) => r.fileId));
    return refs.filter((r) => ok.has(r.fileId));
  }
  async addReference(a: { fileId: string; refersToId: string; version?: number | null; note?: string }): Promise<void> {
    await this.file(a.fileId, 'write');
    await this.file(a.refersToId);
    return this.store.addReference(a);
  }
  async setReferenceVersion(a: { fileId: string; refersToId: string; version: number | null }): Promise<void> {
    await this.file(a.fileId, 'write');
    await this.file(a.refersToId);
    return this.store.setReferenceVersion(a);
  }
  async removeReference(a: { fileId: string; refersToId: string }): Promise<void> {
    await this.file(a.fileId, 'write');
    await this.file(a.refersToId);
    return this.store.removeReference(a);
  }
  async card(fileId: string): Promise<DataCard> {
    await this.file(fileId);
    return this.store.card(fileId);
  }
  async setCard(a: { fileId: string; fields: Record<string, string>; projectId?: string | null }): Promise<DataCard> {
    const f = await this.file(a.fileId, 'write');
    // moving a file to another project needs the right to write there too
    if (a.projectId !== undefined && a.projectId !== f.projectId) await this.need({ path: f.path, projectId: a.projectId }, 'write');
    return this.store.setCard(a);
  }
  /** Who may see or change which chapters Beta Readers get: whoever may write the manuscript (the author), never a beta reader. */
  async betaRead(fileId: string): Promise<BetaRead> {
    await this.file(fileId, 'write');
    return this.store.betaRead(fileId);
  }
  async setBetaRead(a: { fileId: string; level: number; chapters: string[] }): Promise<BetaRead> {
    const f = await this.file(a.fileId, 'write');
    if (fileKind(f.path) !== 'manuscript') throw new Error('Only a manuscript can be shared for beta reading.');
    return this.store.setBetaRead(a);
  }
  // ---- renames, moves and deletes: write access is needed where the file is and where it is going ----------------------------
  async move(a: { moves: VaultMove[]; machine: string }): Promise<MoveResult> {
    const moves: VaultMove[] = [];
    for (const m of a.moves) {
      const f = await this.file(m.fileId, 'write');
      const c = cleanVaultPath(m.path);
      if (!c.ok) throw new Error(c.reason);
      await this.need({ path: c.path, projectId: m.projectId === undefined ? f.projectId : m.projectId }, 'write');
      moves.push({ ...m, path: c.path });
    }
    return this.store.move({ moves, machine: a.machine });
  }
  async remove(a: { fileIds: string[]; machine: string }): Promise<MoveResult> {
    for (const id of a.fileIds) await this.file(id, 'write');
    return this.store.remove(a);
  }
  async restore(a: { fileIds: string[] }): Promise<MoveResult> {
    const gone = await this.store.removed();
    for (const id of a.fileIds) {
      const f = gone.find((x) => x.id === id);
      if (!f) return { ok: false, reason: 'no-such-file', path: id };
      await this.need(f, 'write');
    }
    return this.store.restore(a);
  }
  async removed(): Promise<RemovedFile[]> {
    const mayAt = await this.o.as.checkerAt();
    return (await this.store.removed()).filter((f) => mayAt(this.cap(f.path, 'read'), f.projectId));
  }
}
