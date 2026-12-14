import type { BookBuild } from './assemble';
import type { PrintTweak, TweakKind } from './model';
import { anchorFor } from './printTweaks';

/** The kinds of problem the print layout can find on a page (FORMAT-PLAN.md, F4). */
export const PROBLEM_KINDS = ['widow', 'orphan', 'stackedHyphens', 'nearEmptyLastPage', 'overflow', 'footnoteOverflow', 'lowResolution', 'shortLastLine', 'strandedHeading', 'dropCapShort', 'blankPage', 'missingGlyph'] as const;
export type PrintProblemKind = (typeof PROBLEM_KINDS)[number];

/** What the page found, before the book is consulted. */
/**
 * `fix`: the page is wrong (text past the margin, a note cut off, a blank page, a picture too coarse to print well) and should be corrected before printing.
 * `suggestion`: the page is acceptable but a typesetter would improve it.
 */
export type Severity = 'fix' | 'suggestion';
export const PROBLEM_SEVERITY: Record<PrintProblemKind, Severity> = {
  overflow: 'fix',
  footnoteOverflow: 'fix',
  blankPage: 'fix',
  lowResolution: 'fix',
  widow: 'suggestion',
  orphan: 'suggestion',
  stackedHyphens: 'suggestion',
  nearEmptyLastPage: 'suggestion',
  shortLastLine: 'suggestion',
  strandedHeading: 'suggestion',
  dropCapShort: 'suggestion',
  missingGlyph: 'suggestion'
};

export interface RawProblem {
  /** Page within the chunk, from 0. */
  page: number;
  kind: PrintProblemKind;
  /** The paragraph's index among the chapter's blocks (`data-p`), or -1. */
  para: number;
  snippet: string;
}

export interface ProblemFix {
  label: string;
  /** Add this print tweak to the paragraph… */
  tweak?: { kind: TweakKind; anchor: Pick<PrintTweak, 'chapter' | 'quote' | 'before' | 'hash'> };
  /** …or change this setting. */
  set?: { path: string; value: string | number | boolean };
  /** …or what to do by hand, when no setting or tweak can fix it. */
  advice?: string;
}

export interface PrintProblem {
  /** Page in the whole book, from 1 (what the preview shows). */
  page: number;
  kind: PrintProblemKind;
  severity: Severity;
  chapter: string;
  /** The block the problem is about, by its place in the chapter (`data-b`); absent when it is about the page. */
  block?: number;
  snippet: string;
  message: string;
  fixes: ProblemFix[];
}

export const PROBLEM_LABEL: Record<PrintProblemKind, string> = {
  widow: 'Widow: a single line of a paragraph alone at the top of a page',
  orphan: 'Orphan: a single line of a paragraph alone at the foot of a page',
  stackedHyphens: 'Three or more lines in a row end in a hyphen',
  nearEmptyLastPage: 'The chapter’s last page has only a few lines',
  overflow: 'Something runs past the page’s text area',
  footnoteOverflow: 'The footnotes do not fit on the page',
  lowResolution: 'A picture prints below 200 pixels per inch',
  shortLastLine: 'A paragraph ends on a very short last line',
  strandedHeading: 'A heading is left alone at the foot of the page',
  dropCapShort: 'The first paragraph is too short for its drop cap',
  blankPage: 'This page is blank',
  missingGlyph: 'A character is not in the book’s font and prints in a substitute'
};

/** The fixes offered for a problem: print tweaks for a paragraph, or the setting that removes the cause. */
export function fixFor(kind: PrintProblemKind, anchor: ProblemFix['tweak'] extends infer T ? (T extends { anchor: infer A } ? A | null : never) : never): ProblemFix[] {
  const tw = (k: TweakKind, label: string): ProblemFix[] => (anchor ? [{ label, tweak: { kind: k, anchor } }] : []);
  switch (kind) {
    case 'widow':
    case 'orphan':
      return [...tw('tighten', 'Tighten this paragraph a little'), ...tw('extraLine', 'Allow one more line on this page'), ...tw('keepNext', 'Keep it with the next paragraph')];
    case 'nearEmptyLastPage':
      return [...tw('tighten', 'Tighten this paragraph so the chapter ends a page sooner'), ...tw('loosen', 'Loosen this paragraph so more of it carries over')];
    case 'stackedHyphens':
      return [...tw('loosen', 'Loosen this paragraph'), { label: 'Turn hyphenation off', set: { path: 'export.pdf.hyphenate', value: false } }];
    case 'footnoteOverflow':
      return [{ label: 'Print footnotes as endnotes at the end of each chapter', set: { path: 'export.pdf.footnotes', value: 'endnotes' } }];
    case 'overflow':
      return tw('breakBefore', 'Start a new page at this paragraph');
    case 'shortLastLine':
      return [{ label: 'Avoid one-word last lines in the whole book', set: { path: 'export.pdf.balanceLastLines', value: true } }, ...tw('tighten', 'Tighten this paragraph a little'), ...tw('loosen', 'Loosen this paragraph a little')];
    case 'strandedHeading':
      return [{ label: 'Start the heading on a new page', advice: 'Put ::: page-break on its own line above the heading, or add or remove a line before it, so the heading falls with the paragraph under it.' }];
    case 'dropCapShort':
      return [{ label: 'Turn the drop cap off for this chapter', advice: 'In the Manuscript step, open Chapters → Print exceptions for this chapter and choose “No drop cap”, or lengthen the first paragraph.' }];
    case 'blankPage':
      return [{ label: 'Remove the blank page', advice: 'Look for a page break or space fence just before this page (::: page-break, ::: space), or two chapters starting on right-hand pages with nothing between. Delete the extra break.' }];
    case 'missingGlyph':
      return [{ label: 'Choose a font that has the character', advice: 'Pick another body font (Format → Design) that includes it, or replace the character. As it stands the PDF draws it from a substitute font, which may not match.' }];
    case 'lowResolution':
      return [{ label: 'Replace the picture with a larger one', advice: 'Use a picture at least 300 pixels per inch at the size it prints (Art → the picture → upload a larger version), or set it to a smaller size on the page.' }];
  }
}

/** Raw problems for one chunk become the book's problems: global page numbers, the chapter, the anchor for a tweak, the fixes. */
export function problemsFor(raw: RawProblem[], chunkStart: number, chapterId: string | undefined, book: BookBuild): PrintProblem[] {
  const ch = chapterId ? book.chapters.find((c) => c.id === chapterId) : undefined;
  return raw.map((r) => {
    const a = ch && r.para >= 0 ? anchorFor(ch.blocks, r.para) : null;
    return {
      page: chunkStart + r.page + 1,
      kind: r.kind,
      severity: PROBLEM_SEVERITY[r.kind],
      chapter: ch?.title ?? '',
      ...(r.para >= 0 ? { block: r.para } : {}),
      snippet: r.snippet,
      message: PROBLEM_LABEL[r.kind],
      fixes: fixFor(r.kind, a && ch ? { chapter: ch.title, ...a } : null)
    };
  });
}
