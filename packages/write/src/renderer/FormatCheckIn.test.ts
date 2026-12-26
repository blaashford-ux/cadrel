import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileLock } from '../shared/api';
import { checkInMade } from './FormatPage';

const fake = (states: Record<string, FileLock[]>) => {
  const left = new Map(Object.entries(states).map(([k, v]) => [k, [...v]]));
  const checkedIn: string[] = [];
  (globalThis as unknown as { window: unknown }).window = {
    cadrelWrite: {
      fileLock: {
        state: async (f: string) => (left.get(f)!.length > 1 ? left.get(f)!.shift()! : left.get(f)![0]!),
        checkIn: async (f: string, comment?: string) => (checkedIn.push(`${f}|${comment}`), { kind: 'free', version: 2 } as FileLock)
      }
    }
  };
  return checkedIn;
};
afterEach(() => delete (globalThis as { window?: unknown }).window);

describe('checking in the files an export made', () => {
  it('checks in what the vault holds for the person, waits for a new file to be taken in, and leaves the rest alone', async () => {
    const done = fake({
      '/p/Exports/a.epub': [{ kind: 'mine', version: 1, since: '', changed: true }],
      '/p/Exports/b.pdf': [{ kind: 'unmanaged' }, { kind: 'unmanaged' }, { kind: 'mine', version: 1, since: '', changed: false }],
      '/p/Exports/c.docx': [{ kind: 'other', version: 3, by: 'Ann', since: '' }],
      '/p/Exports/d.pdf': [{ kind: 'free', version: 4 }],
      '/p/Exports/e.pdf': [{ kind: 'unmanaged' }]
    });
    const lines = await checkInMade(['/p/Exports/a.epub', '/p/Exports/b.pdf', '/p/Exports/c.docx', '/p/Exports/d.pdf', '/p/Exports/e.pdf'], 1);
    expect(lines).toEqual([
      'a.epub: checked in (version 2).',
      'b.pdf: checked in (version 2).',
      'c.docx: checked out by Ann, so not checked in.',
      'd.pdf: already checked in.',
      expect.stringMatching(/^e\.pdf: not in the Studio’s vault/)
    ]);
    expect(done).toEqual(['/p/Exports/a.epub|Exported from Format', '/p/Exports/b.pdf|Exported from Format']);
  });
  it('says nothing where there is no vault', async () => {
    (globalThis as unknown as { window: unknown }).window = { cadrelWrite: {} };
    expect(await checkInMade(['/p/a.epub'])).toEqual([]);
  });
});
