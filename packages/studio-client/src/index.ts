/**
 * The app's side of a Studio's own API: signing every request with this device's key for that Studio. Free of Electron and Node (`fetch` is
 * passed in), so the desktop shell and the phone app use this one client, and it is tested against the real Worker code
 * (packages/shell/test/provisioning.test.ts, packages/write-mobile/test).
 */
import { generateKeyPair, parseInvitation, signRequest, type KeyPair, type ProjectTree } from '@cadrel/kernel';
import { decodeError, decodeValue, encodeValue, type MyAccess, type WireError } from '@cadrel/service';

export class StudioApiError extends Error {
  /** The HTTP status of the Studio's answer, when there was one (401 and 403 mean this device's key is no longer accepted). */
  status?: number;
  constructor(message: string, opts?: { status?: number; cause?: unknown }) {
    super(message, opts?.cause === undefined ? undefined : { cause: opts.cause });
    if (opts?.status !== undefined) this.status = opts.status;
  }
}
/** The Studio could not be reached at all (no network, the server down), as opposed to answering with a refusal. */
export class StudioOfflineError extends StudioApiError {}

/**
 * The service's calls that only read. The answers to these are kept here until the Studio says something changed (see `StudioClient.rpc`), so a
 * page that refreshes itself does not make the server read its database again to be told the same thing. Anything not listed is a change,
 * or is not known to be a pure read, and is always sent.
 */
const READS = new Set([
  'can', 'canOn', 'canAt', 'explain', 'visibleProjects',
  'catalogue.ips', 'catalogue.series', 'catalogue.books', 'catalogue.book', 'catalogue.byAsin', 'catalogue.projectLinks',
  'people.list', 'people.get', 'people.teams', 'people.directory', 'people.penNames', 'people.penNameNames', 'people.roles', 'people.assignments', 'people.capabilityReview', 'people.explainAccess', 'people.effectiveCapabilities', 'people.audit',
  'business.contributions', 'business.credits', 'business.rights', 'business.shares',
  'work.tasks', 'work.task', 'work.openTaskCount', 'work.assignable', 'work.approvals', 'work.waitingForMe', 'work.editorialFacts', 'work.artFacts', 'work.launchFacts', 'work.continuityFacts', 'work.approvedLabels', 'work.decisions', 'work.decision', 'work.detail', 'work.checklists', 'work.notifications', 'work.unreadCount', 'work.productionTemplate', 'work.productionVersions', 'work.plans', 'work.previewPlan', 'work.production', 'work.proposeReplan',
  'briefs.list', 'briefs.get', 'briefs.versions', 'passes.list', 'passes.get', 'queries.list', 'queries.counts', 'queries.decisions', 'queries.verification',
  'workflows.list', 'workflows.defaultFor', 'workflows.stageOptions', 'workflows.allowMove',
  'policy.get',
  'canon.seriesOf', 'canon.listEntries', 'canon.getEntry', 'canon.entryVersions', 'canon.listFacts', 'canon.getFact', 'canon.stamp', 'canon.listProposals', 'canon.waitingForMe', 'canon.getProposal',
  'continuity.list', 'continuity.get', 'continuity.findings', 'continuity.counts',
  'assets.list', 'assets.get', 'assets.ofFile', 'assets.approvals', 'assets.approved', 'assets.uses', 'assets.whereUsed', 'assets.replacements', 'assets.concepts', 'assets.feedback', 'assets.readiness',
  'preflight.list', 'preflight.get', 'preflight.latest',
  'launch.template', 'launch.plans', 'launch.dates', 'launch.requests', 'launch.request', 'launch.campaigns', 'launch.crossCheck', 'launch.review',
  'marketing.figures', 'marketing.latest', 'marketing.compSets', 'marketing.briefComps', 'marketing.reports', 'marketing.report', 'marketing.decisions', 'marketing.window'
]);
/**
 * The vault's operations that only read. The whole-vault list is the Studio's most expensive read (every file, its version and its lock), and the
 * app asks it for one file's state, once per open page and once per file the phone syncs: sent every time, it was most of the Studio's database
 * reads. Their answers are kept, and before one is used the Studio's change counter is asked again (two rows, against the whole vault): any
 * change to the vault (a check-out, a check-in, a move, someone's access) moves it, so a kept answer is never older than the Studio's records.
 */
