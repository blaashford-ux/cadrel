import { describe, expect, it } from 'vitest';
import { readSpine } from '../src/shared/cover/readTemplate';

/** A drawing like a template: white, a grey edge round it, fold lines a spine apart about the middle, and a box on the back that is not a fold. */
function drawn(width: number, height: number, spine: number, folds = true) {
  const d = new Uint8ClampedArray(width * height * 4).fill(255);
  const paint = (x0: number, x1: number, y0: number, y1: number, v: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d.set([v, v, v, 255], (y * width + x) * 4);
  };
  const a = Math.round((width - spine) / 2);
  if (folds) for (const x of [a, a + spine]) paint(x - 1, x + 2, 0, height, 40);
  paint(Math.round(width * 0.32), Math.round(width * 0.42), Math.round(height * 0.75), Math.round(height * 0.88), 120);
  return { d, a };
}

describe('reading the spine off a KDP template (step 18)', () => {
  it('finds the two folds at several page counts', () => {
    for (const spine of [20, 60, 140]) {
      const { d, a } = drawn(1600, 1140, spine);
      const got = readSpine(d, 1600, 1140)!;
      expect(Math.abs(got.back * 1600 - a)).toBeLessThanOrEqual(3);
      expect(Math.abs(got.front * 1600 - (a + spine))).toBeLessThanOrEqual(3);
    }
  });
  it('says nothing when there are no folds to see', () => {
    expect(readSpine(drawn(1600, 1140, 60, false).d, 1600, 1140)).toBeNull();
  });
});
