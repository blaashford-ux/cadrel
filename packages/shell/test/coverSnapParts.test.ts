import { describe, expect, it } from 'vitest';
import type { Design, Frame } from '../src/shared/cover/doc';
import { snapAll, wrapParts } from '../src/shared/cover/snap';

// a 6 x 9 paperback wrap with a 0.5 in spine: 12.75 x 9.25 in at 300 pixels to the inch
const wrap = { kind: 'paperback', canvas: { w: 3825, h: 2775 }, guides: [], layers: [], edition: null, template: { src: { path: 't.png', hash: 'h' }, opacity: 0.3, hidden: true, back: 6.125 / 12.75, front: 6.625 / 12.75 } } as unknown as Design;
const centred = (at: number, w: number): Frame => ({ x: at - w / 2 + 0.004, y: 0.5 - 0.05 + 0.004, w, h: 0.1, rot: 0 });
const mid = (f: Frame) => [f.x + f.w / 2, f.y + f.h / 2];

describe('a wrap’s back, spine and front', () => {
  it('each snap an item to the centre seen on the printed book, template shown or hidden', () => {
    const [back, spine, front] = wrapParts(wrap)!.parts;
    expect(back!.x0).toBeCloseTo(0.125 / 12.75, 5);
    expect(front!.x1).toBeCloseTo(1 - 0.125 / 12.75, 5);
    for (const [p, w] of [[back!, 0.2], [spine!, 0.02], [front!, 0.2]] as const) {
      const want = (p.x0 + p.x1) / 2;
      const [x, y] = mid(snapAll(centred(want, w), wrap, []).frame);
      expect(x, p.name).toBeCloseTo(want, 6);
      expect(y, p.name).toBeCloseTo(0.5, 6);
    }
  });

  it('leaves an eBook cover snapping to its own centre', () => {
    const ebook = { kind: 'ebook', canvas: { w: 1600, h: 2560 }, guides: [], layers: [], template: null, edition: null } as unknown as Design;
    expect(wrapParts(ebook)).toBeNull();
    expect(mid(snapAll(centred(0.5, 0.3), ebook, []).frame)[0]).toBeCloseTo(0.5, 6);
  });
});
