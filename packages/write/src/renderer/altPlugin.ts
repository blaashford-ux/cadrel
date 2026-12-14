import type { Node as PmNode } from '@milkdown/kit/prose/model';
import { NodeSelection, Plugin, PluginKey, type EditorState } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { findImage, needsAlt, withAlt } from '../shared/imageAlt';

/**
 * Picture descriptions in the editor (typesetting plan T5). A picture with no description is outlined, with a note, so it can't be missed;
 * click into it (an ::: image element) or select it (a picture in a paragraph) and a small box under the page asks for its description, with a
 * "just decoration" switch. What is typed is written into the manuscript text itself (`![description](source)`), so the exports read it.
 */
export const altKey = new PluginKey('cadrel-alt');

interface Target {
  /** Position of the node that holds the picture. */
  pos: number;
  node: PmNode;
  alt: string;
  decorative: boolean;
  needs: boolean;
}

const isImageFence = (n: PmNode) => n.type.name === 'cadrelFence' && n.attrs.name === 'image';

function describe(node: PmNode, pos: number): Target | null {
  if (isImageFence(node)) {
    const img = findImage(node.textContent);
    if (!img) return null;
    return { pos, node, alt: img.alt, decorative: !img.alt.trim() && /^decorative$/i.test(img.title.trim()), needs: needsAlt(img) };
  }
  if (node.type.name === 'image') {
    const alt = String(node.attrs.alt ?? '');
    const title = String(node.attrs.title ?? '');
    return { pos, node, alt, decorative: !alt.trim() && /^decorative$/i.test(title.trim()), needs: needsAlt({ alt, title }) };
  }
  return null;
}

/** Every picture in the document that needs a description. */
export function picturesNeedingAlt(doc: PmNode): Target[] {
  const out: Target[] = [];
  doc.descendants((node, pos) => {
    const t = describe(node, pos);
    if (t?.needs) out.push(t);
    return !isImageFence(node);
  });
  return out;
}

/** The picture the selection is in or on. */
export function selectedPicture(state: EditorState): Target | null {
  const { selection } = state;
  if (selection instanceof NodeSelection) {
    const t = describe(selection.node, selection.from);
    if (t) return t;
  }
  const $from = selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d);
    if (isImageFence(n)) return describe(n, $from.before(d));
  }
  return null;
}

/** Writes a new description (or the decoration mark) into the picture. Returns false if there is nothing to change. */
export function setPictureAlt(view: EditorView, target: Target, alt: string, decorative: boolean): boolean {
  const { state } = view;
  const node = state.doc.nodeAt(target.pos);
  if (!node) return false;
  if (isImageFence(node)) {
    const next = withAlt(node.textContent, alt, decorative);
    if (next === node.textContent) return false;
    const from = target.pos + 1;
    view.dispatch(state.tr.replaceWith(from, from + node.content.size, next ? state.schema.text(next) : []));
    return true;
  }
  if (node.type.name === 'image') {
    view.dispatch(state.tr.setNodeMarkup(target.pos, undefined, { ...node.attrs, alt: decorative ? '' : alt, title: decorative ? 'decorative' : /^decorative$/i.test(String(node.attrs.title ?? '')) ? '' : node.attrs.title }));
    return true;
  }
  return false;
}

function panel(view: EditorView) {
  const host = (view.dom.closest('.editor-wrap') as HTMLElement | null) ?? view.dom.parentElement!;
  const el = document.createElement('div');
  el.className = 'alt-panel';
  el.hidden = true;
  el.innerHTML = '<label>Picture description <input type="text" class="alt-input" placeholder="Describe the picture for someone who can’t see it" /></label><label class="alt-deco"><input type="checkbox" class="alt-decorative" /> Just decoration</label>';
  host.appendChild(el);
  return el;
}

export const altPlugin = new Plugin({
  key: altKey,
  props: {
    decorations(state) {
      const decos = picturesNeedingAlt(state.doc).map((t) => Decoration.node(t.pos, t.pos + t.node.nodeSize, { class: 'alt-missing', 'data-alt-note': 'Needs a description' }));
      return decos.length ? DecorationSet.create(state.doc, decos) : null;
    }
  },
  view(view) {
    const el = panel(view);
    const input = el.querySelector<HTMLInputElement>('.alt-input')!;
    const deco = el.querySelector<HTMLInputElement>('.alt-decorative')!;
    let current: Target | null = null;
    const apply = () => {
      const t = current;
      if (!t) return;
      const state = view.state;
      const fresh = selectedPicture(state);
      if (fresh) current = fresh;
      if (current) setPictureAlt(view, current, input.value, deco.checked);
    };
    input.addEventListener('input', apply);
    deco.addEventListener('change', () => {
      input.disabled = deco.checked;
      apply();
    });
    const sync = (state: EditorState) => {
      const t = selectedPicture(state);
      current = t;
      el.hidden = !t || !view.editable;
      if (!t) return;
      if (document.activeElement !== input) input.value = t.alt;
      deco.checked = t.decorative;
      input.disabled = t.decorative;
      el.classList.toggle('missing', t.needs);
    };
    sync(view.state);
    return {
      update: (v) => sync(v.state),
      destroy: () => el.remove()
    };
  }
});
