import { describe, expect, it } from 'vitest';
import { blockIds, findBlock, headingId } from './blockId';
import { parseManuscript } from './manuscript';
import { outline, writeTarget } from './structure';

const make = (md: string) => parseManuscript('# One\n\n' + md).chapters[0]!.blocks;

describe('T4: content-anchored block ids', () => {
  const A = 'The rain came in off the river.\n\nA second paragraph about the market.\n\n***\n\nA third paragraph, after the break.\n';
  it('are the same for the same words, wherever the block sits', () => {
    const before = blockIds(make(A));
    const after = blockIds(make('A new first paragraph added above it all.\n\n' + A));
    expect(after.slice(1)).toEqual(before);
    expect(new Set(before).size).toBe(before.length);
  });

  it('change when the block’s own words change, and only that block’s', () => {
    const a = blockIds(make(A));
    const b = blockIds(make(A.replace('second paragraph', 'second, edited paragraph')));
    expect(b[0]).toBe(a[0]);
    expect(b[1]).not.toBe(a[1]);
    expect(b[3]).toBe(a[3]);
  });

  it('tell identical blocks apart by order, and give a scene break the paragraph it follows', () => {
    const ids = blockIds(make('Same line.\n\nSame line.\n\n***\n\nSame line.\n'));
    expect(ids[0]).not.toBe(ids[1]);
    expect(ids[1]).toBe(ids[0] + '.2');
    expect(ids[3]).toBe(ids[0] + '.3');
    expect(ids[2]).toMatch(/^scene-/);
    // a break after a different paragraph is a different break
    expect(blockIds(make('Other line.\n\n***\n\nMore.\n'))[1]).not.toBe(ids[2]);
  });

  it('find a block again after the manuscript is rearranged', () => {
    const blocks = make(A);
    const id = blockIds(blocks)[1]!;
    const moved = make('Inserted.\n\nAnother insert.\n\n' + A);
    expect(findBlock('One', moved, id)).toBe(3);
    expect(findBlock('One', make(A.replace('market', 'harbour')), id)).toBeNull();
    expect(findBlock('One', blocks, headingId('One'))).toBe(-1);
  });

  it('are in the outline and the write target', () => {
    const ch = { id: 'c1', title: 'One', blocks: make(A) };
    const o = outline([ch]);
    expect(o[0]!.blocks.map((b) => b.id)).toEqual([headingId('One'), ...blockIds(ch.blocks)]);
    expect(writeTarget([ch], 'c1', 1)!.blockId).toBe(blockIds(ch.blocks)[1]);
    expect(writeTarget([ch], 'c1', -1)!.blockId).toBe(headingId('One'));
  });
});
