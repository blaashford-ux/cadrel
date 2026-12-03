/**
 * A small client for the Arctic Shift archive of Reddit (https://github.com/ArthurHeitmann/arctic_shift/tree/master/api):
 * a public, keyless service. Only the fields Cadrel Market keeps are requested, plus `author` for a transient bot filter
 * (it is never stored).
 */
export const ARCTIC_SHIFT_URL = 'https://arctic-shift.photon-reddit.com';

export interface ArcticPost {
  id: string;
  title: string;
  selftext: string;
  created_utc: number;
  score: number | null;
  link_flair_text: string | null;
  author?: string;
}

export interface ArcticComment {
  id: string;
  link_id: string;
  parent_id: string;
  body: string;
  created_utc: number;
  score: number | null;
  author?: string;
}

export interface ArcticOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Pause between requests, in ms; the service asks users to be considerate. */
  delayMs?: number;
  /** Replaceable so tests need not wait. */
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
  userAgent?: string;
  /** Called before a long wait (the service is busy or rate-limiting), so the screen can say why nothing is moving. */
  onWait?: (message: string) => void;
}

/** The service gave up on a query that was too heavy (it answers 422 "Timeout. Maybe slow down a bit", or 5xx). A smaller window usually works. */
export class ArcticTimeout extends Error {}

/** Waits (ms) between the tries at a query that keeps timing out. The first two are always used; a window that cannot be split any further goes on through the rest, since the service's timeouts are load and tend to clear within a minute or two. */
const QUICK_WAITS = [2000, 4000];
const PATIENT_WAITS = [10000, 30000, 60000, 120000, 180000, 300000, 300000, 300000, 300000];
/** While patient, each timeout past the quick retries also halves the page size (down to this), since a smaller page is a cheaper query for the service. */
const MIN_LIMIT = 10;
/** A stretch (an hour or less) the service would not answer for, left unread so the rest could go on. */
export interface ArcticGap { kind: 'posts' | 'comments'; from: number; to: number }
/** With `skipStuck`, how many such stretches one sync leaves before it concludes the service is simply down. */
const MAX_GAPS = 3;
/** With `skipStuck`, how many of the patient waits a stretch gets on the first pass (the rest are for the second look, once the rest has been read). */
const FIRST_PASS_PATIENT_WAITS = 4;
/** After a timeout, requests are spaced further apart (up to this), and ease back after a run of clean answers. */
const MAX_PACE_MS = 8000;

const POST_FIELDS = 'id,title,selftext,created_utc,score,link_flair_text,author';
const COMMENT_FIELDS = 'id,link_id,parent_id,body,created_utc,score,author';

export class ArcticShift {
  private readonly base: string;
  private readonly doFetch: typeof fetch;
  private readonly delayMs: number;
  /** The gap kept between requests now: the configured one, widened after timeouts. */
  private pace: number;
  private clean = 0;
  private readonly onWait?: (message: string) => void;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly signal?: AbortSignal;
  /** How much time one query asks for. A query the service times out on shrinks this for the rest of the sync, so later days start at a size that works instead of timing out again first. */
  private span = 86400;
  private cleanChunks = 0;
  /**
   * When set, a stretch of an hour or less that keeps timing out after a few minutes is skipped and noted in `gaps`, so the rest of the
   * period can be read; the caller looks at the gaps again afterwards. More than a few of them means the service is down, and the timeout is raised as usual.
   */
  skipStuck = false;
  gaps: ArcticGap[] = [];
  requests = 0;

