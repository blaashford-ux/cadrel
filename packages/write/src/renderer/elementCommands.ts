// What the right-click menu does with book elements (docs/UX-PLAN.md step 25). Elements are made from the words already there, and turning one
// back gives those words again: the text goes through the editor's own Markdown reader and writer, so bold, links and footnotes survive.
import { parserCtx, serializerCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { ElementName } from '../shared/fences';
import { fenceSchema } from './fencePlugin';
import { lineAt } from '../shared/messageLines';

/** Kinds that print a title. */
export const TITLED = ['stats', 'system', 'notice', 'texts', 'letter', 'handwritten'] as const;
export type TitledKind = (typeof TITLED)[number];
export const isTitled = (name: string): name is TitledKind => (TITLED as readonly string[]).includes(name);
/** The title word that means "none here", for an element whose kind has a usual title. */
export const NO_TITLE = '{none}';
/** In these a line is an entry, so a blank line between paragraphs is not wanted. */
const BY_LINE = ['texts', 'stats', 'verse'];

export interface ElementHere {
  pos: number;
  name: string;
  arg: string;
  /** The words inside, and the line of them under the pointer. */
  body: string;
  line: number;
}

export function setElementBody(view: EditorView, pos: number, body: string): void {
  const node = view.state.doc.nodeAt(pos);
  if (!node || !body) return;
  view.dispatch(view.state.tr.replaceWith(pos + 1, pos + 1 + node.content.size, view.state.schema.text(body)));
}

/** Makes the selected words a link; an empty address takes the link off. */
export function setLink(view: EditorView, href: string): void {
  const { from, to } = view.state.selection;
  const link = view.state.schema.marks.link;
  if (!link || from === to) return;
  const tr = view.state.tr.removeMark(from, to, link);
  view.dispatch(href ? tr.addMark(from, to, link.create({ href })) : tr);
}

export function elementAt(view: EditorView, x: number, y: number): ElementHere | null {
  const at = view.posAtCoords({ left: x, top: y });
  if (!at) return null;
  const $pos = view.state.doc.resolve(at.pos);
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (node.type.name === 'cadrelFence') return { pos: $pos.before(d), name: String(node.attrs.name), arg: String(node.attrs.arg), body: node.textContent, line: lineAt(node.textContent, at.pos - $pos.start(d)) };
  }
  return null;
}

/** Makes the whole paragraphs the selection touches into one element. */
export function makeElement(ctx: Ctx, view: EditorView, name: ElementName): boolean {
  const { doc, selection } = view.state;
  const { $from, $to } = selection;
  if ($from.depth === 0) return false;
  const start = $from.before(1);
  // a selection ending at the very start of the next paragraph (a triple click) does not take it
  const end = $to.depth === 0 ? $to.pos : $to.parentOffset === 0 && $to.pos > $from.pos && $to.index(0) > $from.index(0) ? $to.before(1) : $to.after(1);
  const blocks: PmNode[] = [];
  let holdsElement = false;
  doc.slice(start, end).content.forEach((n) => {
    holdsElement ||= n.type.name.startsWith('cadrelFence') || n.type.name === 'hr';
    blocks.push(n);
  });
  if (holdsElement) return false;
  let body = ctx.get(serializerCtx)(doc.type.create(null, blocks)).trim();
  if (BY_LINE.includes(name)) body = body.replace(/\n{2,}/g, '\n');
  if (!body) return false;
  view.dispatch(view.state.tr.replaceWith(start, end, fenceSchema.type(ctx).create({ name, arg: '' }, view.state.schema.text(body))).scrollIntoView());
  return true;
}

export function unwrapElement(ctx: Ctx, view: EditorView, pos: number): void {
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  let body = node.textContent;
  if (BY_LINE.includes(String(node.attrs.name))) body = body.split('\n').filter((l) => l.trim()).join('\n\n');
  const words = ctx.get(parserCtx)(body);
  view.dispatch(view.state.tr.replaceWith(pos, pos + node.nodeSize, words.content).scrollIntoView());
}

export function changeElement(view: EditorView, pos: number, patch: { name?: ElementName; arg?: string }): void {
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  const name = patch.name ?? String(node.attrs.name);
  view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { name, arg: patch.arg ?? (isTitled(name) ? node.attrs.arg : '') }));
}

export function removeElement(view: EditorView, pos: number): void {
  const node = view.state.doc.nodeAt(pos);
  if (node) view.dispatch(view.state.tr.delete(pos, pos + node.nodeSize));
}
