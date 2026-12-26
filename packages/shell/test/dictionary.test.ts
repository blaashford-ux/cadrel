import { describe, expect, it, vi } from 'vitest';
import { createDictionary } from '../src/main/dictionary';

describe('the Studio’s dictionary', () => {
  it('gives every checker the Studio’s words and takes back a removed one', async () => {
    let kept = [{ word: 'Ashgrove', scopeId: '' }, { word: 'Mara', scopeId: '' }];
    const session = { addWordToSpellCheckerDictionary: vi.fn(), removeWordFromSpellCheckerDictionary: vi.fn() };
    const words = { list: async () => kept, add: async () => undefined, remove: async (w: string) => void (kept = kept.filter((x) => x.word !== w)) };
    const d = createDictionary(() => ({ me: 'a', service: { as: () => ({ words }) } }) as never, () => [session] as never);
    await d.sync();
    expect(session.addWordToSpellCheckerDictionary.mock.calls.map((c) => c[0])).toEqual(['Ashgrove', 'Mara']);
    await d.remove('Mara');
    expect(session.removeWordFromSpellCheckerDictionary).toHaveBeenCalledWith('Mara');
  });
});
