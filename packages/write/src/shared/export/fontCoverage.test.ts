import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { covers, fontCoverage, needsNoGlyph } from './fontCoverage';

const font = (slug: string, file = 'Regular.ttf') => new Uint8Array(readFileSync(path.resolve(__dirname, '../../../assets/fonts', slug, file)));

describe('font coverage (the cmap of a font file)', () => {
  it('reads a bundled font: letters, curly quotes and dashes are covered; CJK and a snowman are not', () => {
    const r = fontCoverage(font('eb-garamond'))!;
    expect(r).not.toBeNull();
    for (const ch of 'Aa“”‘’—–…é') expect(covers(r, ch.codePointAt(0)!), ch).toBe(true);
    for (const ch of '猫☃⚔') expect(covers(r, ch.codePointAt(0)!), ch).toBe(false);
  });

  it('every bundled body font answers (formats 4 or 12) and covers the basic Latin letters', () => {
    for (const slug of ['eb-garamond', 'libre-baskerville', 'source-serif-4', 'crimson-pro']) {
      const r = fontCoverage(font(slug))!;
      expect(r, slug).not.toBeNull();
      expect(covers(r, 'x'.codePointAt(0)!), slug).toBe(true);
    }
  });

  it('gives null for something that is not a font', () => {
    expect(fontCoverage(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });

  it('needs no glyph for spaces, soft hyphens and joiners', () => {
    for (const cp of [0x20, 0xa0, 0xad, 0x200b, 0xfe0f]) expect(needsNoGlyph(cp)).toBe(true);
    expect(needsNoGlyph('a'.codePointAt(0)!)).toBe(false);
  });
});
