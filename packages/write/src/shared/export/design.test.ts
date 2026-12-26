import { strFromU8, unzipSync } from 'fflate';
import { imageDataUrl } from './images';
import { buildEpubPreview } from './preview';
import { describe, expect, it } from 'vitest';
import { assembleBook } from './assemble';
import { buildDocx } from './docx';
import { buildEpub, verifyEpub } from './epub';
import { designCss, defaultDesign, HEADING_DESIGNS, ORNAMENTS, sanitizeDesign } from './design';
import { formatChapterHeading, toRoman } from './headings';
import { defaultBookDetails, sanitizeBookDetails } from './model';
import { buildPrintHtml } from './printHtml';
import { applyDesign, designFrom } from '../designSets';
import { STARTER_DESIGNS } from '../formatProfiles';
import { epubcheckAvailable, runEpubcheck } from './testing/epubcheck';

const SRC = '# Chapter 1: Coming Back\n\nThe night was long and dark and full of terrors.\n\n* * *\n\nMore text here.\n\n# Chapter 2: Leaving\n\nBye now, friend.\n';
const env = { now: new Date('2031-05-06T07:08:09Z'), uuid: () => '123e4567-e89b-42d3-a456-426614174000' };
const bookWith = (edit: (d: ReturnType<typeof defaultBookDetails>) => void) => {
  const d = defaultBookDetails({ title: 'T', author: 'A', year: 2031 });
  edit(d);
  const r = assembleBook(SRC, d, env);
  expect(r.errors).toEqual([]);
  return r.build!;
};

describe('design settings', () => {
  it('has at least 20 curated heading designs and a shipped ornament library, every ornament a real SVG', () => {
    expect(HEADING_DESIGNS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(HEADING_DESIGNS.map((d) => d.id)).size).toBe(HEADING_DESIGNS.length);
    expect(ORNAMENTS.length).toBeGreaterThanOrEqual(12);
    for (const o of ORNAMENTS) expect(o.svg).toMatch(/^<svg [^>]*viewBox="0 0 \d+ 24"[\s\S]*<\/svg>$/);
  });

  it('sanitizes: unknown designs, bad colours, out-of-range numbers and foreign pictures fall back', () => {
    const d = sanitizeDesign({ heading: { design: 'nope', size: 99, tracking: -5, ornament: 'x', image: 'http://evil/x.png', prefix: 'Book\n' }, elements: { stats: { fill: 'red' }, verseIndent: 1000 }, sceneOrnament: 'wave' });
    expect(d.heading).toMatchObject({ design: 'classic', size: 3, tracking: 0, ornament: '', image: '', prefix: 'Book' });
    expect(d.elements.stats.fill).toBe('#e8e8e8');
    expect(d.elements.verseIndent).toBe(40);
    expect(d.sceneOrnament).toBe('wave');
    expect(sanitizeDesign(undefined)).toEqual(defaultDesign());
  });

  it('numbers headings as numerals or roman numerals, with the prefix a design set names', () => {
    expect(toRoman(14)).toBe('XIV');
    expect(formatChapterHeading('Chapter 12: Back', 'numeral').plain).toBe('Chapter 12: Back');
    expect(formatChapterHeading('Chapter 12: Back', 'roman', 'Book').plain).toBe('Book XII: Back');
    expect(formatChapterHeading('Chapter 3', 'numberWord', 'Part').plain).toBe('Part Three');
    expect(formatChapterHeading('Prologue', 'roman').plain).toBe('Prologue');
  });

  it('is part of a design set: switching sets changes the settings and survives a save', () => {
    const base = defaultBookDetails();
    const litrpg = STARTER_DESIGNS.find((s) => s.id === 'starter-litrpg')!;
    const out = applyDesign(base, { design: litrpg.id }, STARTER_DESIGNS);
    expect(out.export.design.heading.design).toBe('rule-between');
    expect(out.export.design.heading.prefix).toBe('Level');
    expect(designFrom(out)['export.design.heading.design']).toBe('rule-between');
    expect(sanitizeBookDetails(JSON.parse(JSON.stringify(out))).export.design).toEqual(out.export.design);
  });
});

