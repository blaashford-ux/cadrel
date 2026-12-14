import { isPage, isSeriesPage, type ScopeView } from '../shared/api';
import { useScope } from './useScope';

export type PageScopeMode = 'project' | 'all';

/**
 * What a page shows: the Project (and Book) the app is showing, or everything in the Studio. Each page remembers its own choice (docs/UI-MODEL.md),
 * and a Studio with no Project has nothing to scope to, so such a page shows everything and the switch is absent.
 */
export interface PageScope {
  /** The scope to filter by, when the page is showing only the Project; otherwise null. */
  scope: ScopeView | null;
  /** The Project is chosen (so `scope` is set). */
  on: boolean;
  /** A Project exists to switch to (so the switch is shown). */
  available: boolean;
  mode: PageScopeMode;
  setMode(m: PageScopeMode): void;
  /** The Project, or the Project and Book, as it reads on screen. */
  title: string;
}

/**
 * Since the overhaul (docs/OVERHAUL-PLAN.md) the choice is no longer the page's: a page inside an open Series always shows that Series (and the
 * Book chosen in the header), and a Studio page always shows the whole Studio. `mode` and `setMode` remain so the pages read the same.
 */
export function usePageScope(page: string): PageScope {
  const current = useScope();
  const mode: PageScopeMode = isPage(page) && isSeriesPage(page) ? 'project' : 'all';
  const available = !!current?.project;
  const on = available && mode === 'project';
  const title = current?.projectName ? (current.bookName ? `${current.projectName}: ${current.bookName}` : current.projectName) : '';
  return { scope: on ? current : null, on, available, mode, setMode: () => undefined, title };
}
