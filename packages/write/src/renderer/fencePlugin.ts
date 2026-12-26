import { commandsCtx } from '@milkdown/kit/core';
import type { EditorState, Transaction } from '@milkdown/kit/prose/state';
import { $command, $nodeSchema, $remark } from '@milkdown/kit/utils';
import { FENCE_LANG, isVoidElement, type ElementName } from '../shared/fences';

/**
 * Book elements (stat sheets, system messages, text messages, letters, verse, pictures, part pages, page breaks...) in the formatted
 * editor. The file's `::: name` fences are handed to the editor as fenced code (`encodeElements`), so their text arrives exactly as typed;
 * this reads those code blocks as `fence` nodes (drawn as a labelled, styled box whose text is edited as it is written) and writes the
 * `::: name` fences back. Unknown names never get here: they stay ordinary text.
 */

interface Mdast {
  type: string;
  lang?: string | null;
  meta?: string | null;
  value?: string;
  children?: Mdast[];
  [k: string]: unknown;
}

const LABELS: Record<string, string> = {
  stats: 'Stat sheet',
  system: 'System message',
  notice: 'Notification',
  texts: 'Text messages',
  letter: 'Letter',
  handwritten: 'Handwritten note',
  verse: 'Verse',
  image: 'Picture',
  part: 'Part page',
  subtitle: 'Chapter subtitle',
  epigraph: 'Epigraph',
  'no-indent': 'No indent',
  'page-break': 'Page break',
  space: 'Extra space'
};
export const elementLabel = (name: string, arg: string): string => `${LABELS[name] ?? name}${arg ? ` · ${arg === '{none}' ? 'no title' : arg}` : ''}`;

export const fenceRemark = $remark('cadrel-element-fences', () => () => (tree: unknown) => {
  const walk = (n: Mdast) => {
    if (!n.children) return;
    n.children = n.children.map((c) => {
      if (c.type === 'code' && c.lang === FENCE_LANG) {
        const words = (c.meta ?? '').trim().split(/\s+/);
        return { type: 'cadrelFence', name: words[0] ?? '', arg: words.slice(1).join(' '), value: c.value ?? '' };
      }
      walk(c);
      return c;
    });
  };
  walk(tree as Mdast);
});

const attrsOf = (dom: HTMLElement) => ({ name: dom.dataset.fence ?? '', arg: dom.dataset.arg ?? '' });

/** An element with a body (its text is edited as written). */
export const fenceSchema = $nodeSchema('cadrelFence', () => ({
  content: 'text*',
  marks: '',
  group: 'block',
  code: true,
  defining: true,
  isolating: true,
  attrs: { name: { default: 'verse' }, arg: { default: '' } },
  parseDOM: [{ tag: 'div[data-fence]', preserveWhitespace: 'full' as const, getAttrs: (dom) => attrsOf(dom as HTMLElement) }],
  toDOM: (node) => ['div', { 'data-fence': String(node.attrs.name), 'data-arg': String(node.attrs.arg), 'data-label': elementLabel(String(node.attrs.name), String(node.attrs.arg)), class: `md-fence md-fence-${node.attrs.name}` }, 0],
  parseMarkdown: {
    match: (n) => n.type === 'cadrelFence' && !isVoidElement(String(n.name)),
    runner: (state, node, type) => {
      state.openNode(type, { name: node.name as string, arg: node.arg as string });
      if (node.value) state.addText(node.value as string);
      state.closeNode();
    }
  },
  toMarkdown: {
    match: (node) => node.type.name === 'cadrelFence',
    runner: (state, node) => {
      const arg = String(node.attrs.arg);
      state.addNode('html', undefined, `::: ${node.attrs.name}${arg ? ` ${arg}` : ''}\n${node.textContent}\n:::`);
    }
  }
}));

