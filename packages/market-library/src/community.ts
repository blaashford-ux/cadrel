import fs from 'node:fs';
import path from 'node:path';
import type { Db } from './schema.js';
import { chunkText, estimateTokens, hashText } from './text.js';
import { stampOf } from './layout.js';
import { ArcticShift, type ArcticComment, type ArcticGap, type ArcticPost } from './arcticShift.js';
import { resolveCategory } from './category.js';
import { parseRedditPage } from '@cadrel/market-core';

/**
 * Community text: what people say in subreddits linked to a category. Only a thread's title and body, its comments' text,
 * scores, post flair and dates are kept; authors are never stored. The files under <library>/community are the source of
 * truth (so a rebuilt database loses nothing); community_item and the chunks are derived from them.
 */

export type CommunityKind = 'post' | 'comment';

export interface CommunityItem {
  kind: CommunityKind;
  /** Reddit's id without its "t3_" / "t1_" prefix. */
  id: string;
  subreddit: string;
  /** The thread (post id) this belongs to; a post's own id for posts. */
  linkId: string;
  /** For comments: the post or comment replied to, as an id with the same kind prefix removed. */
  parentId: string | null;
  title: string | null;
  body: string;
  score: number | null;
  flair: string | null;
  createdUtc: number;
  /** For posts read from a Reddit page: the comment count Reddit showed. */
  redditComments?: number | null;
}

/** One line of a sync file: an item, or a tombstone for one that was removed or deleted since it was stored. */
type FileLine = (CommunityItem & { x?: undefined }) | { x: 1; kind: CommunityKind; id: string };

export const COMMUNITY_KINDS = ['community_post', 'community_comment'] as const;
export const SYNC_DAYS = 7;
const MAX_POSTS = 5000;
export const DEFAULT_MAX_COMMENTS = 20000;

const SUB_RE = /^[A-Za-z0-9_]{2,21}$/;
export const cleanSubreddit = (s: string): string => {
  const t = s.trim().replace(/^\/?r\//i, '').replace(/\/+$/, '');
  if (!SUB_RE.test(t)) throw new Error(`"${s.trim()}" is not a subreddit name (letters, numbers and underscores, 2-21 characters)`);
  return t.toLowerCase();
};
/** The label chunks use in place of an ASIN. */
export const communityRef = (sub: string) => `r/${sub.toLowerCase()}`;

const dir = (root: string) => path.join(root, 'community');
const sourcesFile = (root: string) => path.join(dir(root), 'sources.json');

// ---------------------------------------------------------------- sources

export interface CommunitySource {
  categoryKey: string;
  subreddit: string;
  addedAt: string;
  lastSyncedAt: string | null;
  posts: number;
  comments: number;
  /** An earlier sync was stopped or failed; syncing carries on from here (ISO time). */
  resumeFrom: string | null;
  /** ISO times of the oldest and newest stored post. */
  from: string | null;
  to: string | null;
}

export function writeSources(db: Db, root: string): void {
  const rows = db.prepare('SELECT category_key AS categoryKey, subreddit, added_at AS addedAt, last_synced_at AS lastSyncedAt FROM community_source ORDER BY category_key, subreddit').all();
  fs.mkdirSync(dir(root), { recursive: true });
  const tmp = sourcesFile(root) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, sources: rows }, null, 2));
  fs.renameSync(tmp, sourcesFile(root));
}

export function listCommunitySources(db: Db, categoryKey: string): CommunitySource[] {
  const iso = (t: number | null) => (t == null ? null : new Date(t * 1000).toISOString());
  return (db.prepare('SELECT category_key AS categoryKey, subreddit, added_at AS addedAt, last_synced_at AS lastSyncedAt FROM community_source WHERE category_key = ? ORDER BY added_at, subreddit').all(categoryKey) as unknown as Omit<CommunitySource, 'posts' | 'comments' | 'from' | 'to' | 'resumeFrom'>[]).map((s) => {
    const c = db.prepare("SELECT sum(kind = 'post') AS posts, sum(kind = 'comment') AS comments, min(CASE WHEN kind = 'post' THEN created_utc END) AS lo, max(CASE WHEN kind = 'post' THEN created_utc END) AS hi FROM community_item WHERE subreddit = ?").get(s.subreddit) as { posts: number | null; comments: number | null; lo: number | null; hi: number | null };
    const rs = communityResume(db, s.subreddit);
    return { ...s, posts: c.posts ?? 0, comments: c.comments ?? 0, resumeFrom: rs != null && rs > Date.now() / 1000 - SYNC_DAYS * 86400 ? iso(rs) : null, from: iso(c.lo), to: iso(c.hi) };
  });
}

