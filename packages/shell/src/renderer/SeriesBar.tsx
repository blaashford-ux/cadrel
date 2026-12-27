import { Tabs } from '@cadrel/ui';
import { askConfirm } from '@cadrel/ui';
import type { Page, ScopeView } from '../shared/api';
import { DRAGGED_FILES, moveFiles } from './moveFiles';

const scopeApi = window.cadrel.scope;

/**
 * *+ Book* can be pressed from any tool, but the dialog lives on the Overview, which may not be mounted yet: the request waits here until the
 * Overview takes it (on mounting, or on the event when it is already showing).
 */
export const ADD_BOOK_EVENT = 'cadrel:add-book';
let addBookWanted = false;
export function requestAddBook(): void {
  addBookWanted = true;
  window.dispatchEvent(new Event(ADD_BOOK_EVENT));
}
/** True once per request. */
export function takeAddBook(): boolean {
  const was = addBookWanted;
  addBookWanted = false;
  return was;
}

/**
 * The header across the top of an open Series (docs/OVERHAUL-PLAN.md section 4.2): the way back to the Studio, the Series' name, and a tab for the
 * Series itself and each of its Books. A tab changes which Book every tool shows and nothing else, so you stay in the tool you were in. There is
 * no way from here to another Series: that is on purpose, the Studio's page is where you choose one.
 */
export function SeriesBar({ scope, onGo, overlay }: { scope: ScopeView; onGo: (p: Page) => void; overlay: boolean }) {
  const closed = new Set(scope.closed);
  const name = (id: string) => scope.bookNames[id] || 'Untitled book';
  const pick = (book: string | null) => void scopeApi.set({ book }).catch(() => undefined);
  /** Files dragged from the Files page onto a tab move there. */
  const takes = (title: string) => ({
    onDragOver: (e: React.DragEvent) => void (e.dataTransfer.types.includes(DRAGGED_FILES) && e.preventDefault()),
    onDrop: (e: React.DragEvent) => {
      const data = e.dataTransfer.getData(DRAGGED_FILES);
      if (!data) return;
      e.preventDefault();
      void window.cadrel.vault.state().then((s) => {
        const to = s.available ? s.projects.find((p) => p.name === title) : undefined;
        if (to) void moveFiles(JSON.parse(data) as string[], to, async (job) => {
          try {
            return { ok: true as const, value: await job() };
          } catch (err) {
            void askConfirm({ title: 'Not moved', body: String((err as Error).message), action: 'OK' });
            return { ok: false as const };
          }
        });
      });
    }
  });
  const standalone = scope.bookImplied && name(scope.books[0]!) === scope.projectName;
  const hiddenClosed = scope.closed.filter((id) => !scope.books.includes(id)).length;
  return (
    <header className={`series-bar${overlay ? ' overlay' : ''}`} aria-label="Series">
      <button type="button" className="series-back" onClick={() => onGo('home')} title="Back to the Studio, to choose another series">
        <span aria-hidden>◀</span> Studio
      </button>
      <button type="button" className="series-name" title={standalone ? `${scope.projectName}: its details and where it stands` : scope.projectName ?? ''} onClick={() => onGo('overview')}>{scope.projectName}</button>
      {standalone ? (
        // a standalone book is a series of one, named for it: there is nothing to choose between, so no tabs
        <nav className="series-tabs" aria-label="Series or book">
        {scope.closed.length > 0 && (
          <button type="button" className="series-closed quiet" aria-pressed={scope.showClosed} onClick={() => void scopeApi.set({ showClosed: !scope.showClosed }).catch(() => undefined)} title="Published and closed books are hidden unless shown">
            {scope.showClosed ? 'Hide published' : `Show published (${hiddenClosed})`}
          </button>
        )}
        <button type="button" className="series-add quiet" onClick={() => (requestAddBook(), onGo('overview'))} title="Add a book to this series">
          + Book
        </button>
        </nav>
      ) : (
        <Tabs
          as="nav"
          className="series-tabs"
          label="Series or book"
          active="on"
          value={scope.book}
          onChange={(id) => (id !== null && scope.book === id ? onGo('overview') : pick(id))}
          items={[
            ...(scope.bookImplied ? [] : [{ id: null as string | null, label: 'Series', title: 'The whole series: its bible, characters, world and every book', props: takes(scope.projectName ?? '') }]),
            ...scope.books.map((id) => ({
              id: id as string | null,
              label: <>{name(id)}{closed.has(id) && <span aria-label=" (closed)"> ✓</span>}</>,
              title: closed.has(id) ? `${name(id)} (published or closed: read-only)` : name(id),
              className: closed.has(id) ? 'closed' : '',
              disabled: scope.bookImplied,
            props: takes(name(id))
            }))
          ]}
        >
          {scope.closed.length > 0 && (
            <button type="button" className="series-closed quiet" aria-pressed={scope.showClosed} onClick={() => void scopeApi.set({ showClosed: !scope.showClosed }).catch(() => undefined)} title="Published and closed books are hidden unless shown">
              {scope.showClosed ? 'Hide published' : `Show published (${hiddenClosed})`}
            </button>
          )}
          <button type="button" className="series-add quiet" onClick={() => (requestAddBook(), onGo('overview'))} title="Add a book to this series">
            + Book
          </button>
        </Tabs>
      )}
      {overlay && <span className="strip-gap" aria-hidden="true" />}
    </header>
  );
}
