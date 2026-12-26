import { describe, expect, it } from 'vitest';
import type { BookWithEditions, ProjectTree } from '@cadrel/kernel';
import { bookRecord, saveBookRecord, seriesOf, type RecordDeps } from '../src/main/bookRecord';

const project = (id: string, name: string, parentId: string | null, order = 0) => ({ id, name, parentId, kind: '', status: 'active' as const, order, workflowId: null, stage: null, createdAt: '', updatedAt: '' });
const tree: ProjectTree = {
  projects: [project('s', 'Dragon Rider', null), project('a', 'Ember', 's', 0), project('b', 'Ash', 's', 1)],
  links: [{ projectId: 'b', module: 'write', ref: 'Ash' }]
};

function fake(settings: Record<string, { saved: boolean; title: string; subtitle: string; author: string }>, books: BookWithEditions[] = [], links: { bookId: string; projectId: string }[] = []) {
  const writes: [string, unknown][] = [];
  const entry = (i: { title: string; subtitle?: string; penName?: string }, id = `e${books.length + 1}`) => ({ id, title: i.title, subtitle: i.subtitle ?? '', penName: i.penName ?? '', editions: [] }) as unknown as BookWithEditions;
  const deps: RecordDeps = {
    tree,
    catalogue: {
      books: async () => books,
      projectLinks: async () => links,
      createBook: async (i) => (books.push(entry(i)), books[books.length - 1]!),
      updateEdition: async (id, patch) => Object.assign(books.flatMap((b) => b.editions).find((e) => e.id === id)!, patch),
      updateBook: async (id, patch) => Object.assign(books.find((b) => b.id === id)!, patch),
      linkProject: async (bookId, projectId) => void links.push({ bookId, projectId: projectId! })
    },
    penNames: async () => ['A. Rider'],
    manuscripts: async () => Object.keys(settings),
    read: async (file) => settings[file]!,
    write: async (file, patch) => (writes.push([file, patch]), void Object.assign(settings[file]!, patch, { saved: true }))
  };
  return { deps, books, links, writes };
}

describe('a Book’s details', () => {
  it('take the series and number from the tree', () => {
    expect(seriesOf(tree, 'b')).toEqual({ name: 'Dragon Rider', number: 2 });
    expect(seriesOf(tree, 's')).toBeNull();
  });

  it('start from what the manuscript already says, and write nothing until saved', async () => {
    const f = fake({ '/p/Ash/Ash.md': { saved: true, title: 'Ash and Bone', subtitle: '', author: 'A. Rider' } });
    const r = await bookRecord(f.deps, 'b');
    expect(r).toMatchObject({ linked: false, title: 'Ash and Bone', author: 'A. Rider', conflicts: [] });
    expect(f.books).toHaveLength(0);
    expect(f.writes).toEqual([]);
  });

  it('show both values when two copies disagree, and use the one picked everywhere', async () => {
    const book = { id: 'e1', title: 'Ash', subtitle: '', penName: 'A. Rider', editions: [] } as unknown as BookWithEditions;
    const f = fake({ '/p/Ash/Ash.md': { saved: true, title: 'Ashes', subtitle: '', author: 'A. Rider' } }, [book], [{ bookId: 'e1', projectId: 'b' }]);
    const r = await bookRecord(f.deps, 'b');
    expect(r.conflicts).toEqual([{ field: 'title', values: [{ from: 'Book details', value: 'Ash' }, { from: 'Ash', value: 'Ashes' }] }]);
    expect(f.writes).toEqual([]);
    const after = await saveBookRecord(f.deps, 'b', { title: 'Ashes' });
    expect(after.conflicts).toEqual([]);
    expect(f.books[0]!.title).toBe('Ashes');
  });

  it('make the catalogue entry on the first save, and offer rather than link an entry with the same title', async () => {
    const f = fake({ '/p/Ash/Ash.md': { saved: false, title: 'Ash', subtitle: '', author: '' } }, [{ id: 'old', title: 'ash', subtitle: '', penName: 'Z', editions: [] } as unknown as BookWithEditions]);
    expect((await bookRecord(f.deps, 'b')).matches).toEqual([{ bookId: 'old', title: 'ash', author: 'Z' }]);
    expect(f.links).toEqual([]);
    const r = await saveBookRecord(f.deps, 'b', { author: 'A. Rider' });
    expect(r.linked).toBe(true);
    expect(f.writes).toEqual([['/p/Ash/Ash.md', { author: 'A. Rider' }]]);
    await expect(saveBookRecord(f.deps, 'b', { title: ' ' })).rejects.toThrow('needs a title');
  });
});
