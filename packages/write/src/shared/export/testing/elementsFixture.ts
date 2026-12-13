/** A manuscript with every F2 element, and a tiny picture port, shared by the round-trip and exit tests. */
import type { ImagePort } from '../images';

// a valid 8x6 PNG
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAYAAAAmBp4PAAAAEklEQVR4nGP8z8Dwn4EIwDiqEAAxvgIB7YdkpwAAAABJRU5ErkJggg==', 'base64'));

export const ELEMENTS_MD = `# Book One: Wake

::: subtitle
The first night
:::

::: epigraph
The road goes ever on.

— An old song
:::

Plain opening paragraph with a note.[^1] More text follows.

::: no-indent
This paragraph has no first-line indent.
:::

::: stats Hero Sheet
Name: Kael
Level: 12
---
STR: 18
Note without a key
:::

::: system
**Quest updated:** Find the key.
:::

::: notice
Server maintenance at dawn.
:::

::: texts
Mira: where are you
Kael: on my way
Mira: hurry
:::

::: letter
Dear Kael,

Come home.
:::

::: handwritten
Don't trust him.
:::

::: verse
Roses are red
  Violets are blue
:::

::: image full-page
![A map of the valley](art:map-1)
:::

![A small portrait](art:portrait-1)

::: center
::: verse
Centred line
:::
:::

::: space 2
:::

::: page-break

Final paragraph of chapter one.

[^1]: The first footnote, with *emphasis*.

::: part
# Part Two

The war begins.
:::

# Chapter 2: After

::: epigraph
Short quote.
:::

More story.
`;

export const fixturePort = (opts: { unapproved?: string[]; missing?: string[] } = {}): ImagePort => ({
  async find(src) {
    const id = src.replace(/^art:/, '');
    if (opts.missing?.includes(id) || id === 'gone') return { ok: false, reason: 'missing' };
    return { ok: true, file: { mime: 'image/png', bytes: PNG, version: 2, approved: !opts.unapproved?.includes(id), label: id } };
  }
});
