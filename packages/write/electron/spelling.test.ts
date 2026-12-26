import path from 'node:path';
import os from 'node:os';
import { mkdtempSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
// @ts-expect-error a build script
import { copyDictionaries } from '../scripts/dictionaries.mjs';
import { setAssetsDir } from './export/deps';
import { bundledFor, computerHas, misspelt } from './spelling';

vi.mock('electron', () => ({ app: { getAppPath: () => '' } }));

describe('the dictionaries that come with Cadrel', () => {
  beforeAll(() => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'dict-'));
    copyDictionaries(path.join(dir, 'dictionaries'));
    setAssetsDir(dir);
  });
  it('checks each kind of English by its own spelling', async () => {
    const words = ['colour', 'color', 'teh'];
    expect(Object.keys(await misspelt('en-AU', words)).sort()).toEqual(['color', 'teh']);
    expect(Object.keys(await misspelt('en-US', words)).sort()).toEqual(['colour', 'teh']);
    expect((await misspelt('en-GB', ['teh'])).teh).toContain('the');
    expect(Object.keys(await misspelt('en-CA', ['colour', 'don’t']))).toEqual([]);
    expect(await misspelt('fr-FR', words)).toEqual({});
  }, 60000);
  it('stands in only where the computer has not got the language', () => {
    expect(computerHas('en-AU', ['en-US', 'en-AU'], new Set())).toBe(true);
    expect(computerHas('en-AU', ['en-US'], new Set())).toBe(false);
    expect(computerHas('en', ['en-US'], new Set())).toBe(true);
    expect(computerHas('en-GB', ['en-GB'], new Set(['en-GB']))).toBe(false);
    expect(bundledFor('en-NZ')).toBe('en-US');
    expect(bundledFor('de')).toBeNull();
  });
});
