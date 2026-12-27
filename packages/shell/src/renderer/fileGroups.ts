// Which files a picker offers first (docs/UX-PLAN.md step 7).
import type { ScopeView } from '../shared/api';

export interface PickItem {
  value: string;
  /** The file's path from the Projects folder, its folder first. */
  path: string;
  label?: string;
}

/** The items in the order they are offered. Outside a Series or Book everything is simply listed. */
export function grouped(items: PickItem[], scope: ScopeView | null): { book: PickItem[]; series: PickItem[]; other: PickItem[] } {
  const none = { book: [], series: [], other: items };
  if (!scope?.project) return none;
  const links = scope.links.filter((l) => l.module === 'write');
  const books = links.filter((l) => l.level !== 'project' && (!scope.book || l.bookId === scope.book)).map((l) => l.ref);
  const series = links.filter((l) => l.level === 'project').map((l) => l.ref);
  const inFolder = (folders: string[]) => (i: PickItem) => folders.some((f) => i.path === f || i.path.startsWith(`${f}/`));
  const book = items.filter(inFolder(books));
  const own = items.filter((i) => !book.includes(i)).filter(inFolder(series));
  return { book, series: own, other: items.filter((i) => !book.includes(i) && !own.includes(i)) };
}

