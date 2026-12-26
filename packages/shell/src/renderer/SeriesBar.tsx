import type { Page, ScopeView } from '../shared/api';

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
  const hiddenClosed = scope.closed.filter((id) => !scope.books.includes(id)).length;
  return (
    <header className={`series-bar${overlay ? ' overlay' : ''}`} aria-label="Series">
      <button type="button" className="series-back" onClick={() => onGo('home')} title="Back to the Studio, to choose another series">
        <span aria-hidden>◀</span> Studio
      </button>
      <strong className="series-name" title={scope.projectName ?? ''}>{scope.projectName}</strong>
      <nav className="series-tabs" role="tablist" aria-label="Series or book">
        {!scope.bookImplied && (
          <button type="button" role="tab" aria-selected={scope.book === null} className={scope.book === null ? 'on' : ''} onClick={() => pick(null)} title="The whole series: its bible, characters, world and every book">
            Series
          </button>
        )}
        {scope.books.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={scope.book === id} className={`${scope.book === id ? 'on' : ''}${closed.has(id) ? ' closed' : ''}`} disabled={scope.bookImplied} onClick={() => (scope.book === id ? onGo('overview') : pick(id))} title={closed.has(id) ? `${name(id)} (published or closed: read-only)` : name(id)}>
            {name(id)}{closed.has(id) && <span aria-label=" (closed)"> ✓</span>}
          </button>
        ))}
        {scope.closed.length > 0 && (
          <button type="button" className="series-closed quiet" aria-pressed={scope.showClosed} onClick={() => void scopeApi.set({ showClosed: !scope.showClosed }).catch(() => undefined)} title="Published and closed books are hidden unless shown">
            {scope.showClosed ? 'Hide published' : `Show published (${hiddenClosed})`}
          </button>
        )}
        <button type="button" className="series-add quiet" onClick={() => (requestAddBook(), onGo('overview'))} title="Add a book to this series">
          + Book
        </button>
      </nav>
      {overlay && <span className="strip-gap" aria-hidden="true" />}
    </header>
  );
}
