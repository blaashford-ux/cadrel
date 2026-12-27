import { Palette } from './Palette';
import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { isSeriesPage, inSeriesAfter, type Overview, type Page, type UpdateStatus, type WindowInfo, type PaletteMode } from '../shared/api';
import { SeriesBar } from './SeriesBar';
import { shellCss } from '../shared/theme';
import { Admin } from './Admin';
import { People } from './People';
import { NotConnected } from './NotConnected';
import { useStudios } from './useStudios';
import { Assistants } from './Assistants';
import { Editing } from './EditingDeskPage';
import { CanonPage } from './Canon';
import { ArtPage } from './Art';
import { OutlinePage } from './Outline';
import { BetaPage } from './Beta';
import { PreflightPage } from './Preflight';
import { LaunchPage } from './Launch';
import { Planner } from './Planner';
import { Inbox, INBOX_CHANGED } from './Inbox';
import { Files } from './Files';
import { Home } from './Home';
import { Notes } from './Notes';
import { Profile } from './Profile';
import { Projects } from './Projects';
import { Rail } from './Rail';
import { Settings } from './Settings';
import { MyBooks } from './MyBooks';
import { useStudio } from './useStudio';
import { SLOW_REFRESH_MS } from '../shared/refresh';
import { useScope } from './useScope';
import { viewScopeOf } from '@cadrel/kernel';

const api = window.cadrel;
const TITLES: Record<Page, string> = { home: 'Series', overview: 'Overview', mybooks: 'My Books', projects: 'Manage series', notes: 'Notes', read: 'Read', planner: 'Planner', editing: 'Edit', canon: 'Develop', outline: 'Outline', beta: 'Beta', art: 'Cover & Art', matter: 'Matter', format: 'Format', preflight: 'Publish', launch: 'Launch', files: 'Files', write: 'Write', market: 'Market', finance: 'Finance', assistants: 'Extensions', admin: 'Templates', people: 'People & access', inbox: 'Inbox', profile: 'Profile', settings: 'Settings' };
/** Pages the shell draws itself (the rest are modules in their own views). */
const OWN = new Set<Page>(['home', 'overview', 'mybooks', 'projects', 'notes', 'planner', 'editing', 'canon', 'outline', 'beta', 'art', 'preflight', 'launch', 'files', 'assistants', 'admin', 'people', 'inbox', 'profile', 'settings']);
const STUDIO_PAGES = new Set<Page>(['overview', 'mybooks', 'planner', 'editing', 'canon', 'outline', 'beta', 'art', 'matter', 'format', 'preflight', 'launch', 'files', 'projects', 'notes', 'write', 'read', 'market', 'finance']);
const NEEDS_OVERVIEW = new Set<Page>(['home', 'overview', 'projects']);
const NEEDS_STUDIO = new Set<Page>(['home', 'overview', 'mybooks', 'projects', 'notes', 'planner', 'editing', 'canon', 'outline', 'beta', 'art', 'preflight', 'launch', 'files']);

/** Puts the app's colours on this page: the shipped ones with the user's changes on top, for both schemes. */
function usePaint() {
  useEffect(() => {
    const el = document.createElement('style');
    el.id = 'cadrel-theme';
    document.head.appendChild(el);
    const paint = (custom: Parameters<typeof shellCss>[0]) => (el.textContent = shellCss(custom));
    paint(undefined);
    void api.theme.get().then((t) => paint(t.custom));
    const off = api.theme.onChange((t) => paint(t.custom));
    return () => (off(), el.remove());
  }, []);
}