describe('design in the outputs', () => {
  it('each starter set changes the ebook, the print layout and the Word file differently', async () => {
    const outs = await Promise.all(
      STARTER_DESIGNS.map(async (s) => {
        const b = bookWith((d) => Object.assign(d, applyDesign(d, { design: s.id }, STARTER_DESIGNS)));
        const epub = unzipSync(buildEpub(b));
        const print = buildPrintHtml(b, { trimKey: '5.5x8.5', gutter: 0.6, outer: 0.5, top: 0.6, bottom: 0.7 }, { fontCss: '' });
        const docx = strFromU8(unzipSync(await buildDocx(b))['word/document.xml']!);
        return { id: s.id, ch: strFromU8(epub['OEBPS/text/chapter1.xhtml']!), css: strFromU8(epub['OEBPS/stylesheet.css']!), print, docx };
      })
    );
    expect(new Set(outs.map((o) => o.ch)).size).toBe(outs.length);
    expect(new Set(outs.map((o) => o.css)).size).toBe(outs.length);
    expect(new Set(outs.map((o) => o.print.length)).size).toBeGreaterThan(1);
    const litrpg = outs.find((o) => o.id === 'starter-litrpg')!;
    expect(litrpg.ch).toContain('hd-rule-between');
    expect(litrpg.ch).toContain('Level 1');
    const romance = outs.find((o) => o.id === 'starter-romance')!;
    expect(romance.ch).toContain('images/orn-fleuron.svg');
    expect(romance.print).toContain('data:image/svg+xml;base64');
    expect(romance.docx).toContain('❦');
  });

  it('a heading design, case, alignment and ornament reach the CSS and the markup', () => {
    const b = bookWith((d) => {
      d.export.design.heading = { ...d.export.design.heading, design: 'boxed', case: 'upper', align: 'left', tracking: 100, ornament: 'rule' };
    });
    const css = designCss(b.settings.design, 'ebook', (f) => `"${f}"`);
    expect(css).toContain('text-transform: uppercase');
    expect(css).toContain('text-align: left');
    expect(css).toContain('letter-spacing: 0.100em');
    expect(css).toContain('h1.chapter.hd-boxed');
    expect(unzipSync(buildEpub(b))['OEBPS/images/orn-rule.svg']).toBeTruthy();
  });

  it('first paragraph: drop-cap height, small-caps lead-in and the opener class', () => {
    const b = bookWith((d) => {
      d.export.design.firstParagraph = { ...d.export.design.firstParagraph, dropLines: 4, leadIn: 'words', leadInWords: 3 };
    });
    const ch = strFromU8(unzipSync(buildEpub(b))['OEBPS/text/chapter1.xhtml']!);
    expect(ch).toContain('<span class="leadin">The night was</span>');
    expect(ch).toContain('class="first opener"');
    expect(ch.match(/class="[^"]*opener/g)).toHaveLength(1);
  });

  it('B&W-safe print turns element colours to greys; the ebook keeps them', () => {
    const d = defaultDesign();
    d.elements.texts.right = '#3366cc';
    expect(designCss(d, 'print', (f) => f)).toMatch(/msg\.right \{ background: #(\w\w)\1\1;/);
    expect(designCss(d, 'ebook', (f) => f)).toContain('#3366cc');
    d.elements.bwSafe = false;
    expect(designCss(d, 'print', (f) => f)).toContain('#3366cc');
  });

  it.runIf(epubcheckAvailable)('every starter set, and a heading design with ornaments, pass EPUBCheck', () => {
    for (const s of STARTER_DESIGNS) {
      const b = bookWith((d) => Object.assign(d, applyDesign(d, { design: s.id }, STARTER_DESIGNS)));
      expect(verifyEpub(buildEpub(b))).toEqual([]);
      expect(runEpubcheck(buildEpub(b)).output).toMatch(/No errors or warnings detected/);
    }
    const b = bookWith((d) => {
      d.export.design.heading = { ...d.export.design.heading, design: 'flanked', ornament: 'laurel' };
      d.export.design.sceneOrnament = 'wave';
      d.export.chapterHeading = 'roman';
    });
    expect(runEpubcheck(buildEpub(b)).output).toMatch(/No errors or warnings detected/);
  }, 120_000);

  it('ornaments are grey in the ebook and its preview, and stay black for print', () => {
    const b = bookWith((d) => {
      d.export.design.heading = { ...d.export.design.heading, design: 'orn-below', ornament: 'fleuron' };
      d.export.design.sceneOrnament = 'wave';
    });
    const zip = unzipSync(buildEpub(b));
    const chapters = buildEpubPreview(b).pages.filter((p) => p.kind === 'chapter').map((p) => p.html).join('');
    for (const id of ['fleuron', 'wave']) {
      const ebook = strFromU8(zip[`OEBPS/images/orn-${id}.svg`]!);
      expect(ebook).toContain('#808080');
      expect(ebook).not.toContain('#000');
      expect(chapters).toContain(imageDataUrl({ ...b.images.get(`ornament:${id}`)!, bytes: zip[`OEBPS/images/orn-${id}.svg`]! }));
      expect(strFromU8(b.images.get(`ornament:${id}`)!.bytes)).toContain('#000');
    }
  });

  it('every heading design renders a valid ebook', () => {
    for (const h of HEADING_DESIGNS) {
      const b = bookWith((d) => void (d.export.design.heading = { ...d.export.design.heading, design: h.id, ornament: 'rule' }));
      expect(verifyEpub(buildEpub(b)), h.id).toEqual([]);
    }
  });
});
