import { describe, expect, it } from 'vitest';
import { centreIn, copyText, paste, styleOf, stylePatch } from '../src/shared/cover/clipboard';
import { addLayer, newDesign, newShape, newText } from '../src/shared/cover/doc';

const shape = () => ({ ...newShape('rect'), frame: { x: 0.1, y: 0.2, w: 0.4, h: 0.1, rot: 0 } });

describe('the cover menu’s copy, paste and place', () => {
  it('pastes onto another cover with the item’s proportions kept, and ignores other text', () => {
    const s = shape();
    const ebook = addLayer(newDesign('ebook', { w: 1600, h: 2560 }), s);
    const wide = newDesign('paperback', { w: 3200, h: 2560 });
    const r = paste(wide, copyText(ebook, [s.id]));
    const f = r.design.layers[0]!.frame;
    expect(r.ids).toHaveLength(1);
    expect(r.ids[0]).not.toBe(s.id);
    expect((f.w * 3200) / (f.h * 2560)).toBeCloseTo((0.4 * 1600) / (0.1 * 2560), 3);
    expect(paste(wide, 'just some words').design).toBe(wide);
  });

  it('centres on the cover, and leaves a locked item where it is', () => {
    const s = shape();
    const d = addLayer(newDesign('ebook'), s);
    expect(centreIn(d, [s.id], 'x').layers[0]!.frame.x).toBeCloseTo(0.3, 6);
    const locked = { ...d, layers: [{ ...d.layers[0]!, locked: true }] };
    expect(centreIn(locked, [s.id], 'y').layers[0]!.frame.y).toBeCloseTo(0.2, 6);
  });
});

describe('copying a look', () => {
  it('gives the whole look to an item of the same kind and only the effects to another, never its words or place', () => {
    const a = { ...newText('One'), weight: 700 as const, fx: { blur: 2 } };
    const b = newText('Two');
    const shape = newShape('rect');
    const style = styleOf(a);
    expect(stylePatch(b, style)).toMatchObject({ weight: 700, fx: { blur: 2 } });
    expect(stylePatch(b, style)).not.toHaveProperty('text');
    expect(stylePatch(b, style)).not.toHaveProperty('frame');
    expect(stylePatch(shape, style)).toEqual({ fx: { blur: 2 } });
  });
});
