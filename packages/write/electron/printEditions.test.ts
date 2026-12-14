import { describe, expect, it } from 'vitest';
import type { ExportOutput } from '../src/shared/api';
import { printEditionsToPublish } from './printEditions';

const spec = { title: 'T', kind: 'paperback' as const, channel: 'kdp', trim: '6x9', paper: 'cream', bleed: false, isbn: '' };
const out = (o: Partial<ExportOutput>): ExportOutput => ({ kind: 'pdf', path: '/p/x.pdf', bytes: 1, warnings: [], ...o });

describe('which exported files the Studio hears about', () => {
  const dir = '/data/Dragon Rider';
  const file = '/data/Dragon Rider/Book Four.md';
  it('keys them by the project folder and the manuscript inside it, one entry per print edition', () => {
    const r = printEditionsToPublish(file, dir, [out({ kind: 'epub' }), out({ editionId: 'pb', edition: 'Paperback', pages: 300, spec }), out({ editionId: 'hc', edition: 'Hardcover', pages: 320, spec: { ...spec, kind: 'hardcover' } })], '2026-12-14T00:00:00Z')!;
    expect(r.bookKey).toBe('Dragon Rider/Book Four.md');
    expect(r.made.map((m) => [m.editionId, m.name, m.pages, m.spec.kind, m.madeAt])).toEqual([['pb', 'Paperback', 300, 'paperback', '2026-12-14T00:00:00Z'], ['hc', 'Hardcover', 320, 'hardcover', '2026-12-14T00:00:00Z']]);
  });
  it('uses forward slashes for a manuscript in a sub-folder, and a stand-in id and name for a book with no editions', () => {
    const r = printEditionsToPublish('/data/Saga/Novels/One.md', '/data/Saga', [out({ pages: 200, spec })], 'x')!;
    expect(r.bookKey).toBe('Saga/Novels/One.md');
    expect(r.made[0]).toMatchObject({ editionId: 'pdf', name: 'Print PDF' });
  });
  it('is nothing when no print file was made, or the book is in no project', () => {
    expect(printEditionsToPublish(file, dir, [out({ kind: 'epub' }), out({ pages: 0, spec })], 'x')).toBeNull();
    expect(printEditionsToPublish(file, null, [out({ pages: 1, spec })], 'x')).toBeNull();
  });
});
