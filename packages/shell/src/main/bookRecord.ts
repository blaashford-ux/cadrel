// A Book's details have one master: its entry in the Studio's catalogue (docs/UX-PLAN.md step 5). The export settings of its manuscripts are
// written from it, so covers, title pages, EPUBs and Preflight read the same words. Electron-free; tested in test/bookRecord.test.ts.
import { childrenOf, getProject, linksOf, type BookWithEditions, type ProjectTree } from '@cadrel/kernel';
import type { BookField, BookRecordView, EditionNumbers } from '../shared/api';

export const BOOK_FIELDS: BookField[] = ['title', 'subtitle', 'author'];
type Identity = Record<BookField, string>;

export interface RecordDeps {
  tree: ProjectTree;
  catalogue: {
    books(): Promise<BookWithEditions[]>;
    projectLinks(): Promise<{ bookId: string; projectId: string }[]>;
    createBook(i: { title: string; subtitle?: string; penName?: string }): Promise<BookWithEditions>;
    updateEdition(id: string, patch: { asin?: string | null; isbn?: string | null; price?: number | null; publishedOn?: string | null }): Promise<unknown>;
    updateBook(id: string, patch: { title?: string; subtitle?: string; penName?: string }): Promise<BookWithEditions>;
    linkProject(bookId: string, projectId: string | null): Promise<void>;
  } | null;
  /** The pen names the Studio knows, to pick the author from. */
  penNames(): Promise<string[]>;
  /** The manuscripts of a Write folder, as full paths. */
  manuscripts(folder: string): Promise<string[]>;
  /** What a manuscript's export settings say; `saved` is false when it has none yet. */
  read(file: string): Promise<Identity & { saved: boolean }>;
  write(file: string, patch: Partial<Identity>): Promise<void>;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const stem = (file: string) => file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1).replace(/\.(md|markdown)$/i, '');

/** The series and number a project has by its place in the tree; null at the top level. */
export function seriesOf(tree: ProjectTree, projectId: string): { name: string; number: number | null } | null {
  const p = getProject(tree, projectId);
  const parent = p?.parentId ? getProject(tree, p.parentId) : undefined;
  if (!p || !parent) return null;
  const books = childrenOf(tree, parent.id).filter((x) => x.status !== 'archived');
  const at = books.findIndex((x) => x.id === p.id);
  return { name: parent.name, number: at < 0 ? null : at + 1 };
}

async function copies(d: RecordDeps, projectId: string): Promise<(Identity & { file: string; saved: boolean })[]> {
  const folder = linksOf(d.tree, projectId, 'write')[0]?.ref;
  const files = folder ? await d.manuscripts(folder).catch(() => []) : [];
  return Promise.all(files.map(async (file) => ({ file, ...(await d.read(file)) })));
}

async function entryOf(d: RecordDeps, projectId: string): Promise<{ book: BookWithEditions | null; books: BookWithEditions[]; links: { bookId: string; projectId: string }[] }> {
  if (!d.catalogue) return { book: null, books: [], links: [] };
  const [books, links] = await Promise.all([d.catalogue.books(), d.catalogue.projectLinks()]);
  const link = links.find((l) => l.projectId === projectId);
  return { book: books.find((b) => b.id === link?.bookId) ?? null, books, links };
}

export async function bookRecord(d: RecordDeps, projectId: string): Promise<BookRecordView> {
  const p = getProject(d.tree, projectId);
  if (!p) throw new Error('There is no project with that id.');
  const [{ book, books, links }, all, authors] = await Promise.all([entryOf(d, projectId), copies(d, projectId), d.penNames().catch(() => [])]);
  const saved = all.filter((c) => c.saved);
  // a title nobody typed is the manuscript's file name: not a second opinion about what the book is called
  const said = (c: (typeof saved)[number], f: BookField) => (f === 'title' && same(c.title, stem(c.file)) ? '' : c[f].trim());
  const first = (f: BookField) => saved.map((c) => said(c, f)).find(Boolean) ?? '';
  const master: Identity = book ? { title: book.title, subtitle: book.subtitle, author: book.penName } : { title: first('title') || p.name, subtitle: first('subtitle'), author: first('author') };
  const conflicts = BOOK_FIELDS.flatMap((field) => {
    const others = saved.filter((c) => said(c, field) && said(c, field) !== master[field].trim()).map((c) => ({ from: stem(c.file), value: said(c, field) }));
    return others.length ? [{ field, values: [...(master[field].trim() ? [{ from: book ? 'Book details' : saved.length ? stem(saved[0]!.file) : 'the project', value: master[field] }] : []), ...others] }] : [];
  });
  const linked = new Set(links.map((l) => l.bookId));
  const names = [p.name, master.title];
  return {
    available: !!d.catalogue,
    linked: !!book,
    ...master,
    series: seriesOf(d.tree, projectId),
    authors: [...new Set([...authors, ...books.map((b) => b.penName).filter(Boolean)])].sort((a, b) => a.localeCompare(b)),
    editions: (book?.editions ?? []).filter((e) => !e.archivedAt).map((e) => ({ id: e.id, format: e.format, isbn: e.isbn, asin: e.asin, price: e.price, currency: e.currency, publishedOn: e.publishedOn })),
    conflicts,
    // an entry with the same title that no project has: offered, never linked by itself
    matches: book ? [] : books.filter((b) => !linked.has(b.id) && names.some((n) => same(b.title, n))).map((b) => ({ bookId: b.id, title: b.title, author: b.penName }))
  };
}

/** Saves to the master, making the entry first if the Book has none, then writes the change into each manuscript's export settings. */
export async function saveBookRecord(d: RecordDeps, projectId: string, patch: Partial<Identity>): Promise<BookRecordView> {
  if (!d.catalogue) throw new Error('This Studio’s books are managed by its owner.');
  const now = await bookRecord(d, projectId);
  const clean: Partial<Identity> = {};
  for (const f of BOOK_FIELDS) if (typeof patch[f] === 'string') clean[f] = patch[f]!.trim();
  if (clean.title === '') throw new Error('A book needs a title.');
  const next = { title: clean.title ?? now.title, subtitle: clean.subtitle ?? now.subtitle, penName: clean.author ?? now.author };
  const { book } = await entryOf(d, projectId);
  if (book) await d.catalogue.updateBook(book.id, { title: next.title, subtitle: next.subtitle, penName: next.penName });
  else await d.catalogue.linkProject((await d.catalogue.createBook(next)).id, projectId);
  for (const c of await copies(d, projectId)) await d.write(c.file, clean);
  return bookRecord(d, projectId);
}

export async function linkBookRecord(d: RecordDeps, projectId: string, bookId: string): Promise<BookRecordView> {
  if (!d.catalogue) throw new Error('This Studio’s books are managed by its owner.');
  await d.catalogue.linkProject(bookId, projectId);
  return bookRecord(d, projectId);
}

export async function saveBookEdition(d: RecordDeps, projectId: string, editionId: string, patch: EditionNumbers): Promise<BookRecordView> {
  const { book } = await entryOf(d, projectId);
  if (!d.catalogue || !book?.editions.some((e) => e.id === editionId)) throw new Error('That format is not one of this book’s.');
  const text = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);
  let price: number | null | undefined;
  if (patch.price !== undefined) {
    price = patch.price.trim() === '' ? null : Number(patch.price);
    if (price !== null && !Number.isFinite(price)) throw new Error('A price is a number, such as 4.99.');
  }
  await d.catalogue.updateEdition(editionId, { isbn: text(patch.isbn), asin: text(patch.asin), price, publishedOn: text(patch.publishedOn) });
  return bookRecord(d, projectId);
}
