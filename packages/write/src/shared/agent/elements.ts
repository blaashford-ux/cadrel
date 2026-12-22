/**
 * The book elements of a manuscript file, for AI tools: list them (`list_elements`), and wrap, retitle, rewrite or unwrap them
 * (`format_elements`). Wrapping plain lines one `edit_file` passage at a time is impractical for a book with a hundred system messages,
 * so changes are made together: all are checked against the file first and applied at once, or none are.
 */
import { CONTAINER_ELEMENTS, isCloser, openerElement, type ElementName } from '../fences';

/** The elements whose words after the name are a title, set in the box's border. */
export const TITLED_ELEMENTS: readonly string[] = ['stats', 'system', 'notice', 'texts', 'letter', 'handwritten'];

export interface FoundElement {
  /** Its place among the file's elements, from 0. */
  id: number;
  name: ElementName;
  title: string;
  body: string;
  /** First and last line of the element (its fence lines), counted from 0. */
  start: number;
  end: number;
}

export type ElementChange =
  | { action: 'set'; element: number; name?: string; title?: string; body?: string }
  | { action: 'unwrap'; element: number }
  | { action: 'wrap'; text: string; name: string; title?: string; body?: string; chapter?: number; occurrence?: number | 'all' };

export class ElementError extends Error {}

const bare = (l: string) => l.replace(/\r?\n$/, '');

/** A short fingerprint of the file, so a change is never applied to a file that moved on since it was listed. */
export function fileVersion(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${text.length.toString(36)}-${h.toString(36)}`;
}

/** Every element with a body, outside code blocks. */
export function findElements(source: string): FoundElement[] {
  const lines = source.split(/(?<=\n)/);
  const out: FoundElement[] = [];
  let code: string | null = null;
  let open: { name: ElementName; title: string; start: number } | null = null;
  const close = (end: number, bodyEnd: number) => {
    out.push({ id: out.length, ...open!, end, body: lines.slice(open!.start + 1, bodyEnd).join('').replace(/\r?\n$/, '') });
    open = null;
  };
  lines.forEach((raw, i) => {
    const line = bare(raw);
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (code) {
      if (f && f[1]![0] === code[0] && f[1]!.length >= code.length && line.trim() === f[1]) code = null;
    } else if (f && !(f[1]![0] === '`' && line.slice(f[0].length).includes('`'))) code = f[1]!;
    else if (open) {
      if (isCloser(line)) close(i, i);
    } else {
      const o = openerElement(line);
      if (o && (CONTAINER_ELEMENTS as readonly string[]).includes(o.name)) open = { name: o.name, title: o.arg, start: i };
    }
  });
  if (open) close(lines.length - 1, lines.length);
  return out;
}

function fenced(name: string, title: string, body: string, eol: string, n: string): string {
  if (!(CONTAINER_ELEMENTS as readonly string[]).includes(name)) throw new ElementError(`${n}: name is one of ${CONTAINER_ELEMENTS.join(', ')}.`);
  if (/[\r\n]/.test(title)) throw new ElementError(`${n}: a title is one line.`);
  const inner = body.split(/\r?\n/);
  if (inner.some((l) => isCloser(l) || openerElement(l))) throw new ElementError(`${n}: an element cannot hold another element or a ::: line.`);
  return [`::: ${name}${title.trim() ? ` ${title.trim()}` : ''}`, ...inner, ':::'].join(eol);
}

/** `chapterStarts` is the line each chapter begins on, in order (the preamble included, as `list_chapters` counts it). */
export function changeElements(source: string, changes: ElementChange[], chapterStarts: number[]): { text: string; changed: number } {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/(?<=\n)/).map(bare);
  const elements = findElements(source);
  const chapterOf = (line: number) => chapterStarts.filter((s) => s <= line).length - 1;
  const spans: { start: number; end: number; put: string; n: string }[] = [];
  changes.forEach((c, i) => {
    const n = `Change ${i + 1}`;
    if (c.action === 'set' || c.action === 'unwrap') {
      const el = elements[c.element];
      if (!el) throw new ElementError(`${n}: there is no element ${c.element}. Use an id from list_elements.`);
      if (c.action === 'unwrap') {
        spans.push({ start: el.start, end: el.end, put: el.body.split(/\r?\n/).join(eol), n });
        return;
      }
      const name = c.name ?? el.name;
      const title = c.title ?? el.title;
      if (c.title && !TITLED_ELEMENTS.includes(name)) throw new ElementError(`${n}: ${name} takes no title (only ${TITLED_ELEMENTS.join(', ')}).`);
      spans.push({ start: el.start, end: el.end, put: fenced(name, title, c.body ?? el.body, eol, n), n });
      return;
    }
    if (c.action !== 'wrap') throw new ElementError(`${n}: action is set, unwrap or wrap.`);
    if (!c.text?.trim()) throw new ElementError(`${n}: give the text to wrap.`);
    if (c.title && !TITLED_ELEMENTS.includes(c.name)) throw new ElementError(`${n}: ${c.name} takes no title (only ${TITLED_ELEMENTS.join(', ')}).`);
    const want = c.text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
    let found: number[] = [];
    for (let at = 0; at + want.length <= lines.length; at++) {
      if (want.every((w, k) => lines[at + k] === w) && (c.chapter === undefined || chapterOf(at) === c.chapter)) {
        if (elements.some((e) => at <= e.end && at + want.length - 1 >= e.start)) continue; // already in an element
        found.push(at);
        at += want.length - 1;
      }
    }
    if (!found.length) throw new ElementError(`${n}: those whole lines were not found outside an element. Copy them exactly, Markdown marks included (read_chapter with include_markdown shows them).`);
    if (typeof c.occurrence === 'number') {
      if (!found[c.occurrence]) throw new ElementError(`${n}: there are only ${found.length} occurrences (numbered from 0).`);
      found = [found[c.occurrence]!];
    } else if (found.length > 1 && c.occurrence !== 'all') throw new ElementError(`${n}: those lines occur ${found.length} times. Give chapter, occurrence (from 0) or occurrence "all".`);
    const put = fenced(c.name, c.title ?? '', c.body ?? want.join('\n'), eol, n);
    for (const at of found) spans.push({ start: at, end: at + want.length - 1, put, n });
  });
  spans.sort((a, b) => a.start - b.start);
  spans.forEach((s, i) => {
    if (i && s.start <= spans[i - 1]!.end) throw new ElementError(`${s.n} overlaps ${spans[i - 1]!.n}, so nothing was changed.`);
  });
  const raw = source.split(/(?<=\n)/);
  for (const s of [...spans].reverse()) {
    const ending = /\r?\n$/.exec(raw[s.end] ?? '')?.[0] ?? '';
    raw.splice(s.start, s.end - s.start + 1, s.put + ending);
  }
  return { text: raw.join(''), changed: spans.length };
}