export function addCommunitySource(db: Db, root: string, categoryKey: string, subreddit: string, now = new Date().toISOString()): CommunitySource[] {
  const r = resolveCategory(db, categoryKey);
  if ('error' in r) throw new Error(r.error);
  db.prepare('INSERT OR IGNORE INTO community_source (category_key, subreddit, added_at) VALUES (?,?,?)').run(r.category.key, cleanSubreddit(subreddit), now);
  writeSources(db, root);
  return listCommunitySources(db, r.category.key);
}

/** Move a subreddit one place up or down the order a sync reads a category's subreddits in (the order is `added_at`, renumbered here so ties cannot hide a move). */
export function moveCommunitySource(db: Db, root: string, categoryKey: string, subreddit: string, direction: 'up' | 'down'): CommunitySource[] {
  const sub = cleanSubreddit(subreddit);
  const order = listCommunitySources(db, categoryKey).map((s) => s.subreddit);
  const i = order.indexOf(sub);
  const j = direction === 'up' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= order.length) return listCommunitySources(db, categoryKey);
  [order[i], order[j]] = [order[j]!, order[i]!];
  const base = Date.now() - order.length;
  db.transaction(() => {
    order.forEach((s, k) => db.prepare('UPDATE community_source SET added_at = ? WHERE category_key = ? AND subreddit = ?').run(new Date(base + k).toISOString(), categoryKey, s));
  })();
  writeSources(db, root);
  return listCommunitySources(db, categoryKey);
}

/** Unlink a subreddit from a category. Its stored text is deleted too unless another category still uses it. */
export function removeCommunitySource(db: Db, root: string, categoryKey: string, subreddit: string): CommunitySource[] {
  const sub = cleanSubreddit(subreddit);
  db.transaction(() => {
    db.prepare('DELETE FROM community_source WHERE category_key = ? AND subreddit = ?').run(categoryKey, sub);
    if (!db.scalar('SELECT 1 FROM community_source WHERE subreddit = ?', sub)) {
      db.prepare('DELETE FROM chunk WHERE asin = ? AND kind IN (?,?)').run(communityRef(sub), ...COMMUNITY_KINDS);
      db.prepare('DELETE FROM community_item WHERE subreddit = ?').run(sub);
      fs.rmSync(path.join(dir(root), sub), { recursive: true, force: true });
    }
  })();
  writeSources(db, root);
  return listCommunitySources(db, categoryKey);
}

// ---------------------------------------------------------------- storing and indexing

const permalink = (it: Pick<CommunityItem, 'kind' | 'id' | 'linkId' | 'subreddit'>) =>
  it.kind === 'post' ? `https://www.reddit.com/r/${it.subreddit}/comments/${it.id}/` : `https://www.reddit.com/r/${it.subreddit}/comments/${it.linkId}/_/${it.id}/`;

function chunkRows(db: Db, it: CommunityItem): { text: string; meta: string }[] {
  const postTitle = it.kind === 'post' ? it.title : (db.scalar<string>("SELECT title FROM community_item WHERE kind = 'post' AND id = ?", it.linkId) ?? null);
  const text = it.kind === 'post' ? [it.title, it.body].filter(Boolean).join('\n\n') : `${postTitle ? `Re: ${postTitle}\n\n` : ''}${it.body}`;
  const meta = JSON.stringify({ id: it.id, kind: it.kind, subreddit: it.subreddit, url: permalink(it), score: it.score, flair: it.flair, created: new Date(it.createdUtc * 1000).toISOString(), postId: it.linkId, postTitle, parentId: it.parentId });
  return chunkText(text).map((t) => ({ text: t, meta }));
}

const refOf = (kind: CommunityKind, id: string) => `community:${kind}:${id}`;

function dropItem(db: Db, kind: CommunityKind, id: string): void {
  const del = db.prepare('DELETE FROM chunk WHERE id = ?');
  for (const c of db.prepare('SELECT id FROM chunk WHERE ref = ?').all(refOf(kind, id)) as unknown as { id: number }[]) {
    del.run(c.id);
    try {
      if (db.vecEnabled) db.prepare('DELETE FROM chunk_vec WHERE rowid = ?').run(BigInt(c.id));
    } catch { /* vectors not created yet */ }
  }
  db.prepare('DELETE FROM community_item WHERE kind = ? AND id = ?').run(kind, id);
}

export interface ApplyResult { addedPosts: number; addedComments: number; updated: number; removed: number }

