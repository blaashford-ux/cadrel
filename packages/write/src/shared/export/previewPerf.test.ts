import { describe, expect, it } from 'vitest';
import { assembleBook } from './assemble';
import { defaultBookDetails } from './model';
import type { ParseCache } from './manuscript';
import { buildEpubPreview } from './preview';

const para = 'The knight rode on through the grey rain, and the road forgot his name, and still he rode on toward the keep. '.repeat(3).trim();
const WORDS_PER_PARA = para.split(' ').length;
function book(words: number, edit = -1): string {
  const chapters = Math.ceil(words / 2000);
  return Array.from({ length: chapters }, (_, c) => `# Chapter ${c + 1}\n\n` + Array.from({ length: Math.ceil(2000 / WORDS_PER_PARA) }, () => para).join('\n\n') + (c === edit ? '\n\nA new line.' : '')).join('\n\n');
}
const make = (src: string, cache?: ParseCache) => {
  const a = assembleBook(src, defaultBookDetails({ title: 'T', author: 'A' }), { uuid: () => 'p', now: new Date('2026-01-01'), cache });
  return buildEpubPreview(a.build!, null);
};

describe('the live preview of a long book', () => {
  const src = book(400_000);
  const cache: ParseCache = new Map();
  it('a first build parses every chapter', () => {
    const p = make(src, cache);
    expect(p.words).toBeGreaterThan(400_000);
    expect(cache.size).toBe(p.chapters);
  });
  it('after a change to one chapter, the preview updates in well under 300 ms and matches a build from scratch', () => {
    const edited = book(400_000, 99);
    const t = performance.now();
    const fast = make(edited, cache);
    const ms = performance.now() - t;
    expect(ms).toBeLessThan(300);
    expect(JSON.stringify(fast)).toBe(JSON.stringify(make(edited)));
    expect(fast.pages.find((x) => x.id === 'chapter100')!.html).toContain('A new line.');
  });
  it('drops chapters that are no longer in the book from the cache', () => {
    make(book(10_000), cache);
    expect(cache.size).toBe(5);
  });
});
