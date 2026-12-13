import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { assembleBook } from './assemble';
import { buildDocx } from './docx';
import { buildEpub, verifyEpub } from './epub';
import { resolveImages } from './images';
import { parseManuscript } from './manuscript';
import { defaultBookDetails } from './model';
import { buildPrintHtml } from './printHtml';
import { ELEMENTS_MD, fixturePort } from './testing/elementsFixture';
import { epubcheckAvailable, runEpubcheck } from './testing/epubcheck';
import { stripFences } from '../align';
import { describeElements, segmentFences, summarizeElements } from '../fences';

const details = () => defaultBookDetails({ title: 'Elements', author: 'Me', year: 2031 });
async function build(port = fixturePort()) {
  const ms = parseManuscript(ELEMENTS_MD);
  const images = await resolveImages(ms.chapters, port);
  const r = assembleBook(ELEMENTS_MD, details(), { now: new Date('2031-01-01T00:00:00Z'), uuid: () => '123e4567-e89b-42d3-a456-426614174000', images });
  expect(r.errors).toEqual([]);
  return r.build!;
}

describe('fence grammar', () => {
  it('reads elements, wrapped alignment, void elements and unknown names', () => {
    const segs = segmentFences('::: center\n::: verse\na\n:::\n:::\n::: page-break\n::: wobble\nx\n:::\n');
    expect(segs.filter((s) => s.kind === 'element').map((s) => s.kind === 'element' && [s.name, s.align])).toEqual([['verse', 'center'], ['page-break', null]]);
    expect(stripFences('::: stats T\nA: 1\n:::\n')).toBe('A: 1\n');
  });
});

describe('element summary', () => {
  it('counts what the manuscript holds and the pictures that need alt text', () => {
    const t = summarizeElements(ELEMENTS_MD + '\n![](art:z)\n');
    expect(t.counts.stats).toBe(1);
    expect(t.counts.part).toBe(1);
    expect(t.pictures).toBe(3);
    expect(t.noAlt).toBe(1);
    expect(t.art).toBe(3);
    expect(t.footnotes).toBe(1);
    expect(describeElements(t)).toEqual(expect.arrayContaining(['1 stat sheet', '1 part page', '3 pictures', '1 footnote']));
    expect(describeElements(summarizeElements('Just text.'))).toEqual([]);
  });
});

describe('elements fixture', () => {
  it('parses every element kind', () => {
    const ms = parseManuscript(ELEMENTS_MD);
    const kinds = new Set(ms.chapters.flatMap((c) => c.blocks.map((b) => b.t)));
    for (const k of ['stats', 'box', 'texts', 'letter', 'verse', 'image', 'pagebreak', 'space', 'para']) expect(kinds.has(k as never)).toBe(true);
    expect(ms.chapters.map((c) => [c.title, c.kind])).toEqual([['Book One: Wake', undefined], ['Part Two', 'part'], ['Chapter 2: After', undefined]]);
    expect(ms.chapters[0]!.subtitle).toBeTruthy();
    expect(ms.chapters[0]!.epigraph?.by).toBeTruthy();
    expect(ms.chapters[0]!.footnotes).toHaveLength(1);
    const texts = ms.chapters[0]!.blocks.find((b) => b.t === 'texts');
    expect(texts && texts.t === 'texts' && texts.messages.map((m) => m.side)).toEqual(['left', 'right', 'left']);
  });

  it('flags missing alt text, an unapproved picture and a missing one', async () => {
    const md = '# A\n\n![](art:x)\n\n![ok](art:gone)\n\n![fine](art:y)\n';
    const ms = parseManuscript(md);
    const r = await resolveImages(ms.chapters, fixturePort({ unapproved: ['y'] }));
    expect(r.problems.map((p) => [p.kind, p.src])).toEqual([['noAlt', 'art:x'], ['unapproved', 'art:x'], ['missing', 'art:gone'], ['unapproved', 'art:y']].filter((x) => x[1] !== 'art:x' || x[0] === 'noAlt'));
  });

  it('renders in the ebook with pop-up footnotes, pictures and a part page, and the package is sound', async () => {
    const b = await build();
    const bytes = buildEpub(b);
    expect(verifyEpub(bytes)).toEqual([]);
    const z = unzipSync(bytes);
    const ch1 = strFromU8(z['OEBPS/text/chapter1.xhtml']!);
    for (const s of ['class="stats"', 'class="box system"', 'class="texts"', 'class="letter hand"', 'class="verse', 'epub:type="footnote"', 'epub:type="noteref"', 'images/img1.png', 'class="chsub"', 'class="epigraph"', 'class="pagebreak"']) expect(ch1).toContain(s);
    expect(strFromU8(z['OEBPS/text/part1.xhtml']!)).toContain('class="part"');
    expect(strFromU8(z['OEBPS/content.opf']!)).toMatch(/images\/img1\.png/);
    expect(strFromU8(z['OEBPS/nav.xhtml']!)).toContain('part1.xhtml');
  });

  it.runIf(epubcheckAvailable)('passes EPUBCheck', async () => {
    const r = runEpubcheck(buildEpub(await build()));
    expect(r.output).toMatch(/No errors or warnings detected/);
  });

  it('renders in print and in Word', async () => {
    const b = await build();
    const html = buildPrintHtml(b, { trimKey: '5x8', gutter: 0.6, outer: 0.5, top: 0.6, bottom: 0.7 }, { fontCss: '' });
    for (const s of ['class="stats"', 'class="fn"', 'part-page', 'data:image/png;base64', 'img-full-page']) expect(html).toContain(s);
    const docx = unzipSync(await buildDocx(b));
    const doc = strFromU8(docx['word/document.xml']!);
    expect(doc).toContain('<w:tbl>');
    expect(doc).toContain('w:footnoteReference');
    expect(doc).toContain('<w:drawing>');
    expect(strFromU8(docx['word/footnotes.xml']!)).toContain('The first footnote');
  });
});
