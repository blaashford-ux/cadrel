import { describe, expect, it } from 'vitest';
import type { Block } from './manuscript';
import type { PrintTweak } from './model';
import { anchorFor, hashText, resolveTweaks } from './printTweaks';

const para = (text: string): Block => ({ t: 'para', inlines: [{ t: 'text', text }] });
const chapter = (title: string, texts: string[]) => ({ title, blocks: texts.map(para) });
const tweakOf = (c: ReturnType<typeof chapter>, index: number, kind: PrintTweak['kind'], id = 't1'): PrintTweak => ({ id, kind, edition: '', chapter: c.title, ...anchorFor(c.blocks, index)! });

describe('print tweaks', () => {
  const ch = chapter('One', ['It was a dark night.', 'The rain came down in sheets.', 'Nobody moved.']);

  it('ignores spacing when hashing a paragraph', () => {
    expect(hashText('a  b\n c')).toBe(hashText('a b c'));
    expect(hashText('a b c')).not.toBe(hashText('a b d'));
  });

  it('applies to its paragraph', () => {
    const r = resolveTweaks([ch], [tweakOf(ch, 1, 'tighten')]);
    expect(r.stale).toEqual([]);
    expect(r.applied.get('One')!.get(1)).toEqual(['tighten']);
  });

  it('survives an unrelated edit: text added before it, after it, and in other chapters', () => {
    const t = tweakOf(ch, 1, 'keepNext');
    const edited = chapter('One', ['A new first paragraph.', ...ch.blocks.map((b) => (b.t === 'para' && b.inlines[0]!.t === 'text' ? b.inlines[0]!.text : '')), 'And a new last one.']);
    const r = resolveTweaks([chapter('Zero', ['Before everything.']), edited, chapter('Two', ['Elsewhere.'])], [t]);
    expect(r.stale).toEqual([]);
    expect(r.applied.get('One')!.get(2)).toEqual(['keepNext']); // it moved down one, the tweak followed
  });

  it('goes stale when its paragraph changes, and is never moved to another paragraph', () => {
    const t = tweakOf(ch, 1, 'tighten');
    const changed = chapter('One', ['It was a dark night.', 'The rain came down in torrents.', 'Nobody moved.']);
    const r = resolveTweaks([changed], [t]);
    expect(r.stale.map((x) => x.id)).toEqual(['t1']);
    expect(r.applied.size).toBe(0);
  });

  it('goes stale when its chapter is renamed or gone', () => {
    const t = tweakOf(ch, 0, 'loosen');
    expect(resolveTweaks([chapter('Uno', ['It was a dark night.'])], [t]).stale).toHaveLength(1);
    expect(resolveTweaks([], [t]).stale).toHaveLength(1);
  });

  it('tells apart two paragraphs with the same words by what comes before', () => {
    const twin = chapter('One', ['First.', 'Nobody moved.', 'Then wind.', 'Nobody moved.']);
    const t = tweakOf(twin, 3, 'extraLine');
    expect(resolveTweaks([twin], [t]).applied.get('One')!.has(3)).toBe(true);
  });

  it('lets the later of tighten and loosen win, and counts only this edition', () => {
    const a = tweakOf(ch, 0, 'tighten', 'a');
    const b = tweakOf(ch, 0, 'loosen', 'b');
    expect(resolveTweaks([ch], [a, b]).applied.get('One')!.get(0)).toEqual(['loosen']);
    const other: PrintTweak = { ...a, edition: 'pb-5x8' };
    expect(resolveTweaks([ch], [other], 'pb-6x9').applied.size).toBe(0);
    expect(resolveTweaks([ch], [other], 'pb-6x9').stale).toEqual([]);
    expect(resolveTweaks([ch], [other], 'pb-5x8').applied.size).toBe(1);
  });
});
