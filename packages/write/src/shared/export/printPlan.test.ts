import { describe, expect, it } from 'vitest';
import { folio, labelsFor, PLAIN_NUMBERING, placeChunks, placeNext, roman, type ChunkCount } from './printPlan';

const c = (id: string, kind: ChunkCount['kind'], pages: number, recto: boolean, opener = false, noHead = false): ChunkCount => ({ id, kind, pages, recto, opener, ...(noHead ? { noHead } : {}) });

describe('where chunks fall', () => {
  it('a recto chunk after an odd number of pages gets a blank page first; after an even number it does not', () => {
    expect(placeNext(c('a', 'body', 3, true), 3)).toMatchObject({ start: 4, blankBefore: true, verso: false });
    expect(placeNext(c('a', 'body', 3, true), 4)).toMatchObject({ start: 4, blankBefore: false, verso: false });
  });
  it('a chunk that may start on either side after an odd count opens on a left-hand page and needs padding', () => {
    expect(placeNext(c('a', 'body', 2, false), 3)).toMatchObject({ start: 3, blankBefore: false, verso: true });
    expect(placeNext(c('a', 'body', 2, false), 4)).toMatchObject({ start: 4, verso: false });
  });
  it('lays a book out: title, copyright (a verso), dedication (recto), contents, then chapters on rectos', () => {
    const p = placeChunks([c('t', 'front', 1, false), c('cr', 'front', 1, false), c('d', 'front', 1, true), c('toc', 'toc', 1, true), c('c1', 'body', 3, true, true), c('c2', 'body', 2, true, true)], 'c1');
    expect(p.chunks.map((x) => [x.id, x.start, x.blankBefore, x.verso])).toEqual([
      ['t', 0, false, false],
      ['cr', 1, false, true],
      ['d', 2, false, false],
      ['toc', 4, true, false],
      ['c1', 6, true, false],
      ['c2', 10, true, false]
    ]);
    expect(p.total).toBe(12);
    expect(p.firstBody).toBe(6);
  });
});

describe('folios, heads and Contents numbers', () => {
  const placed = placeChunks([c('t', 'front', 1, false), c('toc', 'toc', 1, true), c('c1', 'body', 3, true, true), c('p1', 'part', 1, true, true), c('c2', 'body', 2, true, true)], 'c1');
  const heads = { recto: 'TITLE', verso: 'AUTHOR' };
  it('counts from the first chapter, blank versos included, and leaves front matter empty', () => {
    expect(placed.firstBody).toBe(4);
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => folio(i, placed.firstBody))).toEqual(['', '', '', '', '1', '2', '3']);
    expect(folio(5, -1)).toBe('');
  });
  it('no running head on front matter, the Contents or a chapter opener; verso and recto heads alternate after it', () => {
    const c1 = placed.chunks.find((x) => x.id === 'c1')!;
    const l = labelsFor(c1, placed, heads);
    expect(l.labels).toEqual(['1', '2', '3']);
    expect(l.heads).toEqual(['', c1.start % 2 === 0 ? 'AUTHOR' : 'TITLE', c1.start % 2 === 0 ? 'TITLE' : 'AUTHOR'].map((v, i) => (i === 0 ? '' : v)));
    expect(labelsFor(placed.chunks[0], placed, heads).heads).toEqual(['']);
    expect(labelsFor(placed.chunks[1], placed, heads).heads).toEqual(['']);
  });
  it('a part page carries no folio, and a chapter with no running head (an override) has none on any page', () => {
    const part = placed.chunks.find((x) => x.id === 'p1')!;
    expect(labelsFor(part, placed, heads).labels).toEqual(['']);
    const quiet = placeChunks([c('c1', 'body', 3, true, true, true)], 'c1').chunks[0];
    expect(labelsFor(quiet, placeChunks([c('c1', 'body', 3, true, true, true)], 'c1'), heads).heads).toEqual(['', '', '']);
  });
  it('the Contents numbers are the folios of each chunk’s first page', () => {
    const l = labelsFor(placed.chunks[1], placed, heads);
    expect(l.toc).toMatchObject({ c1: '1', p1: '5', c2: '7' });
  });
});

describe('T1 numbering', () => {
  const plan = placeChunks([c('title', 'front', 1, true), c('toc', 'toc', 2, true), c('ch1', 'body', 4, true, true), c('ch2', 'body', 3, true, true)], 'ch1');
  const ch1 = plan.chunks.find((p) => p.id === 'ch1')!;
  const toc = plan.chunks.find((p) => p.id === 'toc')!;

  it('roman numerals for the first twelve', () => {
    expect([1, 2, 4, 9, 14, 40].map(roman)).toEqual(['i', 'ii', 'iv', 'ix', 'xiv', 'xl']);
  });
  it('the first chapter can start at any page number', () => {
    expect(labelsFor(ch1, plan, null, { ...PLAIN_NUMBERING, startPage: 5 }).labels[1]).toBe('6');
    expect(labelsFor(ch1, plan, null, { ...PLAIN_NUMBERING, startPage: 5 }).toc.ch1).toBe('5');
  });
  it('a chapter opener carries no number when the book says so, and the pages after it do', () => {
    const l = labelsFor(ch1, plan, null, { ...PLAIN_NUMBERING, openerFolios: false }).labels;
    expect(l[0]).toBe('');
    expect(l[1]).not.toBe('');
  });
  it('the contents are numbered in Roman only when asked', () => {
    expect(labelsFor(toc, plan, null).labels.every((x) => x === '')).toBe(true);
    const r = labelsFor(toc, plan, null, { ...PLAIN_NUMBERING, frontNumbers: 'roman' }).labels;
    expect(r[0]).toMatch(/^[ivx]+$/);
    expect(r[1]).toMatch(/^[ivx]+$/);
  });
  it('heads can differ by chapter', () => {
    const l = labelsFor(ch1, plan, (id) => ({ verso: `v-${id}`, recto: `r-${id}` }));
    expect(l.heads[1]).toBe('v-ch1');
    expect(l.heads[2]).toBe('r-ch1');
  });
});
