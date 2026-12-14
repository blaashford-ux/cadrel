import { describe, expect, it } from 'vitest';
import type { EditionSpec } from '@cadrel/kernel';
import { newDesign, parse, serialize } from '../src/shared/cover/doc';
import { applyEditionSpec, coverVerdict, spineFractions, WRAP_DPI } from '../src/shared/cover/editionSize';

const spec = (o: Partial<EditionSpec> = {}): EditionSpec => ({ bookKey: 'Saga/One.md', editionId: 'pb', title: 'One', name: 'Paperback', kind: 'paperback', channel: 'kdp', trim: '6x9', paper: 'cream', bleed: true, pages: 312, isbn: '', madeAt: '2026-12-14T00:00:00Z', ...o });

describe('a wrap sized from a published edition', () => {
  it('takes the canvas from the wrap (two covers, the spine and bleed) and puts guides on both edges of the spine', () => {
    const d = applyEditionSpec(newDesign('paperback'), spec())!;
    expect(d.canvas).toEqual({ w: Math.round((6 + 6 + 0.78 + 0.25) * WRAP_DPI), h: Math.round(9.25 * WRAP_DPI) });
    const f = spineFractions(spec())!;
    expect(d.guides.filter((g) => g.axis === 'x').map((g) => g.at)).toEqual([f.back, f.front]);
    expect((f.front - f.back) * d.canvas.w / WRAP_DPI).toBeCloseTo(0.78, 2);
    expect(d.edition).toMatchObject({ bookKey: 'Saga/One.md', editionId: 'pb', pages: 312, trim: '6x9', paper: 'cream' });
  });
  it('is refused for an ebook design or an edition that cannot give a wrap', () => {
    expect(applyEditionSpec(newDesign('ebook'), spec())).toBeNull();
    expect(applyEditionSpec(newDesign('paperback'), spec({ pages: null }))).toBeNull();
    expect(applyEditionSpec(newDesign('paperback'), spec({ trim: '' }))).toBeNull();
  });
  it('is sized again for a new page count: the old spine guides go, the person’s own guide stays, and the edition is updated', () => {
    const own = { ...newDesign('paperback'), guides: [{ axis: 'y' as const, at: 0.5 }] };
    const a = applyEditionSpec(own, spec())!;
    const b = applyEditionSpec(a, spec({ pages: 380 }))!;
    expect(b.guides).toHaveLength(3);
    expect(b.guides.some((g) => g.axis === 'y' && g.at === 0.5)).toBe(true);
    expect(b.edition!.pages).toBe(380);
    expect(b.canvas.w).toBeGreaterThan(a.canvas.w);
  });
  it('is saved with the edition it was made for and read back', () => {
    const d = applyEditionSpec(newDesign('paperback'), spec())!;
    expect(parse(serialize(d)).edition).toEqual(d.edition);
    expect(parse(serialize(newDesign('paperback'))).edition).toBeNull();
  });
});

describe('a wrap that no longer fits the book', () => {
  const made = applyEditionSpec(newDesign('paperback'), spec())!;
  it('is not stale while the book lays out the same, or within the spine tolerance', () => {
    expect(coverVerdict(made, [spec()])!.stale).toBe(false);
    expect(coverVerdict(made, [spec({ pages: 316 })])!.stale).toBe(false);
  });
  it('is stale when the book grows or the trim changes, and says why; it is silent when the edition was not published or the wrap was not sized from one', () => {
    const grown = coverVerdict(made, [spec({ pages: 340 })])!;
    expect(grown.stale).toBe(true);
    expect(grown.reasons[0]).toMatch(/312 pages.*340 pages/);
    expect(coverVerdict(made, [spec({ trim: '5.5x8.5' })])!.reasons[0]).toMatch(/6x9/);
    expect(coverVerdict(made, [spec({ editionId: 'other' })])).toBeNull();
    expect(coverVerdict(newDesign('paperback'), [spec()])).toBeNull();
  });
});
