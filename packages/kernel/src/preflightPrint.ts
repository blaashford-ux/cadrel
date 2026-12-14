/**
 * Print preflight and the cover link (docs/FORMAT-PLAN.md, F7). Pure rules over facts the computer that laid the book out measures. Like the
 * EPUB rules they say what they measured and what they expected. The limits are named constants; the ones that are KDP's are KDP's as the author
 * of this module knew them and were not re-read from KDP's pages (no network), so the grades are warnings except where the file is plainly wrong
 * (a font that is not embedded; a picture far too coarse to print).
 */
import type { Finding } from './preflight';
import { coverStale, type EditionSpec } from './editionSpec';

export interface PrintImageFact {
  /** Where the picture is used ("chapter 3", the file name). */
  where: string;
  pixelsW: number;
  pixelsH: number;
  /** Size on the page in inches, or null when the layout did not measure it. */
  printedW: number | null;
  printedH: number | null;
  /** The picture has colour in it (false: greyscale or black and white); null when not known. */
  colour: boolean | null;
  /** The picture runs to the edge of the page. */
  fullBleed: boolean;
}
export interface PrintFacts {
  edition: string;
  kind: 'paperback' | 'hardcover' | 'largePrint';
  pages: number | null;
  /** The pages this kind of book may have on this paper, or null when not known. */
  pageLimits: { min: number; max: number } | null;
  colour: 'bw' | 'colour';
  /** Bleed is switched on for the interior. */
  bleed: boolean;
  outerMargin: number;
  gutter: number;
  /** The gutter this page count needs, or null. */
  minGutter: number | null;
  /** Fonts the PDF uses; null when the PDF was not scanned or the scan could not tell. */
  fonts: { name: string; embedded: boolean }[] | null;
  images: PrintImageFact[];
}

/** Pictures below this many pixels per inch at their printed size are called soft (a warning), and below `MIN_DPI` unusable (an error). */
export const PRINT_DPI = 300;
export const MIN_DPI = 150;
/** Text must stay this far inside the trim edge (inches). */
export const SAFETY_MARGIN = 0.25;

const list = (xs: string[], n = 4) => (xs.length > n ? `${xs.slice(0, n).join(', ')} and ${xs.length - n} more` : xs.join(', '));

export function runPrintPreflight(f: PrintFacts): Finding[] {
  const out: Finding[] = [];
  const at = f.edition;
  if (f.fonts === null) out.push({ ruleId: 'print.fonts', grade: 'warning', what: 'Whether the fonts are embedded could not be checked, so this check did not run.', location: at, measured: 'not checked', expected: 'every font embedded' });
  else {
    const loose = f.fonts.filter((x) => !x.embedded).map((x) => x.name);
    if (loose.length) out.push({ ruleId: 'print.fonts', grade: 'error', what: 'Fonts that are not embedded in the PDF; KDP rejects a file whose fonts are missing.', location: at, measured: list(loose), expected: 'every font embedded' });
  }
  const soft: string[] = [];
  const bad: string[] = [];
  for (const i of f.images) {
    if (!i.printedW || !i.printedH) continue;
    const dpi = Math.round(Math.min(i.pixelsW / i.printedW, i.pixelsH / i.printedH));
    if (dpi < MIN_DPI) bad.push(`${i.where} (${dpi} dpi)`);
    else if (dpi < PRINT_DPI) soft.push(`${i.where} (${dpi} dpi)`);
  }
  if (bad.length) out.push({ ruleId: 'print.dpi', grade: 'error', what: 'Pictures too coarse to print well at the size they are printed.', location: at, measured: list(bad), expected: `at least ${PRINT_DPI} dpi (below ${MIN_DPI} is unusable)` });
  if (soft.length) out.push({ ruleId: 'print.dpi', grade: 'warning', what: 'Pictures below 300 dpi at their printed size.', location: at, measured: list(soft), expected: `at least ${PRINT_DPI} dpi` });
  if (f.colour === 'bw') {
    const col = f.images.filter((i) => i.colour === true).map((i) => i.where);
    if (col.length) out.push({ ruleId: 'print.grey', grade: 'warning', what: 'Colour pictures in a black-and-white edition; they print as grey and may lose contrast.', location: at, measured: list(col), expected: 'greyscale pictures, or a colour edition' });
  }
  const bleedImages = f.images.filter((i) => i.fullBleed).map((i) => i.where);
  if (bleedImages.length && !f.bleed) out.push({ ruleId: 'print.bleed', grade: 'warning', what: 'Pictures that run to the edge, but bleed is off, so they will be trimmed short or left with a white edge.', location: at, measured: list(bleedImages), expected: 'bleed on, or the pictures inset' });
  else if (f.bleed && !bleedImages.length) out.push({ ruleId: 'print.bleed', grade: 'suggestion', what: 'Bleed is on but nothing in the book runs to the edge; bleed makes the page larger for no reason.', location: at, measured: 'bleed on, no full-bleed picture', expected: 'bleed only where a picture needs it' });
  if (f.outerMargin < SAFETY_MARGIN) out.push({ ruleId: 'print.margin', grade: 'warning', what: 'The outer margin is inside the safety zone, so text can be cut by the trim.', location: at, measured: `${f.outerMargin} in`, expected: `at least ${SAFETY_MARGIN} in` });
  if (f.minGutter !== null && f.gutter < f.minGutter) out.push({ ruleId: 'print.gutter', grade: 'warning', what: 'The inner margin is smaller than this page count needs; text will run into the binding.', location: at, measured: `${f.gutter} in`, expected: `at least ${f.minGutter} in for ${f.pages ?? 'this many'} pages` });
  if (f.pages !== null && f.pageLimits) {
    if (f.pages < f.pageLimits.min) out.push({ ruleId: 'print.pages', grade: 'error', what: 'The book has too few pages for this kind of book.', location: at, measured: `${f.pages} pages`, expected: `at least ${f.pageLimits.min}` });
    else if (f.pages > f.pageLimits.max) out.push({ ruleId: 'print.pages', grade: 'error', what: 'The book has more pages than this kind of book can have.', location: at, measured: `${f.pages} pages`, expected: `at most ${f.pageLimits.max}` });
  }
  return out;
}

/**
 * Whether the final cover is for the book as it now is: Preflight's cover check and the Cover & Art flag use this one comparison. `cover` is
 * what the cover was made for (its edition reference); `spec` is what the Studio's record now says the book is. Null when the cover is current.
 */
export function coverStaleFinding(cover: { pages: number; trim: string; paper: string } | null, spec: Pick<EditionSpec, 'pages' | 'trim' | 'paper' | 'name'> | null, where = ''): Finding | null {
  if (!spec) return { ruleId: 'cover.stale', grade: 'suggestion', what: 'The Studio has no record of this print edition’s size yet, so the cover cannot be checked against the book. Export the print edition from Write to publish it.', location: where, measured: 'no edition record', expected: 'the edition published from Write' };
  if (!cover) return { ruleId: 'cover.stale', grade: 'warning', what: 'The cover was not made from the book’s size, so its spine may not fit.', location: where, measured: 'a hand-sized cover', expected: `a wrap for ${spec.pages ?? '?'} pages on ${spec.paper} paper at ${spec.trim}` };
  const v = coverStale(cover, spec);
  if (!v.stale) return null;
  return { ruleId: 'cover.stale', grade: 'error', what: 'The cover no longer fits the book: it was made for a different size.', location: where, measured: v.reasons.join('; '), expected: `a wrap for ${spec.pages ?? '?'} pages on ${spec.paper} paper at ${spec.trim}` };
}
