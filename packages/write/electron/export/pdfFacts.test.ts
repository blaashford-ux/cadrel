import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { applyPrintFacts, newPrintDocument } from './pdfFacts';

async function doc(pages: number) {
  const d = await newPrintDocument();
  for (let i = 0; i < pages; i++) d.addPage([100, 100]);
  return d;
}
const facts = { trimWidth: 5.5, trimHeight: 8.5, bleed: 0, title: 'A Title', author: 'An Author', language: 'en', producer: 'Cadrel Write 1.0.0' };

describe('print PDF facts', () => {
  it('writes a TrimBox on every page and no BleedBox without bleed', async () => {
    const d = await doc(2);
    applyPrintFacts(d, facts);
    const p = d.getPage(0);
    expect(p.getTrimBox()).toMatchObject({ x: 0, y: 0, width: 396, height: 612 });
    expect(p.getMediaBox()).toMatchObject({ width: 396, height: 612 });
    expect(p.node.has(p.doc.context.obj('BleedBox') as never)).toBe(false);
  });
  it('with bleed the media is larger, the trim sits on the outer edge, and the BleedBox is the media', async () => {
    const d = await doc(2);
    applyPrintFacts(d, { ...facts, bleed: 0.125 });
    const [r, v] = [d.getPage(0), d.getPage(1)];
    expect(r.getMediaBox()).toMatchObject({ width: 396 + 9, height: 612 + 18 });
    expect(r.getTrimBox()).toMatchObject({ x: 0, y: 9, width: 396, height: 612 });
    expect(v.getTrimBox()).toMatchObject({ x: 9, y: 9, width: 396, height: 612 });
    expect(r.getBleedBox()).toMatchObject({ x: 0, y: 0, width: 405, height: 630 });
  });
  it('names the book, the author, the language and the producer, with no dates, so the same book gives the same bytes', async () => {
    const make = async () => { const d = await doc(1); applyPrintFacts(d, facts); return d.save(); };
    const a = await make();
    const b = await make();
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const re = await PDFDocument.load(a, { updateMetadata: false });
    expect(re.getTitle()).toBe('A Title');
    expect(re.getAuthor()).toBe('An Author');
    expect(re.getProducer()).toBe('Cadrel Write 1.0.0');
    expect(re.getCreationDate()).toBeUndefined();
  });
});
