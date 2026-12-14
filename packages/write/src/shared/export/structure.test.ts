import { describe, expect, it } from 'vitest';
import { assembleBook } from './assemble';
import { buildEpubPreview } from './preview';
import { buildPrintHtml } from './printHtml';
import { defaultBookDetails } from './model';
import { outline, writeTarget, blockText, BLOCK_NAME } from './structure';
import { specFixtureDetails, specFixtureMd } from './testing/specFixture';

const ALL = `# One

First paragraph here.

### A subhead

* * *

> A quoted line.

* an item
* another

\`\`\`
code here
\`\`\`

::: stats Aldo
Strength: 9
:::

::: system
Level up
:::

::: texts
Mira: hello there
Kael: hi
:::

::: letter
Dear you
:::

::: verse
A line of verse
:::

![A map](art:map-1)

::: page-break

::: space 2
`;

describe('structure and block ids', () => {
  const book = assembleBook(ALL, defaultBookDetails({ title: 'T', author: 'A' })).build!;
  it('names and reads every block kind', () => {
    const o = outline(book.chapters)[0]!;
    const kinds = new Set(o.blocks.map((b) => b.kind));
    for (const k of ['heading', 'para', 'sub', 'scene', 'quote', 'list', 'code', 'stats', 'box', 'texts', 'letter', 'verse']) expect(kinds.has(k as never), k).toBe(true);
    for (const b of o.blocks) expect(BLOCK_NAME[b.kind]).toBeTruthy();
    expect(o.blocks.find((b) => b.kind === 'para')!.text).toBe('First paragraph here.');
    expect(o.blocks.find((b) => b.kind === 'texts')!.text).toContain('Mira hello there');
    expect(o.blocks.find((b) => b.kind === 'verse')!.text).toContain('A line of verse');
  });
  it('the ebook preview marks every top-level block that draws something with its place and kind', () => {
    const html = buildEpubPreview(book).pages.find((p) => p.kind === 'chapter')!.html;
    const marked = [...html.matchAll(/data-b="(\d+)" data-k="(\w+)"/g)].map((m) => [Number(m[1]), m[2]]);
    for (const [i, b] of book.chapters[0]!.blocks.entries()) {
      if (b.t === 'pagebreak' || b.t === 'space' || b.t === 'image') continue; // these draw nothing here (a picture whose file is missing is left out)
      expect(marked.some(([n, k]) => n === i && k === b.t), `${i} ${b.t}`).toBe(true);
    }
    // nested paragraphs (inside a quote or list) are not top-level blocks and carry no id
    expect(marked.length).toBeLessThanOrEqual(book.chapters[0]!.blocks.length);
  });
  it('the print HTML carries the same marks, one per block, with no id on footnote or epigraph text', () => {
    const d = specFixtureDetails();
    const fx = assembleBook(specFixtureMd({ longWords: 50 }), d).build!;
    const html = buildPrintHtml(fx, { trimKey: '5.5x8.5', gutter: 0.375, outer: 0.5, top: 0.75, bottom: 0.75 }, { fontCss: '' });
    const ids = [...html.matchAll(/data-b="(\d+)"/g)].length;
    expect(ids).toBeGreaterThan(10);
    // a chapter's marks run from 0 up, once each: nothing from an epigraph or a footnote repeats a number
    const first = html.slice(html.indexOf('id="chapter1"'), html.indexOf('id="chapter2"'));
    const nums = [...first.matchAll(/data-b="(\d+)"/g)].map((m) => Number(m[1]));
    expect(nums.length).toBeGreaterThan(0);
    expect(new Set(nums).size).toBe(nums.length);
  });
  it('a write target finds the chapter and the words to look for', () => {
    const t = writeTarget(book.chapters, book.chapters[0]!.id, 0)!;
    expect(t).toMatchObject({ chapterIndex: 0, kind: 'para', quote: 'First paragraph here.' });
    expect(writeTarget(book.chapters, book.chapters[0]!.id, -1)).toMatchObject({ kind: 'heading', quote: 'One' });
    expect(writeTarget(book.chapters, 'nope', 0)).toBeNull();
    expect(blockText({ t: 'scene' })).toBe('');
  });
});
