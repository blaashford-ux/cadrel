import { describe, expect, it } from 'vitest';
import { defaultBookDetails } from './model';
import { EDITION_TEMPLATES, editionFromTemplate } from './editions';
import { reviewFormat } from './formatReview';
import type { PrintProblem } from './printProblems';
import { fixFor } from './printProblems';

const prose = '# Chapter 1\n\nThe tower rose over the plain, grey against grey, and nobody who lived in its shadow remembered who had raised it.\n';
const md = `# Chapter 1

The tower rose over the plain, grey against grey, and nobody who lived in its shadow remembered who had raised it.

::: stats Kael
STR: 18
DEX: 14
:::

# Chapter 2

::: stats Mira
Strength: 12
Dexterity: 15
:::

::: stats Aldo
Strength: 9
Dexterity: 8
:::
`;

describe('format review', () => {
  const problem = (kind: PrintProblem['kind'], quote: string): PrintProblem => ({ page: 12, kind, severity: 'suggestion', chapter: 'Chapter 1', snippet: quote, message: 'Widow: a single line of a paragraph alone at the top of a page', fixes: fixFor(kind, { chapter: 'Chapter 1', quote, before: '', hash: 'h' }) });

  it('leaves a note on the paragraph of a widow, naming the page and the fixes', () => {
    const r = reviewFormat({ file: 'Book.md', markdown: prose, problems: [problem('widow', 'The tower rose over the plain, grey against grey')], details: defaultBookDetails(), editions: [], editionName: 'Paperback (KDP)' });
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toMatchObject({ kind: 'comment', quote: 'The tower rose over the plain, grey against grey', category: 'format' });
    expect(r.notes[0]!.body).toMatch(/Widow.*page 12 of the Paperback \(KDP\)\)\. In Format you can: Tighten this paragraph a little/);
  });

  it('keeps a problem it cannot place out of the notes and in the summary', () => {
    const r = reviewFormat({ file: 'Book.md', markdown: prose, problems: [problem('widow', 'A sentence that is not in the book at all')], details: defaultBookDetails(), editions: [] });
    expect(r.notes).toEqual([]);
    expect(r.unplaced).toHaveLength(1);
    expect(r.summary).toMatch(/p\. 12: Widow/);
  });

  it('flags a stat label spelled two ways across the book’s stat sheets', () => {
    const r = reviewFormat({ file: 'Book.md', markdown: md, problems: [], details: defaultBookDetails(), editions: [] });
    expect(r.notes).toHaveLength(2); // STR and DEX each
    expect(r.notes[0]).toMatchObject({ quote: 'STR: 18' });
    expect(r.notes[0]!.body).toMatch(/Stat sheet in “Chapter 1” uses STR; the others use Strength/);
    expect(r.notes[1]).toMatchObject({ quote: 'DEX: 14' });
  });

  it('counts an About the Author chapter written into the manuscript as the About page', () => {
    const r = reviewFormat({ file: 'Book.md', markdown: `${prose}\n# About the Author\n\nShe writes.\n`, problems: [], details: defaultBookDetails(), editions: [] });
    expect(r.missing.map((m) => m.id)).not.toContain('about');
  });

  it('lists missing matter and editions', () => {
    const d = defaultBookDetails();
    const r = reviewFormat({ file: 'Book.md', markdown: prose, problems: [], details: d, editions: [editionFromTemplate(EDITION_TEMPLATES.find((t) => t.kind === 'paperback')!, [])] });
    expect(r.missing.map((m) => m.id)).toEqual(expect.arrayContaining(['title', 'author', 'about', 'isbn']));
    expect(r.missing.every((m) => m.fix.length > 0)).toBe(true);
    expect(r.summary).toMatch(/missing item/);
  });
});
