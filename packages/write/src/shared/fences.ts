/**
 * Fenced blocks in Markdown. Alignment (`::: center`) and the book elements (`::: stats`, `::: verse`, ...) share one syntax:
 *
 *     ::: name optional words
 *     body
 *     :::
 *
 * The first word picks the element. Names are lower case; an unknown name is ordinary text, so a plain Markdown viewer shows the fence lines
 * and nothing is lost. An alignment fence may wrap one element; an element's body is taken as it is and never holds another element.
 * `page-break` and `space` have no body and no closing line. The segmenter is the one place that knows this grammar: the parser, word counts,
 * notes and the editor all read fences through it.
 */
import type { Align } from './align';

const ALIGN_WORDS: Record<string, Align> = { left: 'left', center: 'center', centre: 'center', right: 'right', justify: 'justify', justified: 'justify' };

/** The alignment a fence opener names, or null if the line isn't one. */
export function openerAlign(line: string): Align | null {
  const m = /^[ \t]{0,3}:::[ \t]*([A-Za-z]+)[ \t]*$/.exec(line);
  return m ? (ALIGN_WORDS[m[1]!.toLowerCase()] ?? null) : null;
}

export const isCloser = (line: string): boolean => /^[ \t]{0,3}:::[ \t]*$/.test(line);

/** Elements that carry a body and end at a `:::` line. */
export const CONTAINER_ELEMENTS = ['stats', 'system', 'notice', 'texts', 'letter', 'handwritten', 'verse', 'image', 'part', 'subtitle', 'epigraph', 'no-indent'] as const;
/** Elements that stand alone on one line. */
export const VOID_ELEMENTS = ['page-break', 'space'] as const;
/** The elements an assistant's suggestion may turn plain lines into (the same list as the kernel's `FENCE_NOTE_ELEMENTS`). */
export const FENCE_NOTE_ELEMENTS = ['stats', 'system', 'notice', 'texts', 'letter', 'handwritten', 'verse'] as const;
export const ELEMENT_NAMES = [...CONTAINER_ELEMENTS, ...VOID_ELEMENTS] as const;
export type ElementName = (typeof ELEMENT_NAMES)[number];

const ELEMENT_SET: ReadonlySet<string> = new Set(ELEMENT_NAMES);
const VOID_SET: ReadonlySet<string> = new Set(VOID_ELEMENTS);
export const isVoidElement = (n: string): boolean => VOID_SET.has(n);

export interface ElementOpener {
  name: ElementName;
  /** Everything after the name, trimmed (a title, or the image's layout words). */
  arg: string;
}

/** The element a fence opener names, or null if the line isn't one (an alignment, a closer, or an unknown name). */
export function openerElement(line: string): ElementOpener | null {
  const m = /^[ \t]{0,3}:::[ \t]*([a-z][a-z-]*)(?:[ \t]+(.*?))?[ \t]*$/.exec(line);
  if (!m || !ELEMENT_SET.has(m[1]!)) return null;
  return { name: m[1] as ElementName, arg: (m[2] ?? '').trim() };
}

export type FenceSegment =
  | { kind: 'text'; align: Align | null; text: string }
  | { kind: 'element'; name: ElementName; arg: string; body: string; align: Align | null };

const CODE_FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Splits Markdown into plain runs and elements, each with the alignment it sits in. Fence lines inside fenced code are ordinary text. An
 * alignment opener inside an open alignment ends it and starts the next; a fence that is never closed runs to the end. The fence lines
 * themselves are not part of any segment's text.
 */