  constructor(o: ArcticOptions = {}) {
    this.base = (o.baseUrl ?? ARCTIC_SHIFT_URL).replace(/\/$/, '');
    this.doFetch = o.fetch ?? fetch;
    this.delayMs = o.delayMs ?? 1200;
    this.pace = this.delayMs;
    this.onWait = o.onWait;
    this.signal = o.signal;
    // waits end early when the sync is stopped
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => {
      const t = setTimeout(r, ms);
      o.signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true });
    }));
  }

  private slowDown(): void {
    this.pace = Math.min(Math.max(this.pace * 2, 3000), MAX_PACE_MS);
    this.clean = 0;
  }

  private easeOff(): void {
    if (this.pace > this.delayMs && ++this.clean >= 5) {
      this.pace = Math.max(this.delayMs, Math.floor(this.pace / 2));
      this.clean = 0;
    }
  }

  private async wait(ms: number, why: string): Promise<void> {
    if (ms >= 5000) this.onWait?.(`${why}: waiting ${Math.round(ms / 1000)} s, then trying again`);
    await this.sleep(ms);
  }

  /**
   * GET with retries: 429 waits for the reset the service reports; timeouts and 5xx back off (the database may need to warm up).
   * `patient` is for a window that cannot be split any smaller: it keeps trying through longer waits before giving up.
   */
  private async get<T>(path: string, params: Record<string, string | number>, patient = false): Promise<T[]> {
    const what = `${path} ${Object.entries(params).filter(([k]) => k !== 'fields').map(([k, v]) => `${k}=${v}`).join(' ')}`;
    const urlFor = (p: Record<string, string | number>) => `${this.base}${path}?${new URLSearchParams(Object.entries(p).map(([k, v]) => [k, String(v)])).toString()}`;
    let query = { ...params };
    let url = urlFor(query);
    let lastErr = '';
    let timedOut = false;
    let timeouts = 0;
    const waits = patient ? [...QUICK_WAITS, ...(this.skipStuck ? PATIENT_WAITS.slice(0, FIRST_PASS_PATIENT_WAITS) : PATIENT_WAITS)] : QUICK_WAITS;
    for (let attempt = 0; attempt < (patient ? waits.length + 3 : 5); attempt++) {
      if (this.signal?.aborted) throw new Error('cancelled');
      if (attempt > 0 || this.requests > 0) await this.sleep(attempt === 0 ? this.pace : 0);
      this.requests++;
      let res: Response;
      try {
        res = await this.doFetch(url, { signal: this.signal, headers: { accept: 'application/json' } });
      } catch (e) {
        if (this.signal?.aborted) throw new Error('cancelled');
        lastErr = `could not reach Arctic Shift (${(e as Error).message})`;
        await this.wait(2000 * 2 ** Math.min(attempt, 4), 'Arctic Shift is not answering');
        continue;
      }
      if (res.status === 429) {
        const reset = Number(res.headers.get('x-ratelimit-reset'));
        lastErr = 'Arctic Shift is rate-limiting requests';
        this.slowDown();
        await this.wait(Math.min(Math.max(Number.isFinite(reset) && reset > 0 ? reset * 1000 : 5000, 1000), 60000), 'Arctic Shift is rate-limiting requests');
        continue;
      }
      // Slow down before the limit is hit, not after: the service reports what is left of its allowance on every answer.
      const left = res.headers.get('x-ratelimit-remaining');
      const resetIn = Number(res.headers.get('x-ratelimit-reset'));
      const text = await res.text();
      if (left !== null && Number(left) <= 1 && Number.isFinite(resetIn) && resetIn > 0) await this.wait(Math.min(resetIn * 1000, 60000), 'Arctic Shift allowance used up');
      let json: unknown;
      try { json = JSON.parse(text); } catch { /* not JSON: handled below */ }
      // Judge the service's own `error` field and the HTTP status, never the words inside the data: a comment can say "timed out".
      const apiError = json && typeof json === 'object' && typeof (json as { error?: unknown }).error === 'string' ? (json as { error: string }).error : null;
      const TIMEOUT = /time(?:d)?[ -]?out/i;
      if (res.status >= 500 || (!res.ok || apiError ? TIMEOUT.test(apiError ?? text) : false)) {
        lastErr = `Arctic Shift ${res.status >= 500 ? `error ${res.status}` : `rejected the query (${res.status}: ${(apiError ?? text).slice(0, 120)})`} for ${what}`;
        timedOut = true;
        // two quick retries (the database may need to warm up), then let the caller try a smaller window; a window that cannot be split goes on, slower
        this.slowDown();
        if (timeouts >= waits.length) break;
        if (patient && timeouts >= QUICK_WAITS.length && typeof query.limit === 'number' && query.limit > MIN_LIMIT) {
          query = { ...query, limit: Math.max(MIN_LIMIT, Math.floor(query.limit / 2)) };
          url = urlFor(query);
        }
        await this.wait(waits[timeouts++]!, 'Arctic Shift is busy');
        continue;
      }
      timedOut = false;
      this.easeOff();
      if (!res.ok || apiError) throw new Error(`Arctic Shift answered ${res.status} for ${what}: ${(apiError ?? text).slice(0, 200)}`);
      if (json === undefined) throw new Error('Arctic Shift sent something that is not JSON');
      const data = Array.isArray(json) ? json : (json as { data?: unknown }).data;
      if (!Array.isArray(data)) throw new Error('Arctic Shift sent an unexpected response');
      return data as T[];
    }
    const msg = `${lastErr || 'Arctic Shift did not answer'}; try again later`;
    throw timedOut ? new ArcticTimeout(msg) : new Error(msg);
  }

  /**
   * All items between two times (epoch seconds, oldest first), paging forward from the last timestamp received. The range is asked for
   * in chunks of the size that has been working: a chunk the service times out on is halved (down to an hour) and the halves are joined,
   * and the smaller size is kept for the chunks after it. After a run of clean chunks the size grows back.
   */
  private async chunked<T extends { id: string; created_utc: number }>(path: string, base: Record<string, string | number>, fromSec: number, toSec: number, max: number, onPage?: (n: number) => void, into: Map<string, T> = new Map()): Promise<{ items: T[]; truncated: boolean }> {
    for (let a = fromSec; a < toSec;) {
      // comments are asked for with a start only (see `window`), so the size of the window does not change what the service is asked: one pass over the whole range
      const b = path.includes('/comments/') ? toSec : Math.min(a + this.span, toSec);
      const before = this.span;
      const r = await this.windowSplit<T>(path, base, a, b, max, onPage, into);
      if (r.truncated) return r;
      if (this.span === before && this.span < 86400 && ++this.cleanChunks >= 6) { this.span = Math.min(86400, this.span * 2); this.cleanChunks = 0; }
      a = b;
    }
    return { items: [...into.values()], truncated: false };
  }

  private async windowSplit<T extends { id: string; created_utc: number }>(path: string, base: Record<string, string | number>, fromSec: number, toSec: number, max: number, onPage?: (n: number) => void, into: Map<string, T> = new Map()): Promise<{ items: T[]; truncated: boolean }> {
    const progress = { from: fromSec };
    const openEnded = path.includes('/comments/');
    try {
      // a window of an hour or less cannot be split further, so it is retried patiently instead (and so is any comments query, which cannot be made cheaper by a smaller window)
      return await this.window<T>(path, base, fromSec, toSec, max, onPage, into, openEnded || toSec - fromSec <= 3600, progress, openEnded);
    } catch (e) {
      if (!(e instanceof ArcticTimeout) || openEnded) throw e;
      // only what was not read yet is split: pages already received are not asked for again
      const from = progress.from;
      if (toSec - from <= 3600) {
        if (!this.skipStuck || this.gaps.length >= MAX_GAPS) throw e;
        this.gaps.push({ kind: path.includes('/posts/') ? 'posts' : 'comments', from, to: toSec });
        this.onWait?.('Arctic Shift will not answer for one short stretch: skipping it for now, and trying it again at the end');
        return { items: [...into.values()], truncated: false };
      }
      this.cleanChunks = 0;
      this.span = Math.max(3600, Math.min(this.span, Math.floor((toSec - from) / 2)));
      const mid = Math.floor((from + toSec) / 2);
      const a = await this.windowSplit<T>(path, base, from, mid, max, onPage, into);
      if (a.truncated) return a;
      return this.windowSplit<T>(path, base, mid, toSec, max, onPage, into);
    }
  }

  private async window<T extends { id: string; created_utc: number }>(path: string, base: Record<string, string | number>, fromSec: number, toSec: number, max: number, onPage?: (n: number) => void, seen: Map<string, T> = new Map(), patient = false, progress?: { from: number }, openEnded = false): Promise<{ items: T[]; truncated: boolean }> {
    // the service's bounds may or may not include the boundary second, so overlap by one second; ids de-duplicate
    let after = fromSec - 1;
    toSec += 1;
    for (;;) {
      // Arctic Shift times out on a comments query that has both a start and an end (even for a few minutes of a small subreddit), yet answers the
      // same query at once with only a start. So comments are asked for from `after` onward, oldest first, and reading stops at the first one past the end.
      let page: T[];
      try {
        page = await this.get<T>(path, openEnded ? { ...base, after, sort: 'asc', limit: 100 } : { ...base, after, before: toSec, sort: 'asc', limit: 100 }, patient);
      } catch (e) {
        // A position the service will not answer for: leave the next hour of it for the second look and carry on past it.
        if (!openEnded || !(e instanceof ArcticTimeout) || !this.skipStuck || this.gaps.length >= MAX_GAPS) throw e;
        const to = Math.min(after + 1 + 3600, toSec - 1);
        this.gaps.push({ kind: 'comments', from: after + 1, to });
        this.onWait?.('Arctic Shift will not answer for one short stretch: skipping it for now, and trying it again at the end');
        after = to;
        if (progress) progress.from = Math.max(progress.from, to);
        if (after >= toSec - 1) break;
        continue;
      }
      if (!page.length) break;
      let last = after;
      let fresh = 0;
      let crossed = false;
      for (const it of page) {
        if (typeof it.id !== 'string' || typeof it.created_utc !== 'number') continue;
        if (openEnded && it.created_utc >= toSec) { crossed = true; continue; } // past the end of the window
        if (!seen.has(it.id)) fresh++;
        seen.set(it.id, it);
        last = Math.max(last, it.created_utc);
      }
      onPage?.(seen.size);
      if (progress) progress.from = Math.max(progress.from, Math.min(last, toSec - 1)); // everything up to here is in `seen`; a retry resumes from it
      if (seen.size >= max) {
        for (const id of [...seen.keys()].slice(max)) seen.delete(id); // the shared map holds exactly the capped set
        return { items: [...seen.values()], truncated: true };
      }
      if (crossed) break;
      // Step back one second so items sharing the last second of a page are not skipped (ids de-duplicate); a page with nothing new must move on.
      const next = fresh > 0 ? Math.max(last - 1, after) : Math.max(last, after + 1);
      after = next;
      if (after >= toSec) break;
    }
    return { items: [...seen.values()], truncated: false };
  }

  /** `into` receives items as they are read, so a failure or a stop still leaves everything read so far with the caller. */
  posts(subreddit: string, fromSec: number, toSec: number, max = 5000, onPage?: (n: number) => void, into?: Map<string, ArcticPost>) {
    return this.chunked<ArcticPost>('/api/posts/search', { subreddit, fields: POST_FIELDS }, fromSec, toSec, max, onPage, into);
  }

  comments(subreddit: string, fromSec: number, toSec: number, max = 20000, onPage?: (n: number) => void, into?: Map<string, ArcticComment>) {
    return this.chunked<ArcticComment>('/api/comments/search', { subreddit, fields: COMMENT_FIELDS }, fromSec, toSec, max, onPage, into);
  }

  /**
   * Whether the archive holds any post from a subreddit, ever, and when the newest one is: one cheap request, made before a sync so a
   * misspelt name is caught at once. (The archive's own list of subreddits is updated only now and then, so it is not used.)
   */
  async subredditSeen(subreddit: string): Promise<{ exists: boolean; latest: number | null }> {
    const rows = await this.get<{ id?: string; created_utc?: number }>('/api/posts/search', { subreddit, sort: 'desc', limit: 1, fields: 'id,created_utc' });
    return { exists: rows.length > 0, latest: typeof rows[0]?.created_utc === 'number' ? rows[0].created_utc : null };
  }

  /** Posts by id (the service takes up to 500 at a time). */
  async postsByIds(ids: string[]): Promise<ArcticPost[]> {
    const out: ArcticPost[] = [];
    for (let i = 0; i < ids.length; i += 200) out.push(...(await this.get<ArcticPost>('/api/posts/ids', { ids: ids.slice(i, i + 200).join(','), fields: POST_FIELDS })));
    return out;
  }
}
