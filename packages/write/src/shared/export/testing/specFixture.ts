/**
 * The permanent fixture manuscript of the typesetting spec (section 13): everything it lists, in one book.
 * Used by the print, EPUB and audit tests. `SPEC_FEATURES` names each item and where the manuscript holds it.
 */
import { defaultBookDetails, type BookDetails } from '../model';
import { prose } from './prose';

export interface SpecFeature {
  id: string;
  /** Section of the spec this covers. */
  spec: string;
  what: string;
}

export const SPEC_FEATURES: SpecFeature[] = [
  { id: 'short-chapter', spec: '13', what: 'a chapter of a few lines' },
  { id: 'long-chapter', spec: '13', what: 'a chapter long enough to cross many pages (about 9,000 words)' },
  { id: 'short-paragraphs', spec: '13', what: 'one-word and one-line paragraphs' },
  { id: 'long-paragraph', spec: '13', what: 'a paragraph of about 400 words' },
  { id: 'emphasis', spec: '13', what: 'italics, bold and both together' },
  { id: 'punctuation', spec: '13', what: 'em and en dashes, curly quotes, ellipses, non-breaking spaces, unicode punctuation' },
  { id: 'long-heading', spec: '13', what: 'a chapter title of 14 words' },
  { id: 'short-heading', spec: '13', what: 'a chapter title of one word' },
  { id: 'scene-breaks', spec: '13', what: 'scene breaks, including two in quick succession' },
  { id: 'drop-cap', spec: '13', what: 'chapter openers whose first letters are a capital, a quote and a long word' },
  { id: 'block-quote', spec: '13', what: 'a block quotation of two paragraphs' },
  { id: 'lists', spec: '13', what: 'a bulleted and a numbered list' },
  { id: 'verse', spec: '13', what: 'a verse block with indented lines' },
  { id: 'picture', spec: '13', what: 'pictures with a caption and alt text, and one with no alt text' },
  { id: 'footnotes', spec: '13', what: 'footnotes, one of them long' },
  { id: 'front-matter', spec: '13', what: 'dedication, epigraph, copyright, contents' },
  { id: 'back-matter', spec: '13', what: 'also by, about the author, links' },
  { id: 'hyphenation', spec: '13', what: 'long words that need hyphenating' },
  { id: 'unusual-glyphs', spec: '13', what: 'characters the bundled body fonts do not hold (CJK, a snowman, crossed swords)' },
  { id: 'accents', spec: '13', what: 'accented and ligature-prone words' },
  { id: 'elements', spec: '13', what: 'stats, system, texts, letter, handwritten' }
];

const HYPHEN_WORDS = 'The extraordinarily uncharacteristic internationalisation of the incomprehensible electroencephalogram administration was, nevertheless, unquestionably noticeable to the representatives of the disproportionately overwhelmed parliamentary subcommittee.';
const GLYPHS = 'Odd marks: 猫 ☃ ⚔ and the word naïve, café, façade, Zoë, señor, über, fluffy office affinity fjord.';
const LONG_PARA = prose(401, 420).replace(/\n\n/g, ' ');

export function specFixtureMd(opts: { longWords?: number } = {}): string {
  const long = opts.longWords ?? 9000;
  return `# One

“Ready?” Kael asked.

No.

Yes.

*Italic*, **bold**, ***both***, and ~~nothing~~.[^1]

* * *

* * *

“Quoted opening,” she said — then paused… and the price was 10–20 coins, or 5 gold.

${HYPHEN_WORDS}

${GLYPHS}

[^1]: A short note.

# Two: The Chapter With a Title That Runs On And On Through Fourteen Words Before It Finally Stops

“Opening quote chapter,” he said. ${prose(402, 60).replace(/\n\n/g, ' ')}

> The first paragraph of a quotation, long enough to wrap onto a second line so the quote block has some body.
>
> The second paragraph of the same quotation.

- A bullet with a few words
- A second bullet
- A third bullet that runs long enough to wrap onto a second line of the page

1. First numbered point
2. Second numbered point

::: verse
The wind came down the hill
  and found the sleeping town
    and lifted every roof
:::

${LONG_PARA}

![A small portrait of the king](art:portrait-1)

*Figure one: the king, as remembered.*

![](art:map-1)

::: stats Hero Sheet
Name: Kael
Level: 12
---
STR: 18
Strength: 18
:::

::: system
**Quest updated:** Find the key.
:::

::: texts
Mira: where are you
Kael: on my way
Mira: hurry
:::

::: letter
Dear Kael,

Come home before the snow.

Mira
:::

::: handwritten
Don't trust him.
:::

Extraordinarily long closing paragraph of the chapter. ${prose(403, 80).replace(/\n\n/g, ' ')}[^2]

[^2]: A long note: ${prose(405, 140).replace(/\n\n/g, ' ')}

# Three

${prose(404, long)}

# Four

Short.
`;
}

export function specFixtureDetails(): BookDetails {
  const d = defaultBookDetails({ title: 'The Spec Fixture', author: 'A. Author', year: 2031 });
  d.subtitle = 'A book that uses everything';
  d.dedication = { enabled: true, text: 'For everyone who counts widows.' };
  d.epigraph = { enabled: true, text: 'The road goes ever on.', attribution: 'An old song' };
  d.back.about = { enabled: true, heading: 'About the author', text: 'A. Author writes fixtures.' };
  d.back.alsoBy = { enabled: true, heading: 'Also by A. Author', items: [{ title: 'The Other Fixture', url: 'https://example.com/other', blurb: 'A shorter book.' }] };
  d.back.links = { enabled: true, heading: 'CONTINUE THE STORY', intro: 'More at:', items: [{ label: 'Website', url: 'https://example.com' }] };
  return d;
}
