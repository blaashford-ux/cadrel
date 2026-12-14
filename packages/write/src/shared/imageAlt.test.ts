import { describe, expect, it } from 'vitest';
import { findImage, isDecorative, needsAlt, withAlt } from './imageAlt';
import { parseManuscript } from './export/manuscript';

describe('T5: picture descriptions in the text', () => {
  it('reads and writes the description, leaving the rest alone', () => {
    const body = '![](art:abc123)\n\nA caption.';
    expect(findImage(body)).toMatchObject({ alt: '', src: 'art:abc123', title: '' });
    expect(needsAlt(findImage(body)!)).toBe(true);
    const next = withAlt(body, 'A map of [the] old river');
    expect(next).toBe('![A map of \\[the\\] old river](art:abc123)\n\nA caption.');
    expect(findImage(next)!.alt).toBe('A map of [the] old river');
    expect(needsAlt(findImage(next)!)).toBe(false);
  });
  it('marks decoration with a title, and a description takes the mark off', () => {
    const deco = withAlt('![](art:x)', '', true);
    expect(deco).toBe('![](art:x "decorative")');
    expect(isDecorative(findImage(deco)!)).toBe(true);
    expect(needsAlt(findImage(deco)!)).toBe(false);
    expect(withAlt(deco, 'A crest')).toBe('![A crest](art:x)');
    expect(withAlt('![old](art:x "a title")', 'new')).toBe('![new](art:x "a title")');
  });
  it('a body with no picture is returned as it is', () => expect(withAlt('no picture', 'x')).toBe('no picture'));

  it('the manuscript reads it: a description or the decoration mark stops the warning, nothing does not', () => {
    const md = (img: string) => `# One\n\n::: image full-page\n${img}\n:::\n`;
    const warn = (img: string) => parseManuscript(md(img)).warnings.filter((w) => /alt text/.test(w));
    expect(warn('![](art:x)')).toHaveLength(1);
    expect(warn('![A crest](art:x)')).toEqual([]);
    expect(warn('![](art:x "decorative")')).toEqual([]);
    const b = parseManuscript(md('![](art:x "decorative")')).chapters[0]!.blocks[0]!;
    expect(b).toMatchObject({ t: 'image', decorative: true });
  });
});
