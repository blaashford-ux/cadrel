import { describe, expect, it } from 'vitest';
import { importDocx, markdownWords } from './importDocx';
import { messyDocx } from './importMessy';

const bytes = messyDocx();
const base = importDocx(bytes);
const byText = (t: string) => base.report.items.find((i) => i.text.startsWith(t))!;

describe('T4: a messy Word file', () => {
  it('loses no words, whatever is decided', () => {
    expect(base.report.words.match).toBe(true);
    expect(base.report.words.source).toBeGreaterThan(100);
    const all = (v: boolean) => Object.fromEntries(base.report.items.map((i) => [i.id, v]));
    for (const v of [true, false]) {
      const r = importDocx(bytes, { decisions: all(v) });
      expect(r.report.words.match, `all ${v}`).toBe(true);
      expect(markdownWords(r.markdown)).toBe(base.report.words.source);
    }
    expect(base.markdown).not.toContain('deleted words');
    expect(base.markdown).toContain('inserted words');
  });

  it('lists every chapter and scene break it found, with confidence and evidence', () => {
    const items = base.report.items;
    expect(items.every((i) => i.evidence && i.id && i.para > 0)).toBe(true);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect(byText('Chapter 1')).toMatchObject({ kind: 'chapter', confidence: 'high', accept: true, byStyle: false });
    expect(byText('Chapter 1').evidence).toMatch(/centered, bold/);
    expect(byText('Chapter 2')).toMatchObject({ kind: 'chapter', confidence: 'high', byStyle: true });
    expect(byText('Chapter 3')).toMatchObject({ kind: 'chapter', confidence: 'medium', accept: true });
    expect(byText('12')).toMatchObject({ kind: 'chapter', confidence: 'low', accept: false });
    expect(byText('The Aftermath')).toMatchObject({ kind: 'chapter', confidence: 'low', accept: false });
    expect(byText('This whole paragraph')).toMatchObject({ kind: 'demote', confidence: 'medium' });
    expect(byText('***')).toMatchObject({ kind: 'scene', confidence: 'high' });
    expect(byText('* * *')).toMatchObject({ kind: 'scene', confidence: 'high' });
    expect(byText('(horizontal rule)')).toMatchObject({ kind: 'scene', confidence: 'high' });
    expect(byText('(3 blank paragraphs)')).toMatchObject({ kind: 'scene', confidence: 'low', accept: false });
    // a contents line ("Chapter 4 ... 55") is not a chapter
    expect(items.find((i) => i.text.startsWith('Chapter 4'))).toBeUndefined();
    // the chapter each sits in is named
    expect(byText('***').chapter).toBe('Chapter 1');
    expect(byText('12').chapter).toBe('Chapter 3');
  });

  it('uses sure and probable items by default and leaves doubtful ones as text', () => {
    const md = base.markdown;
    expect(md).toMatch(/^# Chapter 1$/m);
    expect(md).toMatch(/^# Chapter 3$/m);
    expect(md).toMatch(/^# Chapter 2: The River$/m);
    expect(md).not.toMatch(/^# 12$/m);
    expect(md).not.toMatch(/^# The Aftermath$/m);
    expect(md).toContain('This whole paragraph was given'); // demoted: not a heading
    expect(md).not.toMatch(/^# This whole/m);
    expect(md.match(/^\* \* \*$/gm)!.length).toBe(3); // ***, * * *, the rule
    expect(md).toMatch(/^\\# not a heading/m); // a hash in the text is escaped, not a heading
    expect(base.report.chapters).toBe(4); // Title, Chapter 1, Chapter 2, Chapter 3
    expect(base.report.sceneBreaks).toBe(3);
  });

  it('applies a decision either way', () => {
    const on = importDocx(bytes, { decisions: { [byText('12').id]: true, [byText('The Aftermath').id]: true, [byText('(3 blank').id]: true, [byText('Chapter 3').id]: false, [byText('This whole').id]: false } });
    expect(on.markdown).toMatch(/^# 12$/m);
    expect(on.markdown).toMatch(/^# The Aftermath$/m);
    expect(on.markdown).not.toMatch(/^# Chapter 3$/m);
    expect(on.markdown).toMatch(/^Chapter 3$/m);
    expect(on.markdown).toMatch(/^# This whole paragraph/m);
    expect(on.report.sceneBreaks).toBe(4);
    expect(on.report.chapters).toBe(6); // 4, +12, +The Aftermath, -Chapter 3, +the long heading kept
  });

  it('carries footnotes, text boxes and equations, and says what it left out', () => {
    expect(base.markdown).toMatch(/kept coming\.|market\.\[\^n1\]/);
    expect(base.markdown).toMatch(/^\[\^n1\]: A footnote about the market\.$/m);
    expect(base.markdown).toContain('Margin note from the box');
    expect(base.markdown.match(/Margin note from the box/g)!.length).toBe(1); // the fallback copy is not imported twice
    expect(base.markdown).toContain('x squared');
    const carried = base.report.carried.map((n) => n.what);
    expect(carried).toEqual(expect.arrayContaining(['Footnotes and endnotes', 'Text boxes', 'Equations']));
    const skipped = base.report.skipped.map((n) => n.what);
    expect(skipped).toEqual(expect.arrayContaining(['Pictures', 'Headers and footers', 'Tracked deletions']));
    expect(base.report.skipped.find((n) => n.what === 'Pictures')!.detail).toMatch(/1 had alt text/);
  });

  it('saves pictures and links them in place when asked', () => {
    const r = importDocx(bytes, { imageDir: 'Story images' });
    expect(r.markdown).toContain('![A map of the old river](Story images/image1.png)');
    expect(r.media.map((m) => m.name)).toEqual(['image1.png']);
    expect(r.media[0]!.bytes.length).toBeGreaterThan(0);
    expect(r.report.carried.map((n) => n.what)).toContain('Pictures');
    expect(r.report.words.match).toBe(true);
  });

  it('gives the same answer every time', () => {
    expect(importDocx(bytes).markdown).toBe(base.markdown);
    expect(JSON.stringify(importDocx(bytes).report)).toBe(JSON.stringify(base.report));
  });
});