export function segmentFences(source: string): FenceSegment[] {
  const lines = source.split(/(?<=\n)/);
  const out: FenceSegment[] = [];
  let align: Align | null = null;
  let buf = '';
  let bufAlign: Align | null = null;
  let el: { name: ElementName; arg: string; body: string } | null = null;
  let code: string | null = null;
  let eatCloser = false;

  const flush = () => {
    if (buf !== '' || bufAlign !== null) out.push({ kind: 'text', align: bufAlign, text: buf });
    buf = '';
  };
  const startText = () => {
    // text starts a new run whenever the alignment changes
    if (buf === '') bufAlign = align;
  };
  const endEl = () => {
    if (!el) return;
    out.push({ kind: 'element', name: el.name, arg: el.arg, body: el.body, align });
    el = null;
  };

  for (const raw of lines) {
    const line = raw.replace(/\r?\n$/, '');
    const f = CODE_FENCE.exec(line);
    if (code) {
      if (f && f[1]![0] === code[0] && f[1]!.length >= code.length && line.trim() === f[1]) code = null;
      if (el) el.body += raw;
      else buf += raw;
      continue;
    }
    if (f && !(f[1]![0] === '`' && line.slice(f[0].length).includes('`'))) {
      code = f[1]!;
      if (el) el.body += raw;
      else {
        startText();
        buf += raw;
      }
      continue;
    }
    if (el) {
      if (isCloser(line)) endEl();
      else el.body += raw;
      continue;
    }
    if (eatCloser) {
      eatCloser = false;
      if (isCloser(line)) continue;
    }
    const o = openerElement(line);
    if (o) {
      flush();
      if (isVoidElement(o.name)) {
        out.push({ kind: 'element', name: o.name, arg: o.arg, body: '', align });
        eatCloser = align === null;
      } else el = { name: o.name, arg: o.arg, body: '' };
      continue;
    }
    const a = openerAlign(line);
    if (a) {
      flush();
      align = a;
      bufAlign = a;
      continue;
    }
    if (align !== null && isCloser(line)) {
      flush();
      align = null;
      bufAlign = null;
      continue;
    }
    startText();
    buf += raw;
  }
  endEl();
  flush();
  return out.length ? out : [{ kind: 'text', align: null, text: '' }];
}

/** The code-fence language the editor reads element fences as (see `encodeElements`). */
export const FENCE_LANG = 'cadrel-fence';

/**
 * Rewrites each element fence as a fenced code block, `~~~~cadrel-fence name words … ~~~~`, so a Markdown reader hands its body over exactly
 * as typed (a `---` line in a stat sheet must not turn the line above it into a heading). Alignment fences and everything else are left alone.
 * The editor reads these blocks as element nodes and writes `::: name` fences back, so the file never holds the encoded form.
 */
export function encodeElements(source: string): string {
  if (!source.includes(':::')) return source;
  const lines = source.split(/(?<=\n)/);
  const out: string[] = [];
  let code: string | null = null;
  let align = false;
  let eatCloser = false;
  const wrap = (o: ElementOpener, body: string[]) => {
    const text = body.join('');
    const run = Math.max(3, ...[...text.matchAll(/~{3,}/g)].map((m) => m[0].length)) + 1;
    const bar = '~'.repeat(run);
    out.push(`${bar}${FENCE_LANG} ${o.name}${o.arg ? ` ${o.arg}` : ''}\n`, ...body.map((l, i) => (i === body.length - 1 ? l.replace(/\r?\n$/, '') + '\n' : l)), `${bar}\n`);
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const line = raw.replace(/\r?\n$/, '');
    const f = CODE_FENCE.exec(line);
    if (code) {
      if (f && f[1]![0] === code[0] && f[1]!.length >= code.length && line.trim() === f[1]) code = null;
      out.push(raw);
      continue;
    }
    if (f && !(f[1]![0] === '`' && line.slice(f[0].length).includes('`'))) {
      code = f[1]!;
      out.push(raw);
      continue;
    }
    if (eatCloser) {
      eatCloser = false;
      if (isCloser(line)) continue;
    }
    const o = openerElement(line);
    if (o) {
      if (isVoidElement(o.name)) {
        out.push(`~~~~${FENCE_LANG} ${o.name}${o.arg ? ` ${o.arg}` : ''}\n~~~~\n`);
        eatCloser = !align;
        continue;
      }
      const body: string[] = [];
      let inCode: string | null = null;
      i++;
      for (; i < lines.length; i++) {
        const l = lines[i]!;
        const t = l.replace(/\r?\n$/, '');
        const g = CODE_FENCE.exec(t);
        if (inCode) {
          if (g && g[1]![0] === inCode[0] && g[1]!.length >= inCode.length && t.trim() === g[1]) inCode = null;
        } else if (g && !(g[1]![0] === '`' && t.slice(g[0].length).includes('`'))) inCode = g[1]!;
        else if (isCloser(t)) break;
        body.push(l);
      }
      wrap(o, body);
      continue;
    }
    if (openerAlign(line)) align = true;
    else if (align && isCloser(line)) align = false;
    out.push(raw);
  }
  return out.join('');
}

