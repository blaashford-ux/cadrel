import { describe, expect, it } from 'vitest';
import { scanCleanup } from '../export/cleanup';
import { changeElements, findElements } from './elements';

const md = '# One\n\n\\[+800 XP]\n\n::: system\nFlash Step\n:::\n\n# Two\n\n\\[+800 XP]\n';
const starts = [0, 8];

describe('book elements for AI tools', () => {
  it('lists, titles and unwraps', () => {
    expect(findElements(md)).toMatchObject([{ id: 0, name: 'system', title: '', body: 'Flash Step' }]);
    const titled = changeElements(md, [{ action: 'set', element: 0, title: 'Ability' }], starts).text;
    expect(titled).toContain('::: system Ability\nFlash Step\n:::\n');
    expect(changeElements(md, [{ action: 'unwrap', element: 0 }], starts).text).toContain('\nFlash Step\n');
  });

  it('wraps every occurrence, or only one chapter’s', () => {
    const wrap = { action: 'wrap', text: '\\[+800 XP]', name: 'system', body: '+800 XP' } as const;
    expect(() => changeElements(md, [wrap], starts)).toThrow(/occur 2 times/);
    expect(changeElements(md, [{ ...wrap, occurrence: 'all' }], starts).changed).toBe(2);
    expect(changeElements(md, [{ ...wrap, chapter: 1 }], starts).text).toMatch(/# Two\n\n::: system\n\+800 XP\n:::\n$/);
  });

  it('refuses to nest or overlap', () => {
    expect(() => changeElements(md, [{ action: 'wrap', text: 'Flash Step', name: 'system' }], starts)).toThrow(/not found/);
    expect(() => changeElements(md, [{ action: 'unwrap', element: 0 }, { action: 'set', element: 0, title: 'x' }], starts)).toThrow(/overlaps/);
  });

  it('cleanup leaves elements alone', () => {
    const found = scanCleanup('Book.md', '# One\n\n::: stats\nLevel: 14\nXP: 100\nHP: 3\n:::\n\n::: system\n[Quest]\n:::\n');
    expect(found).toEqual([]);
  });
});