const VAULT_READS = new Set(['list', 'versions', 'orphans', 'references', 'whereUsed', 'card', 'betaRead', 'removed']);
/** How long the Studio's change counter is trusted before it is asked again. */
export const FRESH_MS = 3_000;
/** The longest an answer is kept even if nothing changed: a role that ends at a set time changes an answer without any record changing. */
export const KEEP_MS = 5 * 60_000;
/** The longest a request may take before the Studio is treated as unreachable, so a stalled connection cannot leave a page loading for ever. */
export const REQUEST_TIMEOUT_MS = 30_000;
/** The same for a request carrying a large body (an upload), which legitimately takes longer. */
export const UPLOAD_TIMEOUT_MS = 5 * 60_000;

export class StudioClient {
  constructor(protected readonly o: { url: string; key: KeyPair; fetchFn: typeof fetch; now?: () => number; timeoutMs?: number }) {}

  private readonly kept = new Map<string, { at: number; value: unknown }>();
  private seen: string | null = null;
  /** The Studio's counter for who may do what, as of the last check. */
  private seenAccess: string | null = null;
  private mine: { stamp: string; value: MyAccess } | null = null;
  /** A Studio from before the snapshot: its decisions are asked of the server one at a time, as they always were. */
  private noSnapshot = false;
  private unversioned = false;
  private checkedAt = -Infinity;
  /** Moves when a change is made from here, so an answer that was on its way back when it happened is not kept. */
  private generation = 0;
  private now(): number {
    return this.o.now ? this.o.now() : Date.now();
  }
  /** What this computer has changed (or cannot be sure of) may make every kept answer wrong: start over. */
  forget(): void {
    this.generation++;
    this.kept.clear();
    this.checkedAt = -Infinity;
  }
  /** Asks the Studio whether anything changed since the last time, and drops what was kept if so. One cheap request, however many answers are kept. */
  private async check(): Promise<void> {
    let v: { data: string; access: string };
    try {
      v = await this.version();
    } catch (e) {
      if (e instanceof StudioOfflineError) throw e;
      this.unversioned = true; // a Studio from before the counters: nothing can be kept, everything is asked every time
      this.kept.clear();
      return;
    }
    this.seenAccess = v.access ?? null;
    const stamp = `${v.data}`;
    if (stamp !== this.seen) {
      this.kept.clear();
      this.seen = stamp;
    }
    this.checkedAt = this.now();
  }
  /** The Studio's change counters: they differ whenever any of its records (data) or who may do what (access) changed. */
  version(): Promise<{ data: string; access: string }> {
    return this.request('GET', '/v1/version');
  }

