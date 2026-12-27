import { describe, expect, it } from 'vitest';
import type { EditionSpec } from '@cadrel/kernel';
import { applyEditionSpec } from '../src/shared/cover/editionSize';
import { ebookIntoWrap, templateDisagrees, wrapGuides } from '../src/shared/cover/wrapGuides';
import { titleBlock } from '../src/shared/cover/arrange';
import { newDesign, newText, type Design } from '../src/shared/cover/doc';

const spec = (pages: number): EditionSpec => ({ bookKey: 'b', editionId: 'pb', title: 'B', name: 'Paperback', kind: 'paperback', channel: 'kdp', trim: '6x9', paper: 'cream', bleed: false, pages, isbn: '', madeAt: '', publishedAt: '', publishedBy: '' });
const sized = (pages: number): Design => applyEditionSpec(newDesign('paperback', { w: 3900, h: 2775 }), spec(pages))!;
const at = (d: Design, x: number, w: number) => ({ ...newText('x', { frame: { x, y: 0.2, w, h: 0.1, rot: 0 } }) });
const px = (d: Design, i: number) => [Math.round(d.layers[i]!.frame.x * d.canvas.w), Math.round(d.layers[i]!.frame.w * d.canvas.w)];

describe('a wrap drawn from the numbers (step 22)', () => {
  it('moves the back, spine and front as three parts when the page count changes, and stretches nothing on them', () => {
    let d = sized(200);
    const g = wrapGuides(d)!;
    const [back, spine, front] = g.parts as [typeof g.parts[0], typeof g.parts[0], typeof g.parts[0]];
    d = { ...d, layers: [at(d, back.x0 + 0.05, 0.2), at(d, (spine.x0 + spine.x1) / 2 - 0.01, 0.02), at(d, front.x0 + 0.05, 0.2), at(d, 0, 1)] };
    const next = applyEditionSpec(d, spec(400))!;
    const grown = next.canvas.w - d.canvas.w;
    expect(grown).toBeGreaterThan(100);
    expect(px(next, 0)).toEqual(px(d, 0));
    expect(Math.abs(px(next, 2)[0]! - px(d, 2)[0]! - grown)).toBeLessThanOrEqual(2);
    expect(px(next, 2)[1]).toBe(px(d, 2)[1]);
    expect(Math.abs(px(next, 1)[0]! - px(d, 1)[0]! - grown / 2)).toBeLessThanOrEqual(2);
    expect(next.layers[3]!.frame).toMatchObject({ x: 0, w: 1 });
  });

  it('puts the barcode on the back beside the spine, inside the trim', () => {
    const g = wrapGuides(sized(300))!;
    expect(g.barcode.x + g.barcode.w).toBeLessThan(g.parts[0]!.x1);
    expect(g.barcode.y + g.barcode.h).toBeLessThan(g.trim.y + g.trim.h);
    expect(wrapGuides(newDesign('ebook', { w: 1600, h: 2560 }))).toBeNull();
  });

  it('says when an imported template is for another page count', () => {
    const d = sized(300);
    const g = wrapGuides(d)!;
    const t = (back: number, front: number) => ({ ...d, template: { src: { path: 't', hash: '' }, opacity: 0.3, hidden: false, back, front } });
    expect(templateDisagrees(t(g.parts[1]!.x0, g.parts[1]!.x1))).toBeNull();
    expect(templateDisagrees(t(g.parts[1]!.x0 - 0.02, g.parts[1]!.x1 + 0.02))).toMatch(/disagree/);
  });

  it('lays the title block on the front cover', () => {
    const d = sized(300);
    const front = wrapGuides(d)!.parts[2]!;
    const r = titleBlock(d, 'centre', 'x', { title: 'The Ferry', author: 'A Writer' }, (s, f) => s.length * f.px * 0.5);
    expect(r.ids.length).toBe(2);
    for (const l of r.design.layers) {
      expect(l.frame.x).toBeGreaterThanOrEqual(front.x0);
      expect(l.frame.x + l.frame.w).toBeLessThanOrEqual(front.x1 + 0.001);
    }
  });

  it('copies an eBook cover onto the front of a wrap', () => {
    const d = sized(300);
    const front = wrapGuides(d)!.parts[2]!;
    const ebook = { ...newDesign('ebook'), layers: [newText('Title', { frame: { x: 0.1, y: 0.1, w: 0.8, h: 0.1, rot: 0 } })] };
    const r = ebookIntoWrap(d, ebook)!;
    expect(r.layers[0]!.frame.x).toBeGreaterThan(front.x0);
    expect(r.layers[0]!.frame.x + r.layers[0]!.frame.w).toBeLessThan(front.x1);
    expect(r.background).toEqual(ebook.background);
    expect(ebookIntoWrap(newDesign('paperback', { w: 3900, h: 2775 }), ebook)).toBeNull();
  });
});
