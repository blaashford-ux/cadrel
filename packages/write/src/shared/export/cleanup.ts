/**
 * Pre-format cleanup (docs/FORMAT-PLAN.md, F8): finds, in an imported or plain manuscript, the lines Format could lay out as book elements and
 * the typing habits that stop it: stat sheets, system messages, text messages and letters written as plain lines, scene breaks typed as glyphs,
 * and chapter titles that are not headings. Pure and deterministic; the assistant checks what it returns against the text and sends it as notes.
 *
 * A finding is a **suggestion** with a `fence` where the lines can become an element (accepting it in Write wraps those paragraphs in the fence),
 * and a **comment** where only the author can fix it (a heading is not made by rewording text). Quotes are the text as Write's notes see it
 * (`flattenMarkdownBlocks`: formatting marks removed, one paragraph per line), so they place exactly.
 */
import { flattenMarkdownBlocks } from '../agent/flatten';
import { splitChapters } from '../chapters';
import { findElements } from '../agent/elements';

export type CleanupKind = 'stats' | 'system' | 'texts' | 'letter' | 'scene-break' | 'heading';

export interface CleanupNote {
  /** The manuscript file (as the caller names it). */
  file: string;
  kind: 'comment' | 'suggestion';
  quote: string;
  body: string;
  replacement?: string;
  fence?: { name: 'stats' | 'system' | 'texts' | 'letter'; arg?: string };
  category: 'format';
  /** The chapter (Write's index, from 0), set when the quote is not unique in the file. */
  chapter?: number;
}
export interface CleanupFinding {
  cleanup: CleanupKind;
  /** Which chapter (Write's index, from 0) and which paragraph lines of its plain text. */
  chapterIndex: number;
  chapterTitle: string;
  note: CleanupNote;
}

export const CLEANUP_LIMITS = { quote: 600, replacement: 2000 } as const;

