// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

describe('a bible entry and its sheet (step 10)', () => {
  it('opens the sheet its summary names, and offers one of the same name without linking it', async () => {
    vi.stubGlobal('cadrel', { canon: {}, docs: {}, studio: {}, launch: {}, editing: {} });
    (window as unknown as { cadrel: unknown }).cadrel = { canon: {}, docs: {}, studio: {}, launch: {}, editing: {} };
    const { sheetOf } = await import('../src/renderer/Canon');
    const sheets = ['characters/Mara.md', 'locations/The Ferry.md'];
    expect(sheetOf({ name: 'Mara', aliases: [], summary: 'The full description is in characters/Mara.md.' }, sheets)).toEqual({ linked: 'characters/Mara.md', offer: null });
    expect(sheetOf({ name: 'Ferry crossing', aliases: ['the ferry'], summary: 'A crossing.' }, sheets)).toEqual({ linked: null, offer: 'locations/The Ferry.md' });
    expect(sheetOf({ name: 'Tam', aliases: [], summary: 'A boy.' }, sheets)).toEqual({ linked: null, offer: null });
  });
});
