// The right-click menu's actions on the Source view's plain text, writing the same marks and `:::` lines as the formatted editor
// (docs/UX-PLAN.md step 25). Every function returns the whole new text and what should stay selected.
import { isCloser, isVoidElement, openerAlign, openerElement, type ElementName } from './fences';
import { lineAt } from './messageLines';

export interface Edit { text: string; from: number; to: number }

const BY_LINE = ['texts', 'stats', 'verse'];

/** The whole lines of the paragraphs a selection touches (blank lines end a paragraph). */
export function paragraphs(text: string, from: number, to: number): { start: number; end: number } {
  // a selection ending just after a line break does not take the next paragraph
  const last = to > from && text[to - 1] === '\n' ? to - 1 : to;
  const before = text.slice(0, from);
  const gap = before.lastIndexOf('\n\n');
  const start = gap < 0 ? 0 : gap + 2;
  const after = text.indexOf('\n\n', last);
  const end = after < 0 ? text.replace(/\n+$/, '').length : after;
  return { start, end: Math.max(start, end) };
}

const swap = (e: Edit, start: number, end: number, next: string): Edit => ({ text: e.text.slice(0, start) + next + e.text.slice(end), from: start, to: start + next.length });

/** Puts a mark (`**`, `*`, `~~`) round the selection, or takes it off if it is there. */
export function toggleInline(e: Edit, mark: string): Edit {
  if (e.from === e.to) return e;
  const inside = e.text.slice(e.from, e.to);
  const around = e.text.slice(e.from - mark.length, e.from) === mark && e.text.slice(e.to, e.to + mark.length) === mark;
  const marked = around && !(mark === '*' && e.text.slice(e.from - 2, e.from) === '**' && e.text.slice(e.from - 3, e.from) !== '***');
  if (marked) return { text: e.text.slice(0, e.from - mark.length) + inside + e.text.slice(e.to + mark.length), from: e.from - mark.length, to: e.to - mark.length };
  return { text: e.text.slice(0, e.from) + mark + inside + mark + e.text.slice(e.to), from: e.from + mark.length, to: e.to + mark.length };
}

export function linkSelection(e: Edit, href: string): Edit {
  if (e.from === e.to) return e;
  const words = e.text.slice(e.from, e.to).replace(/^\[([^\]]*)\]\([^)]*\)$/, '$1');
  return swap(e, e.from, e.to, href ? `[${words}](${href})` : words);
}

export const clearInline = (e: Edit): Edit => swap(e, e.from, e.to, e.text.slice(e.from, e.to).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|~~|\*/g, ''));

/** A heading, quote or list mark at the start of each selected line; the same one again takes it off. */
export function prefixLines(e: Edit, prefix: string): Edit {
  const start = e.text.lastIndexOf('\n', e.from - 1) + 1;
  const nl = e.text.indexOf('\n', Math.max(e.from, e.to - 1));
  const end = nl < 0 ? e.text.length : nl;
  const lines = e.text.slice(start, end).split('\n');
  const bare = (l: string) => l.replace(/^(#{1,6} |> |[-*] |\d+\. )/, '');
  const on = lines.every((l) => !l.trim() || l.startsWith(prefix));
  return swap(e, start, end, lines.map((l) => (!l.trim() ? l : on ? bare(l) : prefix + bare(l))).join('\n'));
}

export interface SourceElement { pos: number; end: number; name: string; arg: string; body: string; line: number }

/** The element the offset is inside, its fence lines included. */
export function elementIn(text: string, offset: number): SourceElement | null {
  let at = 0;
  let open: { pos: number; name: string; arg: string; bodyAt: number } | null = null;
  for (const l of text.split(/(?<=\n)/)) {
    const bare = l.replace(/\n$/, '');
    if (!open) {
      const o = openerElement(bare);
      if (o && !isVoidElement(o.name)) open = { pos: at, ...o, bodyAt: at + l.length };
    } else if (isCloser(bare)) {
      const end = at + bare.length;
      if (offset >= open.pos && offset <= end) {
        const body = text.slice(open.bodyAt, at).replace(/\n$/, '');
        return { pos: open.pos, end, name: open.name, arg: open.arg, body, line: lineAt(body, offset - open.bodyAt) };
      }
      open = null;
    }
    at += l.length;
  }
  return null;
}

const fence = (name: string, arg: string, body: string) => `::: ${name}${arg ? ` ${arg}` : ''}\n${body}\n:::`;

export function wrapAsElement(e: Edit, name: ElementName): Edit | null {
  const { start, end } = paragraphs(e.text, e.from, e.to);
  let body = e.text.slice(start, end).trim();
  if (!body || /^[ \t]*:::/m.test(body) || /^(\*\s*\*\s*\*|---)\s*$/m.test(body)) return null;
  if (BY_LINE.includes(name)) body = body.replace(/\n{2,}/g, '\n');
  return swap(e, start, end, fence(name, '', body));
}

const onElement = (e: Edit, pos: number, make: (el: SourceElement) => string): Edit => {
  const el = elementIn(e.text, pos);
  return el ? swap(e, el.pos, el.end, make(el)) : e;
};
export const unwrapAt = (e: Edit, pos: number): Edit => onElement(e, pos, (el) => (BY_LINE.includes(el.name) ? el.body.split('\n').filter((l) => l.trim()).join('\n\n') : el.body));
export const changeAt = (e: Edit, pos: number, patch: { name?: string; arg?: string }, titled: (n: string) => boolean): Edit =>
  onElement(e, pos, (el) => {
    const name = patch.name ?? el.name;
    return fence(name, patch.arg ?? (titled(name) ? el.arg : ''), el.body);
  });
export const bodyAt = (e: Edit, pos: number, body: string): Edit => onElement(e, pos, (el) => (body ? fence(el.name, el.arg, body) : fence(el.name, el.arg, el.body)));
export const removeAt = (e: Edit, pos: number): Edit => onElement(e, pos, () => '');

/** Puts the selected paragraphs in an alignment fence; the one they are already in comes off. */
export function alignSelection(e: Edit, align: string | null): Edit {
  let { start, end } = paragraphs(e.text, e.from, e.to);
  let body = e.text.slice(start, end);
  const lines = body.split('\n');
  let had: string | null = null;
  if (lines.length > 2 && openerAlign(lines[0]!) && isCloser(lines[lines.length - 1]!)) {
    had = openerAlign(lines[0]!);
    body = lines.slice(1, -1).join('\n');
  }
  if (!body.trim()) return e;
  return swap(e, start, end, align && align !== had ? `::: ${align}\n${body}\n:::` : body);
}

/** A block of its own after the paragraph the cursor is in. */
export function insertAfter(e: Edit, block: string): Edit {
  const { end } = paragraphs(e.text, e.from, e.to);
  const next = `${end ? '\n\n' : ''}${block}`;
  return { text: e.text.slice(0, end) + next + e.text.slice(end), from: end + next.length, to: end + next.length };
}

export function footnoteAt(e: Edit): Edit {
  const n = 1 + Math.max(0, ...[...e.text.matchAll(/\[\^(\d+)\]/g)].map((m) => Number(m[1])));
  const withMark = e.text.slice(0, e.to) + `[^${n}]` + e.text.slice(e.to);
  const text = `${withMark.replace(/\n+$/, '')}\n\n[^${n}]: `;
  return { text: text + '\n', from: text.length, to: text.length };
}
