import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib';

/** What a print-ready PDF says about itself: its boxes, its title and author, who made it. Nothing here depends on the time, so the same book gives the same bytes. */
export interface PrintFacts {
  /** Trim size in inches. */
  trimWidth: number;
  trimHeight: number;
  /** Bleed in inches on the top, foot and outer edge; 0 for none. */
  bleed: number;
  title: string;
  author: string;
  /** BCP 47 language of the text. */
  language: string;
  /** e.g. "Cadrel Write 0.8.5". */
  producer: string;
  subject?: string;
}

const PT = 72;
const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Writes the page boxes and the document information into `doc`. Every page gets a MediaBox (trim plus bleed) and a TrimBox (the finished
 * page); a book with bleed also gets a BleedBox. The first page is a right-hand page, so the bleed is on the right of an odd page and on the
 * left of an even one. No crop marks are drawn. The document has no creation date: a date would make two exports of one book differ.
 */
export function applyPrintFacts(doc: PDFDocument, f: PrintFacts): void {
  const bl = f.bleed * PT;
  const tw = f.trimWidth * PT;
  const th = f.trimHeight * PT;
  const mediaW = round(tw + bl);
  const mediaH = round(th + 2 * bl);
  doc.getPages().forEach((page, i) => {
    const recto = i % 2 === 0;
    page.setMediaBox(0, 0, mediaW, mediaH);
    page.setCropBox(0, 0, mediaW, mediaH);
    const x0 = recto ? 0 : bl;
    page.setTrimBox(round(x0), round(bl), round(tw), round(th));
    if (bl > 0) page.setBleedBox(0, 0, mediaW, mediaH);
  });
  doc.setTitle(f.title);
  doc.setAuthor(f.author);
  doc.setProducer(f.producer);
  doc.setCreator(f.producer);
  if (f.subject) doc.setSubject(f.subject);
  doc.catalog.set(PDFName.of('Lang'), PDFString.of(f.language || 'en'));
  doc.catalog.set(PDFName.of('ViewerPreferences'), doc.context.obj({ DisplayDocTitle: true }));
}

/**
 * Takes the annotations out of `doc`: Chromium makes one of every link, footnote numbers included, and KDP reports each as "non-printable markup".
 * With `keepWebLinks` the web addresses stay clickable. Links inside the book always go, since their targets do not survive the chunks being joined.
 * Done before the pages are copied, so nothing of them is left in the finished file. What is printed does not change.
 */
export function cleanAnnotations(doc: PDFDocument, keepWebLinks: boolean): void {
  const isWeb = (a: PDFDict) => {
    const uri = a.lookupMaybe(PDFName.of('A'), PDFDict)?.lookup(PDFName.of('URI'));
    return uri instanceof PDFString && /^(https?|mailto):/i.test(uri.asString());
  };
  for (const page of doc.getPages()) {
    const all = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    const kept = keepWebLinks && all ? all.asArray().filter((ref) => isWeb(doc.context.lookup(ref, PDFDict))) : [];
    if (kept.length) page.node.set(PDFName.of('Annots'), doc.context.obj(kept));
    else page.node.delete(PDFName.of('Annots'));
  }
}

/** An empty document that sets no date or producer of its own (pdf-lib would stamp the time). */
export const newPrintDocument = (): Promise<PDFDocument> => PDFDocument.create({ updateMetadata: false });
