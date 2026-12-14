import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { assembleBook } from './assemble';
import { buildEpub } from './epub';
import { defaultDesign } from './design';
import { resolveImages } from './images';
import { parseManuscript } from './manuscript';
import { defaultExportSettings } from './model';
import { PROBLEM_KINDS } from './printProblems';
import { buildPrintHtml } from './printHtml';
import { smartenString } from './quotes';
import { fixturePort } from './testing/elementsFixture';
import { specFixtureDetails, specFixtureMd } from './testing/specFixture';
import * as importDocx from '../importDocx';
import { messyDocx } from '../importMessy';
import { blockIds } from './blockId';

/**
 * T0 of the typesetting plan: the spec audit. One test per cell of the plan's gap table that code can answer, each stating what is
 * true today. A "NOT BUILT" or "PARTIAL" test fails the day a later step builds the feature; that step then flips the line and
 * the matching row in FORMAT-EXIT-TEST.md. (The PDF cells are in electron/export/specAudit.integration.test.ts.)
 */
const srcDir = path.resolve(__dirname, '..', '..');
function sources(dir: string): string {
  return readdirSync(path.join(srcDir, dir), { withFileTypes: true })
    .filter((f) => f.isFile() && /\.tsx?$/.test(f.name) && !/\.test\./.test(f.name))
    .map((f) => readFileSync(path.join(srcDir, dir, f.name), 'utf8'))
    .join('\n');
}

let files: Record<string, Uint8Array>;
let css: string;
let xhtml: string;
let imageProblems: { kind: string; message: string }[];
let warnings: string[];

beforeAll(async () => {
  const md = specFixtureMd({ longWords: 600 });
  const parsed = parseManuscript(md);
  const images = await resolveImages(parsed.chapters, fixturePort());
  imageProblems = images.problems;
  const r = assembleBook(md, specFixtureDetails(), { images, uuid: () => '123e4567-e89b-42d3-a456-426614174000', now: new Date('2031-01-01T00:00:00Z') });
  warnings = r.build!.warnings;
  files = unzipSync(buildEpub(r.build!));
  css = Object.entries(files).filter(([n]) => n.endsWith('.css')).map(([, v]) => strFromU8(v)).join('\n');
  xhtml = Object.entries(files).filter(([n]) => n.endsWith('.xhtml')).map(([, v]) => strFromU8(v)).join('\n');
});

