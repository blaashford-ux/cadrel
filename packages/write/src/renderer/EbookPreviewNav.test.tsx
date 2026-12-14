// @vitest-environment jsdom
// T3: the ebook preview's selection, structure view and reader text size, drawn for real.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assembleBook } from '../shared/export/assemble';
import { defaultBookDetails } from '../shared/export/model';
import { buildEpubPreview } from '../shared/export/preview';
import { PreviewPane } from './FormatPage';
import { takeWriteRequest } from './writeRequest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SRC = `# One

The first paragraph of the book.

* * *

> A quoted line.

::: stats Aldo
Strength: 9
:::

# Two

Second chapter text.
`;

let host: HTMLDivElement;
let root: Root;
const goToWrite = vi.fn(async () => undefined);
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  goToWrite.mockClear();
  (window as unknown as { cadrelWrite: unknown }).cadrelWrite = { goToWrite, fontLibrary: vi.fn(async () => []), bundledFontPreview: vi.fn(async () => null) };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = async () => {
  const book = assembleBook(SRC, defaultBookDetails({ title: 'T', author: 'A' })).build!;
  const preview = buildEpubPreview(book);
  const onJump = vi.fn();
  await act(async () => root.render(<PreviewPane file="b.md" result={{ preview, errors: [], warnings: [] }} busy={false} focus={{ id: null, n: 0 }} onJump={onJump} onFix={() => undefined} />));
  return { onJump, book };
};
const shadow = () => host.querySelector('.preview-pages')!.shadowRoot!;
const bar = () => host.querySelector('.preview-select')!.textContent!;

describe('ebook preview navigation', () => {
  it('a click on a paragraph, a scene break, a quote or a stat sheet picks that block; Edit in Write hands it to Write', async () => {
    await draw();
    expect(bar()).toContain('Click a paragraph');
    const click = async (sel: string) => act(async () => void (shadow().querySelector(sel) as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await click('#page-chapter1 [data-k="para"]');
    expect(bar()).toContain('Paragraph');
    expect(bar()).toContain('The first paragraph of the book.');
    expect(shadow().querySelectorAll('.epub-sel')).toHaveLength(1);
    await click('#page-chapter1 [data-k="scene"]');
    expect(bar()).toContain('Scene break');
    await click('#page-chapter1 [data-k="quote"]');
    expect(bar()).toContain('Quotation');
    await click('#page-chapter1 [data-k="stats"]');
    expect(bar()).toContain('Stat sheet');
    await click('#page-chapter1 h1.chapter');
    expect(bar()).toContain('Chapter heading');
    await click('#page-chapter2 [data-k="para"]');
    expect(bar()).toContain('Second chapter text.');
    const edit = [...host.querySelectorAll('.preview-select button')].find((b) => b.textContent === 'Edit in Write') as HTMLButtonElement;
    await act(async () => edit.click());
    expect(goToWrite).toHaveBeenCalled();
    expect(takeWriteRequest()).toMatchObject({ file: 'b.md', chapterId: 'chapter2', chapterTitle: 'Two', chapterIndex: 1, block: 0, kind: 'para', quote: 'Second chapter text.' });
  });

  it('the structure view lists the chapters; picking a block selects it and moves the preview to its chapter', async () => {
    const { onJump } = await draw();
    await act(async () => ([...host.querySelectorAll('button')].find((b) => b.textContent === 'Structure') as HTMLButtonElement).click());
    const nav = host.querySelector('nav.structure')!;
    expect(nav.textContent).toContain('One');
    expect(nav.textContent).toContain('Two');
    await act(async () => (nav.querySelectorAll('.structure-head')[0] as HTMLButtonElement).click());
    await act(async () => ([...nav.querySelectorAll('.structure-block')].find((b) => b.textContent!.includes('Stat sheet')) as HTMLButtonElement).click());
    expect(bar()).toContain('Stat sheet');
    expect(onJump).toHaveBeenCalledWith('chapter1');
    expect(shadow().querySelectorAll('.epub-sel')).toHaveLength(1);
  });

  it('the reader text size changes the preview only, and is labelled so', async () => {
    await draw();
    const style = () => shadow().querySelector('style')!.textContent!;
    expect(style()).toContain('zoom: 1;');
    await act(async () => (host.querySelector('button[aria-label="Larger text"]') as HTMLButtonElement).click());
    expect(style()).toContain('zoom: 1.1;');
    expect(host.querySelector('[aria-label^="Reader text size"]')!.getAttribute('title')).toContain('this preview only');
  });
});
