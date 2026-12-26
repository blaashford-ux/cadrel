/**
 * Lorem Ipsum for the Format page: a stand-in manuscript of 2,500-word chapters, so a book that is not written yet (or one the person does not want
 * to lay out in full) can be given a page count, front and back matter included, for the paperback cover in Art. Pure and deterministic: the same
 * target always gives the same text, so the same page count, and a cover sized from it is not called stale by a re-run.
 *
 * The text is shaped like fiction rather than like a block of prose: paragraphs of mixed length, with a good share of short ones standing in for
 * dialogue, because short lines waste the ends of lines and a page count made from solid paragraphs would come out low. The words are chosen so
 * their average length is close to English's (about five letters with the space), because classic Lorem Ipsum is longer-worded than English and
 * would count too many pages.
 */

/** Words in a chapter of the stand-in book. */
export const LOREM_CHAPTER_WORDS = 2500;
/** The smallest and largest targets the Format page offers. */
export const LOREM_MIN_WORDS = 2500;
export const LOREM_MAX_WORDS = 600_000;

// Latin, with a good number of one- and two-letter-and-short words so the average word is about as long as an English one.
const WORDS = [
  'a', 'ab', 'ac', 'ad', 'at', 'de', 'ex', 'et', 'id', 'in', 'ne', 'ut', 'cum', 'est', 'hic', 'iam', 'non', 'per', 'quo', 'sed', 'sit', 'tum', 'vel', 'vis',
  'amet', 'dolor', 'ipsum', 'lorem', 'elit', 'quis', 'enim', 'eget', 'erat', 'eros', 'orci', 'diam', 'nibh', 'nisi', 'nunc', 'nulla', 'magna', 'urna', 'vitae',
  'sapien', 'varius', 'tortor', 'lectus', 'mauris', 'purus', 'justo', 'felis', 'massa', 'neque', 'turpis', 'tellus', 'mattis', 'donec', 'etiam', 'fusce',
  'proin', 'metus', 'risus', 'sodales', 'integer', 'aliquam', 'aliquet', 'ante', 'arcu', 'augue', 'blandit', 'commodo', 'congue', 'cursus', 'dapibus',
  'dictum', 'dignissim', 'elementum', 'facilisi', 'faucibus', 'feugiat', 'gravida', 'iaculis', 'interdum', 'laoreet', 'leo', 'libero', 'ligula', 'luctus',
  'maecenas', 'morbi', 'nam', 'odio', 'porta', 'porttitor', 'posuere', 'pretium', 'quam', 'rhoncus', 'sem', 'semper', 'sollicitudin', 'suscipit',
  'tempor', 'tempus', 'tincidunt', 'ultrices', 'velit', 'venenatis', 'vestibulum', 'viverra', 'volutpat', 'vulputate'
];

/** A small, fast, seedable generator (mulberry32), so the text does not depend on `Math.random`. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const upper = (w: string) => w[0].toUpperCase() + w.slice(1);

/** One paragraph of exactly `count` words: sentences of 4 to 16 words, with the odd comma. */
function paragraph(count: number, next: () => number): string {
  const out: string[] = [];
  let left = count;
  while (left > 0) {
    const len = Math.min(left, 4 + Math.floor(next() * 13));
    // never leave a last sentence of one or two words
    const take = left - len > 0 && left - len < 3 ? left : len;
    const words: string[] = [];
    for (let i = 0; i < take; i++) words.push(WORDS[Math.floor(next() * WORDS.length)]);
    if (take > 8 && next() < 0.6) words[3 + Math.floor(next() * (take - 6))] += ',';
    words[0] = upper(words[0]);
    out.push(words.join(' ') + '.');
    left -= take;
  }
  return out.join(' ');
}

/** Paragraph sizes that add up to `words`: about a third are short (a line or two of dialogue), the rest run 40 to 120 words. */
function paragraphSizes(words: number, next: () => number): number[] {
  const sizes: number[] = [];
  let left = words;
  while (left > 0) {
    const want = next() < 0.35 ? 4 + Math.floor(next() * 22) : 40 + Math.floor(next() * 81);
    // fold a scrap into the paragraph before it instead of leaving a one-word paragraph
    if (left - want < 4 && left - want !== 0 && sizes.length) {
      sizes[sizes.length - 1] += left;
      break;
    }
    const take = Math.min(left, want);
    sizes.push(take);
    left -= take;
  }
  return sizes;
}

export interface LoremOptions {
  /** How many words of text the stand-in book holds (headings are not counted). */
  words: number;
  /** The heading level that starts a chapter (the book's own: default 1). */
  chapterLevel?: number;
}

export interface LoremBook {
  markdown: string;
  /** Words of text, which is `words` after it is made a whole number within the limits. */
  words: number;
  chapters: number;
}

/** The target as the page uses it: a whole number within the limits (a bad or missing value gives the smallest). */
export function clampLoremWords(n: unknown): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : LOREM_MIN_WORDS;
  return Math.min(LOREM_MAX_WORDS, Math.max(LOREM_MIN_WORDS, v));
}

/** How many chapters a target makes: each of 2,500 words, the last taking what is left over (so it may be shorter). */
export function loremChapterCount(words: number): number {
  return Math.max(1, Math.ceil(clampLoremWords(words) / LOREM_CHAPTER_WORDS));
}

/** The stand-in manuscript: "Chapter 1", "Chapter 2"… of 2,500 words each, the last holding the remainder, up to `words` words in all. */
export function loremManuscript(o: LoremOptions): LoremBook {
  const words = clampLoremWords(o.words);
  const level = Math.min(6, Math.max(1, Math.round(o.chapterLevel ?? 1)));
  const hashes = '#'.repeat(level);
  const chapters = loremChapterCount(words);
  const parts: string[] = [];
  for (let c = 1; c <= chapters; c++) {
    // one generator per chapter, so a chapter does not change when the target does
    const next = rng(0x9e3779b9 ^ (c * 2654435761));
    const size = c < chapters ? LOREM_CHAPTER_WORDS : words - LOREM_CHAPTER_WORDS * (chapters - 1);
    const body = paragraphSizes(size, next).map((n) => paragraph(n, next));
    parts.push(`${hashes} Chapter ${c}\n\n${body.join('\n\n')}`);
  }
  return { markdown: parts.join('\n\n') + '\n', words, chapters };
}
