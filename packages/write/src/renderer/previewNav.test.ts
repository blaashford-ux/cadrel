import { describe, expect, it } from 'vitest';
import { parseManuscript } from '../shared/export/manuscript';
import { outline } from '../shared/export/structure';
import { pick, reselect } from './previewNav';

const outlineOf = (md: string) => outline(parseManuscript('# One\n\n' + md).chapters.map((c, i) => ({ id: 'c' + i, title: c.title, blocks: c.blocks })));

describe('T4: a selection follows its block', () => {
  const md = 'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.\n';
  it('moves with the block when text is added above it', () => {
    const p = pick(outlineOf(md), 'c0', 2)!;
    expect(p.text).toBe('Third paragraph.');
    const after = reselect(outlineOf('New opening.\n\n' + md), p)!;
    expect(after.b).toBe(3);
    expect(after.text).toBe('Third paragraph.');
  });
  it('is dropped when the block’s own words change, rather than pointing at some other block', () => {
    const p = pick(outlineOf(md), 'c0', 1)!;
    expect(reselect(outlineOf(md.replace('Second', 'Changed second')), p)).toBeNull();
  });
  it('stays on the chapter heading', () => {
    const p = pick(outlineOf(md), 'c0', -1)!;
    expect(reselect(outlineOf('Intro.\n\n' + md), p)!.b).toBe(-1);
  });
});