const PICTURE_LINE = /^[ \t]*!\[([^\]]*)\]\(([^)\s]+)[^)]*\)[ \t]*$/;

export interface ElementSummary {
  /** How many of each element the text holds (page breaks and the like included). */
  counts: Partial<Record<ElementName, number>>;
  pictures: number;
  /** Pictures with no alt text, and pictures from Art (`art:`): the ones that need an approved version. */
  noAlt: number;
  art: number;
  footnotes: number;
}

/** What a manuscript holds beyond plain text, for the Manuscript step ("12 stat boxes, 3 pictures, 1 part page"). */
export function summarizeElements(source: string): ElementSummary {
  const out: ElementSummary = { counts: {}, pictures: 0, noAlt: 0, art: 0, footnotes: 0 };
  const lookAt = (text: string) => {
    let code = false;
    for (const l of text.split(/\r?\n/)) {
      if (/^ {0,3}(```|~~~)/.test(l)) code = !code;
      if (code) continue;
      const m = PICTURE_LINE.exec(l);
      if (m) {
        out.pictures++;
        if (!m[1]!.trim()) out.noAlt++;
        if (/^art:/i.test(m[2]!)) out.art++;
      } else if (/^\[\^[^\]\s]+\]:/.test(l)) out.footnotes++;
    }
  };
  for (const s of segmentFences(source)) {
    if (s.kind === 'text') lookAt(s.text);
    else {
      out.counts[s.name] = (out.counts[s.name] ?? 0) + 1;
      if (s.name === 'image') lookAt(s.body);
      else if (s.body && s.name !== 'stats' && s.name !== 'texts' && s.name !== 'verse') lookAt(s.body);
    }
  }
  return out;
}

const PLURAL: Record<string, [string, string]> = {
  stats: ['stat sheet', 'stat sheets'],
  system: ['system message', 'system messages'],
  notice: ['notification', 'notifications'],
  texts: ['text-message exchange', 'text-message exchanges'],
  letter: ['letter', 'letters'],
  handwritten: ['handwritten note', 'handwritten notes'],
  verse: ['verse block', 'verse blocks'],
  part: ['part page', 'part pages'],
  subtitle: ['chapter subtitle', 'chapter subtitles'],
  epigraph: ['epigraph', 'epigraphs'],
  'no-indent': ['no-indent block', 'no-indent blocks'],
  'page-break': ['page break', 'page breaks'],
  space: ['extra space', 'extra spaces']
};

/** The summary as a sentence list: "12 stat sheets", "3 pictures"… (empty when the manuscript is plain text). */
export function describeElements(s: ElementSummary): string[] {
  const out: string[] = [];
  for (const name of ELEMENT_NAMES) {
    const n = s.counts[name] ?? 0;
    if (!n || name === 'image') continue;
    out.push(`${n} ${PLURAL[name]![n === 1 ? 0 : 1]}`);
  }
  if (s.pictures) out.push(`${s.pictures} ${s.pictures === 1 ? 'picture' : 'pictures'}`);
  if (s.footnotes) out.push(`${s.footnotes} ${s.footnotes === 1 ? 'footnote' : 'footnotes'}`);
  return out;
}
