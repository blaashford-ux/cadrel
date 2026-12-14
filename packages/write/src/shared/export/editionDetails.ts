import { applyEditions } from './applyEditions';
import type { Channel, Edition, EditionKind } from './editions';
import { applyOverrides } from './layers';
import type { BookDetails } from './model';
import { sanitizeFileName } from './outputs';

/** What a build needs to know about the edition it is for. */
export interface EditionTarget {
  id: string;
  name: string;
  kind: EditionKind;
  channel: Channel;
  largePrint: boolean;
  hardcover: boolean;
}

export const targetOf = (e: Edition): EditionTarget => ({ id: e.id, name: e.name, kind: e.kind, channel: e.channel, largePrint: e.kind === 'largePrint', hardcover: e.kind === 'hardcover' });

/** What a large print edition sets unless the edition's own overrides say otherwise: 16 pt type and looser leading, no hyphenation. */
export const LARGE_PRINT = { fontSize: 16, lineHeight: 1.5, hyphenate: false } as const;

/**
 * The Book's details as one edition makes them: the edition's overrides over the Book, then the edition's own trim, paper, bleed and ISBN,
 * and (for large print) the large-print type. The result makes only this edition's file.
 */
export function detailsForEdition(base: BookDetails, e: Edition): BookDetails {
  const d = applyOverrides(base, e.overrides);
  applyEditions(d, [e]);
  if (e.isbn.trim()) d.copyright.isbn = e.isbn.trim();
  if (e.kind === 'largePrint') {
    const own = (p: string) => Object.prototype.hasOwnProperty.call(e.overrides, p);
    if (!own('export.pdf.fontSize')) d.export.pdf.fontSize = Math.max(d.export.pdf.fontSize, LARGE_PRINT.fontSize);
    if (!own('export.pdf.lineHeight')) d.export.pdf.lineHeight = Math.max(d.export.pdf.lineHeight, LARGE_PRINT.lineHeight);
    if (!own('export.pdf.hyphenate')) d.export.pdf.hyphenate = LARGE_PRINT.hyphenate;
  }
  return d;
}

/**
 * One file name per edition. A kind with a single edition keeps its plain name (`<Title> - Ebook.epub`); a kind with several names each
 * after its edition (`<Title> - Kindle eBook.epub`), so nothing is overwritten. Names that still collide get a number.
 */
export function editionFileNames(editions: readonly Edition[], title: string, plain: (kind: 'epub' | 'pdf' | 'docx') => string): Map<string, string> {
  const ext = (e: Edition) => (e.kind === 'ebook' ? 'epub' : e.kind === 'word' ? 'docx' : 'pdf');
  const count = new Map<string, number>();
  for (const e of editions) count.set(ext(e), (count.get(ext(e)) ?? 0) + 1);
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const e of editions) {
    let name = count.get(ext(e))! > 1 ? `${sanitizeFileName(title)} - ${sanitizeFileName(e.name)}.${ext(e)}` : plain(ext(e));
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${sanitizeFileName(title)} - ${sanitizeFileName(e.name)} ${n}.${ext(e)}`;
    used.add(name.toLowerCase());
    out.set(e.id, name);
  }
  return out;
}
