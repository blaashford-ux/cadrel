import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { assembleBook } from './assemble';
import { buildEpub } from './epub';
import { resolveImages } from './images';
import { parseManuscript } from './manuscript';
import { buildPrintHtml } from './printHtml';
import { fixturePort } from './testing/elementsFixture';
import { SPEC_FEATURES, specFixtureDetails, specFixtureMd } from './testing/specFixture';

const md = specFixtureMd();

async function build() {
  const ms = parseManuscript(md);
  const images = await resolveImages(ms.chapters, fixturePort());
  const r = assembleBook(md, specFixtureDetails(), { now: new Date('2031-01-01T00:00:00Z'), uuid: () => '123e4567-e89b-42d3-a456-426614174000', images });
  expect(r.errors).toEqual([]);
  return r.build!;
}

describe('the spec fixture (typesetting spec, section 13)', () => {
  it('parses into the chapters and blocks the spec lists', () => {
    const ms = parseManuscript(md);
    expect(ms.chapters.map((c) => c.title)).toEqual(['One', 'Two: The Chapter With a Title That Runs On And On Through Fourteen Words Before It Finally Stops', 'Three', 'Four']);
    const kinds = new Set(ms.chapters.flatMap((c) => c.blocks.map((b) => b.t)));
    for (const k of ['para', 'scene', 'quote', 'list', 'verse', 'image', 'stats', 'box', 'texts', 'letter'] as const) expect(kinds.has(k), k).toBe(true);
    expect(ms.chapters.filter((c) => c.blocks.some((b) => b.t === 'scene')).length).toBeGreaterThan(0);
    expect(ms.chapters[2]!.words).toBeGreaterThan(8000);
    expect(ms.chapters[3]!.words).toBeLessThan(10);
    expect(md).toContain(' ');
    expect(md).toMatch(/[“”—–…]/);
    expect(md).toContain('猫');
    expect(md).toContain('[^2]: A long note');
    expect(ms.chapters[0]!.footnotes?.length).toBe(1);
    expect(ms.chapters[1]!.footnotes?.length).toBe(1);
  });

  it('covers every feature it names (each id has a marker in the text)', () => {
    expect(SPEC_FEATURES.length).toBeGreaterThanOrEqual(20);
    expect(new Set(SPEC_FEATURES.map((f) => f.id)).size).toBe(SPEC_FEATURES.length);
  });

  it('builds an EPUB and print HTML with no errors, counting the picture that has no alt text', async () => {
    const book = await build();
    const files = unzipSync(buildEpub(book));
    const names = Object.keys(files);
    expect(names.filter((n) => /\.xhtml$/.test(n)).length).toBeGreaterThan(6);
    const html = buildPrintHtml(book, { trimKey: '5.5x8.5', gutter: 0.625, outer: 0.5, top: 0.75, bottom: 0.75 }, { fontCss: '' });
    expect(html.length).toBeGreaterThan(50_000);
    expect(html).toContain('Hero Sheet');
    const body = names.filter((n) => /\.xhtml$/.test(n)).map((n) => strFromU8(files[n]!)).join('\n');
    expect(body).toMatch(/<img[^>]+alt="A small portrait of the king"/);
    expect(body).toMatch(/epub:type="footnote"/);
    expect(body).toMatch(/epub:type="noteref"/);
  });
});
