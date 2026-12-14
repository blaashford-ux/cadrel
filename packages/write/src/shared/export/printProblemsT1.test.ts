import { describe, expect, it } from 'vitest';
import { defaultBookDetails, sanitizeBookDetails } from './model';
import { fixFor, PROBLEM_KINDS, PROBLEM_LABEL, PROBLEM_SEVERITY } from './printProblems';

const anchor = { chapter: 'One', quote: 'Some words here', before: '', hash: 'abc' };

describe('T1 problem kinds', () => {
  it('every kind has a label, a severity, and at least advice or a fix', () => {
    for (const k of PROBLEM_KINDS) {
      expect(PROBLEM_LABEL[k]).toBeTruthy();
      expect(['fix', 'suggestion']).toContain(PROBLEM_SEVERITY[k]);
      expect(fixFor(k, anchor).length).toBeGreaterThan(0);
    }
  });
  it('what breaks the book is a fix; what is a matter of taste is a suggestion', () => {
    expect(['overflow', 'footnoteOverflow', 'blankPage', 'lowResolution'].every((k) => PROBLEM_SEVERITY[k as never] === 'fix')).toBe(true);
    expect(['widow', 'orphan', 'shortLastLine', 'missingGlyph', 'strandedHeading'].every((k) => PROBLEM_SEVERITY[k as never] === 'suggestion')).toBe(true);
  });
  it('a short last line offers the one-word-last-line setting', () => {
    expect(fixFor('shortLastLine', anchor).some((f) => f.set?.path === 'export.pdf.balanceLastLines')).toBe(true);
  });
});

describe('T1 settings', () => {
  it('new books hyphenate, tighten spaces a little, count from 1 and number openers', () => {
    expect(defaultBookDetails().export.pdf).toMatchObject({ hyphenate: true, wordSpacing: -0.03, balanceLastLines: false, frontNumbers: 'none', startPage: 1, openerFolios: true });
  });
  it('a saved book keeps what it chose, and bad values are brought back into range', () => {
    const d = defaultBookDetails();
    const raw = JSON.parse(JSON.stringify(d));
    raw.export.pdf.hyphenate = false;
    raw.export.pdf.wordSpacing = 5;
    raw.export.pdf.startPage = 0;
    raw.export.pdf.frontNumbers = 'greek';
    raw.export.pdf.runningHead = 'sideways';
    const s = sanitizeBookDetails(raw).export.pdf;
    expect(s.hyphenate).toBe(false);
    expect(s.wordSpacing).toBeLessThanOrEqual(0.1);
    expect(s.startPage).toBe(1);
    expect(s.frontNumbers).toBe('none');
    expect(s.runningHead).not.toBe('sideways');
  });
});