  /** One signed request. The answer is returned as it came; the callers below turn it into a value or an error. */
  protected async send(method: string, path: string, body: string | Uint8Array, contentType: string): Promise<Response> {
    const headers = { ...(await signRequest({ method, path, body, key: this.o.key })), ...(body.length ? { 'content-type': contentType } : {}) };
    try {
      const limit = this.o.timeoutMs ?? (body.length > 1_000_000 ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS);
      return await this.o.fetchFn(`${this.o.url}${path}`, { method, headers, signal: AbortSignal.timeout(limit), ...(body.length ? { body: body as BodyInit } : {}) });
    } catch (e) {
      if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw new StudioOfflineError('The Studio is taking too long to answer. Check your internet connection, then try again.', { cause: e });
      throw new StudioOfflineError('Could not reach the Studio. Check your internet connection.', { cause: e });
    }
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.send(method, path, body === undefined ? '' : JSON.stringify(body), 'application/json');
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.status === 404 && data.error === 'not found') throw new StudioApiError('The Studio’s server does not know this request: it is running an older version of Cadrel. Use “Upgrade the server” and try again.', { status: 404 });
    if (!res.ok) throw new StudioApiError(data.error ?? `The Studio answered with status ${res.status}.`, { status: res.status });
    return data as T;
  }

  /** A call whose answer (or refusal) is the service's own: values keep their sets and maps, errors come back as the kind they were. */
  private async wire<T>(path: string, payload?: unknown, method = 'POST'): Promise<T> {
    const res = await this.send(method, path, payload === undefined ? '' : encodeValue(payload), 'application/json');
    const text = await res.text();
    let data: { result?: T } & Partial<WireError>;
    try {
      data = decodeValue(text) as typeof data;
    } catch {
      throw new StudioApiError(`The Studio answered with status ${res.status}.`, { status: res.status });
    }
    if (!res.ok) throw data.kind ? decodeError(data as WireError) : new StudioApiError(data.error ?? `The Studio answered with status ${res.status}.`, { status: res.status });
    return data.result as T;
  }

  /** A call to the Studio's service, as the person this computer's key belongs to (the server decides who that is, and what they may do). */
  async rpc<T>(path: string[], args: unknown[]): Promise<T> {
    const name = path.join('.');
    // Checking the production rules changes nothing unless a task closes: only then are the kept answers wrong. Dropping them every time made
    // each page that checks (a minute at most apart) ask the server for everything again.
    if (name === 'work.syncProduction') {
      let closed = true;
      try {
        const r = await this.wire<T>('/v1/call', { path, args });
        closed = !Array.isArray(r) || r.length > 0;
        return r;
      } finally {
        if (closed) this.forget();
      }
    }
    if (!READS.has(name) || this.unversioned) {
      try {
        return await this.wire<T>('/v1/call', { path, args });
      } finally {
        this.forget(); // even a refusal or a dropped connection: the change may have gone through
      }
    }
    if (this.now() - this.checkedAt >= FRESH_MS) await this.check();
    if (this.unversioned) return this.wire<T>('/v1/call', { path, args });
    const key = `${name}|${encodeValue(args)}`;
    const hit = this.kept.get(key);
    if (hit && this.now() - hit.at < KEEP_MS) return structuredClone(hit.value) as T;
    const generation = this.generation;
    const value = await this.wire<T>('/v1/call', { path, args });
    if (generation === this.generation) this.kept.set(key, { at: this.now(), value: structuredClone(value) });
    return value;
  }
  /**
   * This person's own access (their roles, and the projects they can see), as the Studio last said it, for deciding locally what to offer
   * instead of asking the server "may I?" each time. It is fetched when the Studio opens and again only when the Studio's counter for who may
   * do what moves; where the Studio cannot be reached the last one is used. Null where the Studio is too old to give one (ask it instead).
   * The server checks every call it receives either way: this only shapes what the app shows.
   */
  access(): Promise<MyAccess | null> {
    // a page opening asks many questions at once: they share one answer
    return (this.asking ??= this.loadAccess().finally(() => void (this.asking = null)));
  }
  private asking: Promise<MyAccess | null> | null = null;
  private async loadAccess(): Promise<MyAccess | null> {
    if (this.noSnapshot || this.unversioned) return null;
    try {
      if (this.now() - this.checkedAt >= FRESH_MS) await this.check();
    } catch (e) {
      if (e instanceof StudioOfflineError && this.mine) return this.mine.value;
      throw e;
    }
    if (this.unversioned || !this.seenAccess) return null;
    if (this.mine && this.mine.stamp === this.seenAccess) return this.mine.value;
    const stamp = this.seenAccess;
    try {
      const value = await this.wire<MyAccess>('/v1/call', { path: ['accessSnapshot'], args: [] });
      this.mine = { stamp, value };
      return value;
    } catch (e) {
      if (e instanceof StudioOfflineError && this.mine) return this.mine.value;
      if (e instanceof StudioApiError && (e.status === 400 || e.status === 404)) {
        this.noSnapshot = true; // an older Studio server: it does not know the call
        return null;
      }
      throw e;
    }
  }
  /** Vault answers kept against the Studio's change counter they were read at (see `VAULT_READS`). */
  private readonly vaultKept = new Map<string, { at: number; value: unknown }>();
  private vaultSeen: string | null = null;
  private vaultGeneration = 0;
  /** An operation of the Studio's vault, as that person. A read is kept until the Studio's records change; anything else drops what was kept. */
  async vault<T>(method: string, arg?: unknown): Promise<T> {
    try {
      if (!VAULT_READS.has(method) || this.unversioned) {
        if (!VAULT_READS.has(method)) {
          this.vaultGeneration++;
          this.vaultKept.clear();
        }
        return await this.wire<T>('/v1/vault', { method, args: [arg] });
      }
      return await this.keptVaultRead<T>(method, arg);
    } finally {
      this.forget();
    }
  }
  private async keptVaultRead<T>(method: string, arg: unknown): Promise<T> {
    let v: { data: string };
    try {
      v = await this.version();
    } catch (e) {
      if (e instanceof StudioOfflineError) throw e;
      this.unversioned = true; // a Studio from before the counters: asked every time, as before
      return this.wire<T>('/v1/vault', { method, args: [arg] });
    }
    const stamp = `${v.data}`;
    if (stamp !== this.vaultSeen) {
      this.vaultKept.clear();
      this.vaultSeen = stamp;
    }
    const key = `${method}|${encodeValue([arg])}`;
    const hit = this.vaultKept.get(key);
    if (hit && this.now() - hit.at < KEEP_MS) return structuredClone(hit.value) as T;
    const generation = this.vaultGeneration;
    const value = await this.wire<T>('/v1/vault', { method, args: [arg] });
    if (generation === this.vaultGeneration && stamp === this.vaultSeen) this.vaultKept.set(key, { at: this.now(), value: structuredClone(value) });
    return value;
  }
  /** An operation of beta reading, as that person: the chapters switched on for them, and their own notes. */
  async beta<T>(method: string, arg?: unknown): Promise<T> {
    return this.wire<T>('/v1/beta', { method, args: [arg] });
  }
  async putBlob(hash: string, bytes: Uint8Array): Promise<void> {
    const res = await this.send('PUT', `/v1/blobs/${hash}`, bytes, 'application/octet-stream');
    if (!res.ok) throw new StudioApiError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The Studio answered with status ${res.status}.`, { status: res.status });
  }
  async getBlob(hash: string): Promise<Uint8Array | null> {
    const res = await this.send('GET', `/v1/blobs/${hash}`, '', 'application/json');
    if (res.status === 404) return null;
    if (!res.ok) throw new StudioApiError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The Studio answered with status ${res.status}.`);
    return new Uint8Array(await res.arrayBuffer());
  }
  /** The names of the captures the Studio holds, a page at a time (`next` is null on the last). */
  captures(cursor?: string): Promise<{ files: { path: string; size: number }[]; next: string | null }> {
    return this.request('GET', `/v1/captures${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
  }
  async putCapture(rel: string, bytes: Uint8Array): Promise<void> {
    const res = await this.send('PUT', `/v1/captures/${rel}`, bytes, 'application/octet-stream');
    if (!res.ok) throw new StudioApiError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The Studio answered with status ${res.status}.`, { status: res.status });
  }
  async getCapture(rel: string): Promise<Uint8Array | null> {
    const res = await this.send('GET', `/v1/captures/${rel}`, '', 'application/json');
    if (res.status === 404) return null;
    if (!res.ok) throw new StudioApiError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `The Studio answered with status ${res.status}.`);
    return new Uint8Array(await res.arrayBuffer());
  }
  /** The project tree as this person may see it. */
  tree(): Promise<ProjectTree> {
    return this.wire<ProjectTree>('/v1/tree', undefined, 'GET');
  }
  /** The owner publishes the Studio's projects, which is what everyone else sees (each their own part). */
  async publishTree(tree: ProjectTree): Promise<void> {
    try {
      await this.wire<boolean>('/v1/tree', tree, 'PUT');
    } finally {
      this.forget();
    }
  }

  async info() {
    let res: Response;
    try {
      res = await this.o.fetchFn(`${this.o.url}/v1/info`);
    } catch (e) {
      throw new StudioOfflineError('Could not reach the Studio. Check your internet connection.', { cause: e });
    }
    return (await res.json()) as { studioId: string; ownerFingerprint: string; apiVersion: number; schemaVersion: number };
  }
  /** Who this device's key is: the person, the role and the Studio (the server decides). */
  me() {
    return this.request<{ kind: 'owner' | 'member'; role: string; name: string; studioId: string; personId: string }>('GET', '/v1/me');
  }
}

