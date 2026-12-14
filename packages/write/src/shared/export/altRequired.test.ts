import { runEpubChecks, PACKS } from '@cadrel/kernel';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { assembleBook } from './assemble';
import { buildEpub } from './epub';
import { extractChecksInput } from './epubFacts';
import { resolveImages } from './images';
import { parseManuscript } from './manuscript';
import { fixturePort } from './testing/elementsFixture';
import { specFixtureDetails, specFixtureMd } from './testing/specFixture';

/** The fixture book with its undescribed picture (`art:map-1`) described, marked as decoration, or left alone. */
async function check(change: (md: string) => string) {
  const md = change(specFixtureMd({ longWords: 600 }));
  const images = await resolveImages(parseManuscript(md).chapters, fixturePort());
  const r = assembleBook(md, specFixtureDetails(), { images, uuid: () => 'u', now: new Date('2031-01-01') });
  const bytes = buildEpub(r.build!);
  const input = extractChecksInput(bytes)!;
  const found = runEpubChecks({ ...input, book: { title: 't', subtitle: null, author: 'a', series: null, seriesNumber: null, isbn: null, asin: null, language: 'en', price: null, publishedOn: null, blurb: null, keywords: null, largePrint: false } as never }, { ...PACKS['kdp-ebook']!, store: undefined });
  return { found: found.filter((f) => f.ruleId === 'access.alt'), problems: images.problems.filter((p) => p.kind === 'noAlt'), xhtml: Object.entries(unzipSync(bytes)).filter(([n]) => n.endsWith('.xhtml')).map(([, v]) => strFromU8(v)).join('\n') };
}

describe('T5: picture descriptions are required', () => {
  it('a picture with no description is a preflight error, and says how many', async () => {
    const r = await check((md) => md);
    expect(r.found).toHaveLength(1);
    expect(r.found[0]).toMatchObject({ grade: 'error', measured: '1 picture' });
    expect(r.problems).toHaveLength(1);
  });
  it('a description clears it', async () => {
    const r = await check((md) => md.replace('![](art:map-1)', '![A hand-drawn map of the valley](art:map-1)'));
    expect(r.found).toEqual([]);
    expect(r.problems).toEqual([]);
    expect(r.xhtml).toContain('alt="A hand-drawn map of the valley"');
  });
  it('marking the picture as decoration clears it, and the page says so to a screen reader', async () => {
    const r = await check((md) => md.replace('![](art:map-1)', '![](art:map-1 "decorative")'));
    expect(r.found).toEqual([]);
    expect(r.problems).toEqual([]);
    expect(r.xhtml).toMatch(/<img src="[^"]+" alt="" role="presentation"\/>/);
  });
  it('a book whose pictures are all described raises nothing', async () => {
    const r = await check((md) => md.replace('![](art:map-1)', '![A map](art:map-1)'));
    expect(r.found).toEqual([]);
  });
});
