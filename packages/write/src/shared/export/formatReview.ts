/**
 * Format review (docs/FORMAT-PLAN.md, F8): reads how a laid-out edition came out and turns it into what the assistant leaves for the author:
 * a note on each problem page's paragraph (widows, orphans, stacked hyphens, short last pages, overflow), a note where element use is
 * inconsistent (a stat sheet that says STR where the others say Strength), and a list of missing matter (which is not about any passage, so it
 * goes in the summary). Pure: the layout's problems and the Book's details come in as data.
 */
import { flattenMarkdownBlocks } from '../agent/flatten';
import { headingsIn, isMatterHeading, type HeadingWords } from '@cadrel/kernel';
import { isChapter } from '../matterPresent';
import { splitChapters } from '../chapters';
import { segmentFences } from '../fences';
import { isPrint, type Edition } from './editions';
import type { BookDetails } from './model';
import type { PrintProblem } from './printProblems';

export interface ReviewNote {
  file: string;
  kind: 'comment';
  quote: string;
  body: string;
  category: 'format';
  chapter?: number;
}
export interface ReviewMissing {
  id: 'copyright' | 'about' | 'links' | 'isbn' | 'print' | 'title' | 'author';
  message: string;
  /** What to do (a `format_set` call, or where to click). */
  fix: string;
}
export interface FormatReview {
  notes: ReviewNote[];
  /** Problems that could not be placed on a passage (a picture, the footnote area, a quote that is not in the text exactly once). */
  unplaced: { page: number; kind: string; message: string; snippet: string }[];
  missing: ReviewMissing[];
  summary: string;
}

const occurrences = (hay: string, needle: string): number => {
  let n = 0;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) n++;
  return n;
};

/** What a layout problem is worth saying about a passage; `lowResolution` and `footnoteOverflow` are about the page, not a paragraph. */
const NOTE_KINDS = new Set(['widow', 'orphan', 'stackedHyphens', 'nearEmptyLastPage', 'overflow']);

const ABBR = /^[A-Z]{2,5}$/;

interface SheetLine {
  chapter: number;
  label: string;
  line: string;
}

/** Stat sheets read from the manuscript: each label with the chapter and the line it is on. */
function statLines(markdown: string, level: number): SheetLine[] {
  const out: SheetLine[] = [];
  splitChapters(markdown, level).chapters.forEach((c, chapter) => {
    for (const seg of segmentFences(c.raw)) {
      if (seg.kind !== 'element' || seg.name !== 'stats') continue;
      for (const raw of seg.body.split(/\r?\n/)) {
        const m = /^\s*([^:]{1,30}?)\s*:\s*\S/.exec(raw);
        if (m && !/^-{3,}$/.test(raw.trim())) out.push({ chapter, label: m[1]!.trim(), line: raw.trim() });
      }
    }
  });
  return out;
}

/** A label that is an abbreviation (STR) and a label that spells it out (Strength) are the same stat. */
const sameStat = (abbr: string, full: string) => ABBR.test(abbr) && !ABBR.test(full) && full.toUpperCase().startsWith(abbr.slice(0, Math.min(3, abbr.length)));