/** Apply items and tombstones to the database. Unchanged text keeps its chunks (and their vectors); only scores/metadata are refreshed. */
export function applyCommunity(db: Db, lines: FileLine[]): ApplyResult {
  const r: ApplyResult = { addedPosts: 0, addedComments: 0, updated: 0, removed: 0 };
  const getItem = db.prepare('SELECT title, body FROM community_item WHERE kind = ? AND id = ?');
  const put = db.prepare(
    `INSERT INTO community_item (kind, id, subreddit, link_id, parent_id, title, body, score, flair, created_utc, reddit_comments) VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(kind, id) DO UPDATE SET title = excluded.title, body = excluded.body, score = coalesce(excluded.score, score), flair = coalesce(excluded.flair, flair),
       reddit_comments = coalesce(excluded.reddit_comments, reddit_comments)`,
  );
  const insChunk = db.prepare('INSERT INTO chunk (asin, snapshot_id, kind, ordinal, text, text_hash, token_count, meta, ref) VALUES (?,?,?,?,?,?,?,?,?)');
  db.transaction(() => {
    for (const l of lines) {
      if (l.x) {
        if (getItem.get(l.kind, l.id)) (dropItem(db, l.kind, l.id), r.removed++);
        continue;
      }
      const before = getItem.get(l.kind, l.id) as { title: string | null; body: string } | undefined;
      put.run(l.kind, l.id, l.subreddit, l.linkId, l.parentId, l.title, l.body, l.score, l.flair, l.createdUtc, l.redditComments ?? null);
      const ref = refOf(l.kind, l.id);
      const rows = chunkRows(db, l);
      if (before && before.body === l.body && (before.title ?? null) === (l.title ?? null)) {
        db.prepare('UPDATE chunk SET meta = ? WHERE ref = ?').run(rows[0]?.meta ?? null, ref);
        continue;
      }
      if (before) r.updated++;
      else if (l.kind === 'post') r.addedPosts++;
      else r.addedComments++;
      for (const c of db.prepare('SELECT id FROM chunk WHERE ref = ?').all(ref) as unknown as { id: number }[]) {
        db.prepare('DELETE FROM chunk WHERE id = ?').run(c.id);
        try { if (db.vecEnabled) db.prepare('DELETE FROM chunk_vec WHERE rowid = ?').run(BigInt(c.id)); } catch { /* none yet */ }
      }
      rows.forEach((c, i) => insChunk.run(communityRef(l.subreddit), 0, l.kind === 'post' ? 'community_post' : 'community_comment', i, c.text, hashText(c.text), estimateTokens(c.text), c.meta, ref));
    }
  })();
  return r;
}

/** Rebuild community_source / community_item / chunks from the files; used after the database is rebuilt or lost. */
export function reindexCommunity(db: Db, root: string): number {
  db.exec("DELETE FROM chunk WHERE kind IN ('community_post','community_comment')");
  db.exec('DELETE FROM community_item; DELETE FROM community_source');
  let n = 0;
  try {
    const f = JSON.parse(fs.readFileSync(sourcesFile(root), 'utf8')) as { sources?: { categoryKey: string; subreddit: string; addedAt: string; lastSyncedAt: string | null }[] };
    const ins = db.prepare('INSERT OR IGNORE INTO community_source (category_key, subreddit, added_at, last_synced_at) VALUES (?,?,?,?)');
    for (const s of f.sources ?? []) ins.run(s.categoryKey, s.subreddit, s.addedAt, s.lastSyncedAt);
  } catch { /* no sources file */ }
  if (!fs.existsSync(dir(root))) return 0;
  for (const sub of fs.readdirSync(dir(root), { withFileTypes: true })) {
    if (!sub.isDirectory()) continue;
    // posts before comments (so comment chunks can carry the thread title), files in time order
    const lines: FileLine[] = [];
    for (const file of fs.readdirSync(path.join(dir(root), sub.name)).filter((x) => x.endsWith('.jsonl')).sort()) {
      for (const raw of fs.readFileSync(path.join(dir(root), sub.name, file), 'utf8').split('\n')) {
        if (!raw.trim()) continue;
        try { lines.push(JSON.parse(raw) as FileLine); } catch { /* skip a damaged line */ }
      }
    }
    lines.sort((a, b) => Number(b.kind === 'post') - Number(a.kind === 'post'));
    const r = applyCommunity(db, lines);
    n += r.addedPosts + r.addedComments;
  }
  return n;
}

// ---------------------------------------------------------------- syncing

export interface SyncProgress {
  subreddit: string;
  step: string;
  /** The day being read (1-based) out of `days`. */
  day: number;
  days: number;
  /** Threads and comments kept so far in this run. */
  threads: number;
  comments: number;
  requests: number;
  startedAt: number;
}

export interface SyncOptions {
  client?: ArcticShift;
  now?: Date;
  days?: number;
  maxComments?: number;
  onProgress?: (p: SyncProgress) => void;
  /** Aborting stops after saving the days already read; syncing again carries on from there. */
  signal?: AbortSignal;
}

