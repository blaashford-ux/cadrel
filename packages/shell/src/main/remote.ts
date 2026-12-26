/**
 * A Studio whose records are on its server, seen from this computer. The service the app uses everywhere (`StudioService`) is here a set of
 * calls to the server, which answers them as the person this computer's key belongs to and checks every one; the vault is the same
 * operations with the files' contents kept in the Studio's file store and a copy here. Nothing in the rest of the app needs to know.
 * Electron-free; tested against the real Worker code in test/remote.test.ts.
 */
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { VAULT_STORE_METHODS, type CheckInResult, type CheckOutResult, type DataCard, type FileRef, type FileVersion, type ForceResult, type Orphan, type VaultListing, type VaultStore, type AddFileResult, type BetaRead, type RemovedFile } from '@cadrel/kernel';
import type { StudioService } from '@cadrel/service';
import { sha256, VaultError, type BlobStore } from '@cadrel/store';
import { StudioApiError, StudioOfflineError, type StudioClient } from './studioClient';

export { RemoteVaultStore, remoteService } from '@cadrel/studio-client';

/**
 * Keeps the last list the server gave, and gives it back, marked, when the server cannot be reached, so the Files page still shows what is
 * on this computer and what was known. Anything that changes the vault needs the server and says so. `orphans` and `versions` are empty or
 * come from what was cached while it is away.
 */
export class OfflineAwareStore implements VaultStore {
  private lastList: VaultListing[] | null = null;
  private away = false;
  constructor(private readonly inner: VaultStore, private readonly cacheFile: string) {}

  /** The last request found the server unreachable. */
  get offline(): boolean {
    return this.away;
  }
  private async seen<T>(job: () => Promise<T>): Promise<T> {
    try {
      const r = await job();
      this.away = false;
      return r;
    } catch (e) {
      if (e instanceof StudioOfflineError) this.away = true;
      throw e;
    }
  }
  private async need<T>(job: () => Promise<T>): Promise<T> {
    try {
      return await this.seen(job);
    } catch (e) {
      if (e instanceof StudioOfflineError) throw new VaultError('invalid', 'The Studio cannot be reached, so this cannot be done now. Files you have checked out can still be edited here; check them in when you are back online.');
      throw e;
    }
  }

  /**
   * The list is every file in the vault, and the server reads (and checks) all of it to answer. Asking for one file's state asks for it all, so
   * asks that arrive while one is on its way (one per open tab) share its answer instead of each making a request. Nothing is kept after it
   * arrives, and anything this computer changes through the store ends the sharing, so no answer is older than the ask that got it.
   */
  private inflight: Promise<VaultListing[]> | null = null;
  private changing<T>(job: () => Promise<T>): Promise<T> {
    this.inflight = null;
    return job().finally(() => {
      this.inflight = null;
    });
  }

  list(): Promise<VaultListing[]> {
    if (this.inflight) return this.inflight;
    const mine: Promise<VaultListing[]> = this.fetchList().finally(() => {
      if (this.inflight === mine) this.inflight = null;
    });
    this.inflight = mine;
    return mine;
  }

  private async fetchList(): Promise<VaultListing[]> {
    try {
      const r = await this.seen(() => this.inner.list());
      this.lastList = r;
      await fsp.mkdir(path.dirname(this.cacheFile), { recursive: true });
      await fsp.writeFile(this.cacheFile, JSON.stringify(r)).catch(() => undefined);
      return r;
    } catch (e) {
      if (!(e instanceof StudioOfflineError)) throw e;
      if (!this.lastList) this.lastList = await fsp.readFile(this.cacheFile, 'utf8').then((t) => JSON.parse(t) as VaultListing[], () => []);
      return this.lastList;
    }
  }
  versions = (fileId: string) => this.need(() => this.inner.versions(fileId));
  addFile = (a: Parameters<VaultStore['addFile']>[0]) => this.changing(() => this.need(() => this.inner.addFile(a)));
  checkOut = (a: { fileId: string; machine: string }) => this.changing(() => this.need(() => this.inner.checkOut(a)));
  checkIn = (a: Parameters<VaultStore['checkIn']>[0]) => this.changing(() => this.need(() => this.inner.checkIn(a)));
  undoCheckOut = (a: { fileId: string; machine: string }) => this.changing(() => this.need(() => this.inner.undoCheckOut(a)));
  forceRelease = (a: { fileId: string; reason: string }) => this.changing(() => this.need(() => this.inner.forceRelease(a)));
  move = (a: Parameters<VaultStore['move']>[0]) => this.changing(() => this.need(() => this.inner.move(a)));
  remove = (a: Parameters<VaultStore['remove']>[0]) => this.changing(() => this.need(() => this.inner.remove(a)));
  restore = (a: { fileIds: string[] }) => this.changing(() => this.need(() => this.inner.restore(a)));
  removed = async () => (await this.seen(() => this.inner.removed()).catch((e) => (e instanceof StudioOfflineError ? [] : Promise.reject(e)))) as RemovedFile[];
  orphans = async () => (await this.seen(() => this.inner.orphans()).catch((e) => (e instanceof StudioOfflineError ? [] : Promise.reject(e)))) as Orphan[];
  acknowledgeOrphans = (a: { fileId: string; machine: string }) => this.changing(() => this.need(() => this.inner.acknowledgeOrphans(a)));
  references = (fileId: string) => this.need(() => this.inner.references(fileId));
  whereUsed = (fileId: string) => this.need(() => this.inner.whereUsed(fileId));
  addReference = (a: Parameters<VaultStore['addReference']>[0]) => this.changing(() => this.need(() => this.inner.addReference(a)));
  setReferenceVersion = (a: Parameters<VaultStore['setReferenceVersion']>[0]) => this.changing(() => this.need(() => this.inner.setReferenceVersion(a)));
  removeReference = (a: { fileId: string; refersToId: string }) => this.changing(() => this.need(() => this.inner.removeReference(a)));
  card = (fileId: string) => this.need(() => this.inner.card(fileId));
  setCard = (a: Parameters<VaultStore['setCard']>[0]) => this.changing(() => this.need(() => this.inner.setCard(a)));
  betaRead = (fileId: string) => this.need(() => this.inner.betaRead(fileId));
  setBetaRead = (a: Parameters<VaultStore['setBetaRead']>[0]) => this.changing(() => this.need(() => this.inner.setBetaRead(a)));
}

/** Contents kept in the Studio's file store, and a copy on this computer so a version is fetched once. */
export class RemoteBlobs implements BlobStore {
  constructor(private readonly client: Pick<StudioClient, 'putBlob' | 'getBlob'>, private readonly local: BlobStore) {}
  async put(bytes: Uint8Array): Promise<string> {
    const hash = await this.local.put(bytes);
    try {
      await this.client.putBlob(hash, bytes);
    } catch (e) {
      if (e instanceof StudioOfflineError) throw new VaultError('invalid', 'The Studio cannot be reached, so this cannot be done now.');
      throw e;
    }
    return hash;
  }
  async get(hash: string): Promise<Uint8Array | null> {
    const mine = await this.local.get(hash);
    if (mine) return mine;
    const theirs = await this.client.getBlob(hash).catch((e) => (e instanceof StudioOfflineError ? null : Promise.reject(e)));
    if (!theirs || sha256(theirs) !== hash) return null; // a damaged or missing blob is as good as missing
    await this.local.put(theirs);
    return theirs;
  }
  async has(hash: string): Promise<boolean> {
    return (await this.get(hash)) !== null;
  }
}

export { StudioApiError };
