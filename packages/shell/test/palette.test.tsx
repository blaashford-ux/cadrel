import { describe, expect, it } from 'vitest';
import { matching, type PaletteItem } from '../src/renderer/Palette';

const item = (group: PaletteItem['group'], label: string, hint?: string): PaletteItem => ({ group, label, ...(hint ? { hint } : {}), run: () => undefined });
const items = [item('Page', 'Planner'), item('Series', 'The Saga'), item('Book', 'Ash', 'The Saga'), item('File', 'plan.md', 'Saga/Notes/plan.md')];

describe('Ctrl+K', () => {
  it('matches every word anywhere, putting what starts with the words first', () => {
    expect(matching(items, 'plan').map((i) => i.label)).toEqual(['Planner', 'plan.md']);
    expect(matching(items, 'saga ash').map((i) => i.label)).toEqual(['Ash']);
    expect(matching(items, '')).toHaveLength(4);
    expect(matching(items, 'zzz')).toEqual([]);
  });
});
