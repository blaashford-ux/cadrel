import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseRedditPage, redditUrlOf } from '@cadrel/market-core';
import { Library, addCommunitySource, communityThread, communityThreads, listCommunitySources, saveRedditPage } from '../src/index.js';

const FIX = path.resolve(__dirname, '../../../fixtures/amazon-com');
const KEY = 'amazon.com:kindle:11650864011';
const SUB_URL = 'https://www.reddit.com/r/CozyFantasy/new/';
const THREAD_URL = 'https://www.reddit.com/r/CozyFantasy/comments/p1/a_title/';

const shPost = (id: string, o: { title?: string; body?: string; score?: number; comments?: number; author?: string; sub?: string } = {}) =>
  `<shreddit-post id="t3_${id}" subreddit-prefixed-name="r/${o.sub ?? 'CozyFantasy'}" post-title="${o.title ?? `Thread ${id}`}" score="${o.score ?? 12}" comment-count="${o.comments ?? 4}" created-timestamp="2026-10-18T10:00:00.000000+0000" author="${o.author ?? 'someone'}">
     <shreddit-post-flair slot="post-flair"><span> Recommendation </span></shreddit-post-flair>
     ${o.body === undefined ? '' : `<div slot="text-body"><p>${o.body}</p></div>`}
   </shreddit-post>`;
const shComment = (id: string, parent: string, body: string, replies = '', author = 'another') =>
  `<shreddit-comment thingid="t1_${id}" postid="t3_p1" ${parent === 'p1' ? '' : `parentid="t1_${parent}"`} score="3" author="${author}">
     <div slot="commentMeta"><time datetime="2026-10-18T11:00:00Z">1d</time></div>
     <div slot="comment"><p>${body}</p><p>Second paragraph.</p></div>${replies}
   </shreddit-comment>`;
const page = (body: string) => `<!DOCTYPE html><html><body>${body}</body></html>`;

let root: string;
let lib: Library;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cadrel-market-r-'));
  lib = Library.open(root);
  lib.ingest({ kind: 'list', url: 'https://www.amazon.com/zgbs/digital-text/11650864011', html: zlib.gunzipSync(fs.readFileSync(path.join(FIX, 'bestsellers-kindle-humorous-fantasy.html.gz'))).toString('utf8'), capturedAt: '2026-10-18T12:00:00Z' });
  addCommunitySource(lib.db, root, KEY, 'cozyfantasy');
});
afterEach(() => {
  lib.close();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('redditUrlOf', () => {
  it('tells subreddit and thread pages apart', () => {
    expect(redditUrlOf(SUB_URL)).toEqual({ type: 'subreddit', subreddit: 'cozyfantasy', postId: null });
    expect(redditUrlOf('https://old.reddit.com/r/CozyFantasy')).toMatchObject({ type: 'subreddit' });
    expect(redditUrlOf(THREAD_URL)).toMatchObject({ type: 'thread', postId: 'p1' });
    for (const u of ['https://www.reddit.com/', 'https://www.reddit.com/r/a_b/wiki/x', 'https://reddit.com.evil.example/r/ab/']) expect(redditUrlOf(u)).toBeNull();
  });
});

describe('saveRedditPage', () => {
  it('stores a subreddit page as threads with upvotes, flair and Reddit comment counts, and no authors', () => {
    const r = saveRedditPage(lib.db, root, SUB_URL, page(shPost('p1', { comments: 40, body: 'Preview' }) + shPost('p2', { score: 90, comments: 2 }) + shPost('bot', { author: 'AutoModerator' }) + shPost('x', { sub: 'other' })), '2026-10-19T00:00:00.000Z');
    expect(r).toMatchObject({ type: 'subreddit', subreddit: 'cozyfantasy', posts: 2, newPosts: 2, comments: 0 });
    const t = communityThreads(lib.db, KEY, { sort: 'comments' });
    expect(t.map((x) => [x.id, x.score, x.redditComments, x.comments, x.flair])).toEqual([['p1', 12, 40, 0, 'Recommendation'], ['p2', 90, 2, 0, 'Recommendation']]);
    expect(listCommunitySources(lib.db, KEY)[0]!.lastSyncedAt).toBe('2026-10-19T00:00:00.000Z');
    const stored = fs.readdirSync(path.join(root, 'community', 'cozyfantasy')).map((f) => fs.readFileSync(path.join(root, 'community', 'cozyfantasy', f), 'utf8')).join('');
    expect(stored).not.toContain('someone');
  });

  it('adds a thread page’s comments, keeps the full text when the subreddit page is sent again, and survives a rebuild', () => {
    saveRedditPage(lib.db, root, THREAD_URL, page(shPost('p1', { body: 'The whole long text of the post.' }) + shPost('other') + shComment('c1', 'p1', 'Try this one.', shComment('c2', 'c1', 'Seconded.')) + shComment('c3', 'p1', '[removed]').replace('<p>Second paragraph.</p>', '') + shComment('c4', 'p1', 'Rules.', '', 'AutoModerator')), '2026-10-19T00:00:00.000Z');
    saveRedditPage(lib.db, root, SUB_URL, page(shPost('p1', { body: 'The whole', score: 20 })), '2026-10-19T00:00:00.000Z');
    const check = () => {
      const t = communityThread(lib.db, 'p1')!;
      expect(t.thread).toMatchObject({ body: 'The whole long text of the post.', score: 20, comments: 2 });
      expect(t.comments.map((c) => [c.id, c.depth, c.body])).toEqual([['c1', 0, 'Try this one.\n\nSecond paragraph.'], ['c2', 1, 'Seconded.\n\nSecond paragraph.']]);
    };
    check();
    lib.rebuild();
    check();
  });

  it('reads old.reddit.com, nesting replies', () => {
    const c = (id: string, body: string, kids = '') => `<div class="thing comment" data-fullname="t1_${id}" data-author="a"><div class="entry"><p class="tagline"><span class="score unvoted" title="7">7 points</span><time datetime="2026-10-18T11:00:00+00:00">x</time></p><div class="usertext-body"><div class="md"><p>${body}</p></div></div></div><div class="child">${kids}</div></div>`;
    const p = parseRedditPage('https://old.reddit.com/r/CozyFantasy/comments/p1/t/', page(`<div class="thing link" data-fullname="t3_p1" data-subreddit="CozyFantasy" data-score="5" data-timestamp="1792317600000" data-comments-count="2"><a class="title">Old thread</a></div>${c('c1', 'One', c('c2', 'Two'))}`));
    expect(p.posts).toMatchObject([{ id: 'p1', title: 'Old thread', score: 5, commentCount: 2, createdUtc: 1792317600 }]);
    expect(p.comments.map((x) => [x.id, x.parentId, x.score, x.body])).toEqual([['c1', 'p1', 7, 'One'], ['c2', 'c1', 7, 'Two']]);
  });

  it('refuses an unlinked subreddit and a page with nothing on it', () => {
    expect(() => saveRedditPage(lib.db, root, 'https://www.reddit.com/r/fantasy/', page(shPost('p1', { sub: 'fantasy' })))).toThrow(/not linked/);
    expect(() => saveRedditPage(lib.db, root, SUB_URL, page('<p>Are you over 18?</p>'))).toThrow(/no threads or comments/);
  });
});