/** An element with no body: a page break or extra space. */
export const fenceVoidSchema = $nodeSchema('cadrelFenceVoid', () => ({
  group: 'block',
  atom: true,
  selectable: true,
  attrs: { name: { default: 'page-break' }, arg: { default: '' } },
  parseDOM: [{ tag: 'div[data-fence-void]', getAttrs: (dom) => ({ name: (dom as HTMLElement).dataset.fenceVoid ?? 'page-break', arg: (dom as HTMLElement).dataset.arg ?? '' }) }],
  toDOM: (node) => ['div', { 'data-fence-void': String(node.attrs.name), 'data-arg': String(node.attrs.arg), 'data-label': elementLabel(String(node.attrs.name), String(node.attrs.arg)), class: `md-fence-void md-fence-${node.attrs.name}` }],
  parseMarkdown: {
    match: (n) => n.type === 'cadrelFence' && isVoidElement(String(n.name)),
    runner: (state, node, type) => {
      state.addNode(type, { name: node.name as string, arg: node.arg as string });
    }
  },
  toMarkdown: {
    match: (node) => node.type.name === 'cadrelFenceVoid',
    runner: (state, node) => {
      const arg = String(node.attrs.arg);
      state.addNode('html', undefined, `::: ${node.attrs.name}${arg ? ` ${arg}` : ''}`);
    }
  }
}));

/** What the Insert menu and the slash commands offer, with the starter text each one gets. */
export const INSERTABLE: { name: ElementName; label: string; arg?: string; body: string; hint: string }[] = [
  { name: 'stats', label: 'Stat sheet', arg: 'Character', body: 'Name: \nLevel: 1\n---\nSTR: 10\nDEX: 10', hint: 'Key: Value lines; a --- line starts a new section' },
  { name: 'system', label: 'System message', body: 'Quest updated.', hint: 'A game or system message; words after ::: system title the box' },
  { name: 'notice', label: 'Notification', body: 'Notice.', hint: 'A notice or alert; words after ::: notice title the box' },
  { name: 'texts', label: 'Text messages', body: 'Her: hello\nHim: hi', hint: 'Name: message, one line each. “You” or “Me” is shown on the right' },
  { name: 'letter', label: 'Letter', body: 'Dear …', hint: 'A letter, set apart' },
  { name: 'handwritten', label: 'Handwritten note', body: 'A note.', hint: 'A handwritten note' },
  { name: 'verse', label: 'Verse', body: 'First line\n  Indented line', hint: 'Line breaks kept; blank line between stanzas' },
  { name: 'image', label: 'Picture', arg: 'full-page', body: '![Describe the picture](art:asset-id)', hint: 'An Art picture: art:<asset id>, with alt text' },
  { name: 'part', label: 'Part page', body: '# Part One', hint: 'A page of its own for a part title' },
  { name: 'subtitle', label: 'Chapter subtitle', body: 'A subtitle', hint: 'Directly under a chapter heading' },
  { name: 'epigraph', label: 'Epigraph', body: 'A quotation.\n\n— Author', hint: 'Directly under a chapter heading' },
  { name: 'no-indent', label: 'No indent', body: 'This paragraph has no first-line indent.', hint: 'Turns the first-line indent off' },
  { name: 'page-break', label: 'Page break', body: '', hint: 'Starts a new page' },
  { name: 'space', label: 'Extra space', arg: '2', body: '', hint: 'Blank lines (1 to 12)' }
];

/** Puts a new element after the block the cursor is in. */
export const insertElementCommand = $command('InsertElement', (ctx) => (name?: ElementName) => (state: EditorState, dispatch?: (tr: Transaction) => void) => {
  const def = INSERTABLE.find((i) => i.name === name);
  if (!def) return false;
  const node = isVoidElement(def.name)
    ? fenceVoidSchema.type(ctx).create({ name: def.name, arg: def.arg ?? '' })
    : fenceSchema.type(ctx).create({ name: def.name, arg: def.arg ?? '' }, def.body ? state.schema.text(def.body) : undefined);
  if (!dispatch) return true;
  const $to = state.selection.$to;
  const at = $to.depth > 0 ? $to.after(1) : $to.pos;
  dispatch(state.tr.insert(at, node).scrollIntoView());
  return true;
});

export const fencePlugins = [fenceRemark, fenceSchema, fenceVoidSchema, insertElementCommand].flat();
