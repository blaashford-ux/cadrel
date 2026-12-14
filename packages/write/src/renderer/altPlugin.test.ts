// @vitest-environment jsdom
import { Editor, defaultValueCtx, editorViewCtx, rootCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { TextSelection } from '@milkdown/kit/prose/state';
import { getMarkdown, $prose } from '@milkdown/kit/utils';
import { afterEach, describe, expect, it } from 'vitest';
import { encodeElements } from '../shared/fences';
import { alignPlugins } from './alignPlugin';
import { altPlugin, picturesNeedingAlt, selectedPicture } from './altPlugin';
import { fencePlugins } from './fencePlugin';

let host: HTMLElement;
afterEach(() => host?.remove());

async function make(md: string) {
  host = document.createElement('div');
  host.className = 'editor-wrap';
  document.body.appendChild(host);
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, host);
      ctx.set(defaultValueCtx, encodeElements(md));
    })
    .use(commonmark)
    .use(alignPlugins)
    .use(fencePlugins)
    .use($prose(() => altPlugin))
    .create();
  const view = editor.action((ctx) => ctx.get(editorViewCtx));
  const into = (needle: string) => {
    let at = -1;
    view.state.doc.descendants((n, pos) => {
      if (at < 0 && n.isText && n.text!.includes(needle)) at = pos + 1;
      return at < 0;
    });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
  };
  return { editor, view, into, md: () => editor.action(getMarkdown()) };
}

const BOOK = '# One\n\nText.\n\n::: image full-page\n![](art:one)\n:::\n\n::: image\n![A crest](art:two)\n:::\n';

describe('T5: the picture description field in Write', () => {
  it('flags the pictures with no description and no others', async () => {
    const { view } = await make(BOOK);
    expect(picturesNeedingAlt(view.state.doc).map((t) => t.node.textContent)).toEqual(['![](art:one)']);
    expect(host.querySelectorAll('.alt-missing')).toHaveLength(1);
    expect(host.querySelector('.alt-missing')!.getAttribute('data-alt-note')).toBe('Needs a description');
  });

  it('shows the field when the cursor is in a picture, and not elsewhere', async () => {
    const { view, into } = await make(BOOK);
    const panel = host.querySelector<HTMLElement>('.alt-panel')!;
    expect(panel.hidden).toBe(true);
    into('Text.');
    expect(panel.hidden).toBe(true);
    into('art:one');
    expect(panel.hidden).toBe(false);
    expect(panel.classList.contains('missing')).toBe(true);
    expect(selectedPicture(view.state)!.alt).toBe('');
    into('art:two');
    expect(panel.classList.contains('missing')).toBe(false);
    expect(panel.querySelector<HTMLInputElement>('.alt-input')!.value).toBe('A crest');
  });

  it('writes what is typed into the manuscript, and clears the flag', async () => {
    const { into, md } = await make(BOOK);
    into('art:one');
    const input = host.querySelector<HTMLInputElement>('.alt-input')!;
    input.value = 'The river at dawn';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(md()).toContain('![The river at dawn](art:one)');
    expect(host.querySelectorAll('.alt-missing')).toHaveLength(0);
  });

  it('“Just decoration” marks the picture and needs no description', async () => {
    const { into, md } = await make(BOOK);
    into('art:one');
    const deco = host.querySelector<HTMLInputElement>('.alt-decorative')!;
    deco.checked = true;
    deco.dispatchEvent(new Event('change', { bubbles: true }));
    expect(md()).toContain('![](art:one "decorative")');
    expect(host.querySelectorAll('.alt-missing')).toHaveLength(0);
    expect(host.querySelector<HTMLInputElement>('.alt-input')!.disabled).toBe(true);
  });
});