describe('T0 spec audit: print design (spec 4)', () => {
  it('4.1 BUILT: 5.5 x 8.5 default trim, justified, mirrored page margins', () => {
    const d = defaultExportSettings().pdf;
    expect(d.trim).toBe('5.5x8.5');
    expect(d.bodyAlign).toBe('justify');
    const html = buildPrintHtml(assembleBook(specFixtureMd({ longWords: 100 }), specFixtureDetails()).build!, { trimKey: '5.5x8.5', gutter: 0.625, outer: 0.5, top: 0.75, bottom: 0.75 }, { fontCss: '' });
    expect(html).toMatch(/@page :right \{ margin: 0\.75in 0\.5in 0\.75in 0\.625in/);
    expect(html).toMatch(/@page :left \{ margin: 0\.75in 0\.625in 0\.75in 0\.5in/);
  });

  it('4.1 PARTIAL (T1): hyphenation is now on by default; the base is 11 pt with a first-line indent (T2 replaced the no-indent, no-gap default; the spec: 10.5-11 pt, 0.22 in indent)', () => {
    const d = defaultExportSettings().pdf;
    expect(d.fontSize).toBe(11);
    expect(d.paragraphStyle).toBe('indent');
    expect(d.hyphenate).toBe(true);
    expect(d.wordSpacing).toBe(-0.03);
    // the fiction profile sets an indent (formatProfiles.ts); no profile or design set turns hyphenation on
  });

  it('4.6 BUILT (T2): a drop cap has lines, face, size, colour, gap and weight, plus the lead-in (initial word) treatment', () => {
    expect(Object.keys(defaultDesign().firstParagraph).sort()).toEqual(['dropBold', 'dropColour', 'dropFont', 'dropGap', 'dropLines', 'dropSize', 'leadIn', 'leadInWords', 'noIndent']);
  });

  it('4.3 BUILT (T2): OpenType figures, ligatures and kerning are design settings; nothing is emitted by default', () => {
    const html = buildPrintHtml(assembleBook(specFixtureMd({ longWords: 100 }), specFixtureDetails()).build!, { trimKey: '5.5x8.5', gutter: 0.625, outer: 0.5, top: 0.75, bottom: 0.75 }, { fontCss: '' });
    expect(html + css).not.toMatch(/font-feature-settings|font-variant-ligatures|oldstyle-nums|onum|font-kerning/);
    const d = specFixtureDetails();
    d.export.design.type.figures = 'oldstyle';
    expect(buildPrintHtml(assembleBook(specFixtureMd({ longWords: 100 }), d).build!, { trimKey: '5.5x8.5', gutter: 0.625, outer: 0.5, top: 0.75, bottom: 0.75 }, { fontCss: '' })).toContain('oldstyle-nums');
  });

  it('4.3 NOT BUILT: smart quotes are English-style only; there is no language-aware quotation (« » for French, „ “ for German)', () => {
    expect(smartenString.length).toBe(1);
    expect(smartenString('"Bonjour," dit-il.')).toBe('“Bonjour,” dit-il.');
  });

  it('7.5 BUILT (T1): print problems add short last line, stranded heading, short drop cap, blank page and missing glyph', () => {
    expect([...PROBLEM_KINDS]).toEqual(['widow', 'orphan', 'stackedHyphens', 'nearEmptyLastPage', 'overflow', 'footnoteOverflow', 'lowResolution', 'shortLastLine', 'strandedHeading', 'dropCapShort', 'blankPage', 'missingGlyph']);
    // not found: font substitution
  });
});

describe('T0 spec audit: manuscript model and import (spec 5)', () => {
  it('5.1 BUILT: structure is separate from inline formatting; scene breaks, quotes, lists, verse, pictures are blocks', () => {
    const kinds = new Set(parseManuscript(specFixtureMd({ longWords: 200 })).chapters.flatMap((c) => c.blocks.map((b) => b.t)));
    for (const k of ['para', 'scene', 'quote', 'list', 'verse', 'image', 'stats', 'box', 'texts', 'letter']) expect(kinds.has(k as never)).toBe(true);
  });

  it('5.2 BUILT (T4): blocks carry no ids in the model, but content-anchored ids are derived on demand', () => {
    const blocks = parseManuscript(specFixtureMd({ longWords: 200 })).chapters[0]!.blocks;
    expect('id' in blocks[0]!).toBe(false); // nothing is stored in the manuscript or the parse
    const ids = blockIds(blocks);
    expect(ids).toHaveLength(blocks.length);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('5.3 BUILT (T4): DOCX import reads bytes into Markdown and a report of every chapter and scene break it found, with confidence and evidence', () => {
    expect(typeof importDocx.importDocx).toBe('function');
    const r = importDocx.importDocx(messyDocx());
    expect(r.report.items.length).toBeGreaterThan(5);
    expect(r.report.items.every((i) => i.confidence && i.evidence)).toBe(true);
    expect(r.report.words.match).toBe(true);
  });
});

describe('T0 spec audit: EPUB (spec 8)', () => {
  it('8.1 BUILT: container, package, chapter documents, navigation document; a legacy NCX is also written', () => {
    const names = Object.keys(files);
    expect(names).toContain('META-INF/container.xml');
    expect(names).toContain('OEBPS/content.opf');
    expect(names).toContain('OEBPS/nav.xhtml');
    expect(names).toContain('OEBPS/toc.ncx');
    expect(names.filter((n) => n.endsWith('.xhtml')).length).toBeGreaterThan(6);
  });

  it('8.3 BUILT: no !important, no absolute or fixed positioning, heights in em, no print page boxes in the EPUB CSS', () => {
    expect(css).not.toMatch(/!important/);
    expect(css).not.toMatch(/position:\s*(absolute|fixed)/);
    expect(css).not.toMatch(/@page/);
    expect(css.match(/[^-a-z]height:\s*[^;]+/g)!.every((h) => /auto|0|em|%/.test(h))).toBe(true);
  });

  it('8.3 BUILT (T5): the body size is a share of the reader’s own size (11 pt is 91.7 %), not points; the picture rule uses vh, which the Kindle build replaces', () => {
    expect(css).toMatch(/body \{ font-size: 91\.7%;/);
    expect(css).not.toMatch(/font-size: \d+pt/);
    expect(css).toMatch(/max-height: 95vh/);
  });

  it('8.4 BUILT: contents list, landmarks, footnote and note-reference semantics, document language', () => {
    expect(xhtml).toMatch(/epub:type="toc"/);
    expect(xhtml).toMatch(/epub:type="landmarks"/);
    expect(xhtml).toMatch(/epub:type="footnote"[^>]*role="doc-footnote"/);
    expect(xhtml).toMatch(/epub:type="noteref"[^>]*role="doc-noteref"/);
    expect(xhtml).toMatch(/<html[^>]*lang="en"/);
  });

  it('8.6 PARTIAL: a picture with no alt text exports with alt="" and is only counted in the accessibility summary, not flagged as a warning', () => {
    expect(xhtml).toMatch(/<img[^>]+alt=""/);
    expect(imageProblems.some((p) => p.kind === 'noAlt')).toBe(true);
    const opf = strFromU8(files['OEBPS/content.opf']!);
    expect(opf).toMatch(/1 of its 2 pictures have no text description/);
    for (const p of imageProblems.filter((x) => x.kind === 'noAlt')) expect(warnings).not.toContain(p.message);
  });
});

describe('T0 spec audit: preview and navigation (spec 9)', () => {
  const ui = () => sources('renderer');
  it('9.4 BUILT (T3): the print preview has a labelled Draft and a Proof', () => {
    const src = readFileSync(path.join(srcDir, 'renderer/PrintPreview.tsx'), 'utf8');
    expect(src).toMatch(/mode-badge/);
    expect(src).toMatch(/'draft'/);
    expect(src).toMatch(/'proof'/);
  });
  it('9.3 BUILT (T3): a click in either preview selects the manuscript block and can open it in Write', () => {
    expect(readFileSync(path.join(srcDir, 'renderer/PrintPreview.tsx'), 'utf8')).toMatch(/clickPage/);
    expect(readFileSync(path.join(srcDir, 'renderer/previewNav.tsx'), 'utf8')).toMatch(/Edit in Write/);
    expect(readFileSync(path.join(srcDir, 'renderer/FormatPage.tsx'), 'utf8')).toMatch(/data-b/);
  });
  it('9.1 BUILT: print preview (spreads) and ebook preview with device frames exist', () => {
    expect(readFileSync(path.join(srcDir, 'renderer/PrintPreview.tsx'), 'utf8')).toMatch(/spread/i);
    expect(readFileSync(path.join(srcDir, 'renderer/previewDevices.ts'), 'utf8').length).toBeGreaterThan(100);
  });
});
