import { describe, expect, it } from 'vitest';
import { grouped } from '../src/renderer/fileGroups';
import type { ScopeView } from '../src/shared/api';

const link = (ref: string, level: 'project' | 'book', bookId: string | null) => ({ module: 'write', ref, projectId: 'p', projectName: 'P', level, bookId, bookName: null, closed: false });
const scope = { project: 'p', book: 'b2', links: [link('Series', 'project', null), link('One', 'book', 'b1'), link('Two', 'book', 'b2')] } as unknown as ScopeView;
const items = ['One/a.md', 'Two/b.md', 'Series/bible.md', 'Other/c.md'].map((p) => ({ value: p, path: p }));

describe('the files a picker offers', () => {
  it('lists this Book, then the Series, and leaves the rest for View all', () => {
    const g = grouped(items, scope);
    expect([g.book, g.series, g.other].map((l) => l.map((i) => i.path))).toEqual([['Two/b.md'], ['Series/bible.md'], ['One/a.md', 'Other/c.md']]);
    expect(grouped(items, null).other).toHaveLength(4);
  });
});
