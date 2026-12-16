import { getProject, resolveViewScope, sameViewScope, viewBooks, viewProjects, viewScopeLinks, type ProjectTree, type ResolvedViewScope, type ViewScope } from '@cadrel/kernel';
import type { ScopeView } from '../shared/api';

export interface ScopeHostOptions {
  /** The Studio's project tree as it is now. */
  tree(): Promise<ProjectTree>;
  /** What this Studio remembered last time (its own settings file), if anything. */
  remembered(): Partial<ViewScope> | undefined;
  /** The Books that are closed (a Book in a Done stage); hidden from the scope unless closed Books are shown. */
  closed(): Promise<ReadonlySet<string>>;
  /** Remembers the scope for this Studio. */
  remember(scope: ViewScope): void;
  /** Tells every window and module view that the scope changed. */
  announce(scope: ScopeView): void;
  /** The module records that belong to projects the person using the app cannot see, which no view may list. */
  hidden?(): Promise<{ module: string; ref: string }[]>;
}

/**
 * The one scope (Project and Book) the whole app shows (docs/UI-MODEL.md). The shell's pages and the Write, Market and Finance views all read
 * it from here and are told when it changes, so they cannot disagree. What is remembered is only a request: it is checked against the
 * Studio's tree every time, so a Project or Book that was archived or deleted never leaves the app pointing at nothing.
 */
export class ScopeHost {
  private want: Partial<ViewScope> | undefined;
  private shown: ScopeView | null = null;
  /** Changes run one at a time: a refresh that began before a `set` must not finish after it and put the old choice back. */
  private queue: Promise<unknown> = Promise.resolve();

  private serial<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job, job);
    this.queue = next.catch(() => undefined);
    return next;
  }

  constructor(private readonly o: ScopeHostOptions) {
    this.want = o.remembered();
  }

  /** The scope now. */
  async get(): Promise<ScopeView> {
    const tree = await this.o.tree();
    // Which Books are closed and which records are hidden only refine the scope: when the Studio will not say (a role that may not read workflows,
    // a server that cannot be reached) the scope still stands, with every Book open. Failing here left every page waiting for a scope forever.
    const closed = await this.o.closed().catch(() => new Set<string>() as ReadonlySet<string>);
    const r = resolveViewScope(tree, this.want, closed);
    return { ...r, projectName: r.project ? getProject(tree, r.project)?.name ?? null : null, bookName: r.book && !r.bookImplied ? getProject(tree, r.book)?.name ?? null : null, bookNames: Object.fromEntries([...new Set([...r.books, ...r.closed])].map((b) => [b, getProject(tree, b)?.name ?? ''])), links: viewScopeLinks(tree, r), hidden: (await this.o.hidden?.().catch(() => [])) ?? [] };
  }

  /**
   * Changes the Project and/or the Book. Choosing another Project starts at all its Books (unless a Book is named); naming only a Book
   * keeps the Project. Returns the scope that resulted, which may differ from the request (a Book that is not the Project's is dropped).
   */
  set(change: Partial<ViewScope>): Promise<ScopeView> {
    return this.serial(() => this.apply(change));
  }

  private async apply(change: Partial<ViewScope>): Promise<ScopeView> {
    const now = await this.get();
    const project = change.project !== undefined ? change.project : now.project;
    const book = change.book !== undefined ? change.book : change.project !== undefined && change.project !== now.project ? null : now.bookImplied ? null : now.book; // an implied Book was never chosen, so it is not carried over
    this.want = { project, book, showClosed: change.showClosed !== undefined ? change.showClosed === true : now.showClosed };
    return this.settle();
  }

  /** Call after the tree may have changed (a project made, archived, moved or deleted): moves the scope if what it named is gone. */
  refresh(): Promise<void> {
    // A burst of calls (a page asking for several things at once) needs one refresh, not one each: the one waiting has not started yet, so it
    // will read the tree as it is after all of them.
    if (this.waiting) return this.waiting;
    const job = this.serial(async () => {
      this.waiting = null;
      await this.settle();
    });
    this.waiting = job;
    return job;
  }
  private waiting: Promise<void> | null = null;
  /** The last choice written to the settings file: it is written when it changes, not on every refresh. */
  private saved = '';

  private async settle(): Promise<ScopeView> {
    const r = await this.get();
    // A Book that is only implied (the Project has just that one) was not chosen, so it is not remembered: when a second Book appears the
    // scope goes back to all Books instead of staying on the first.
    const chosen = { project: r.project, book: r.bookImplied ? null : r.book, showClosed: r.showClosed };
    this.want = chosen;
    const key = JSON.stringify(chosen);
    if (key !== this.saved) {
      this.saved = key;
      this.o.remember(chosen);
    }
    if (!this.shown || !sameViewScope(this.shown, r) || this.shown.books.join() !== r.books.join() || this.shown.closed.join() !== r.closed.join() || this.shown.projectName !== r.projectName || this.shown.bookName !== r.bookName || JSON.stringify(this.shown.bookNames) !== JSON.stringify(r.bookNames) || JSON.stringify(this.shown.links) !== JSON.stringify(r.links) || JSON.stringify(this.shown.hidden) !== JSON.stringify(r.hidden)) {
      this.shown = r;
      this.o.announce(r);
    }
    return r;
  }
}

/** One line of the scope menu. `set` is what choosing it does; a line without it only labels or separates. */
export interface ScopeMenuItem {
  label?: string;
  type?: 'separator';
  checked?: boolean;
  /** Draw it as a tick box rather than a choice among others. */
  checkbox?: boolean;
  disabled?: boolean;
  set?: Partial<ViewScope>;
}

/**
 * The menu the rail's scope button opens: the Studio's Projects, then (when the Project has more than one open Book) its Books with "All books".
 * It is a native menu because the module views (Write, Market, Finance) sit above the shell's page, so a list drawn in the page would be
 * hidden behind them. A Project with one Book has nothing to choose, so only the Projects are listed.
 */
export function scopeMenu(tree: ProjectTree, now: ResolvedViewScope): ScopeMenuItem[] {
  const projects = viewProjects(tree);
  if (!projects.length) return [{ label: 'No projects yet', disabled: true }];
  const out: ScopeMenuItem[] = [{ label: 'Project', disabled: true }];
  for (const p of projects) out.push({ label: p.name, checked: p.id === now.project, set: { project: p.id } });
  if (now.project && !now.bookImplied && now.books.length > 1) {
    out.push({ type: 'separator' }, { label: 'Book', disabled: true }, { label: 'All books', checked: now.book === null, set: { project: now.project, book: null } });
    for (const b of viewBooks(tree, now.project).filter((x) => now.books.includes(x.id))) out.push({ label: `${b.name}${now.closed.includes(b.id) ? ' (closed)' : ''}`, checked: b.id === now.book, set: { project: now.project, book: b.id } });
  }
  // Only worth offering when this Project has closed Books to show (or they are being shown and could be hidden again).
  if (now.closed.length > 0 || now.showClosed) out.push({ type: 'separator' }, { label: 'Show closed books', checkbox: true, checked: now.showClosed, set: { showClosed: !now.showClosed } });
  return out;
}
