/**
 * Every problem Format shows comes with its fix (FORMAT-PLAN.md): the step that holds the field, or the one change that resolves it.
 * Problems are the plain sentences the export code produces, so this reads them by their wording; a sentence it doesn't know shows no button.
 */
import { DEFAULT_FONT } from '../shared/export/fonts';
import type { BookDetails } from '../shared/export/model';

export type FixStep = 'book' | 'front' | 'back' | 'design' | 'editions' | 'export';
export type Fix = { label: string; step: FixStep } | { label: string; edit: (d: BookDetails) => void };

const RULES: { match: RegExp; fix: Fix | ((m: RegExpMatchArray) => Fix) }[] = [
  // F7: EPUBCheck's own sentences come first, because they quote the file's problem ("could not be found") and would otherwise read as a picture problem
  // F7: the validators (EPUBCheck, the store's rules, accessibility, the print preflight)
  { match: /^EPUBCheck found a problem in “[^”]+”/, fix: { label: 'Go to the chapter', step: 'book' } },
  { match: /^EPUBCheck found a problem/, fix: { label: 'Review the manuscript', step: 'book' } },
  { match: /^EPUBCheck could not run/, fix: { label: 'Export again', step: 'export' } },
  { match: /needs a title|needs an author|no title|no author/i, fix: { label: 'Fill in the title page', step: 'front' } },
  { match: /Choose at least one output/i, fix: { label: 'Choose editions', step: 'editions' } },
  { match: /no chapters to export|Every chapter needs a Heading/i, fix: { label: 'Check the chapter heading level', step: 'book' } },
  { match: /Text before the first Heading/i, fix: { label: 'Review the manuscript', step: 'book' } },
  { match: /chapters? (was|were) excluded/i, fix: { label: 'Review the chapters', step: 'book' } },
  { match: /ha(s|ve) no alt text/i, fix: { label: 'Add the alt text in the manuscript', step: 'book' } },
  { match: /is not approved in Art|could not be found|is not a (readable )?JPEG or PNG/i, fix: { label: 'Review the pictures', step: 'book' } },
  { match: /footnote \[\^/i, fix: { label: 'Fix the footnote in the manuscript', step: 'book' } },
  { match: /Pictures with no alt attribute/i, fix: { label: 'Add the alt text in the manuscript', step: 'book' } },
  { match: /Content documents without a language/i, fix: { label: 'Set the book’s language', step: 'front' } },
  { match: /lacks accessibility metadata|navigation document has no landmarks/i, fix: { label: 'Export again', step: 'export' } },
  { match: /links to another store/i, fix: { label: 'Review the links in the manuscript', step: 'book' } },
  { match: /Pictures larger than .+ (accepts|takes)|The EPUB is larger than .+ accepts/i, fix: { label: 'Review the pictures', step: 'book' } },
  { match: /Large Print edition but the title does not say so/i, fix: { label: 'Add Large Print to the title', step: 'front' } },
  { match: /wants an ISBN for the edition/i, fix: { label: 'Give the edition an ISBN', step: 'editions' } },
  { match: /has no (title|author|language), which .+ requires/i, fix: { label: 'Fill in the title page', step: 'front' } },
  { match: /Fonts that are not embedded in the PDF/i, fix: { label: 'Choose a font', step: 'design' } },
  { match: /Whether the fonts are embedded could not be checked/i, fix: { label: 'Export again', step: 'export' } },
  { match: /Pictures (too coarse|below 300 dpi)/i, fix: { label: 'Review the pictures', step: 'book' } },
  { match: /Colour pictures in a black-and-white edition/i, fix: { label: 'Review the pictures', step: 'book' } },
  { match: /Pictures that run to the edge, but bleed is off|Bleed is on but nothing/i, fix: { label: 'Check the bleed', step: 'editions' } },
  { match: /outer margin is inside the safety zone/i, fix: { label: 'Check the print margins', step: 'design' } },
  { match: /cover image/i, fix: { label: 'Choose a cover', step: 'book' } },
  { match: /Patreon page is switched on, but your profile has no Patreon link/i, fix: { label: 'Switch the Patreon page off', edit: (d) => void (d.back.patreon.enabled = false) } },
  { match: /isn’t a web or email address/i, fix: { label: 'Fix the link', step: 'back' } },
  { match: /heading font “[^”]+” isn’t installed/i, fix: { label: 'Use the body font for headings', edit: (d) => void (d.export.pdf.headingFont = '') } },
  { match: /The font “[^”]+” isn’t installed/i, fix: { label: `Use ${DEFAULT_FONT}`, edit: (d) => void (d.export.pdf.font = DEFAULT_FONT) } },
  { match: /font files for “[^”]+” couldn’t be read/i, fix: { label: 'Choose a font', step: 'design' } },
  { match: /left out of the .+ edition \(a store's edition can't link to another store\)/i, fix: { label: 'Add a link for this store', step: 'back' } },
  { match: /The text links to .+, which an? .+ edition can't carry/i, fix: { label: 'Review the links in the manuscript', step: 'book' } },
  { match: /have the same ISBN/i, fix: { label: 'Give each format its own ISBN', step: 'editions' } },
  { match: /KDP hardcovers need at least|KDP's maximum for hardcovers|doesn't offer a .+ hardcover|offers 8\.25 × 11 in only as a hardcover/i, fix: { label: 'Check the trim size', step: 'editions' } },
  { match: /print tweak on/i, fix: { label: 'Review the print tweaks', step: 'editions' } },
  { match: /output folder/i, fix: { label: 'Change the output folder', step: 'export' } }
];

export function fixFor(message: string): Fix | null {
  for (const r of RULES) {
    const m = message.match(r.match);
    if (m) return typeof r.fix === 'function' ? r.fix(m) : r.fix;
  }
  return null;
}
