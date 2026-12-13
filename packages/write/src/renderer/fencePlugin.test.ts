// @vitest-environment jsdom
import { Editor, defaultValueCtx, editorViewCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { getMarkdown } from '@milkdown/kit/utils';
import { describe, expect, it } from 'vitest';
import { parseManuscript } from '../shared/export/manuscript';
import { ELEMENTS_MD } from '../shared/export/testing/elementsFixture';
import { encodeElements } from '../shared/fences';
import { alignPlugins } from './alignPlugin';
import { fencePlugins } from './fencePlugin';

const through = async (md: string) => {
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, encodeElements(md));
      ctx.set(editorViewCtx as never, undefined as never);
    })
    .use(commonmark)
    .use(gfm)
    .use(alignPlugins)
    .use(fencePlugins)
    .create();
  return editor.action(getMarkdown());
};

describe('book elements in the editor', () => {
  it('encodes element fences as fenced code and leaves the rest', () => {
    const e = encodeElements('::: stats Hero\nA: 1\n---\nB: 2\n:::\n\n::: center\ntext\n:::\n\n::: page-break\n');
    expect(e).toContain('~~~~cadrel-fence stats Hero\nA: 1\n---\nB: 2\n~~~~\n');
    expect(e).toContain('::: center\ntext\n:::');
    expect(e).toContain('~~~~cadrel-fence page-break\n~~~~\n');
  });

  it('round-trips every element: the saved text reads as the same book', async () => {
    const out = await through(ELEMENTS_MD);
    expect(out).not.toContain('cadrel-fence');
    expect(out).not.toContain('~~~');
    const before = parseManuscript(ELEMENTS_MD);
    const after = parseManuscript(out);
    expect(after.warnings).toEqual(before.warnings);
    expect(after.chapters.map((c) => ({ ...c, words: 0 }))).toEqual(before.chapters.map((c) => ({ ...c, words: 0 })));
  });

  it('is stable: saving twice gives the same text', async () => {
    const once = await through(ELEMENTS_MD);
    expect(await through(once)).toBe(once);
  });

  it('keeps a stat sheet section line from turning the line above it into a heading', async () => {
    const out = await through('# T\n\n::: stats Sheet\nName: Kael\nLevel: 12\n---\nSTR: 18\n:::\n');
    expect(out).toContain('Level: 12\n---\nSTR: 18');
    expect(out).not.toMatch(/^##/m);
  });
});