export function reviewFormat(input: {
  file: string;
  markdown: string;
  level?: number;
  headingWords?: HeadingWords;
  problems: readonly PrintProblem[];
  details: BookDetails;
  editions: readonly Edition[];
  /** The edition that was laid out, for the notes' wording. */
  editionName?: string;
}): FormatReview {
  const level = input.level ?? 1;
  const doc = splitChapters(input.markdown, level);
  const flats = doc.chapters.map((c) => flattenMarkdownBlocks(c.raw).text);
  const all = flats.join('\n\u0001\n');
  const notes: ReviewNote[] = [];
  const unplaced: FormatReview['unplaced'] = [];
  const seen = new Set<string>();

  const place = (quote: string, body: string, chapterTitle: string, fallback: { page: number; kind: string; message: string; snippet: string }) => {
    const q = quote.trim();
    const where = doc.chapters.map((c, i) => (c.title === chapterTitle || (c.isPreamble && !chapterTitle) ? i : -1)).filter((i) => i >= 0);
    const inChapter = where.find((i) => flats[i]!.includes(q));
    if (!q || (inChapter === undefined && occurrences(all, q) !== 1) || seen.has(`${q}\n${body}`)) {
      if (!seen.has(`${q}\n${body}`)) unplaced.push(fallback);
      return;
    }
    seen.add(`${q}\n${body}`);
    const note: ReviewNote = { file: input.file, kind: 'comment', quote: q, body, category: 'format' };
    if (occurrences(all, q) > 1 && inChapter !== undefined) note.chapter = inChapter;
    notes.push(note);
  };

  for (const p of input.problems) {
    const fix = p.fixes.map((f) => f.label).join('; ');
    const fallback = { page: p.page, kind: p.kind, message: p.message, snippet: p.snippet };
    if (!NOTE_KINDS.has(p.kind)) {
      unplaced.push(fallback);
      continue;
    }
    const quote = p.fixes.find((f) => f.tweak)?.tweak?.anchor.quote ?? p.snippet;
    place(quote, `${p.message} (page ${p.page}${input.editionName ? ` of the ${input.editionName}` : ''}).${fix ? ` In Format you can: ${fix}.` : ''}`, p.chapter, fallback);
  }

  // inconsistent element use: a stat label spelled two ways across the book's stat sheets
  const lines = statLines(input.markdown, level);
  const labels = [...new Set(lines.map((l) => l.label))];
  for (const abbr of labels.filter((l) => ABBR.test(l))) {
    const full = labels.find((l) => sameStat(abbr, l));
    if (!full) continue;
    const usesAbbr = lines.filter((l) => l.label === abbr);
    const usesFull = lines.filter((l) => l.label === full);
    // note the minority form (the first place it is used)
    const [minority, other, form, otherForm] = usesAbbr.length <= usesFull.length ? [usesAbbr, usesFull, abbr, full] : [usesFull, usesAbbr, full, abbr];
    const at = minority[0]!;
    const title = doc.chapters[at.chapter]?.title ?? '';
    place(at.line, `Stat sheet in ${title ? `“${title}”` : 'the front matter'} uses ${form}; the others use ${otherForm} (${other.length} of ${lines.length} lines). Use one form throughout.`, title, { page: 0, kind: 'inconsistent', message: `Stat sheets use both ${abbr} and ${full}.`, snippet: at.line });
  }

  const missing: ReviewMissing[] = [];
  const d = input.details;
  if (!d.title.trim()) missing.push({ id: 'title', message: 'The book has no title.', fix: 'format_set with title' });
  if (!d.author.trim()) missing.push({ id: 'author', message: 'The book has no author.', fix: 'format_set with author' });
  if (!d.copyright.year.trim() && !d.copyright.publisher.trim()) missing.push({ id: 'copyright', message: 'The copyright page has no year and no publisher.', fix: 'format_set copyright.year (and copyright.publisher)' });
  // written as a chapter of the manuscript, it is there just as much as one filled in on the Matter page
  const written = headingsIn(input.markdown).some((h) => isMatterHeading('about', h, input.headingWords?.about)) || isChapter(headingsIn(input.markdown), d.back.about.chapter);
  if (!written && (!d.back.about.enabled || !d.back.about.text.trim())) missing.push({ id: 'about', message: 'There is no About the author page in the back matter.', fix: 'format_set back.about.enabled and back.about.text' });
  const ebooks = input.editions.filter((e) => e.kind === 'ebook');
  if (ebooks.length && !(d.back.links.enabled && d.back.links.items.length) && !(d.back.alsoBy.enabled && d.back.alsoBy.items.length)) missing.push({ id: 'links', message: 'The back matter has no links (to your other books or where to find you), so an ebook reader has nowhere to go next.', fix: 'format_set back.links, or format_store_links' });
  const prints = input.editions.filter((e) => isPrint(e.kind));
  for (const e of prints) if (!e.isbn.trim() && !d.copyright.isbn.trim()) missing.push({ id: 'isbn', message: `The ${e.name} has no ISBN (KDP can give a free one, but the copyright page and the cover need it).`, fix: `format_set isbn with edition “${e.name}”` });
  if (!prints.length) missing.push({ id: 'print', message: 'There is no print edition, so no paperback or hardcover is made.', fix: 'format_apply with a profile that has a paperback' });

  const parts = [
    `${input.problems.length} problem${input.problems.length === 1 ? '' : 's'} on the laid-out pages${input.editionName ? ` (${input.editionName})` : ''}`,
    `${notes.length} note${notes.length === 1 ? '' : 's'} on passages`,
    `${missing.length} missing item${missing.length === 1 ? '' : 's'} of matter or editions`
  ];
  const tail = [...unplaced.map((u) => `p. ${u.page || '–'}: ${u.message}${u.snippet ? ` (“${u.snippet.slice(0, 50)}”)` : ''}`), ...missing.map((m) => `${m.message} → ${m.fix}`)];
  return { notes, unplaced, missing, summary: `${parts.join('; ')}.${tail.length ? `\n\n${tail.map((t) => `- ${t}`).join('\n')}` : ''}` };
}
