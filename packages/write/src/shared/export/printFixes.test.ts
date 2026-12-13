import { describe, expect, it } from 'vitest';
import { defaultBookDetails } from './model';
import { applyProblemFix, removeTweak, setChapterOverride } from './printFixes';

const book = () => defaultBookDetails({ title: 'T', author: 'A' });

describe('print fixes', () => {
  it('a tweak fix adds the tweak once, for the edition', () => {
    const d = book();
    const fix = { label: 'x', tweak: { kind: 'tighten' as const, anchor: { chapter: 'One', quote: 'It was', before: '', hash: 'abc12345' } } };
    expect(applyProblemFix(d, fix, 'pb-6x9', () => 't1')).toBe(true);
    expect(applyProblemFix(d, fix, 'pb-6x9', () => 't2')).toBe(true);
    expect(d.export.printTweaks).toEqual([{ id: 't1', kind: 'tighten', edition: 'pb-6x9', chapter: 'One', quote: 'It was', before: '', hash: 'abc12345' }]);
    removeTweak(d, 't1');
    expect(d.export.printTweaks).toEqual([]);
  });

  it('a setting fix changes that setting, and refuses a path that does not exist', () => {
    const d = book();
    d.export.pdf.hyphenate = true;
    expect(applyProblemFix(d, { label: 'x', set: { path: 'export.pdf.hyphenate', value: false } }, '', () => 'i')).toBe(true);
    expect(d.export.pdf.hyphenate).toBe(false);
    expect(applyProblemFix(d, { label: 'x', set: { path: 'export.pdf.nonsense', value: 1 } }, '', () => 'i')).toBe(false);
    expect(applyProblemFix(d, { label: 'advice only', advice: 'do it by hand' }, '', () => 'i')).toBe(false);
  });

  it('chapter overrides are added, changed and dropped when empty', () => {
    const d = book();
    setChapterOverride(d, 'One', { noDropCap: true });
    setChapterOverride(d, 'One', { start: 'next' });
    expect(d.export.chapterOverrides).toEqual([{ title: 'One', noDropCap: true, start: 'next' }]);
    setChapterOverride(d, 'One', { noDropCap: false, start: '' });
    expect(d.export.chapterOverrides).toEqual([]);
  });
});
