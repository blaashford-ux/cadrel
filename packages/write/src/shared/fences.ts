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