const LABEL = /^([A-Za-z][A-Za-z0-9 .'\/_-]{0,24}?)\s*[:=]\s*(.{1,40})$/;
const NUMERIC = /^[+-]?\d[\d,./%]*(\s*\/\s*\d[\d,]*)?(\s*\(.*\))?(\s*[A-Za-z%]{0,3})?$/;
const RULE = /^[=\-_~*─═━·.\s]{3,}$/;
const STATS_TITLE = /(stats?|status|sheet|attributes?|character|profile|skills?|inventory|abilit(?:y|ies)|window|summary)/i;
const SYSTEM_LINE = /^[\[【].{1,200}[\]】]$/;
const NAME_TEXT = /^([A-Z][\w'-]{1,15})\s*(?:\([^)]{1,12}\))?:\s*(.{1,200})$/;
const SIGN_OFF = /^(yours|sincerely|love|regards|best|warmly|faithfully|respectfully|your\b|ever yours|with love|affectionately)[^.!?]{0,30},?$/i;
const GLYPH_BREAK = /^(~(\s*~)*|[◆❖⁂◇✦✧]+(\s*[◆❖⁂◇✦✧]+)*|[•·](\s*[•·]){2,}|\.(\s*\.){2,}|#(\s*#)*|\*\s*\*\s*\*|-\s+-\s+-|x\s+x\s+x)$/i;
const CHAPTER_TITLE = /^(chapter|prologue|epilogue|interlude|part)\b(\s+([0-9]{1,3}|[ivxlc]{1,6}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty[\w-]*|thirty[\w-]*|forty[\w-]*|fifty[\w-]*))?\b[^.!?]{0,60}$/i;

const clip = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Counts where `needle` appears in `hay`. */
const occurrences = (hay: string, needle: string): number => {
  let n = 0;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) n++;
  return n;
};

interface Run {
  from: number;
  to: number; // inclusive
}

/** The lines of one chapter's plain text that `match` accepts, in runs of at least `min` neighbours (`extend` may widen a run by the lines around it). */
function runs(lines: string[], match: (l: string) => boolean, min: number, taken: Set<number>): Run[] {
  const out: Run[] = [];
  let i = 0;
  while (i < lines.length) {
    if (taken.has(i) || !match(lines[i]!)) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < lines.length && !taken.has(j + 1) && match(lines[j + 1]!)) j++;
    if (j - i + 1 >= min) out.push({ from: i, to: j });
    i = j + 1;
  }
  return out;
}

const isStatLine = (l: string): boolean => {
  const m = LABEL.exec(l.trim());
  return !!m && !/^[A-Z][a-z]+\s+[a-z]/.test(m[1]!) && NUMERIC.test(m[2]!.trim());
};
/** A label with a word value ("Class: Warrior") counts as a stat when it sits among numeric lines. */
const isStatLoose = (l: string): boolean => {
  const m = LABEL.exec(l.trim());
  return !!m && m[1]!.split(/\s+/).length <= 3 && m[2]!.trim().split(/\s+/).length <= 4 && !/[.!?"“”]$/.test(m[2]!.trim());
};

/** What to scan: one file's Markdown. `level` is the chapter heading level. */
export function scanCleanup(file: string, markdown: string, level = 1): CleanupFinding[] {
  const doc = splitChapters(markdown, level);
  const flats = doc.chapters.map((c) => flattenMarkdownBlocks(c.raw).text);
  const all = flats.join('\n\u0001\n');
  // what is already an element is not offered again: each one stands in as a single line that nothing matches
  const masked = doc.chapters.map((ch) => {
    const lines = ch.raw.split(/(?<=\n)/);
    for (const e of findElements(ch.raw).reverse()) lines.splice(e.start, e.end - e.start + 1, '\ncadrelelement\n\n');
    return flattenMarkdownBlocks(lines.join('')).text;
  });
  const found: CleanupFinding[] = [];

  doc.chapters.forEach((c, index) => {
    const pieces = masked[index]!.split(/(\n|\uFFFC)/);
    const lines = pieces.filter((_, k) => k % 2 === 0);
    const seps = pieces.filter((_, k) => k % 2 === 1);
    /** The text of lines from..to as the notes' plain text has it: a new paragraph is a newline, a line break inside one is the editor's placeholder. */
    const join = (_i: number, from: number, to: number) => lines.slice(from, to + 1).map((l, k) => (k < to - from ? l + seps[from + k] : l)).join('');
    const taken = new Set<number>();
    // headings are already headings: never absorbed into an element or reported as typed titles
    const headings = new Set(c.raw.split('\n').filter((l) => /^ {0,3}#{1,6}\s+\S/.test(l)).map((l) => flattenMarkdownBlocks(l).text));
    const add = (cleanup: CleanupKind, from: number, to: number, build: () => Omit<CleanupNote, 'file' | 'quote' | 'category'>) => {
      for (let k = from; k <= to; k++) taken.add(k);
      const quote = join(index, from, to);
      const b = build();
      let note: CleanupNote = { file, quote, category: 'format', ...b };
      // too long to place as one suggestion: say so on its first line instead
      if (note.kind === 'suggestion' && (quote.length > CLEANUP_LIMITS.quote || (note.replacement?.length ?? 0) > CLEANUP_LIMITS.replacement)) {
        note = { file, kind: 'comment', quote: clip(lines[from]!, 200), category: 'format', body: `${b.body} (Too long to wrap in one suggestion: select these ${to - from + 1} paragraphs and use Insert → ${b.fence?.name ?? 'the element'}.)` };
      }
      if (occurrences(all, note.quote) > 1) note.chapter = index;
      found.push({ cleanup, chapterIndex: index, chapterTitle: c.title, note });
    };

    // letters first: their lines look like anything else
    for (let i = 0; i < lines.length; i++) {
      if (taken.has(i) || !/^Dear [A-Z][\w .'-]{0,40},$/.test(lines[i]!.trim())) continue;
      let end = -1;
      for (let j = i + 2; j < Math.min(lines.length, i + 30); j++) {
        if (SIGN_OFF.test(lines[j]!.trim())) {
          end = j + (j + 1 < lines.length && lines[j + 1]!.trim().length <= 40 && !/[.!?]$/.test(lines[j + 1]!.trim()) ? 1 : 0);
          break;
        }
      }
      if (end < 0) continue;
      add('letter', i, end, () => ({ kind: 'suggestion', fence: { name: 'letter' }, replacement: lines.slice(i, end + 1).join('\n\n'), body: `A letter written as plain paragraphs (“${clip(lines[i]!, 40)}”). As a Letter element it is set apart in its own style.` }));
      i = end;
    }

    // stat sheets: runs of "Label: number" lines, a title line above and rule lines around taken in
    const statRuns = runs(lines, (l) => isStatLine(l) || isStatLoose(l), 3, taken).filter((r) => lines.slice(r.from, r.to + 1).filter(isStatLine).length >= 2);
    for (const r of statRuns) {
      let { from, to } = r;
      const body: string[] = [];
      let arg: string | undefined;
      const above = lines[from - 1];
      if (from > 0 && !taken.has(from - 1) && above && RULE.test(above.trim())) from--;
      const title = lines[from - 1]?.trim();
      if (from > 0 && !taken.has(from - 1) && title && !headings.has(title) && title.length <= 40 && !/[.!?,]$/.test(title) && !LABEL.test(title) && (STATS_TITLE.test(title) || /^[\[(<].*[\])>]$/.test(title))) {
        arg = title.replace(/^[\[(<]\s*|\s*[\])>]$/g, '').trim();
        from--;
      }
      if (to + 1 < lines.length && !taken.has(to + 1) && RULE.test(lines[to + 1]!.trim())) to++;
      // the rule lines are decoration, not part of the sheet
      for (let k = from; k <= to; k++) {
        const t = lines[k]!.trim();
        if (RULE.test(t)) continue;
        if (arg && k === from) continue;
        body.push(t.replace(/\s*[:=]\s*/, ': '));
      }
      add('stats', from, to, () => ({ kind: 'suggestion', fence: { name: 'stats', ...(arg ? { arg } : {}) }, replacement: body.join('\n'), body: `${body.length} lines of “label: number” read as a stat sheet${arg ? ` (“${arg}”)` : ''}. As a Stat sheet it is laid out as a table.` }));
    }

    // system messages: lines that are wholly in square brackets
    for (const r of runs(lines, (l) => SYSTEM_LINE.test(l.trim()), 1, taken)) {
      const body = lines.slice(r.from, r.to + 1).map((l) => l.trim().slice(1, -1).trim());
      add('system', r.from, r.to, () => ({ kind: 'suggestion', fence: { name: 'system' }, replacement: body.join('\n'), body: `${body.length === 1 ? 'A line' : `${body.length} lines`} in square brackets (“${clip(body[0]!, 50)}”) read as a system message. As a System message it gets its own box and the brackets go.` }));
    }

    // text messages: three or more "Name: words" lines, two or more speakers, no numbers as values
    for (const r of runs(lines, (l) => { const m = NAME_TEXT.exec(l.trim()); return !!m && !NUMERIC.test(m[2]!.trim()) && !/[“”"]/.test(m[2]!); }, 3, taken)) {
      const names = new Set(lines.slice(r.from, r.to + 1).map((l) => NAME_TEXT.exec(l.trim())![1]));
      if (names.size < 2 || names.size > 4) continue;
      const body = lines.slice(r.from, r.to + 1).map((l) => l.trim());
      add('texts', r.from, r.to, () => ({ kind: 'suggestion', fence: { name: 'texts' }, replacement: body.join('\n'), body: `${body.length} lines of “Name: words” between ${[...names].join(' and ')} read as text messages. As Text messages they are set as a chat.` }));
    }

    // scene breaks typed as glyphs
    lines.forEach((l, i) => {
      if (taken.has(i) || headings.has(l.trim()) || !GLYPH_BREAK.test(l.trim())) return;
      add('scene-break', i, i, () => ({ kind: 'comment', body: `This looks like a scene break typed as “${l.trim()}”. Format sets a scene break from a line of three asterisks (* * *) on its own; replace this line with that so the break gets the book’s break ornament.` }));
    });

    // chapter titles typed as text rather than as headings (the chapter's own heading is not in the plain text of its body)
    lines.forEach((l, i) => {
      const t = l.trim();
      if (taken.has(i) || headings.has(t) || !t || t.length > 70 || !CHAPTER_TITLE.test(t)) return;
      // a title line stands alone: a blank-separated paragraph that is not the start of a sentence of prose
      if (/[a-z]{3,}\s+[a-z]{3,}\s+[a-z]{3,}\s+[a-z]{3,}/.test(t)) return;
      add('heading', i, i, () => ({ kind: 'comment', body: `“${clip(t, 50)}” looks like a chapter title typed as ordinary text. Make it a heading (${'#'.repeat(Math.max(1, level))} ${clip(t, 40)}) so Format starts a new chapter here and puts it in the Contents.` }));
    });
  });
  return found;
}

/** The notes of a scan, in the shape the assistant's notes take (kernel `JobNote`). */
export const cleanupNotes = (found: CleanupFinding[]): CleanupNote[] => found.map((f) => f.note);

/** A one-paragraph summary for the proposal. */
export function cleanupSummary(found: CleanupFinding[]): string {
  if (!found.length) return 'Nothing to clean up: no stat sheets, system messages, text messages, letters, typed scene breaks or chapter titles written as plain text were found.';
  const by = (k: CleanupKind) => found.filter((f) => f.cleanup === k).length;
  const parts = [
    [by('stats'), 'stat sheet'],
    [by('system'), 'system message'],
    [by('texts'), 'run of text messages'],
    [by('letter'), 'letter'],
    [by('scene-break'), 'typed scene break'],
    [by('heading'), 'chapter title typed as text']
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, w]) => `${n} ${w}${n === 1 ? '' : 's'}`);
  const apply = found.filter((f) => f.note.fence).length;
  return `Found ${parts.join(', ')}. ${apply} can be applied from the notes panel (accepting one wraps the lines in the book element); the rest are comments for you to fix by hand.`;
}
