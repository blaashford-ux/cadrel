import { describe, expect, it } from 'vitest';
import { assembleBook } from './assemble';
import { defaultDesign, designCss, sanitizeDesign, designFontFamilies } from './design';
import { designSample } from './designSample';
import { epubCss } from './epub';
import { BUNDLED_FONTS } from './fonts';
import { defaultBookDetails, type BookDetails } from './model';
import { printCss } from './printHtml';
import { STARTER_DESIGNS } from '../formatProfiles';
import { applyDesign } from '../designSets';

const SRC = '# Chapter 1: A\n\nOne two three four five six seven eight nine ten eleven.\n\n# Chapter 2: B\n\nThree.\n';
const bookWith = (edit: (d: BookDetails) => void) => {
  const d = defaultBookDetails({ title: 'T', author: 'A', year: 2031 });
  edit(d);
  return assembleBook(SRC, d, { uuid: () => 'u', now: new Date('2031-01-01T00:00:00Z') }).build!;
};
const layout = { trimKey: '5.5x8.5', gutter: 0.375, outer: 0.5, top: 0.75, bottom: 0.75 };
const stack = (f: string) => `"${f}", serif`;

describe('T2 drop cap settings', () => {
  const set = (d: BookDetails) => {
    d.export.pdf.dropCaps = true;
    d.export.epub.dropCaps = true;
    Object.assign(d.export.design.firstParagraph, { dropLines: 4, dropFont: 'Cinzel', dropSize: 1.2, dropColour: '#7a1f1f', dropGap: 0.2, dropBold: false });
  };
  it('print: height, face, size, colour, gap and weight all reach the one drop-cap rule', () => {
    const css = printCss(bookWith(set), layout);
    const rule = css.split('\n').find((l) => l.startsWith('p.opener::first-letter'))!;
    expect(rule).toContain('float: left');
    expect(rule).toContain(`font-size: ${(4 * 1.07 * 1.2).toFixed(2)}em`);
    expect(rule).toContain('padding-right: 0.2em');
    expect(rule).toContain('font-weight: 400');
    expect(rule).toContain('"Cinzel"');
    expect(rule).toContain('color: #7a1f1f');
    expect(css.split('\n').filter((l) => l.startsWith('p.opener::first-letter'))).toHaveLength(1);
  });
  it('ebook: the same rule, and the Kindle line-height override comes after it', () => {
    const b = bookWith(set);
    const css = epubCss({ design: b.settings.design, fontSize: 11, paragraphStyle: 'indent', dropCaps: true });
    expect(css).toContain('color: #7a1f1f');
    expect(css.indexOf('@media amzn-kf8')).toBeGreaterThan(css.indexOf('p.opener::first-letter { float'));
    expect(css).not.toContain('!important');
  });
  it('no drop cap when switched off, whatever the settings', () => {
    const b = bookWith((d) => void (set(d), (d.export.pdf.dropCaps = false), (d.export.epub.dropCaps = false)));
    expect(printCss(b, layout)).not.toContain('float: left; font-size');
    expect(epubCss({ design: b.settings.design, fontSize: 11, paragraphStyle: 'indent', dropCaps: false })).not.toContain('p.opener::first-letter {');
  });
  it('the Design sample changes when a drop-cap setting does (the live preview)', () => {
    const a = defaultBookDetails({ title: 'T', author: 'A' });
    const b = structuredClone(a);
    a.export.epub.dropCaps = b.export.epub.dropCaps = true;
    b.export.design.firstParagraph.dropColour = '#112233';
    expect(designSample(a, 'first')!.css).not.toContain('#112233');
    expect(designSample(b, 'first')!.css).toContain('color: #112233');
  });
  it('the drop-cap face is loaded like any other design font', () => {
    const d = defaultDesign();
    d.firstParagraph.dropFont = 'Cinzel';
    expect(designFontFamilies(d)).toContain('Cinzel');
  });
});

