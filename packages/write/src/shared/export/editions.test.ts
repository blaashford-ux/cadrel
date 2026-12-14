import { describe, expect, it } from 'vitest';
import { EDITION_TEMPLATES, editionFromTemplate, editionsFromOutputs, outputsFromEditions, sanitizeEditions } from './editions';
import { defaultExportSettings } from './model';

describe('migrating outputs to editions', () => {
  it('makes one edition per output and maps back to the same outputs', () => {
    for (const outputs of [{ epub: true, pdf: true, docx: false }, { epub: false, pdf: true, docx: true }, { epub: false, pdf: false, docx: false }, { epub: true, pdf: true, docx: true }]) {
      const ex = { ...defaultExportSettings(), outputs };
      const eds = editionsFromOutputs(ex, '978');
      expect(eds).toHaveLength(Object.values(outputs).filter(Boolean).length);
      expect(outputsFromEditions(eds)).toEqual(outputs);
    }
  });
  it('keeps the print trim and gives the ISBN to the paperback', () => {
    const ex = defaultExportSettings();
    ex.pdf.trim = '6x9';
    const p = editionsFromOutputs(ex, '978-1').find((e) => e.kind === 'paperback')!;
    expect([p.trim, p.isbn, p.channel]).toEqual(['6x9', '978-1', 'kdp']);
  });
});

describe('sanitizing editions', () => {
  it('drops bad, duplicate and nameless entries and clears print-only fields on an ebook', () => {
    const out = sanitizeEditions([
      { id: 'a', name: 'Kindle', kind: 'ebook', trim: '6x9', bleed: true },
      { id: 'a', name: 'Dup id', kind: 'ebook' },
      { id: 'b', name: 'kindle', kind: 'ebook' },
      { id: 'c', name: '', kind: 'ebook' },
      { id: '../d', name: 'Bad id' },
      { id: 'e', name: 'HC', kind: 'hardcover', trim: '6x9', bleed: true, paper: 'nonsense' }
    ]);
    expect(out.map((e) => e.id)).toEqual(['a', 'e']);
    expect(out[0]).toMatchObject({ trim: '', bleed: false });
    expect(out[1]).toMatchObject({ bleed: true, paper: 'white' });
  });
  it('adds editions from templates with unique ids and names', () => {
    const t = EDITION_TEMPLATES.find((x) => x.id === 'kindle')!;
    const a = editionFromTemplate(t, []);
    const b = editionFromTemplate(t, [a], '978');
    expect([b.id, b.name, b.isbn]).toEqual(['kindle-2', 'Kindle eBook 2', '978']);
  });
  it('ships templates with unique ids that all sanitize', () => {
    expect(new Set(EDITION_TEMPLATES.map((t) => t.id)).size).toBe(EDITION_TEMPLATES.length);
    expect(sanitizeEditions(EDITION_TEMPLATES.map((t) => ({ ...t, isbn: '' })))).toHaveLength(EDITION_TEMPLATES.length);
  });
});
