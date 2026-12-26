import { describe, expect, it } from 'vitest';
import { clampLoremWords, loremChapterCount, loremManuscript, LOREM_CHAPTER_WORDS, LOREM_MAX_WORDS, LOREM_MIN_WORDS } from './lorem';
import { parseManuscript } from './manuscript';
import { countWords } from '../words';

const body = (md: string) => md.replace(/^#+ .*$/gm, '');

describe('loremManuscript', () => {
  it('makes chapters of 2,500 words, the last holding the remainder', () => {
    const b = loremManuscript({ words: 80_000 });
    expect(b.chapters).toBe(32);
    const m = parseManuscript(b.markdown);
    expect(m.chapters).toHaveLength(32);
    expect(m.chapters.map((c) => c.title)[0]).toBe('Chapter 1');
    const sizes = b.markdown.split(/^# Chapter \d+$/m).slice(1).map((c) => countWords(c));
    expect(sizes.slice(0, -1).every((n) => n === LOREM_CHAPTER_WORDS)).toBe(true);
    expect(sizes.at(-1)).toBe(LOREM_CHAPTER_WORDS);
    const odd = loremManuscript({ words: 61_234 });
    const oddSizes = odd.markdown.split(/^# Chapter \d+$/m).slice(1).map((c) => countWords(c));
    expect(odd.chapters).toBe(25);
    expect(oddSizes.at(-1)).toBe(61_234 - 24 * LOREM_CHAPTER_WORDS);
    expect(countWords(body(odd.markdown))).toBe(61_234);
  });

  it('is the same text every time, and a chapter does not change when the target does', () => {
    expect(loremManuscript({ words: 10_000 }).markdown).toBe(loremManuscript({ words: 10_000 }).markdown);
    const small = loremManuscript({ words: 5000 }).markdown.split('# Chapter 2')[0];
    const big = loremManuscript({ words: 20_000 }).markdown.split('# Chapter 2')[0];
    expect(small).toBe(big);
  });

  it('uses the Book’s chapter heading level', () => {
    const b = loremManuscript({ words: 5000, chapterLevel: 2 });
    expect(b.markdown.startsWith('## Chapter 1')).toBe(true);
    expect(parseManuscript(b.markdown, 2).chapters).toHaveLength(2);
  });

  it('keeps the limits and ignores a bad target', () => {
    expect(clampLoremWords(10)).toBe(LOREM_MIN_WORDS);
    expect(clampLoremWords(9e9)).toBe(LOREM_MAX_WORDS);
    expect(clampLoremWords(Number.NaN)).toBe(LOREM_MIN_WORDS);
    expect(clampLoremWords('80000')).toBe(LOREM_MIN_WORDS);
    expect(clampLoremWords(80_000.4)).toBe(80_000);
    expect(loremChapterCount(0)).toBe(1);
  });

  it('reads like English in the length of its words, since classic Lorem Ipsum would count too many pages', () => {
    const text = body(loremManuscript({ words: 50_000 }).markdown);
    const words = text.match(/[a-z]+/gi)!;
    const mean = words.reduce((n, w) => n + w.length, 0) / words.length;
    expect(mean).toBeGreaterThan(4.2);
    expect(mean).toBeLessThan(5.4);
  });

  it('has short paragraphs among long ones, and no empty or one-word paragraph', () => {
    const paras = body(loremManuscript({ words: 25_000 }).markdown).split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
    const sizes = paras.map((p) => countWords(p));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(4);
    expect(sizes.filter((n) => n < 26).length / sizes.length).toBeGreaterThan(0.2);
    expect(sizes.filter((n) => n > 40).length / sizes.length).toBeGreaterThan(0.4);
  });
});