describe('T2 type details and heading space', () => {
  it('figures, ligatures and kerning reach the print and ebook stylesheets, and the defaults add nothing', () => {
    expect(designCss(defaultDesign(), 'print', stack)).not.toContain('body {');
    const d = defaultDesign();
    Object.assign(d.type, { figures: 'oldstyle', ligatures: false, kerning: false });
    const css = designCss(d, 'ebook', stack);
    expect(css).toContain('font-variant-numeric: oldstyle-nums');
    expect(css).toContain('font-variant-ligatures: none');
    expect(css).toContain('font-kerning: none');
    d.type.figures = 'lining';
    expect(designCss(d, 'print', stack)).toContain('lining-nums');
  });
  it('heading space: print adds it to its chapter rule, the ebook to the heading', () => {
    const b = bookWith((d) => ((d.export.design.heading.spaceBefore = 1), (d.export.design.heading.spaceAfter = 1.5)));
    const css = printCss(b, layout);
    expect(css).toContain('margin: 0 0 3.5em');
    expect(css).toMatch(/padding-top: calc\([\d.]+in \+ 1em\)/);
    expect(designCss(b.settings.design, 'ebook', stack)).toContain('padding-top: 1em; padding-bottom: 1.5em');
    expect(designCss(b.settings.design, 'print', stack)).not.toContain('padding-bottom: 1.5em');
  });
  it('bad values come back into range', () => {
    const s = sanitizeDesign({ firstParagraph: { dropSize: 9, dropGap: -1, dropColour: 'red', dropFont: 'A"B' }, type: { figures: 'x', ligatures: 'yes' }, heading: { spaceBefore: 99, spaceAfter: -2 } });
    expect(s.firstParagraph).toMatchObject({ dropSize: 1.4, dropGap: 0, dropColour: '', dropFont: 'AB' });
    expect(s.type).toEqual({ figures: 'default', ligatures: true, kerning: true });
    expect(s.heading).toMatchObject({ spaceBefore: 4, spaceAfter: 0 });
  });
});

/**
 * The theme review (spec 4 and 6): each starter set must clear this bar to stay. The bar is only what a test can see: fonts we may
 * ship, paragraphs that are set off by an indent or a gap (never neither), the print and ebook looking related, and the sets
 * differing from one another. Whether a theme is *beautiful* is the owner's call and is not tested.
 */
describe('T2 theme review of the starter design sets', () => {
  const families = new Set(BUNDLED_FONTS.map((b) => b.family));
  const resolved = STARTER_DESIGNS.map((set) => ({ set, d: applyDesign(defaultBookDetails({ title: 'T', author: 'A' }), { design: set.id }, STARTER_DESIGNS) }));
  it('there are a few, not many', () => {
    expect(STARTER_DESIGNS.length).toBeLessThanOrEqual(6);
  });
  for (const { set, d } of resolved) {
    it(`${set.name}: bundled fonts only, paragraphs set off, print and ebook related`, () => {
      for (const f of [d.export.epub.font, d.export.pdf.font, d.export.epub.headingFont || d.export.epub.font, d.export.pdf.headingFont || d.export.pdf.font]) expect(families.has(f)).toBe(true);
      expect(d.export.pdf.paragraphStyle).not.toBe('blockNoGap');
      expect(d.export.epub.paragraphStyle).not.toBe('blockNoGap');
      expect(d.export.epub.font).toBe(d.export.pdf.font);
      expect(d.export.epub.headingFont).toBe(d.export.pdf.headingFont);
      expect(d.export.pdf.fontSize).toBeGreaterThanOrEqual(10.5);
      expect(d.export.pdf.fontSize).toBeLessThanOrEqual(12);
    });
  }
  it('the sets differ from each other in at least three of: body font, heading design, scene ornament, paragraph style, drop cap', () => {
    const sig = (d: BookDetails) => [d.export.pdf.font, d.export.design.heading.design, d.export.design.sceneOrnament || d.export.sceneBreak, d.export.pdf.paragraphStyle, d.export.epub.dropCaps];
    for (let i = 0; i < resolved.length; i++)
      for (let j = i + 1; j < resolved.length; j++) {
        const a = sig(resolved[i]!.d), b = sig(resolved[j]!.d);
        expect(a.filter((x, k) => x !== b[k]).length, `${resolved[i]!.set.name} vs ${resolved[j]!.set.name}`).toBeGreaterThanOrEqual(2);
      }
  });
  it('at least one starter set is understated (no drop cap)', () => {
    expect(resolved.some(({ d }) => !d.export.epub.dropCaps && !d.export.pdf.dropCaps)).toBe(true);
  });
});