export interface SyncResult {
  subreddit: string;
  from: string;
  to: string;
  posts: number;
  comments: number;
  newPosts: number;
  newComments: number;
  /** Items skipped because they were removed or deleted, or written by a bot. */
  skipped: { removed: number; bots: number };
  /** Items stored earlier and dropped now because they have since been removed. */
  dropped: number;
  truncated: boolean;
  requests: number;
  /** Stopped before the whole period was read. */
  cancelled: boolean;
  /** The whole period was read and Arctic Shift returned nothing, with nothing stored for the subreddit: almost always a misspelt name. */
  notFound: boolean;
  /** The sync failed part-way (what was read is saved; syncing again resumes). */
  error: string | null;
  /** Days read and saved in this run, of the days in the period. */
  daysDone: number;
  days: number;
  /** Short stretches (an hour or less each) Arctic Shift would not answer for, left unread; syncing again tries them again. */
  gaps: number;
}

const GONE = /^\s*\[(?:removed|deleted)\]\s*$/i;
const BOT = /^(?:automoderator|.*bot)$/i;
/** What Reddit's own pages show in place of a comment that is gone. */
const GONE_ON_PAGE = /^\s*(?:\[(?:removed|deleted)\]|(?:comment|post) (?:removed|deleted) by [^\n]{0,40})\s*$/i;

const fromPost = (p: ArcticPost, sub: string): CommunityItem => ({ kind: 'post', id: p.id, subreddit: sub, linkId: p.id, parentId: null, title: (p.title ?? '').trim(), body: (p.selftext ?? '').trim(), score: p.score ?? null, flair: p.link_flair_text?.trim() || null, createdUtc: p.created_utc });
const fromComment = (c: ArcticComment, sub: string): CommunityItem => ({ kind: 'comment', id: c.id, subreddit: sub, linkId: c.link_id.replace(/^t3_/, ''), parentId: c.parent_id.replace(/^t[13]_/, ''), title: null, body: c.body.trim(), score: c.score ?? null, flair: null, createdUtc: c.created_utc });

const resumeKey = (sub: string) => `community_resume:${sub}`;
/** Where an unfinished sync of this subreddit stopped (epoch seconds), if it did. */
export const communityResume = (db: Db, sub: string): number | null => {
  const v = db.scalar<string>('SELECT value FROM kv WHERE key = ?', resumeKey(sub));
  const n = v ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

const gapsKey = (sub: string) => `community_gaps:${sub}`;
const readGaps = (db: Db, sub: string): ArcticGap[] => {
  try {
    const g = JSON.parse(db.scalar<string>('SELECT value FROM kv WHERE key = ?', gapsKey(sub)) ?? '[]') as ArcticGap[];
    return Array.isArray(g) ? g.filter((x) => (x.kind === 'posts' || x.kind === 'comments') && Number.isFinite(x.from) && Number.isFinite(x.to)) : [];
  } catch { return []; }
};
const writeGaps = (db: Db, sub: string, gaps: ArcticGap[]) => {
  if (gaps.length) db.prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)').run(gapsKey(sub), JSON.stringify(gaps));
  else db.prepare('DELETE FROM kv WHERE key = ?').run(gapsKey(sub));
};

const cursorKey = (sub: string) => `community_cursor:${sub}`;
/** Where, inside the unfinished day, a stopped or failed sync got to: threads and comments are read separately, each oldest first. */
interface DayCursor { day: number; posts: number | null; comments: number }
const readCursor = (db: Db, sub: string): DayCursor | null => {
  try {
    const c = JSON.parse(db.scalar<string>('SELECT value FROM kv WHERE key = ?', cursorKey(sub)) ?? 'null') as Partial<DayCursor> | null;
    return c && Number.isFinite(c.day) && Number.isFinite(c.comments) && (c.posts === null || Number.isFinite(c.posts)) ? (c as DayCursor) : null;
  } catch { return null; }
};

/**
 * Fetch the last `days` of threads and comments from one subreddit and add them to the library, one day at a time. Each day
 * is saved as soon as it is read, so stopping (or a failure) loses at most the day in progress, and syncing again resumes
 * after the last day saved. Matching items are refreshed and new ones added; nothing stored is replaced wholesale.
 */