export function App() {
  usePaint();
  const scope = useScope();
  const [page, setPage] = useState<Page>('home');
  const [win, setWin] = useState<WindowInfo | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  // the project picked on the Projects page, for this visit: what is in view is the scope's, and is remembered there
  const [selected, setSelected] = useState<string | null>(null);
  const [palette, setPalette] = useState<PaletteMode | null>(null);
  const studio = useStudio(NEEDS_STUDIO.has(page) || !!palette, palette ? `${page}|palette` : page); // opening the palette reads the Studio again
  // The Inbox's badge: counted when the page changes, when the window comes back, when the Inbox reads something, and every few minutes while the window is showing.
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const count = () => void window.cadrel.work.unreadCount().then(setUnread, () => undefined);
    count();
    const t = window.setInterval(() => { if (!document.hidden) count(); }, SLOW_REFRESH_MS); // each count is a request to the Studio: not while nobody is looking
    window.addEventListener('focus', count);
    window.addEventListener(INBOX_CHANGED, count);
    return () => (window.clearInterval(t), window.removeEventListener('focus', count), window.removeEventListener(INBOX_CHANGED, count));
  }, [page]);
  const studios = useStudios();
  const [isAdmin, setIsAdmin] = useState(false);
  const [update, setUpdate] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    void api.admin.get().then((v) => setIsAdmin(v.isAdmin), () => undefined);
    void api.update.last().then(setUpdate, () => undefined);
    return api.update.onAvailable(setUpdate);
  }, []);

  useEffect(() => {
    void api.current().then(setPage);
    void api.windowInfo().then(setWin);
    const offPage = api.onPage(setPage);
    const offWin = api.onWindowState(setWin);
    return () => {
      offPage();
      offWin();
    };
  }, []);

  const select = setSelected;

  // Opening a project from another page (the Series list, a task, a book) opens its Series at that Series or Book: it becomes the scope and the
  // Series' Overview shows. Browsing the tree on the Projects page (managing series) does not change the scope.
  const openProject = useCallback(
    (id: string) => {
      select(id);
      const tree = studio.state?.tree;
      const want = tree ? viewScopeOf(tree, id) : null;
      if (!want) return;
      void api.scope.set(want).then(() => (isSeriesPage(page) ? undefined : api.navigate('overview')), () => undefined);
    },
    [select, studio.state?.tree, page]
  );
  /** In the Overview, choosing the Series or one of its Books (the Books card) changes the Book in scope, as the header's tabs do. */
  const chooseInSeries = useCallback(
    (id: string | null) => {
      const tree = studio.state?.tree;
      const want = id && tree ? viewScopeOf(tree, id) : null;
      if (want) void api.scope.set(want).catch(() => undefined);
    },
    [studio.state?.tree]
  );

  // A Series' tools need a Series: with none in scope (the last one was archived or deleted, or none exists yet) go back to the Studio.
  const inSeries = isSeriesPage(page);
  const context = useRef(false);
  context.current = inSeriesAfter(page, context.current);
  useEffect(() => {
    // not Write or Read: a file of no Series can be open there, and closing with it unsaved brings Write forward to ask
    if (inSeries && page !== 'write' && page !== 'read' && scope && !scope.project) void api.navigate('home');
  }, [inSeries, scope, page]);

  const refresh = useCallback(() => void api.overview().then(setOverview, () => undefined), []);
  // These pages show live data: load on arrival, on focus, and every so often while they are the page.
  useEffect(() => {
    if (!NEEDS_OVERVIEW.has(page)) return;
    refresh();
    const timer = setInterval(() => { if (!document.hidden) refresh(); }, SLOW_REFRESH_MS); // on demand otherwise; nobody is looking while the window is hidden
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [page, refresh]);

  const go = (p: Page) => void api.navigate(p);
  // A Studio with no data here: its pages explain, and the module views stay hidden (the shell hides them).
  const blocked = !!studios && !studios.connected && page !== 'home' && STUDIO_PAGES.has(page);
  const own = OWN.has(page) || blocked;
  // On Windows the window is transparent and frameless, so the rounded corners and the outline are drawn here (not when
  // maximised or full-screen, where the window has no corners).
  const rounded = !!win?.overlay && !win?.maximized && !win?.fullscreen;

  const bar = context.current && scope?.project ? scope : null;
  // Ctrl+K and F1 arrive from the main process, so they work from a module's view as well
  useEffect(() => api.palette?.onOpen(setPalette), []);
  const closePalette = useCallback(() => (setPalette(null), void api.palette?.close()), []);
  useEffect(() => {
    const find = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'f') return;
      const box = document.querySelector<HTMLInputElement>('main input[type="search"], main input[aria-label^="Search"]');
      if (box) (e.preventDefault(), box.focus(), box.select());
    };
    window.addEventListener('keydown', find);
    return () => window.removeEventListener('keydown', find);
  }, []);
  const railPages = useMemo(() => (Object.keys(TITLES) as Page[]).filter((p) => (bar ? true : !isSeriesPage(p)) && !['projects', 'read', 'admin', 'people'].includes(p)).map((p) => ({ page: p, label: TITLES[p] })), [bar]);
  // a file picked from the palette: the Files page shows it
  const [fileWanted, setFileWanted] = useState<string | null>(null);
  const showFile = useCallback((p: string) => (setFileWanted(p), void api.navigate('files')), []);
  return (
    <div className={`shell${rounded ? ' rounded' : ''}${win?.overlay ? ' has-controls' : ''}${bar ? ' in-series' : ''}`}>
      <Rail page={page} inSeries={context.current} onGo={go} unread={unread} isAdmin={isAdmin} canRead={!!studios && studios.studios.find((x) => x.id === studios.activeId)?.role === 'member'} updateAvailable={!!update?.available} />
      <div className="workspace">
      {bar && <SeriesBar scope={bar} onGo={go} overlay={!!win?.overlay} />}
      <main className={`content${own ? '' : ' hidden'}`} aria-label={TITLES[page]}>
        {/* Windows draws the window buttons over the top-right corner; keep clear of them (inside a Series the header above does). */}
        <header className={`strip${win?.overlay && !bar ? ' overlay' : ''}`}>
          <h1 className="strip-title">{TITLES[page]}</h1>
          {win?.overlay && !bar && <span className="strip-gap" aria-hidden="true" />}
        </header>
        <div className={`page page-${page}`}>
          {page === 'home' && <Home overview={overview} studio={studio.state} studios={studios} onGo={go} onProject={openProject} onRefresh={refresh} />}
          {blocked && <NotConnected studio={studios!.studios.find((s) => s.id === studios!.activeId)!} />}
          {!blocked && page === 'projects' && (
            <Projects studio={studio.state} overview={overview} error={studio.error} clearError={studio.clearError} act={studio.act} onGo={go} selected={selected ?? scope?.project ?? null} onSelect={select} />
          )}
          {!blocked && page === 'overview' && bar?.project && (
            <Projects studio={studio.state} overview={overview} error={studio.error} clearError={studio.clearError} act={studio.act} onGo={go} selected={bar.book ?? bar.project} onSelect={chooseInSeries} series={bar.project} onLeave={() => go('home')} />
          )}
          {!blocked && page === 'mybooks' && <MyBooks studio={studio.state} act={studio.act} error={studio.error} clearError={studio.clearError} onProject={openProject} />}
          {!blocked && page === 'notes' && <Notes studio={studio.state} error={studio.error} act={studio.act} onGo={go} />}
          {!blocked && page === 'planner' && <Planner studio={studio.state} onProject={openProject} />}
          {!blocked && page === 'editing' && <Editing studio={studio.state} onProject={openProject} />}
          {!blocked && page === 'canon' && <CanonPage studio={studio.state} onProject={openProject} />}
          {!blocked && page === 'outline' && <OutlinePage studio={studio.state} />}
          {!blocked && page === 'beta' && <BetaPage studio={studio.state} />}
          {!blocked && page === 'art' && <ArtPage studio={studio.state} />}
          {!blocked && page === 'preflight' && <PreflightPage studio={studio.state} />}
          {!blocked && page === 'launch' && <LaunchPage studio={studio.state} />}
          {!blocked && page === 'files' && <Files key={fileWanted ?? ''} find={fileWanted ?? undefined} />}
          {page === 'assistants' && <Assistants />}
          {page === 'admin' && <Admin />}
          {page === 'people' && <People />}
          {page === 'inbox' && <Inbox onUnread={setUnread} />}
          {page === 'profile' && <Profile />}
          {page === 'settings' && <Settings />}
        </div>
      </main>
      </div>
      {palette && <Palette mode={palette} pages={railPages} studio={studio.state} onGo={go} onProject={openProject} onFile={showFile} onClose={closePalette} />}
    </div>
  );
}