/**
 * Joins a Studio from an invitation link: checks the Studio at that address really belongs to the owner the link names, then registers a
 * new key made here. Nothing is sent to an address that did not first prove who owns it.
 */
export async function joinStudio(o: { link: string; yourName: string; fetchFn: typeof fetch }): Promise<{ url: string; fingerprint: string; role: string; studioId: string; studioName: string | null; key: KeyPair; device: boolean }> {
  const inv = parseInvitation(o.link);
  if (!inv) throw new StudioApiError('That is not a Cadrel invitation link. It starts with cadrel://join');
  let info: { studioId: string; ownerFingerprint: string; apiVersion: number };
  try {
    info = (await (await o.fetchFn(`${inv.url}/v1/info`)).json()) as typeof info;
  } catch {
    throw new StudioApiError('Could not reach that Studio. Check your internet connection and the link.');
  }
  if (info.ownerFingerprint !== inv.fingerprint) throw new StudioApiError('That address does not belong to the owner the invitation names, so nothing was sent. Ask for a new invitation.');
  const key = await generateKeyPair();
  const joined = await new StudioClient({ url: inv.url, key, fetchFn: o.fetchFn }).request<{ role: string; studioId: string }>('POST', '/v1/join', inv.device ? { code: inv.code } : { code: inv.code, name: o.yourName.trim() });
  return { url: inv.url, fingerprint: inv.fingerprint, role: joined.role, studioId: joined.studioId, studioName: inv.studioName ?? null, key, device: inv.device === true };
}

export { DoorClient, DOOR_VAULT_METHODS, RemoteVaultStore, SERVICE_METHODS, SERVICE_NAMESPACES, remoteService } from './remote';