export async function syncSubreddit(db: Db, root: string, subreddit: string, o: SyncOptions = {}): Promise<SyncResult> {
  const sub = cleanSubreddit(subreddit);
  const client = o.client ?? new ArcticShift({ signal: o.signal });
  const now = o.now ?? new Date();
  const toSec = Math.floor(now.getTime() / 1000);
  const days = o.days ?? SYNC_DAYS;
  const weekStart = toSec - days * 86400;
  const resumeAt = communityResume(db, sub);
  const cursor = resumeAt != null ? readCursor(db, sub) : null;
  const fromSec = resumeAt != null ? Math.min(Math.max(weekStart, resumeAt), toSec) : weekStart;
  const maxComments = o.maxComments ?? DEFAULT_MAX_COMMENTS;
  const startedAt = Date.now();
  const total = { posts: 0, comments: 0, newPosts: 0, newComments: 0, dropped: 0 };
  const skipped = { removed: 0, bots: 0 };
  const offsetDays = Math.max(Math.round((fromSec - weekStart) / 86400), 0); // days already saved by an earlier, stopped run
  const seen = new Set<string>();
  const skippedSeen = new Set<string>();
  const skip = (kind: CommunityKind, id: string, why: 'removed' | 'bots') => {
    if (!skippedSeen.has(`${kind}:${id}`)) (skippedSeen.add(`${kind}:${id}`), skipped[why]++);
  };
  let truncated = false;
  let cancelled = false;
  let error: string | null = null;
  let done = 0;
  let current = 1;
  const say = (step: string) => o.onProgress?.({ subreddit: sub, step, day: Math.min(offsetDays + current, days), days, threads: total.posts, comments: total.comments, requests: client.requests, startedAt });
  const stamp = stampOf(now);
  const exists = (kind: CommunityKind, id: string) => !!db.scalar('SELECT 1 FROM community_item WHERE kind = ? AND id = ?', kind, id);

  // A stretch the service will not answer for is skipped (and tried again at the end) rather than ending the sync.
  client.skipStuck = true;
  client.gaps = [];

  /** Older threads that were commented on: a comment needs its thread's title to make sense. */
  const readOlder = async (postMap: Map<string, ArcticPost>, commentMap: Map<string, ArcticComment>, extra: string[] = []): Promise<ArcticPost[]> => {
    const missing = [...new Set([...commentMap.values()].map((c) => c.link_id.replace(/^t3_/, '')).concat(extra))].filter((id) => !postMap.has(id) && !exists('post', id));
    if (!missing.length) return [];
    say('Reading older threads that were commented on');
    return client.postsByIds(missing);
  };

  /** Turn what was read into stored text: skip removed and bot items, write the file, add to the library. */
  const absorb = (postMap: Map<string, ArcticPost>, commentMap: Map<string, ArcticComment>, older: ArcticPost[], name: string, completed: boolean) => {
    const items: FileLine[] = [];
    const tombstones: FileLine[] = [];
    for (const p of [...postMap.values(), ...older]) {
      const it = fromPost(p, sub);
      const bodyGone = GONE.test(it.body);
      if (GONE.test(it.title ?? '') || (!it.title && (!it.body || bodyGone))) {
        skip('post', it.id, 'removed');
        if (exists('post', it.id)) tombstones.push({ x: 1, kind: 'post', id: it.id });
      } else if (p.author && BOT.test(p.author)) skip('post', it.id, 'bots');
      // a post whose text was removed keeps its title, which still says what the thread was about
      else items.push({ ...it, body: bodyGone ? '' : it.body });
    }
    for (const c of commentMap.values()) {
      const it = fromComment(c, sub);
      if (!it.body || GONE.test(it.body)) {
        skip('comment', it.id, 'removed');
        if (exists('comment', it.id)) tombstones.push({ x: 1, kind: 'comment', id: it.id });
      } else if (c.author && BOT.test(c.author)) skip('comment', it.id, 'bots');
      else items.push(it);
    }

    // Save what was read even if it did not finish: the next run reads it again and de-duplicates.
    const lines = [...items, ...tombstones];
    say('Saving');
    if (lines.length) {
      const d = path.join(dir(root), sub);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, `${stamp}-${name}${completed ? '' : '-partial'}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    }
    lines.sort((a, b) => Number(b.kind === 'post') - Number(a.kind === 'post')); // posts first so comment chunks can carry the title
    const r = applyCommunity(db, lines);
    // windows overlap by a second, so an item can come back in the next day's batch: count each once
    for (const i of items) {
      const k = `${i.kind}:${i.id}`;
      if (i.x || seen.has(k)) continue;
      seen.add(k);
      if (i.kind === 'post') total.posts++;
      else total.comments++;
    }
    total.newPosts += r.addedPosts;
    total.newComments += r.addedComments;
    total.dropped += r.removed;
  };

  say('Starting');
  // A name the archive has never heard of reads as an empty week, seven days of requests later: ask first. A failed or timed-out
  // check proves nothing, so the sync goes ahead; so does one for a subreddit that already has text stored.
  let missing = false;
  if (resumeAt == null && !db.scalar('SELECT 1 FROM community_item WHERE subreddit = ? LIMIT 1', sub)) {
    say('Checking the subreddit exists');
    try { missing = !(await client.subredditSeen(sub)).exists; } catch { /* could not tell */ }
  }
  try {
    for (let t = fromSec; t < toSec && !truncated && !missing; t += 86400, done++) {
      if (o.signal?.aborted) throw new Error('cancelled');
      current = done + 1;
      const end = Math.min(t + 86400, toSec);

      // Items go into these maps as they are read, so a failure or a stop still leaves everything read so far to be saved.
      const postMap = new Map<string, ArcticPost>();
      const commentMap = new Map<string, ArcticComment>();
      let older: ArcticPost[] = [];
      let completed = false;
      let failure: unknown = null;
      // A day that stopped part-way carries on from where it got to: what was read is already saved, so it is not asked for again.
      const saved = cursor && cursor.day === t ? cursor : null;
      let postsFrom: number | null = saved ? saved.posts : t;
      let commentsFrom = saved ? saved.comments : t;
      let commentsDone = false;
      try {
        if (postsFrom !== null) {
          say('Reading threads');
          await client.posts(sub, postsFrom, end, MAX_POSTS, () => say('Reading threads'), postMap);
          postsFrom = null;
        }
        say('Reading comments');
        const dayCap = Math.max(maxComments - total.comments, 1);
        const comments = await client.comments(sub, commentsFrom, end, dayCap, () => say('Reading comments'), commentMap);
        commentsDone = true;
        if (comments.truncated) truncated = true;
        // (On a carried-on day, the older threads of comments read before the stop are looked for too.)
        const earlier = saved ? db.prepare(`SELECT DISTINCT link_id FROM community_item WHERE kind = 'comment' AND subreddit = ? AND created_utc >= ? AND created_utc < ?`).all(sub, t, end).map((r) => String((r as { link_id: string }).link_id)) : [];
        older = await readOlder(postMap, commentMap, earlier);
        completed = true;
      } catch (e) {
        failure = e;
      }

      absorb(postMap, commentMap, older, `d${String(offsetDays + current).padStart(2, '0')}`, completed);
      if (failure) {
        // Remember how far the day got (everything below the newest item read is in hand), so the next run starts there.
        const newest = (m: Map<string, { created_utc: number }>, from: number) => [...m.values()].reduce((a, c) => Math.max(a, c.created_utc), from);
        const c: DayCursor = postsFrom !== null
          ? { day: t, posts: Math.min(newest(postMap, postsFrom), end), comments: commentsFrom }
          : { day: t, posts: null, comments: commentsDone ? end : Math.min(newest(commentMap, commentsFrom), end) };
        db.prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)').run(cursorKey(sub), JSON.stringify(c));
        throw failure;
      }
      db.prepare('DELETE FROM kv WHERE key = ?').run(cursorKey(sub));
      if (total.comments >= maxComments) truncated = true;
      db.prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)').run(resumeKey(sub), String(end));
      say('Saved');
    }
  } catch (e) {
    if (o.signal?.aborted || (e as Error).message === 'cancelled') cancelled = true;
    else error = (e as Error).message;
  }

  // Stretches the service would not answer for (earlier runs' and this one's): look at them again now that the rest has been read, with full patience.
  let gaps = [...readGaps(db, sub), ...client.gaps].filter((g, i, all) => g.to > weekStart && all.findIndex((x) => x.kind === g.kind && x.from === g.from && x.to === g.to) === i);
  client.gaps = [];
  if (gaps.length && !cancelled && !error) {
    client.skipStuck = false;
    const left: ArcticGap[] = [];
    for (const [i, g] of gaps.entries()) {
      if (o.signal?.aborted) { left.push(...gaps.slice(i)); cancelled = true; break; }
      say(`Trying a skipped stretch again (${i + 1} of ${gaps.length})`);
      const postMap = new Map<string, ArcticPost>();
      const commentMap = new Map<string, ArcticComment>();
      let older: ArcticPost[] = [];
      let ok = false;
      try {
        if (g.kind === 'posts') await client.posts(sub, g.from, g.to, MAX_POSTS, undefined, postMap);
        else await client.comments(sub, g.from, g.to, Math.max(maxComments - total.comments, 1), undefined, commentMap);
        older = await readOlder(postMap, commentMap);
        ok = true;
      } catch (e) {
        if (o.signal?.aborted || (e as Error).message === 'cancelled') { cancelled = true; }
      }
      absorb(postMap, commentMap, older, `gap${String(i + 1).padStart(2, '0')}`, ok);
      if (!ok) left.push(g);
      if (cancelled) { left.push(...gaps.slice(i + 1)); break; }
    }
    gaps = left;
  }
  writeGaps(db, sub, gaps);

  if (!cancelled && !error) (db.prepare('DELETE FROM kv WHERE key = ?').run(resumeKey(sub)), db.prepare('DELETE FROM kv WHERE key = ?').run(cursorKey(sub)));
  const iso = now.toISOString();
  // a sync that read nothing, of a subreddit with nothing stored, did not sync anything (a misspelt name looks exactly like this)
  const hasText = total.posts + total.comments > 0 || !!db.scalar('SELECT 1 FROM community_item WHERE subreddit = ? LIMIT 1', sub);
  const notFound = !hasText && !cancelled && !error;
  if (hasText && (done > 0 || (!cancelled && !error))) db.prepare('UPDATE community_source SET last_synced_at = ? WHERE subreddit = ?').run(iso, sub);
  writeSources(db, root);
  return {
    subreddit: sub, from: new Date(fromSec * 1000).toISOString(), to: iso,
    posts: total.posts, comments: total.comments, newPosts: total.newPosts, newComments: total.newComments,
    skipped, dropped: total.dropped, truncated, requests: client.requests, cancelled, notFound, error, daysDone: Math.min(offsetDays + done, days), days, gaps: gaps.length,
  };
}

// ---------------------------------------------------------------- capturing from an open Reddit page

export interface RedditCaptureResult {
  type: 'subreddit' | 'thread';
  subreddit: string;
  posts: number;
  comments: number;
  newPosts: number;
  newComments: number;
  /** Items the page did not give enough about to keep. */
  skipped: number;
}

/**
 * Add what a saved Reddit page shows to the library: the backup for when Arctic Shift is unavailable. It is stored like a
 * sync (same files, same fields, no authors). The page itself is not kept, because it names the people posting.
 */
export function saveRedditPage(db: Db, root: string, url: string, html: string, capturedAt = new Date().toISOString()): RedditCaptureResult {
  const page = parseRedditPage(url, html);
  const sub = cleanSubreddit(page.subreddit);
  if (!db.scalar('SELECT 1 FROM community_source WHERE subreddit = ?', sub)) throw new Error(`r/${sub} is not linked to a category: add it under Community sources in Cadrel Market, then capture again`);
  if (!page.posts.length && !page.comments.length) throw new Error('no threads or comments found on this page (is it fully loaded, and not a sign-in or age check?)');

  const stored = db.prepare('SELECT title, body FROM community_item WHERE kind = ? AND id = ?');
  const lines: FileLine[] = [];
  const items = { post: 0, comment: 0 };
  const keep = (it: CommunityItem) => { lines.push(it); items[it.kind]++; };
  const drop = (kind: CommunityKind, id: string) => { if (stored.get(kind, id)) lines.push({ x: 1, kind, id }); };

  for (const p of page.posts) {
    if (GONE.test(p.title)) { drop('post', p.id); continue; }
    if (p.author && BOT.test(p.author)) continue;
    let title = p.title;
    let body = GONE_ON_PAGE.test(p.body) ? '' : p.body;
    // a subreddit page shows only the start of a long post (or none of it): never replace fuller text with that
    const before = stored.get('post', p.id) as { title: string | null; body: string } | undefined;
    if (before && page.type === 'subreddit' && before.body.length >= body.length) (body = before.body, (title = before.title ?? title));
    keep({ kind: 'post', id: p.id, subreddit: sub, linkId: p.id, parentId: null, title, body, score: p.score, flair: p.flair, createdUtc: p.createdUtc, redditComments: p.commentCount });
  }
  for (const c of page.comments) {
    if (!c.body || GONE_ON_PAGE.test(c.body)) { drop('comment', c.id); continue; }
    if (c.author && BOT.test(c.author)) continue;
    keep({ kind: 'comment', id: c.id, subreddit: sub, linkId: c.postId, parentId: c.parentId, title: null, body: c.body, score: c.score, flair: null, createdUtc: c.createdUtc });
  }

  if (lines.length) {
    const d = path.join(dir(root), sub);
    fs.mkdirSync(d, { recursive: true });
    const base = `${stampOf(new Date(capturedAt))}-page`;
    // numbered from the first, so that two pages sent in the same second still sort in the order they came (a rebuild reads by name)
    let file = '';
    for (let n = 1; !file || fs.existsSync(file); n++) file = path.join(d, `${base}${String(n).padStart(3, '0')}.jsonl`);
    fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  }
  lines.sort((a, b) => Number(b.kind === 'post') - Number(a.kind === 'post'));
  const r = applyCommunity(db, lines);
  // one thread says nothing about how fresh the rest of the subreddit is
  if (page.type === 'subreddit') db.prepare('UPDATE community_source SET last_synced_at = ? WHERE subreddit = ?').run(capturedAt, sub);
  writeSources(db, root);
  return { type: page.type, subreddit: sub, posts: items.post, comments: items.comment, newPosts: r.addedPosts, newComments: r.addedComments, skipped: page.skipped };
}

// ---------------------------------------------------------------- reading

export interface CommunityThread {
  id: string;
  subreddit: string;
  url: string;
  title: string;
  body: string;
  score: number | null;
  flair: string | null;
  created: string;
  /** Comments stored for this thread (it may have more on Reddit; a sync keeps only the last week's). */
  comments: number;
  /** The comment count Reddit showed when the thread was captured from a page; null if it never was. */
  redditComments: number | null;
}

const threadOf = (r: Record<string, any>): CommunityThread => ({
  id: r.id, subreddit: r.subreddit, url: permalink({ kind: 'post', id: r.id, linkId: r.id, subreddit: r.subreddit }), title: r.title ?? '', body: r.body, score: r.score, flair: r.flair,
  created: new Date(r.created_utc * 1000).toISOString(), comments: r.comments, redditComments: r.reddit_comments ?? null,
});

/** Threads of a category's linked subreddits, newest or best-scored or most-discussed first. */
export function communityThreads(db: Db, categoryKey: string, o: { subreddit?: string; sort?: 'new' | 'score' | 'comments'; limit?: number; offset?: number } = {}): CommunityThread[] {
  const order = o.sort === 'score' ? 'p.score DESC' : o.sort === 'comments' ? "max((SELECT count(*) FROM community_item c WHERE c.kind = 'comment' AND c.link_id = p.id), coalesce(p.reddit_comments, 0)) DESC" : 'p.created_utc DESC';
  const rows = db.prepare(
    `SELECT p.*, (SELECT count(*) FROM community_item c WHERE c.kind = 'comment' AND c.link_id = p.id) AS comments
       FROM community_item p JOIN community_source s ON s.subreddit = p.subreddit AND s.category_key = ?1
      WHERE p.kind = 'post' AND (?2 IS NULL OR p.subreddit = ?2)
      ORDER BY ${order}, p.id LIMIT ?3 OFFSET ?4`,
  ).all(categoryKey, o.subreddit ? cleanSubreddit(o.subreddit) : null, Math.min(Math.max(o.limit ?? 20, 1), 100), Math.max(o.offset ?? 0, 0)) as unknown as Record<string, any>[];
  return rows.map(threadOf);
}

export interface CommunityComment { id: string; parentId: string | null; depth: number; body: string; score: number | null; created: string; url: string }

/** One stored thread with its comments in reading order (replies under their parent, best-scored first). */
export function communityThread(db: Db, postId: string, maxComments = 300): { thread: CommunityThread; comments: CommunityComment[]; omitted: number } | null {
  const p = db.prepare("SELECT p.*, (SELECT count(*) FROM community_item c WHERE c.kind = 'comment' AND c.link_id = p.id) AS comments FROM community_item p WHERE p.kind = 'post' AND p.id = ?").get(postId.replace(/^t3_/, '')) as Record<string, any> | undefined;
  if (!p) return null;
  const rows = db.prepare("SELECT * FROM community_item WHERE kind = 'comment' AND link_id = ? ORDER BY score DESC, created_utc").all(p.id) as unknown as Record<string, any>[];
  const kids = new Map<string, Record<string, any>[]>();
  for (const c of rows) kids.set(c.parent_id, [...(kids.get(c.parent_id) ?? []), c]);
  const out: CommunityComment[] = [];
  const walk = (parent: string, depth: number) => {
    for (const c of kids.get(parent) ?? []) {
      out.push({ id: c.id, parentId: c.parent_id, depth, body: c.body, score: c.score, created: new Date(c.created_utc * 1000).toISOString(), url: permalink({ kind: 'comment', id: c.id, linkId: c.link_id, subreddit: c.subreddit }) });
      walk(c.id, depth + 1);
    }
  };
  walk(p.id, 0);
  // comments whose parent is not stored (an older comment outside the synced weeks) are listed after, at depth 0
  const seen = new Set(out.map((c) => c.id));
  for (const c of rows) if (!seen.has(c.id)) { out.push({ id: c.id, parentId: c.parent_id, depth: 0, body: c.body, score: c.score, created: new Date(c.created_utc * 1000).toISOString(), url: permalink({ kind: 'comment', id: c.id, linkId: c.link_id, subreddit: c.subreddit }) }); walk(c.id, 1); }
  return { thread: threadOf(p), comments: out.slice(0, maxComments), omitted: Math.max(out.length - maxComments, 0) };
}
