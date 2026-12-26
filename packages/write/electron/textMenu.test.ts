import { describe, expect, it, vi } from 'vitest';
import { textMenuItems } from './textMenu';

const base = { isEditable: true, selectionText: '', misspelledWord: '', dictionarySuggestions: [] as string[] };
const labels = (p: Partial<typeof base>, act = { replace: vi.fn(), learn: vi.fn() }) => textMenuItems({ ...base, ...p }, act).map((i) => i.label ?? i.role ?? '-');

describe('the right-click menu for text', () => {
  it('offers the spellings first, then Add to dictionary, then the edit commands', () => {
    expect(labels({ misspelledWord: 'teh', dictionarySuggestions: ['the', 'ten'] })).toEqual(['the', 'ten', 'Add to dictionary', '-', 'cut', 'copy', 'paste', 'selectAll']);
    expect(labels({ misspelledWord: 'xqz' })[0]).toBe('No suggestions');
    expect(labels({})).toEqual(['cut', 'copy', 'paste', 'selectAll']);
  });

  it('offers only Copy on text that cannot be changed, and nothing on nothing', () => {
    expect(labels({ isEditable: false, selectionText: 'word', misspelledWord: 'teh' })).toEqual(['copy']);
    expect(labels({ isEditable: false })).toEqual([]);
  });

  it('replaces with the word picked', () => {
    const act = { replace: vi.fn(), learn: vi.fn() };
    (textMenuItems({ ...base, misspelledWord: 'teh', dictionarySuggestions: ['the'] }, act)[0]!.click as () => void)();
    expect(act.replace).toHaveBeenCalledWith('the');
  });
});
