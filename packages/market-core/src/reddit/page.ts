import * as cheerio from 'cheerio';

/**
 * Parses a Reddit page the user had open: a subreddit listing or one thread, in the current site (`shreddit-*` elements)
 * or on old.reddit.com. Authors are returned only so the caller can drop bot posts; they are never stored.
 */

export interface RedditPagePost {
  id: string;
  title: string;
  body: string;
  score: number | null;
  flair: string | null;
  createdUtc: number;
  /** The comment count Reddit showed, which can be more than the comments captured. */
  commentCount: number | null;
  author: string | null;
}

export interface RedditPageComment {
  id: string;
  postId: string;
  parentId: string;
  body: string;
  score: number | null;
  createdUtc: number;
  author: string | null;
}

export interface RedditPage {
  type: 'subreddit' | 'thread';
  subreddit: string;
  posts: RedditPagePost[];
  comments: RedditPageComment[];
  /** Items left out because the page did not give their date (or, for a post, title). */
  skipped: number;
}

export interface RedditUrl {
  type: 'subreddit' | 'thread';
  /** Lower case. */
  subreddit: string;
  postId: string | null;
}

export function redditUrlOf(u: string): RedditUrl | null {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !/^(?:(?:www|old|new|sh)\.)?reddit\.com$/.test(url.hostname)) return null;
  const thread = /^\/r\/([A-Za-z0-9_]{2,21})\/comments\/([a-z0-9]+)(?:\/|$)/.exec(url.pathname);
  if (thread) return { type: 'thread', subreddit: thread[1]!.toLowerCase(), postId: thread[2]! };
  const sub = /^\/r\/([A-Za-z0-9_]{2,21})(?:\/(?:new|hot|top|rising|best))?\/?$/.exec(url.pathname);
  return sub ? { type: 'subreddit', subreddit: sub[1]!.toLowerCase(), postId: null } : null;
}

const bare = (id: string | undefined): string => (id ?? '').replace(/^t[13]_/, '');

const int = (v: string | undefined): number | null => {
  if (v === undefined || !/^-?\d+$/.test(v.trim())) return null;
  return Number(v);
};

/** Seconds since 1970 from an ISO time, or from old Reddit's milliseconds. */
const seconds = (v: string | undefined): number | null => {
  if (!v) return null;
  const ms = /^\d+$/.test(v) ? Number(v) : Date.parse(v);
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : null;
};

type Sel = cheerio.Cheerio<any>;

/** The text of a rendered post or comment body, keeping paragraphs apart. */
function textOf($: cheerio.CheerioAPI, el: Sel): string {
  if (!el.length) return '';
  const c = el.first().clone();
  c.find('script, style, button, faceplate-partial').remove();
  c.find('br').replaceWith('\n');
  c.find('p, li, blockquote, pre, h1, h2, h3, h4, h5, h6, tr').each((_, n) => { $(n).append('\n\n'); });
  return c.text().replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const flairText = (s: string): string | null => s.replace(/\s+/g, ' ').trim() || null;

export function parseRedditPage(url: string, html: string): RedditPage {
  const at = redditUrlOf(url);
  if (!at) throw new Error('not a subreddit or thread page on reddit.com');
  const $ = cheerio.load(html);
  const posts = new Map<string, RedditPagePost>();
  const comments = new Map<string, RedditPageComment>();
  let skipped = 0;

  const addPost = (p: Omit<RedditPagePost, 'createdUtc'> & { createdUtc: number | null }) => {
    if (at.postId && p.id !== at.postId) return;
    if (!p.id || !p.title || p.createdUtc === null) { skipped++; return; }
    posts.set(p.id, { ...p, createdUtc: p.createdUtc });
  };
  const addComment = (c: Omit<RedditPageComment, 'createdUtc'> & { createdUtc: number | null }) => {
    if (!c.id || c.postId !== at.postId) return;
    if (c.createdUtc === null) { skipped++; return; }
    comments.set(c.id, { ...c, createdUtc: c.createdUtc });
  };
  const here = (sub: string | undefined) => !sub || sub.replace(/^r\//i, '').toLowerCase() === at.subreddit;

  // ---- the current site
  $('shreddit-post').each((_, n) => {
    const el = $(n);
    if (!here(el.attr('subreddit-prefixed-name'))) return;
    const id = bare(el.attr('id'));
    const flair = el.find('shreddit-post-flair, [slot="post-flair"], [slot="flair"]').first();
    addPost({
      id,
      title: (el.attr('post-title') ?? el.find('[slot="title"]').first().text()).replace(/\s+/g, ' ').trim(),
      body: textOf($, el.find('[slot="text-body"]')),
      score: int(el.attr('score')),
      flair: flairText(flair.text()),
      createdUtc: seconds(el.attr('created-timestamp')),
      commentCount: int(el.attr('comment-count')),
      author: el.attr('author') ?? null,
    });
  });
  $('shreddit-comment').each((_, n) => {
    const el = $(n);
    // replies are nested inside their parent: everything read here must be this comment's own
    const own = (sel: string) => el.find(sel).filter((__, x) => $(x).closest('shreddit-comment')[0] === n);
    const postId = bare(el.attr('postid')) || (at.postId ?? '');
    const time = own('time[datetime]').first().attr('datetime') ?? own('faceplate-timeago[ts]').first().attr('ts');
    addComment({
      id: bare(el.attr('thingid')),
      postId,
      parentId: bare(el.attr('parentid')) || bare(el.parent().closest('shreddit-comment').attr('thingid')) || postId,
      body: textOf($, own('[slot="comment"]')),
      score: int(el.attr('score')),
      createdUtc: seconds(el.attr('created') ?? time),
      author: el.attr('author') ?? null,
    });
  });

  // ---- old.reddit.com
  $('.thing.link[data-fullname]').not('.promoted').each((_, n) => {
    const el = $(n);
    if (!here(el.attr('data-subreddit'))) return;
    addPost({
      id: bare(el.attr('data-fullname')),
      title: el.find('a.title').first().text().replace(/\s+/g, ' ').trim(),
      body: textOf($, el.find('.expando .usertext-body .md')),
      score: int(el.attr('data-score')),
      flair: flairText(el.find('.linkflairlabel').first().text()),
      createdUtc: seconds(el.attr('data-timestamp')),
      commentCount: int(el.attr('data-comments-count')),
      author: el.attr('data-author') ?? null,
    });
  });
  $('.thing.comment[data-fullname]').each((_, n) => {
    const el = $(n);
    const entry = el.children('.entry');
    const score = entry.find('.tagline .score.unvoted').first().attr('title');
    addComment({
      id: bare(el.attr('data-fullname')),
      postId: at.postId ?? '',
      parentId: bare(el.parent().closest('.thing.comment').attr('data-fullname')) || (at.postId ?? ''),
      body: textOf($, entry.find('.usertext-body .md')),
      score: int(score),
      createdUtc: seconds(entry.find('.tagline time[datetime]').first().attr('datetime')),
      author: el.attr('data-author') ?? null,
    });
  });

  return { type: at.type, subreddit: at.subreddit, posts: [...posts.values()], comments: [...comments.values()], skipped };
}
