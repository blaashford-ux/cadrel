import { describe, expect, it } from 'vitest';
import { applyEditionSpec } from '../src/shared/cover/editionSize';
import { newDesign, parse, serialize } from '../src/shared/cover/doc';
import { wrapParts } from '../src/shared/cover/snap';
import type { EditionSpec } from '@cadrel/kernel';

const spec = { bookKey: 'p/b.md', editionId: 'hc', name: 'Hardcover', kind: 'hardcover', trim: '6x9', paper: 'cream', pages: 300, bleed: false } as unknown as EditionSpec;

describe('a hardcover wrap', () => {
  it('puts the spine in the middle, after the board, and remembers its binding', () => {
    const d = applyEditionSpec(newDesign('paperback', { w: 100, h: 100 }), spec)!;
    const [back, spine, front] = wrapParts(d)!.parts;
    expect((spine!.x0 + spine!.x1) / 2).toBeCloseTo(0.5, 3);
    expect((back!.x1 - back!.x0) * d.canvas.w).toBeCloseTo(6 * 300, -1);
    expect((front!.x1 - front!.x0) * d.canvas.w).toBeCloseTo(6 * 300, -1);
    expect(parse(serialize(d)).edition?.binding).toBe('hardcover');
  });
});
