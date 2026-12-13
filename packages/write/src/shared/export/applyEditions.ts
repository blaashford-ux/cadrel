import { isPrint, outputsFromEditions, type Edition } from './editions';
import type { BookDetails } from './model';

/** The Book's details with its outputs and page sizes following a list of editions (the export code still reads these fields). */
export function applyEditions(d: BookDetails, editions: readonly Edition[]): void {
  d.export.outputs = outputsFromEditions(editions);
  const print = editions.find((e) => isPrint(e.kind) && e.trim);
  if (print) d.export.pdf.trim = print.trim;
  const word = editions.find((e) => e.kind === 'word' && e.trim);
  if (word) d.export.docx.trim = word.trim;
}
