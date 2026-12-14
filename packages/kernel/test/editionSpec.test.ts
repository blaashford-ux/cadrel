import { beforeEach, describe, expect, it } from 'vitest';
import { COVER_BLEED, EditionSpecError, coverStale, listEditionSpecs, parseTrim, publishEditionSpecs, spineInches, wrapSize, type Db } from '../src';
import { memoryDb } from './sqlite';

let db: Db;
const c = (now = '2026-12-14T10:00:00Z') => ({ studioId: 's1', actor: 'p1', now });
const spec = (o: Record<string, unknown> = {}) => ({ bookKey: 'Saga/The Lost King.md', editionId: 'pb', title: 'The Lost King', name: 'Paperback 6 × 9', kind: 'paperback', channel: 'kdp', trim: '6x9', paper: 'cream', bleed: true, pages: 312, isbn: '978-1-23456-789-7', ...o });
beforeEach(() => void (db = memoryDb()));

describe('spine, wrap and stale covers', () => {
  it('reads a trim, and works the spine from the pages and the paper', () => {
    expect(parseTrim('5.5x8.5')).toEqual({ width: 5.5, height: 8.5 });
    expect(parseTrim('big')).toBeNull();
    expect(spineInches(312, 'cream')).toBe(0.78);
    expect(spineInches(300, 'white')).toBe(0.6756);
    expect(spineInches(300, 'mystery')).toBeNull();
  });
  it('makes the wrap: two covers, the spine and bleed on each edge; a hardcover adds its board', () => {
    expect(wrapSize({ kind: 'paperback', trim: '6x9', paper: 'cream', pages: 312 })).toMatchObject({ spine: 0.78, width: 6 + 6 + 0.78 + 2 * COVER_BLEED, height: 9.25 });
    const hc = wrapSize({ kind: 'hardcover', trim: '6x9', paper: 'cream', pages: 312 })!;
    expect(hc.width).toBeCloseTo(12.78 + 0.25 + 1.2, 4);
    expect(wrapSize({ kind: 'paperback', trim: '', paper: 'cream', pages: 312 })).toBeNull();
    expect(wrapSize({ kind: 'paperback', trim: '6x9', paper: 'cream', pages: null })).toBeNull();
  });
  it('a cover is stale when the trim, the paper or the spine (past the tolerance) changed, with the reason in words', () => {
    const made = { pages: 312, trim: '6x9', paper: 'cream' };
    expect(coverStale(made, { pages: 312, trim: '6x9', paper: 'cream' })).toEqual({ stale: false, reasons: [] });
    expect(coverStale(made, { pages: 314, trim: '6x9', paper: 'cream' }).stale).toBe(false); // 0.005 in: inside the tolerance
    const grown = coverStale(made, { pages: 380, trim: '6x9', paper: 'cream' });
    expect(grown.stale).toBe(true);
    expect(grown.reasons[0]).toMatch(/spine was 0\.780 in for 312 pages.*380 pages, a 0\.950 in spine/);
    expect(coverStale(made, { pages: 312, trim: '5.5x8.5', paper: 'cream' }).reasons[0]).toMatch(/made for a 6x9 book; the edition is now 5\.5x8\.5/);
    expect(coverStale(made, { pages: 312, trim: '6x9', paper: 'white' }).reasons[0]).toMatch(/cream paper.*white/);
  });
});

describe('publishing editions to the Studio', () => {
  it('keeps one row per book and edition, replaced by the next export, and reads them back', async () => {
    expect(await publishEditionSpecs(db, c(), [spec(), spec({ editionId: 'hc', kind: 'hardcover', name: 'Hardcover', pages: 330 })])).toEqual({ published: 2 });
    await publishEditionSpecs(db, c('2026-12-15T10:00:00Z'), [spec({ pages: 320, madeAt: '2026-12-15T09:59:00Z' })]);
    const all = await listEditionSpecs(db, 's1');
    expect(all.map((e) => [e.editionId, e.pages])).toEqual([['pb', 320], ['hc', 330]]);
    expect(all[0]).toMatchObject({ title: 'The Lost King', trim: '6x9', paper: 'cream', bleed: true, isbn: '978-1-23456-789-7', publishedBy: 'p1' });
    expect((await listEditionSpecs(db, 's1', { bookKey: 'Saga/The Lost King.md' })).length).toBe(2);
    expect((await listEditionSpecs(db, 's1', { isbn: 'nope' })).length).toBe(0);
    expect((await listEditionSpecs(db, 's2')).length).toBe(0);
    expect(await db.first('SELECT action FROM audit WHERE action = ?', ['edition.publish'])).toBeTruthy();
  });
  it('refuses what it cannot keep, in words', async () => {
    const bad = (o: Record<string, unknown>) => publishEditionSpecs(db, c(), [spec(o)]).then(() => 'ok', (e) => (e instanceof EditionSpecError ? e.message : `other:${e}`));
    expect(await bad({ kind: 'ebook' })).toMatch(/Only print editions/);
    expect(await bad({ pages: 0 })).toMatch(/page count/);
    expect(await bad({ trim: 'wide' })).toMatch(/not a trim size/);
    expect(await bad({ editionId: 'a b' })).toMatch(/id of letters/);
    expect(await bad({ bookKey: '' })).toMatch(/names its book/);
    await expect(publishEditionSpecs(db, c(), [])).rejects.toThrow(/between 1 and 50/);
  });
});
