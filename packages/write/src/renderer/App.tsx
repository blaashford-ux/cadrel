import type { ArtCoverChoice } from '../shared/api';
import { isTitled, NO_TITLE } from './elementCommands';
import { isVoidElement } from '../shared/fences';
import type { ElementApi } from './sceneNav';
import { INSERTABLE } from './fencePlugin';
import type { ElementName } from '../shared/fences';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Toolbar } from '@cadrel/ui';
import { flattenMarkdown, flattenMarkdownBlocks } from '../shared/agent/flatten';
import { upgradeAnchor } from '../shared/review/anchorV2';
import { locateAnchor } from '../shared/review/comments';
import type { FileLock, MenuAction, SyncStatus } from '../shared/api';
import { basename, dirname, joinPath, validateName } from '../shared/paths';
import { collectOrphans, findNode } from '../shared/tree';
import { countWords } from '../shared/words';
import { applyThemeCustom } from './applyTheme';
import { BookDetailsDialog } from './BookDetailsDialog';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { setCheckContext } from './problemsPlugin';
import { checkPrefs, onCheckPrefs } from './checkPrefs';
import { useSpelling } from './bundledSpelling';
import { type TextProblem } from './Editor';
import { Editor } from './Editor';
import { Icon } from './Icon';
import { ExportDialog } from './ExportDialog';
import { FindBar, initialFindForm, type FindForm } from './FindBar';
import { PromptDialog, type PromptSpec } from './PromptDialog';
import { NewProjectDialog } from './NewProjectDialog';
import { ProjectsHome } from './ProjectsHome';
import { ProjectSwitcher } from './ProjectSwitcher';
import { ProjectSettingsDialog } from './ProjectSettingsDialog';
import { ProgressDialog } from './ProgressDialog';
import { ImportBusy, ImportReviewDialog } from './ImportReviewDialog';
import { QuickSwitcher } from './QuickSwitcher';
import { ReferenceWindow } from './ReferenceWindow';
import { moveBridge, moveOut } from './moveOut';
import { WelcomeDialog } from './WelcomeDialog';
import { localDate, summarize, writtenOn } from '../shared/progress';
import { goalFor, manuscriptPaths, relativeTo, withOpened } from '../shared/projects';
import { projectNameError, uniqueName, type ProjectSummary, type ProjectsConfig, type RootListing } from '../shared/projects';
import { RelinkDialog } from './RelinkDialog';
import { ReportView } from './ReportView';
import { HtmlView } from './HtmlView';
import { EditBar } from './EditBar';
import { addLine, sentBy, speakers, otherSpeaker, swapSides, pictureAlt, withPicture, withPictureAlt } from '../shared/messageLines';
import { extractAnalysis } from '../shared/analysis/embed';
import { SettingsDialog } from './SettingsDialog';
import { chapterKeys, type MarkdownDoc } from '../shared/chapters';
import { locateRow } from '../shared/rows';
import { docRows } from './rowEnv';
import type { SceneNav } from './sceneNav';
import { takeWriteRequest } from './writeRequest';
import { SourceEditor } from './SourceEditor';
import { StatusBar } from './StatusBar';
import { MobileBar } from './MobileBar';
import { AboutDialog } from './AboutDialog';
import { SyncDialog } from './SyncDialog';
import { StudioDialog } from './StudioDialog';
import { AiDialog } from './AiDialog';
import { chapterForNote } from './noteChapter';
import { ReviewPanel } from './ReviewPanel';
import { BetaReadDialog } from './BetaReadDialog';
import { JoinDialog } from './JoinDialog';
import { ReaderHome, sharedAsSummaries } from './ReaderHome';
import { appName } from './appName';
import { useWriteScope } from './useWriteScope';
import { useFileLocks } from './useFileLocks';
import { FileLockBar } from './FileLockBar';
import { folderInScope, hiddenFolders, inScope, scopedFolderOf, scopedFolders, folderToOpen } from '../shared/scope';
import type { SharedProject } from '../shared/review/sharedProject';
import type { Anchor } from '../shared/review/comments';
import { loadIdentity, saveIdentity, useReview } from './useReview';
import { TitleBar } from './TitleBar';
import { Tabs } from './Tabs';
import { useRewriteScroll } from './useRewriteScroll';
import { Tree } from './Tree';
import { buildRows, chapterKey, chapterLabel, fileNodes, keepFiles, rowsFiles, type Row } from './treeRows';
import { OmnibusDialog } from './OmnibusDialog';
import { MatterPage } from './BookPages';
import { FormatPage } from './FormatPage';
import type { WriteMode } from '../shared/api';
import { useWorkspace } from './useWorkspace';
import { Workspace } from './workspace';
import './styles.css';
import '@cadrel/ui/src/dialog.css';
import { trapDialogs, askConfirm } from '@cadrel/ui';

trapDialogs();

const POLL_MS = 2000;

const reportCache = new WeakMap<MarkdownDoc, ReturnType<typeof extractAnalysis>>();
/** The last few kinds of element made from the menu, newest first; they are offered at the top of "Make this". */
const RECENT = 'cadrel-write:recent-elements';
const recentKinds = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT) ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
const rememberKind = (name: string): void => {
  try {
    localStorage.setItem(RECENT, JSON.stringify([name, ...recentKinds().filter((n) => n !== name)].slice(0, 3)));
  } catch {
    // no storage: nothing is remembered
  }
};
/** The analysis a text-analysis report carries, wherever in the file it now is (null for any other file). */
function reportOf(doc: MarkdownDoc): ReturnType<typeof extractAnalysis> {
  if (!reportCache.has(doc)) reportCache.set(doc, extractAnalysis(doc.chapters.map((c) => c.raw).join('')));
  return reportCache.get(doc) ?? null;
}

const cleanError = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '');

export function App() {
  const caps = window.cadrelWrite.capabilities;
  const [drawer, setDrawer] = useState(false);
  const [ws] = useState(() => new Workspace(window.cadrelWrite));
  const s = useWorkspace(ws);
  const [filter, setFilter] = useState('');
  /** A web page (tracker page, chapter record) shown in place of the open tab. */
  const [page, setPage] = useState<string | null>(null);
  const rootPath = s.root?.path;
  useEffect(() => setPage(null), [rootPath]);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; row: Row } | null>(null);
  /** Cut / Copy / Paste / Select all for the editor, opened by press-and-hold or right-click on the text. */
  const [prompt, setPrompt] = useState<PromptSpec | null>(null);
  const [bookFile, setBookFile] = useState<string | null>(null);
  const [relink, setRelink] = useState<string | null>(null);
  const [exportFile, setExportFile] = useState<string | null>(null);
  /** The omnibus dialog is open. */
  const [omnibusOpen, setOmnibusOpen] = useState(false);
  /** The tree shows only the files set as manuscripts. Remembered between sessions. */
  const [msOnly, setMsOnly] = useState(() => {
    try {
      return localStorage.getItem('cadrel.write.manuscriptsOnly') === '1';
    } catch {
      return false;
    }
  });
  const chooseMsOnly = (on: boolean) => {
    setMsOnly(on);
    try {
      localStorage.setItem('cadrel.write.manuscriptsOnly', on ? '1' : '0');
    } catch {
      // a choice that cannot be remembered still works
    }
  };
  const [showSettings, setShowSettings] = useState(false);
  const [find, setFindState] = useState<FindForm>(initialFindForm);
  const [navVersion, setNavVersion] = useState(0);
  const setFind = (patch: Partial<FindForm>) => setFindState((f) => ({ ...f, ...patch }));
  const [sceneMsg, setSceneMsg] = useState<string | null>(null);
  const navs = useRef(new Map<string, SceneNav>());
  const sceneTimer = useRef<ReturnType<typeof setTimeout>>();
  const [detailsVersion, setDetailsVersion] = useState(0);
  const [ignoredOrphans, setIgnoredOrphans] = useState<Set<string>>(new Set());
  const filterRef = useRef<HTMLInputElement>(null);
  const [pConfig, setPConfig] = useState<ProjectsConfig | null>(null);
  /** Projects in the order they were opened on this device, most recent first (saved with the settings, kept current here). */
  const [openedOrder, setOpenedOrder] = useState<string[]>([]);
  useEffect(() => setOpenedOrder((cur) => (pConfig ? [...cur, ...pConfig.recentProjects.filter((p) => !cur.includes(p))] : cur)), [pConfig?.recentProjects]);
  const [listing, setListing] = useState<RootListing | null>(null);
  const [listing_loading, setListingLoading] = useState(false);
  const [showNewProject, setShowNewProject] = useState(false);
  const [showQuick, setShowQuick] = useState(false);
  const [projectSettings, setProjectSettings] = useState<string | null>(null);
  const [showProgress, setShowProgress] = useState(false);
  const [welcome, setWelcome] = useState<{ lastFolder: string | null } | null>(null);
  const [started, setStarted] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [showSync, setShowSync] = useState(false);
  /** Report tabs the user switched to the Markdown text (the default is the formatted report). */
  const [rawReports, setRawReports] = useState<Set<string>>(new Set());
  const showRaw = (id: string, raw: boolean) => {
    setRawReports((cur) => {
      const next = new Set(cur);
      if (raw) next.add(id);
      else next.delete(id);
      return next;
    });
    ws.setMode(id, raw ? 'source' : 'visual');
  };
  const [showAbout, setShowAbout] = useState(false);

  const activeTab = s.tabs.find((t) => t.id === s.activeId);
  // viewing a report as text lasts until it is left
  useEffect(() => setRawReports((r) => ([...r].some((id) => id !== s.activeId) ? new Set([...r].filter((id) => id === s.activeId)) : r)), [s.activeId]);

  const activeDoc = activeTab ? s.docs.get(activeTab.file) : undefined;
  const activeChapter = activeDoc?.chapters[activeTab?.chapter ?? 0];
  // The chapters' keys, so a note is looked for in its own chapter and in no other.
  const activeKeys = useMemo(() => (activeDoc ? chapterKeys(activeDoc).map((k) => k.key) : []), [activeDoc]);
  const activeChapterKey = activeTab ? activeKeys[activeTab.chapter] : undefined;

  // Comments and suggestions on the open file (stored per reviewer inside the project).
  const [showReview, setShowReview] = useState(false);
  // Zone Mode: full screen with only the open file and its navigation bar. It lasts as long as the window stays full screen,
  // so leaving full screen another way (F11, Esc from the OS) ends it too.
  const [zone, setZone] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const zoneArmed = useRef(false); // true once the window has actually gone full screen for this zone session
  const wasFullscreen = useRef(false); // full screen before Zone Mode, to go back to it
  useEffect(() => {
    if (!caps.windowChrome) return;
    void window.cadrelWrite.windowInfo().then((i) => setFullscreen(i.fullscreen));
    return window.cadrelWrite.onWindowState((i) => setFullscreen(i.fullscreen));
  }, [caps.windowChrome]);
  useEffect(() => {
    if (!zone) {
      zoneArmed.current = false;
      return;
    }
    if (fullscreen) zoneArmed.current = true;
    else if (zoneArmed.current) setZone(false);
  }, [zone, fullscreen]);
  const toggleZone = () => {
    if (zone) {
      setZone(false);
      if (!wasFullscreen.current) window.cadrelWrite.windowControl('windowed');
      return;
    }
    wasFullscreen.current = fullscreen;
    setZone(true);
    if (!fullscreen) window.cadrelWrite.windowControl('fullscreen');
  };
  const [betaFile, setBetaFile] = useState<string | null>(null);
  const [showAi, setShowAi] = useState(false);
  const [textMenu, setTextMenu] = useState<{ x: number; y: number; sel: { anchor: Anchor; oneBlock: boolean } | null; api?: ElementApi; element: ReturnType<ElementApi['at']>; problem?: TextProblem | null; locked?: boolean } | null>(null);
  const [spelling, setSpelling] = useState<{ word: string; suggestions: string[] } | null>(null);
  /** The titles each kind of element prints when it has none of its own, from the open book's design. */
  const [usual, setUsual] = useState<Record<string, string>>({});
  const titleFile = activeTab?.file;
  const readUsual = useCallback(() => {
    if (!titleFile || !window.cadrelWrite.getBookDetails) return setUsual({});
    void window.cadrelWrite.getBookDetails(titleFile).then((r) => setUsual({ ...(r.details.export.design.elements.titles ?? {}) }), () => setUsual({}));
  }, [titleFile]);
  useEffect(readUsual, [readUsual]);
  const saveUsual = async (kind: string, title: string) => {
    if (!titleFile) return;
    const r = await window.cadrelWrite.getBookDetails(titleFile);
    const details = structuredClone(r.details);
    const titles: Record<string, string> = { ...(details.export.design.elements.titles ?? {}) };
    if (title.trim()) titles[kind] = title.trim();
    else delete titles[kind];
    details.export.design.elements.titles = titles;
    await window.cadrelWrite.saveBookDetails(titleFile, details, [...new Set([...r.overrides, 'export.design.elements.titles'])]);
    readUsual();
  };
  /** How many elements of this kind in the open file follow its usual title. */
  const following = (kind: string): number => (activeDoc ? activeDoc.chapters.flatMap((c) => c.raw.split('\n')).filter((l) => new RegExp(`^ {0,3}:::\\s*${kind}\\s*$`).test(l)).length : 0);
  /** The Art pictures a picture element can take, read when its menu opens. */
  const [artPictures, setArtPictures] = useState<ArtCoverChoice[]>([]);
  const menuOnPicture = textMenu?.element?.name === 'image';
  useEffect(() => {
    const file = activeTab?.file;
    if (menuOnPicture && file) void window.cadrelWrite.artCovers?.(file).then(setArtPictures, () => setArtPictures([]));
  }, [menuOnPicture, activeTab?.file]);
  useEffect(() => window.cadrelWrite.onSpelling?.(setSpelling), []);
  useEffect(() => void window.cadrelWrite.dictionaryWords?.().then((words) => setCheckContext({ words }), () => undefined), []);
  useEffect(() => void (textMenu || setSpelling(null)), [textMenu]);
  /** Formatting, "Make this" and the element's own actions, for the right-click menu. */
  const elementItems = (m: NonNullable<typeof textMenu>): MenuItem[] => {
    const api = m.api;
    if (!api) return [];
    const nav = navs.current.get(activeTab?.id ?? '');
    const kinds = INSERTABLE.filter((i) => !isVoidElement(i.name) && i.name !== 'image');
    const recent = recentKinds().flatMap((n) => kinds.find((k) => k.name === n) ?? []);
    const make = (name: ElementName) => (rememberKind(name), void api.make(name));
    const pressed = new Set(api.active());
    const askLink = () => setPrompt({ title: 'Link the selected words', label: 'Web address (empty takes the link off)', initial: '', confirm: 'Link', validate: () => null, onSubmit: async (v: string) => (api.link(v.trim()), null) });
    const here = m.element;
    const own: MenuItem[] = here
      ? [
          { label: 'Change to', items: kinds.filter((k) => k.name !== here.name).map((k) => ({ label: k.label, onClick: () => void (async () => {
            // a title of its own has nowhere to go in a kind that prints none
            if (here.arg && here.arg !== NO_TITLE && isTitled(here.name) && !isTitled(k.name) && !(await askConfirm({ title: 'The title will be lost', body: `${k.label} prints no title, so “${here.arg}” goes. Undo brings it back.`, action: 'Change it' }))) return;
            api.change(here.pos, { name: k.name });
          })() })) },
          ...(isTitled(here.name)
            ? [{
                label: 'Title',
                items: [
                  { label: 'Use the usual title', disabled: !here.arg, onClick: () => api.change(here.pos, { arg: '' }) },
                  { label: 'Own title…', onClick: () => setPrompt({ title: 'Title for this element', label: 'Title', initial: here.arg === NO_TITLE ? '' : here.arg, confirm: 'Set title', validate: () => null, onSubmit: async (v: string) => (api.change(here.pos, { arg: v.trim() }), null) }) },
                  { label: 'No title', disabled: here.arg === NO_TITLE, onClick: () => api.change(here.pos, { arg: NO_TITLE }) },
                  { label: `Change the usual title${usual[here.name] ? ` (“${usual[here.name]}”)` : ''}…`, onClick: () => setPrompt({ title: 'The usual title', label: `Printed by ${following(here.name)} element${following(here.name) === 1 ? '' : 's'} in this file that have no title of their own (empty: none)`, initial: usual[here.name] ?? '', confirm: 'Set for all of them', validate: () => null, onSubmit: async (v: string) => (await saveUsual(here.name, v), null) }) }
                ]
              }]
            : []),
          ...(here.name === 'texts'
            ? [
                { label: 'Add a message…', onClick: () => setPrompt({ title: 'Add a message', label: 'Name: words', initial: speakers(here.body).length ? `${speakers(here.body).at(-1)}: ` : '', confirm: 'Add', validate: () => null, onSubmit: async (v: string) => (api.setBody(here.pos, addLine(here.body, v)), null) }) },
                { label: 'Swap sides', disabled: !otherSpeaker(here.body), onClick: () => api.setBody(here.pos, swapSides(here.body)) },
                { label: 'Who sent this', items: [...new Set([...speakers(here.body), 'Me'])].map((n) => ({ label: n, onClick: () => api.setBody(here.pos, sentBy(here.body, here.line, n)) })) }
              ]
            : []),
          ...(here.name === 'image'
            ? [
                { label: 'Choose from Art', disabled: artPictures.length === 0, items: artPictures.map((a) => ({ label: a.name, onClick: () => api.setBody(here.pos, withPicture(here.body, `art:${a.assetId}`)) })) },
                { label: 'Describe the picture…', onClick: () => setPrompt({ title: 'Describe the picture', label: 'What a reader who cannot see it should know', initial: pictureAlt(here.body), confirm: 'Set', validate: () => null, onSubmit: async (v: string) => (api.setBody(here.pos, withPictureAlt(here.body, v.trim())), null) }) },
                { label: 'Size', items: ([['', 'In the line'], ['small', 'Small'], ['chapter-head', 'At the chapter head'], ['full-page', 'Full page'], ['full-bleed', 'Full page, to the edges']] as const).map(([arg, label]) => ({ label, disabled: here.arg === arg, onClick: () => api.change(here.pos, { arg }) })) }
              ]
            : []),
          ...(here.name === 'stats'
            ? [
                { label: 'Which character…', onClick: () => setPrompt({ title: 'Which character', label: 'The character this sheet is of', initial: here.arg === NO_TITLE ? '' : here.arg, confirm: 'Set', validate: () => null, onSubmit: async (v: string) => (api.change(here.pos, { arg: v.trim() }), null) }) },
                { label: 'Add a line…', onClick: () => setPrompt({ title: 'Add a line', label: 'Name: value', initial: '', confirm: 'Add', validate: () => null, onSubmit: async (v: string) => (api.setBody(here.pos, addLine(here.body, v)), null) }) },
                { label: 'Add a section…', onClick: () => setPrompt({ title: 'Add a section', label: 'Its first line (Name: value)', initial: '', confirm: 'Add', validate: () => null, onSubmit: async (v: string) => (v.trim() && api.setBody(here.pos, addLine(addLine(here.body, '---'), v)), null) }) }
              ]
            : []),
          { label: 'Turn back into ordinary text', onClick: () => api.unwrap(here.pos) },
          { label: 'Delete element', danger: true, onClick: () => api.remove(here.pos) }
        ]
      : [{
          label: 'Make this',
          items: [
            ...recent.map((k) => ({ label: `${k.label} (recent)`, onClick: () => make(k.name) })),
            { label: 'Paragraph', onClick: () => nav?.format?.paragraph() },
            { label: 'Heading', onClick: () => nav?.format?.heading(2) },
            { label: 'Quote', onClick: () => nav?.format?.quote() },
            { label: 'List', onClick: () => nav?.format?.bullets() },
            ...kinds.map((k) => ({ label: k.label, onClick: () => make(k.name) }))
          ]
        }];
    return [
      {
        label: 'Formatting',
        row: [
          { label: 'Bold', short: 'B', pressed: pressed.has('bold'), onClick: () => nav?.format?.bold() },
          { label: 'Italic', short: 'I', pressed: pressed.has('italic'), onClick: () => nav?.format?.italic() },
          { label: 'Strikethrough', short: 'S̶', pressed: pressed.has('strike'), onClick: () => api.strike() },
          { label: 'Link…', short: '🔗', pressed: pressed.has('link'), onClick: askLink },
          { label: 'Clear formatting', short: '⌫', onClick: () => api.clearFormatting() }
        ]
      },
      ...own,
      { label: 'Align', items: (['left', 'center', 'right', 'justify'] as const).map((a) => ({ label: a === 'center' ? 'Centre' : a[0]!.toUpperCase() + a.slice(1), onClick: () => nav?.format?.align(a) })) },
      {
        label: 'Insert here',
        items: [
          { label: 'Scene break', onClick: () => nav?.format?.sceneBreak() },
          { label: 'Footnote', onClick: () => nav?.format?.insertFootnote() },
          ...INSERTABLE.map((k) => ({ label: k.label, onClick: () => nav?.format?.insertElement(k.name) }))
        ]
      }
    ];
  };
  const [noteRequest, setNoteRequest] = useState<{ id: number; kind: 'comment' | 'suggestion'; sel: { anchor: Anchor; oneBlock: boolean } } | null>(null);
  const [showJoin, setShowJoin] = useState(false);
  /** Cadrel Reader: an invitation link the app was opened with, to pre-fill the Open invitation dialog. */
  const [inviteLink, setInviteLink] = useState('');
  const [shared, setShared] = useState<SharedProject[]>([]);
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [me, setMe] = useState(loadIdentity);
  const projectPath = s.project?.path ?? null;
  useEffect(() => setOpenedOrder((cur) => withOpened(cur, projectPath)), [projectPath]);
  const sameDir = (a: string, b: string) => a.replace(/\\/g, '/') === b.replace(/\\/g, '/');
  /** Set when the open project was shared with this person (a Beta Reader's): they can read and annotate it. */
  const sharedHere = projectPath ? shared.find((sp) => sameDir(sp.dir, projectPath)) : undefined;
  // Cadrel Reader only ever shows other people's projects, read-only; elsewhere a project is read-only when it was shared with you.
  const isReviewer = caps.reader === true || sharedHere !== undefined;
  const meHere = { id: sharedHere?.reviewerId ?? 'owner', name: me.name };
  // Inside Cadrel, Write shows only the manuscripts of the Project and Book Cadrel is showing (docs/UI-MODEL.md); a closed Book is read-only.
  const wscope = useWriteScope();
  const folders = useMemo(() => scopedFolders(wscope), [wscope]);
  /** Inside Cadrel its header picks the Series and Book, so Write has no switching of its own. */
  const scoped = !!wscope?.project;
  const closedHere = !!projectPath && scopedFolderOf(projectPath, folders)?.closed === true;
  /** Nothing here can be changed: Cadrel Reader, a project shared for review, or a closed Book. */
  const locked = isReviewer || closedHere;
  // Where the files are kept in a Studio's vault, a file is read-only until it is checked out (and a check-in is what makes a version).
  // The tree shows every file's check-out icon, so the files in the tree are asked about as well as the open ones.
  const lockFiles = useMemo(() => [...new Set([...s.tabs.map((t) => t.file), ...rowsFiles(s.root)])], [s.tabs, s.root]);
  const fileLocks = useFileLocks(window.cadrelWrite.fileLock, lockFiles);
  const [showReference, setShowReference] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);
  const [lockError, setLockError] = useState<{ file: string; message: string } | null>(null);
  /** Runs a check-out / check-in for a file, then looks at the file again (a check-out may bring in a newer version). Its refusal is shown on the file. */
  const lockAct = async (file: string, job: (api: NonNullable<typeof window.cadrelWrite.fileLock>) => Promise<FileLock>, before?: () => Promise<boolean>) => {
    const api = window.cadrelWrite.fileLock;
    if (!api) return;
    setLockBusy(true);
    setLockError(null);
    try {
      if (before && !(await before())) throw new Error('Saving the file failed, so it was not checked in.');
      await fileLocks.act(file, () => job(api));
      await ws.checkFile(file);
    } catch (e) {
      setLockError({ file, message: cleanError(e) });
      void fileLocks.refresh(file);
    } finally {
      setLockBusy(false);
    }
  };
  /** Nothing in the tree can be changed (new, rename, delete, move): Cadrel Reader or a closed Book. */
  const noEdit = caps.reader === true || closedHere;
  // Rewrite mode (desktop only): an original and its rewrite, side by side, scrolling together.
  const rewriteOk = !!s.project && caps.windowChrome === true && caps.reader !== true;
  const [rwLinked, setRwLinked] = useState(true);
  const rwPair = rewriteOk && !zone ? ws.rewritePair() : null;
  const rwShown = !!rwPair && !!activeTab && (activeTab.file === rwPair.original || activeTab.file === rwPair.rewrite) && s.tabs.some((t) => t.file === rwPair.original) && s.tabs.some((t) => t.file === rwPair.rewrite);
  useRewriteScroll({ on: rwShown && rwLinked, left: rwPair?.original ?? null, right: rwPair?.rewrite ?? null, watch: s.tabs.map((t) => t.id).join('|') });
  // reading another chapter in one pane brings the other pane to the same chapter
  useEffect(() => {
    if (!rwShown || !rwLinked || !rwPair || !activeTab) return;
    void ws.followChapter(activeTab.file === rwPair.original ? rwPair.rewrite : rwPair.original, activeTab.chapter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rwShown, rwLinked, activeTab?.file, activeTab?.chapter]);
  const noSee = useMemo(() => hiddenFolders(wscope), [wscope]);
  const seenListing = useMemo(() => (listing && noSee.size ? { ...listing, projects: listing.projects.filter((p) => !noSee.has(basename(p.path))) } : listing), [listing, noSee]);
  const scopedListing = useMemo(() => (seenListing && folders ? { ...seenListing, projects: inScope(seenListing.projects, folders), folders: [] } : seenListing), [seenListing, folders]);
  const [checkVersion, setCheckVersion] = useState(0);
  useEffect(() => onCheckPrefs(() => setCheckVersion((n) => n + 1)), []);
  useEffect(() => {
    const prefs = checkPrefs();
    setCheckContext({ hidden: prefs.hidden, off: !!activeTab && prefs.off.includes(activeTab.file) });
  }, [activeTab?.file, checkVersion]);
  // the spelling is checked in the book's own language
  useEffect(() => {
    if (activeTab) void window.cadrelWrite.getBookDetails?.(activeTab.file).then((d) => {
      const language = d?.details.export.epub.language;
      if (language) {
        setCheckContext({ language });
        void window.cadrelWrite.setSpellLanguage?.(language);
        void useSpelling(language).then((source) => source === 'none' && ws.note(`There is no ${language} dictionary on this computer, so spelling is not checked. Add the language in the computer’s settings.`));
      }
    }, () => undefined);
  }, [activeTab?.file]);
  const reviewFile = projectPath && activeTab ? activeTab.file.replace(/\\/g, '/').slice(projectPath.replace(/\\/g, '/').replace(/\/+$/, '').length + 1) : null;
  const review = useReview(
    window.cadrelWrite,
    projectPath,
    reviewFile,
    s.activeId ? navs.current.get(s.activeId)?.review : undefined,
    meHere,
    activeTab ? `${activeTab.id}@${activeTab.chapter}@${activeTab.reloadKey}@${navVersion}` : '',
    activeChapterKey
  );
  const reviewRef = useRef(review);
  reviewRef.current = review;
  // A new note on a chapter marked as edited means it is not finished with: the mark comes off, without asking.
  const reviewPanel: typeof review = {
    ...review,
    add: (sel, kind, ...rest) => {
      review.add(sel, kind, ...rest);
      if (activeTab && (kind === 'comment' || sel.oneBlock) && ws.isChapterEdited(activeTab.file, activeTab.chapter)) void ws.setChapterEdited(activeTab.file, activeTab.chapter, false);
    }
  };
  const openNote = (kind: 'comment' | 'suggestion', sel: { anchor: Anchor; oneBlock: boolean }) => {
    setShowReview(true);
    setNoteRequest((r) => ({ id: (r?.id ?? 0) + 1, kind, sel }));
  };
  /** Attaches a note to the text selected now (the phone's Comment / Suggest buttons). */
  const noteFromSelection = (tabId: string, kind: 'comment' | 'suggestion') => {
    const sel = navs.current.get(tabId)?.review?.selection();
    if (sel && (kind === 'comment' || sel.oneBlock)) openNote(kind, sel);
  };
  /** The note whose highlighted text was just clicked, so the Notes panel can bring it to the top. `n` makes every click a new request. */
  const [noteFocus, setNoteFocus] = useState<{ id: string; n: number } | null>(null);
  const onNoteClicked = useRef<(id: string) => void>(() => undefined);
  onNoteClicked.current = (id) => {
    setShowReview(true);
    setNoteFocus((f) => ({ id, n: (f?.n ?? 0) + 1 }));
    if (s.activeId) navs.current.get(s.activeId)?.review?.reveal(id, false); // mark the text as the active note without moving the page
  };
  useEffect(() => {
    const api = s.activeId ? navs.current.get(s.activeId)?.review : undefined;
    api?.onClick((id) => onNoteClicked.current(id));
    return () => api?.onClick(null);
  }, [s.activeId, navVersion, activeTab?.chapter, activeTab?.reloadKey]);
  /** A note that was clicked in another chapter, waiting for that chapter's editor to open so it can be shown. */
  const pendingNote = useRef<{ id: string; tabId: string; chapter: number } | null>(null);
  /**
   * Shows a note, opening the chapter it is in first. Leaving a chapter with unsaved edits goes through the usual
   * Save / Don't Save / Cancel question, and cancelling stays where you are. Returns a message when it can't be shown.
   */
  const goToNote = async (id: string): Promise<string | null> => {
    const tab = activeTab;
    const doc = tab && s.docs.get(tab.file);
    const item = review.items.find((i) => i.id === id);
    if (!tab || !doc || !item) return null;
    const texts = doc.chapters.map((c, i) => (i === tab.chapter && tab.draft !== null ? tab.draft : c.raw));
    const target = chapterForNote(texts, item.anchor, tab.chapter, chapterKeys(doc).map((k) => k.key));
    if (target === null) return 'That text is no longer in the file, so there is nothing to show.';
    if (target === tab.chapter) {
      pendingNote.current = null;
      review.focus(id);
      return null;
    }
    pendingNote.current = { id, tabId: tab.id, chapter: target };
    await ws.openChapter(tab.file, target);
    if (ws.tabForFile(tab.file)?.chapter !== target) pendingNote.current = null; // cancelled, or the save failed
    return null;
  };
  // Once the other chapter's editor is up and has drawn its notes, scroll to the one that was clicked.
  useEffect(() => {
    const p = pendingNote.current;
    if (!p || !activeTab || activeTab.id !== p.tabId || activeTab.chapter !== p.chapter) return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (navs.current.get(p.tabId)?.review?.reveal(p.id) || tries > 20) {
        clearInterval(timer);
        pendingNote.current = null;
      }
    }, 100);
    return () => clearInterval(timer);
  }, [activeTab?.id, activeTab?.chapter, activeTab?.reloadKey, navVersion, review.items]);
  const openNotes = review.items.filter((i) => i.status === 'open').length;
  // Which notes are in the open chapter's text, for the Notes panel's "This chapter only" switch. Worked out from the (deferred)
  // chapter text, so typing is never held up by it. Null when the file is a single chapter, where the switch means nothing.
  const chapterText = useDeferredValue(activeTab && activeDoc ? (activeTab.draft ?? activeDoc.chapters[activeTab.chapter]?.raw ?? '') : '');
  const multiChapter = !!activeDoc && activeDoc.chapters.length > 1;
  const notesInChapter = useMemo(() => {
    if (!showReview || !multiChapter) return null;
    const flat = flattenMarkdown(chapterText);
    return new Set(
      review.items
        .filter((i) => (i.anchor.v === 2 && i.anchor.chapter !== undefined && activeKeys.includes(i.anchor.chapter) ? i.anchor.chapter === activeChapterKey : locateAnchor(flat, i.anchor) !== null))
        .map((i) => i.id)
    );
  }, [showReview, multiChapter, chapterText, review.items, activeKeys, activeChapterKey]);
  // Notes written before notes had a place (chapter, paragraph, offset) are given one the first time their file's chapters are at
  // hand: by whichever app has them, a reader's own or the author's. It is kept with the note, and does not count as editing it.
  const placeTried = useRef(new Set<string>());
  const reviewUpgrade = review.upgrade;
  useEffect(() => placeTried.current.clear(), [s.project?.path]);
  useEffect(() => {
    if (!s.project || !review.all.length) return;
    const byFile = new Map<string, typeof review.all>();
    for (const i of review.all) if (i.status !== 'deleted' && !placeTried.current.has(i.id)) byFile.set(i.file, [...(byFile.get(i.file) ?? []), i]);
    const updates: { id: string; anchor: Anchor }[] = [];
    for (const [path, doc] of s.docs) {
      const mine = byFile.get(relativeTo(s.project.path, path));
      if (!mine) continue;
      const keys = chapterKeys(doc).map((k) => k.key);
      const need = mine.filter((i) => !(i.anchor.v === 2 && i.anchor.block && i.anchor.chapter !== undefined && keys.includes(i.anchor.chapter)));
      if (!need.length) continue;
      const chapters = doc.chapters.map((c, ci) => ({ key: keys[ci]!, ...flattenMarkdownBlocks(c.raw) }));
      for (const i of need) {
        placeTried.current.add(i.id);
        const anchor = upgradeAnchor(chapters, i.anchor);
        if (anchor) updates.push({ id: i.id, anchor });
      }
    }
    if (updates.length) void reviewUpgrade(updates);
  }, [review.all, s.docs, s.project?.path, reviewUpgrade]);
  const activeKey = activeTab ? chapterKey(activeTab.file, activeTab.chapter) : null;
  useEffect(() => setDrawer(false), [activeKey]);
  // the pane element outlives a chapter change within a tab, so its scroll position would carry over: always start a chapter at the top
  useEffect(() => {
    if (!activeKey) return;
    document.querySelectorAll<HTMLElement>('.pane:not([hidden])').forEach((el) => {
      el.scrollTop = 0;
    });
  }, [activeKey]);
  // On the phone, a project with nothing open starts with its file list showing.
  useEffect(() => {
    if (!caps.windowChrome && s.root && !s.activeId) setDrawer(true);
  }, [caps.windowChrome, s.root, s.activeId]);

  // The open notes in each chapter, for the tree: every note of the project is placed in the chapter its text is in. Worked out from the
  // deferred notes and only for the files the tree shows, so typing is never held up by it.
  const allNotes = useDeferredValue(review.all);
  const noteCounts = useMemo(() => {
    const open = allNotes.filter((i) => i.status === 'open');
    if (!open.length || !s.project) return null;
    const byFile = new Map<string, typeof open>();
    for (const i of open) byFile.set(i.file, [...(byFile.get(i.file) ?? []), i]);
    const done = new Map<string, number[] | undefined>();
    return (file: string): number[] | undefined => {
      if (done.has(file)) return done.get(file);
      const mine = byFile.get(relativeTo(s.project!.path, file));
      const doc = mine && s.docs.get(file);
      let counts: number[] | undefined;
      if (mine && doc) {
        const texts = doc.chapters.map((c) => c.raw);
        const keys = chapterKeys(doc).map((k) => k.key);
        counts = texts.map(() => 0);
        for (const n of mine) {
          const at = chapterForNote(texts, n.anchor, -1, keys);
          if (at !== null) counts[at]++;
        }
      }
      done.set(file, counts);
      return counts;
    };
  }, [allNotes, s.docs, s.project?.path]);
  /** With "Manuscripts only" on (and a project open), the tree is cut down to the files set as manuscripts. */
  const manuscriptSet = useMemo(() => new Set(s.project ? manuscriptPaths(s.project.meta) : []), [s.project]);
  const shownRoot = useMemo(() => {
    if (!s.root || !s.project || !msOnly) return s.root;
    return keepFiles(s.root, (f) => manuscriptSet.has(relativeTo(s.project!.path, f.path)));
  }, [s.root, s.project, msOnly, manuscriptSet]);
  const rows = useMemo(
    () =>
      shownRoot
        ? buildRows(shownRoot, s.expanded, s.docs, filter, s.project ? (file) => s.project!.meta.editedChapters[relativeTo(s.project!.path, file)] ?? [] : null, noteCounts, s.project?.meta.stage?.category === 'review')
        : [],
    [shownRoot, s.expanded, s.docs, filter, s.project, noteCounts]
  );
  const orphan = useMemo(
    () => (s.root ? collectOrphans(s.root).find((o) => !ignoredOrphans.has(o)) : undefined),
    [s.root, ignoredOrphans]
  );
  const relinkCandidates = useMemo(() => {
    if (!relink || !s.root) return [];
    const dir = findNode(s.root, dirname(relink));
    return dir && dir.kind === 'dir'
      ? dir.children.filter((c) => c.kind === 'file' && c.marked === undefined && !c.exportBlocked).map((c) => ({ name: c.name, path: c.path }))
      : [];
  }, [relink, s.root]);
  const dirtyFiles = useMemo(() => new Set(s.tabs.filter((t) => t.draft !== null).map((t) => t.file)), [s.tabs]);

  // ---- lifecycle -------------------------------------------------------------------------

  useEffect(() => {
    // A project Cadrel asked for, and the file in it when it named one.
    const openRequested = async (project: string) => {
      const file = (await window.cadrelWrite.takeOpenFile?.().catch(() => null)) ?? null;
      if (!(await ws.openProject(project)) || !file) return;
      await ws.openChapter(file.split('/').reduce(joinPath, project), 0);
    };
    // Restore the last project (or folder), then open any file the app was launched with.
    void (async () => {
      await ws.init({ restoreFolder: false });
      const cfg = await window.cadrelWrite.getProjectsConfig().catch(() => null);
      if (cfg) setPConfig(cfg);
      const lastFolder = await window.cadrelWrite.getLastFolder().catch(() => null);
      const pendingOpen = (await window.cadrelWrite.takeOpenProject?.().catch(() => null)) ?? null;
      if (cfg && !cfg.setupDone && !caps.folderPicker) await window.cadrelWrite.setProjectsConfig({ setupDone: true }).then(setPConfig);
      else if (cfg && !cfg.setupDone && caps.manageProjects) setWelcome({ lastFolder });
      else if (cfg && !cfg.setupDone) await window.cadrelWrite.setProjectsConfig({ setupDone: true }).then(setPConfig);
      else if (pendingOpen) await openRequested(pendingOpen);
      else if (cfg?.reopenLast && cfg.lastProject) await ws.openProject(cfg.lastProject);
      else if (lastFolder && !cfg?.lastProject) await ws.openPath(lastFolder, true);
      setStarted(true);
      await ws.openLaunchFiles();
    })();
    // Files handed over later by another launch (double-clicking a second .md).
    const stopLaunch = window.cadrelWrite.onLaunchFiles(() => void ws.openLaunchFiles());
    const stopTheme = window.cadrelWrite.onThemeCustom?.(applyThemeCustom);
    // Cadrel's Projects page asked for a project to be opened here.
    const stopOpen = window.cadrelWrite.onOpenProject?.(() => {
      void window.cadrelWrite.takeOpenProject?.().then(async (p) => { if (p) await openRequested(p); });
    });
    const stopClose = window.cadrelWrite.onCloseRequested(() => {
      void ws.handleCloseRequest().then((ok) => window.cadrelWrite.reportCloseDecision(ok));
    });
    return () => {
      stopLaunch();
      stopTheme?.();
      stopOpen?.();
      stopClose();
    };
  }, [ws]);

  // Google Drive sync status (phone): the button's state, and a refresh whenever a sync changed local files.
  useEffect(() => {
    if (!caps.sync) return;
    void window.cadrelWrite.getSyncStatus().then(setSyncStatus);
    const stop = window.cadrelWrite.onSyncStatus(setSyncStatus);
    return stop;
  }, [caps.sync]);

  // Notice edits made outside the app (Dropbox sync, another editor, git checkout...).
  useEffect(() => {
    const check = () => void ws.checkAllOpenFiles();
    const timer = setInterval(check, POLL_MS);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [ws]);

  const reloadListing = useCallback(async () => {
    setListingLoading(true);
    try {
      const [cfg, l] = await Promise.all([window.cadrelWrite.getProjectsConfig(), window.cadrelWrite.listProjects()]);
      setPConfig(cfg);
      setListing(l);
    } catch (e) {
      ws.setError(cleanError(e));
    } finally {
      setListingLoading(false);
    }
  }, [ws]);
  const atHome = started && !s.root;
  // Cadrel's Read tab: this window shows a Beta Reader's side (what was shared with them) instead of the author's projects.
  // Cadrel's Matter and Export pages: shown over the editor (which stays as it is underneath, open tabs and all).
  const [mode, setMode] = useState<WriteMode>('write');
  const readMode = mode === 'read';
  // "Edit in Write" from a Format preview: open the chapter and show the block it named
  const sRef = useRef(s);
  sRef.current = s;
  useEffect(() => {
    if (mode !== 'write') return;
    const r = takeWriteRequest();
    if (!r) return;
    void (async () => {
      const wait = async <T,>(get: () => T | undefined | null, tries = 40): Promise<T | null> => {
        for (let i = 0; i < tries; i++) {
          const v = get();
          if (v) return v;
          await new Promise((res) => setTimeout(res, 50));
        }
        return null;
      };
      await ws.openChapter(r.file, 0);
      const doc = await wait(() => sRef.current.docs.get(r.file));
      if (!doc) return;
      const plain = (t: string) => t.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
      let at = doc.chapters.findIndex((c) => !c.isPreamble && plain(c.title) === plain(r.chapterTitle));
      if (at < 0) at = Math.min(doc.chapters.length - 1, r.chapterIndex + (doc.chapters[0]?.isPreamble ? 1 : 0));
      if (ws.tabForFile(r.file)?.chapter !== at) await ws.openChapter(r.file, at);
      const tab = await wait(() => (ws.tabForFile(r.file)?.chapter === at ? ws.tabForFile(r.file) : null));
      if (!tab) return;
      const quote = r.quote.slice(0, 40);
      if (!quote) return;
      const nav = await wait(() => navs.current.get(tab.id)?.find);
      nav?.search({ query: quote, caseSensitive: true, wholeWord: false, regex: false }, 'first');
      setTimeout(() => navs.current.get(tab.id)?.find.clear(), 2500);
    })();
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const w = window.cadrelWrite;
    void w.getMode?.().then(setMode, () => undefined);
    return w.onMode?.(setMode);
  }, []);
  // The Projects home keeps itself fresh: loaded when shown, and again when the window regains focus.
  useEffect(() => {
    if (!atHome && !showQuick && !showNewProject) return;
    void reloadListing();
    const onFocus = () => void reloadListing();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [atHome, showQuick, showNewProject, reloadListing]);

  // A manuscript linked to (or taken from) the Project in scope, or a change of scope, changes what the list should show.
  useEffect(() => {
    if (wscope) void reloadListing();
  }, [wscope, reloadListing]);

  // Projects shared with this person, and the exchange of notes with Drive for the open project.
  const reloadShared = useCallback(() => {
    if (caps.review) void window.cadrelWrite.listShared().then(setShared).catch(() => undefined);
  }, [caps.review]);
  useEffect(reloadShared, [reloadShared, atHome]);
  // Cadrel Reader: a `cadrel-reader:` invitation link that opened the app (or arrived while it was open) fills in the Open invitation dialog.
  useEffect(() => {
    const api = window.cadrelWrite;
    if (!caps.review || !api.takeInviteLink) return;
    const take = () => void api.takeInviteLink!().then((link) => link && (setInviteLink(link), setShowJoin(true))).catch(() => undefined);
    take();
    return api.onInviteLink?.(take);
  }, [caps.review]);

  const exchange = useCallback(async () => {
    if (!caps.review || !projectPath) return;
    const r = await window.cadrelWrite.exchangeReviews(projectPath).catch(() => null);
    if (!r) return;
    setReviewNotice(r.revoked ? 'The owner has stopped sharing this project with you. Your notes stay on this device.' : r.errors[0] ?? null);
    if (r.changed) {
      reviewRef.current.reload();
      void ws.refresh(); // the other author's text may have changed too
    }
  }, [caps.review, projectPath, ws]);
  useEffect(() => {
    if (!caps.review || !projectPath) return;
    void exchange();
    const t = setInterval(() => { if (!document.hidden) void exchange(); }, 2 * 60_000); // each pass is several requests to the Studio: not while the window is hidden
    return () => clearInterval(t);
  }, [caps.review, projectPath, exchange]);
  const noteStamp = review.items.map((i) => i.updatedAt).join();
  useEffect(() => {
    if (!caps.review || !projectPath || !noteStamp) return;
    const t = setTimeout(() => void exchange(), 4000); // soon after a note changes
    return () => clearTimeout(t);
  }, [noteStamp, caps.review, projectPath, exchange]);
  // A sync that changed files: refresh the tree (open files reload through the usual external-change check) and the project list.
  const syncChanges = syncStatus?.localChanges ?? 0;
  useEffect(() => {
    if (syncChanges === 0) return;
    void ws.refresh();
    void reloadListing();
    reviewRef.current.reload(); // notes that arrived with the sync (a reviewer's, via the owner's other device)
  }, [syncChanges, ws, reloadListing]);
  // The switcher in the sidebar needs the list too.
  useEffect(() => {
    if (s.project) void reloadListing();
  }, [s.project?.path, reloadListing]);

  const activeDirty = activeTab !== undefined && activeTab.draft !== null;
  // Collaborators: a save is sent to the other author soon after, not at the next minute tick.
  const wasDirty = useRef(false);
  useEffect(() => {
    const saved = wasDirty.current && !activeDirty;
    wasDirty.current = activeDirty;
    if (!saved || !caps.review || !projectPath) return;
    const t = setTimeout(() => void exchange(), 5000);
    return () => clearTimeout(t);
  }, [activeDirty, caps.review, projectPath, exchange]);
  const titleText = activeTab
    ? `${activeChapter ? chapterLabel(activeChapter) + ' — ' : ''}${basename(activeTab.file)}${s.project ? ' · ' + s.project.meta.name : ''}`
    : s.project
      ? s.project.meta.name
      : appName();
  useEffect(() => {
    document.title = activeTab ? `${titleText}${activeDirty ? ' ●' : ''} — ${appName()}` : appName();
  }, [activeTab, titleText, activeDirty]);

  // ---- actions ---------------------------------------------------------------------------

  const takeError = () => {
    const e = ws.getState().error;
    ws.setError(null);
    return e ?? 'That did not work.';
  };

  /** The folder a "new file" should go into, based on what is focused in the tree. */
  const dirFor = (row: Row | null): string => {
    const root = ws.getState().root?.path ?? '';
    if (row) return row.kind === 'dir' ? row.path : dirname(row.path);
    const focused = rows.find((r) => r.key === focusKey);
    if (focused) return focused.kind === 'dir' ? focused.path : dirname(focused.path);
    return activeTab ? dirname(activeTab.file) : root;
  };

  const promptNewFile = (dir: string) =>
    noEdit ? undefined : setPrompt({
      title: 'New file',
      hint: `In folder “${basename(dir)}”`,
      label: 'File name',
      initial: '',
      confirm: 'Create',
      validate: validateName,
      onSubmit: async (name) => ((await ws.createFile(dir, name)) ? null : takeError())
    });

  const promptNewFolder = (dir: string) =>
    noEdit ? undefined : setPrompt({
      title: 'New folder',
      hint: `In folder “${basename(dir)}”`,
      label: 'Folder name',
      initial: '',
      confirm: 'Create',
      validate: validateName,
      onSubmit: async (name) => {
        const created = await ws.createFolder(dir, name);
        if (!created) return takeError();
        setFocusKey(created);
        return null;
      }
    });

  const promptRename = (row: Row) =>
    noEdit || row.html ? undefined : setPrompt({
      title: row.kind === 'dir' ? 'Rename folder' : 'Rename file',
      label: 'New name',
      initial: row.label,
      confirm: 'Rename',
      selectBase: row.kind === 'file',
      validate: validateName,
      onSubmit: async (name) => ((await ws.renameNode(row.path, name)) ? null : takeError())
    });

  const promptNewChapter = (file: string, after: number) =>
    noEdit ? undefined : setPrompt({
      title: 'New chapter',
      hint: `After “${s.docs.get(file)?.chapters[after]?.title || 'the preamble'}” in ${basename(file)}`,
      label: 'Chapter title',
      initial: '',
      confirm: 'Add',
      validate: () => null,
      onSubmit: async (title) => {
        if (!(await ws.newChapter(file, after, title))) return takeError();
        const opened = ws.tabForFile(file);
        if (opened) setFocusKey(chapterKey(file, opened.chapter));
        return null;
      }
    });

  /** Next chapter; on the last chapter there is no next one, so the new-chapter dialog opens to add one after it. */
  const nextOrNewChapter = () => {
    const tab = s.tabs.find((t) => t.id === s.activeId);
    const doc = tab ? s.docs.get(tab.file) : undefined;
    if (!tab || !doc) return;
    if (tab.chapter < doc.chapters.length - 1) void ws.gotoChapter(1);
    // Moving on from the last chapter counts as leaving it, so the Editing stage's "Mark Edited?" comes first, then the dialog.
    else if (!locked) void ws.offerMarkEdited(tab.id).then(() => promptNewChapter(tab.file, tab.chapter));
  };

  /** Moves a chapter and keeps the tree focus on it. */
  const moveRow = async (row: Row, delta: -1 | 1) => {
    if (noEdit) return;
    const idx = await ws.moveChapter(row.path, row.chapter!, delta);
    if (idx !== null) setFocusKey(chapterKey(row.path, idx));
  };

  /**
   * Export acts on one file, the one it is asked about: the open file (toolbar, Ctrl+E, menu) or a file right-clicked in the tree,
   * which need not be open or focused. Nothing is picked automatically. A file's first export (or Book Details) is what creates its
   * export settings, so there is no separate step before it.
   */
  const withExportSettings = async (file: string): Promise<boolean> => {
    const node = s.root ? findNode(s.root, file) : undefined;
    if (node && node.kind === 'file') {
      if (node.exportBlocked) {
        ws.setError('Another file with this name already owns the export settings, so this file cannot be exported until one is renamed.');
        return false;
      }
      if (node.marked === true) return true;
    }
    return ws.setMarked(file, true);
  };
  // Inside Cadrel the Format page is where a Book is exported and its title page and matter are set, so these lead there instead of
  // opening Write's own dialogs (which a standalone Write keeps).
  const exportFileNow = async (file: string) => {
    if (window.cadrelWrite.goToFormat) return window.cadrelWrite.goToFormat();
    if (await withExportSettings(file)) setExportFile(file);
  };
  const editBookDetails = async (file: string) => {
    if (window.cadrelWrite.goToFormat) return window.cadrelWrite.goToFormat();
    if (await withExportSettings(file)) setBookFile(file);
  };

  const deleteRow = (row: Row) => {
    if (noEdit || row.html) return; // pages are permanent records
    if (row.kind === 'chapter') void ws.deleteChapter(row.path, row.chapter!);
    else void ws.deleteNode(row.path, row.kind === 'dir' ? 'folder' : 'file');
  };

  const activateRow = async (row: Row) => {
    setFocusKey(row.key);
    if (row.kind === 'file' && row.html) return setPage(row.path);
    setPage(null);
    if (row.kind === 'chapter') return ws.openChapter(row.path, row.chapter!);
    if (row.kind === 'dir') return row.expandable ? ws.toggleExpanded(row.path, false) : undefined;
    // A file row: open it if it has no tab, switch to its tab if it isn't the active one, and only
    // collapse/expand when you click the file you are already on.
    const tab = ws.tabForFile(row.path);
    const isExpanded = () => ws.getState().expanded.has(row.path);
    if (!tab) {
      if (!isExpanded()) await ws.toggleExpanded(row.path, true);
      return ws.openChapter(row.path, 0);
    }
    if (ws.getState().activeId !== tab.id) {
      ws.activateTab(tab.id);
      if (!isExpanded()) await ws.toggleExpanded(row.path, true);
      return;
    }
    await ws.toggleExpanded(row.path, true);
  };

  /** The other Books and Series a file of this project can move to. */
  const moveTargets = (row: Row): MenuItem[] => {
    const from = s.project?.path;
    if (!from || row.kind !== 'file' || !manage || !moveBridge()?.moveHere) return [];
    const others = (seenListing?.projects ?? []).filter((p) => p.path !== from);
    if (!others.length) return [];
    return [{
      label: 'Move to another Book or Series',
      items: others.map((p) => ({ label: p.name, onClick: () => void moveOut(row.path, from, p, () => ws.refresh()).catch((e) => ws.fail(String((e as Error)?.message ?? e))) }))
    }];
  };
  const menuItems = (row: Row): MenuItem[] => {
    const reveal: MenuItem[] = caps.folderPicker ? [{ label: 'Show in File Explorer', onClick: () => ws.reveal(row.path) }] : [];
    if (row.kind === 'dir') {
      return [
        { label: 'New File Here…', onClick: () => promptNewFile(row.path) },
        { label: 'New Folder Here…', onClick: () => promptNewFolder(row.path) },
        ...(caps.importDocx ? [{ label: 'Import Word Document…', onClick: () => void ws.importDocx(row.path) }] : []),
        ...(caps.export && s.project ? [{ label: 'Create Omnibus…', onClick: () => setOmnibusOpen(true) }] : []),
        { label: 'Rename…', hint: 'F2', onClick: () => promptRename(row) },
        ...reveal,
        { label: 'Delete Folder…', danger: true, hint: 'Del', onClick: () => deleteRow(row) }
      ];
    }
    if (row.kind === 'file' && row.html) return reveal;
    if (row.kind === 'file') {
      const exportItems: MenuItem[] = row.exportBlocked
        ? [{ label: 'Can’t export: another file with this name owns the export settings', disabled: true, onClick: () => undefined }]
        : [
            { label: 'Export…', onClick: () => void exportFileNow(row.path) },
            { label: 'Book Details…', onClick: () => void editBookDetails(row.path) }
          ];
      const active = !!s.project && s.project.meta.activeManuscript === relativeTo(s.project.path, row.path);
      const isSet = ws.isManuscript(row.path);
      const manuscriptItems: MenuItem[] = s.project
        ? [
            isSet
              ? { label: 'Remove from Manuscripts', onClick: () => void ws.setManuscript(row.path, false) }
              : { label: 'Set as Manuscript', onClick: () => void ws.setManuscript(row.path, true) },
            active
              ? { label: 'Clear Active Manuscript', onClick: () => void ws.setActiveManuscript(null) }
              : { label: 'Active Manuscript', onClick: () => void ws.setActiveManuscript(row.path) },
            ...(active && window.cadrelWrite.fileLock?.betaRead ? [{ label: 'Manage Beta Read…', onClick: () => setBetaFile(row.path) }] : [])
          ]
        : [];
      const link = rewriteOk && !noEdit ? ws.rewriteLinkFor(row.path) : null;
      const pairNow = ws.rewritePair();
      const rewriteOn = !!pairNow && (pairNow.original === row.path || pairNow.rewrite === row.path);
      const rewriteItems: MenuItem[] =
        rewriteOk && !noEdit
          ? link
            ? [
                { label: rewriteOn ? 'Rewrite Mode: Turn Off' : 'Rewrite Mode: Turn On', onClick: () => void ws.setRewriteMode(row.path, !rewriteOn) },
                { label: 'Unlink Rewrite', onClick: () => void ws.unlinkRewrite(row.path) }
              ]
            : [
                { label: 'Rewrite (Start From a Copy)', onClick: () => void ws.startRewrite(row.path, 'copy') },
                { label: 'Rewrite (Start From a Blank Page)', onClick: () => void ws.startRewrite(row.path, 'blank') }
              ]
          : [];
      return [
        ...manuscriptItems,
        ...rewriteItems,
        { label: 'Analyze Text', disabled: ws.isAnalyzing(row.path), onClick: () => void ws.analyzeFile(row.path) },
        ...(caps.export ? exportItems : []),
        { label: 'Rename…', hint: 'F2', onClick: () => promptRename(row) },
        ...moveTargets(row),
        ...reveal,
        { label: 'Delete…', danger: true, hint: 'Del', onClick: () => deleteRow(row) }
      ];
    }
    const doc = s.docs.get(row.path);
    const i = row.chapter!;
    const first = doc?.chapters[0]?.isPreamble ? 1 : 0;
    const real = !doc?.chapters[i]?.isPreamble;
    return [
      { label: 'New Chapter Below…', onClick: () => promptNewChapter(row.path, i) },
      ...(s.project
        ? [
            ws.isChapterEdited(row.path, i)
              ? { label: 'Unmark Edited', onClick: () => void ws.setChapterEdited(row.path, i, false) }
              : { label: 'Mark Edited', onClick: () => void ws.setChapterEdited(row.path, i, true) },
            { label: 'Mark Edited to Here', onClick: () => void ws.markEditedThrough(row.path, i) },
            { label: 'Unmark Edited to Here', onClick: () => void ws.unmarkEditedThrough(row.path, i) }
          ]
        : []),
      { label: 'Move Up', hint: 'Alt+↑', disabled: !real || i <= first, onClick: () => void moveRow(row, -1) },
      {
        label: 'Move Down',
        hint: 'Alt+↓',
        disabled: !real || !doc || i >= doc.chapters.length - 1,
        onClick: () => void moveRow(row, 1)
      },
      { label: 'Delete Chapter…', danger: true, hint: 'Del', onClick: () => deleteRow(row) }
    ];
  };

  // ---- projects --------------------------------------------------------------------------

  const goHomeRef = useRef<() => Promise<void>>(async () => undefined);
  const openProject = async (path: string) => {
    setShowQuick(false);
    await ws.openProject(path);
  };
  // If the Project or Book Cadrel is showing changes to one this manuscript is not part of, go back to the list instead of leaving it open.
  useEffect(() => {
    if (projectPath && (noSee.has(basename(projectPath)) || (folders && !folderInScope(projectPath, folders)))) void goHomeRef.current();
  }, [folders, projectPath, noSee]);
  const goHome = async () => {
    setShowQuick(false);
    if (await ws.closeProject()) void reloadListing();
  };
  goHomeRef.current = goHome;
  // A tab opens its own manuscript, with the files it had open: once for each change of tab, so closing it is not undone behind the person's back.
  const openedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!scoped || readMode || caps.reader) return;
    const want = folderToOpen(folders);
    // what the tab should open is part of the key: a manuscript linked to the tab later is opened too
    const tab = `${wscope!.project}|${wscope!.bookName ?? ''}|${want ?? ''}`;
    if (openedFor.current === tab || !scopedListing) return;
    const target = want ? scopedListing.projects.find((p) => basename(p.path) === want) : undefined;
    if (want && !target) return; // the list has not caught up yet
    openedFor.current = tab;
    if (target && target.path !== projectPath) void openProject(target.path);
    else if (!want && projectPath) void goHomeRef.current();
  }, [scoped, wscope?.project, wscope?.bookName, folders, scopedListing, readMode, caps.reader]);
  // Changing between Write and Read leaves a project of the other side: the one open is either the author's own or one shared with this person.
  const seenMode = useRef(readMode);
  useEffect(() => {
    if (seenMode.current === readMode) return;
    seenMode.current = readMode;
    if (s.root && (sharedHere !== undefined) !== readMode) void goHomeRef.current();
  }, [readMode, s.root, sharedHere]);
  const changeRoot = async () => {
    const folder = await window.cadrelWrite.pickFolder();
    if (!folder) return;
    try {
      setPConfig(await window.cadrelWrite.setProjectsConfig({ rootFolder: folder }));
      await reloadListing();
    } catch (e) {
      ws.setError(cleanError(e));
    }
  };
  const projectCall = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      ws.setError(cleanError(e));
    }
    await reloadListing();
  };
  const existingNames = [...(listing?.projects.map((p) => p.name) ?? []), ...(listing?.folders.map((f) => f.name) ?? [])];
  const promptProjectName = (title: string, initial: string, confirm: string, run: (name: string) => Promise<unknown>) =>
    setPrompt({
      title,
      label: 'Project name',
      initial,
      confirm,
      validate: (v) => projectNameError(v, existingNames.filter((n) => n !== initial)),
      onSubmit: async (name) => {
        try {
          await run(name.trim());
          await reloadListing();
          return null;
        } catch (e) {
          return cleanError(e);
        }
      }
    });
  const manage = caps.manageProjects;
  const homeProps = {
    config: pConfig,
    listing: scopedListing,
    scope: scoped ? { title: wscope!.bookName ? `${wscope!.projectName}: ${wscope!.bookName}` : wscope!.projectName ?? '', folders: folders ?? [] } : undefined,
    loading: listing_loading,
    onOpen: (p: string) => void openProject(p),
    shared,
    onOpenShared: (dir: string) => void openProject(dir),
    onJoin: caps.review ? () => setShowJoin(true) : undefined,
    onNew: manage && !scoped ? () => setShowNewProject(true) : undefined,
    onOpenFolder: caps.folderPicker && !scoped ? () => void ws.openFolder() : undefined,
    onChangeRoot: caps.folderPicker && manage && !scoped ? () => void changeRoot() : undefined,
    onRetry: () => void reloadListing(),
    onConvert: manage ? (p: string) => void projectCall(() => window.cadrelWrite.convertFolder(p)) : undefined,
    onRename: manage && !scoped ? (p: ProjectSummary) => promptProjectName('Rename project', p.name, 'Rename', (n) => window.cadrelWrite.renameProject(p.path, n)) : undefined,
    onDuplicate: manage && !scoped ? (p: ProjectSummary) =>
      promptProjectName('Duplicate project', uniqueName(`${p.name} copy`, existingNames), 'Duplicate', (n) => window.cadrelWrite.duplicateProject(p.path, n)) : undefined,
    onDelete: manage && !scoped ? (p: ProjectSummary) =>
      setPrompt({
        title: `Delete “${p.name}”?`,
        hint: `Its folder and everything in it (${p.files} file${p.files === 1 ? '' : 's'}) goes to the Recycle Bin.`,
        label: 'Type the project name to confirm',
        initial: '',
        confirm: 'Delete project',
        validate: (v) => (v.trim() === p.name ? null : 'Type the name exactly as shown.'),
        onSubmit: async () => {
          try {
            await window.cadrelWrite.deleteProject(p.path);
            await reloadListing();
            return null;
          } catch (e) {
            return cleanError(e);
          }
        }
      }) : undefined,
    onArchive: manage ? (p: ProjectSummary, archived: boolean) => void projectCall(() => window.cadrelWrite.updateProject(p.path, { archived })) : undefined,
    onProperties: manage ? (p: ProjectSummary) => setProjectSettings(p.path) : undefined,
    onReveal: caps.folderPicker ? (p: string) => ws.reveal(p) : undefined
  };

  /** Jumps the active editor to the next/previous scene break and says so when there are no more. */
  const gotoScene = (dir: 1 | -1) => {
    const nav = s.activeId ? navs.current.get(s.activeId) : undefined;
    if (!nav) return;
    const moved = nav.go(dir);
    clearTimeout(sceneTimer.current);
    setSceneMsg(moved ? null : dir === 1 ? 'No more scene breaks below' : 'No scene break above');
    if (!moved) sceneTimer.current = setTimeout(() => setSceneMsg(null), 2500);
  };

  /** A Go To that is waiting for the editor of its chapter to open. */
  const pendingLine = useRef<{ id: string; chapter: number; line: number } | null>(null);
  const applyPendingLine = () => {
    const p = pendingLine.current;
    const tab = p && s.tabs.find((t) => t.id === p.id);
    const nav = p && navs.current.get(p.id);
    if (!p || !tab || !nav || s.activeId !== p.id || tab.chapter !== p.chapter) return;
    pendingLine.current = null;
    setTimeout(() => nav.goToLine(p.line), 80); // after the Go To dialog has closed and given focus back
  };

  /** Ctrl+G: asks for a line number and goes there, opening another chapter if that is where it is (unsaved edits are checked first). */
  const promptGoToLine = () => {
    const tab = activeTab;
    const doc = tab && s.docs.get(tab.file);
    if (!tab || !doc) return;
    const { rows } = docRows(doc, tab.mode);
    const total = Math.max(1, rows.reduce((a, b) => a + b, 0));
    setPrompt({
      title: 'Go to Line',
      label: `Line number (1–${total})`,
      hint: 'Lines are the rows you see on screen, blank lines included. The total is approximate for chapters you are not in.',
      initial: '',
      confirm: 'Go',
      validate: (v) => (/^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= total ? null : `Enter a line number from 1 to ${total}.`),
      onSubmit: async (v) => {
        const line = Number(v);
        const at = locateRow(rows, line);
        if (at.chapter === tab.chapter) {
          pendingLine.current = null;
          setTimeout(() => navs.current.get(tab.id)?.goToLine(line), 80);
          return null;
        }
        pendingLine.current = { id: tab.id, chapter: at.chapter, line };
        await ws.openChapter(tab.file, at.chapter);
        if (ws.tabForFile(tab.file)?.chapter !== at.chapter) pendingLine.current = null; // cancelled at the unsaved-changes prompt
        return null;
      }
    });
  };

  // Row numbers depend on the width of the text, so a resized window renumbers the chapters after this one.
  const [, setLayoutTick] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const onResize = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setLayoutTick((n) => n + 1), 250);
    };
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  /** The row number the chapter starts on: one more than the rows of the chapters before it (estimated for those). */
  const firstRowOf = (doc: MarkdownDoc, chapter: number, mode: 'visual' | 'source') =>
    1 + docRows(doc, mode).rows.slice(0, chapter).reduce((a, b) => a + b, 0);

  const registerNav = (id: string, n: SceneNav | null) => {
    if (n) navs.current.set(id, n);
    else navs.current.delete(id);
    setNavVersion((v) => v + 1);
  };
  void navVersion; // re-render when an editor registers, so the find bar gets its handle
  useEffect(applyPendingLine); // a Go To into another chapter lands once that chapter's editor is up

  const closeFind = () => {
    setFind({ open: false });
    // hand the keyboard back to the editor
    (document.querySelector('.pane:not([hidden]) .ProseMirror, .pane:not([hidden]) textarea.source-editor') as HTMLElement | null)?.focus();
  };

  /** Opens the find bar (prefilled with the selected text); `replace` also shows the Replace row. */
  const openFind = (replace: boolean) => {
    if (!s.activeId) return;
    const picked = navs.current.get(s.activeId)?.find.selectedText() ?? '';
    setFindState((f) => ({
      ...f,
      open: true,
      replace: replace || (f.open && f.replace),
      query: picked || f.query,
      focusTick: f.focusTick + 1
    }));
  };
  const findStep = (dir: 1 | -1) => {
    if (!s.activeId) return;
    if (!find.open) {
      setFindState((f) => ({ ...f, open: true, focusTick: f.focusTick + 1 }));
      return;
    }
    setFindState((f) => ({ ...f, step: { dir, n: f.step.n + 1 } }));
  };

  // Shortcuts and the native menu share the same actions. The ref keeps listeners stable.
  const actions: Record<MenuAction | 'toggle-mode' | 'focus-filter', () => void> = {
    'new-project': () => manage && !scoped && setShowNewProject(true),
    'projects-home': () => void (scoped || goHome()),
    'open-invitation': () => caps.review && setShowJoin(true),
    sync: () => caps.sync && setShowSync(true),
    about: () => setShowAbout(true),
    'switch-project': () => !scoped && setShowQuick(true),
    'project-settings': () => s.project && setProjectSettings(s.project.path),
    'project-progress': () => s.project && setShowProgress(true),
    save: () => void ws.save(),
    'change-folder': () => caps.folderPicker && !scoped && void ws.openFolder(),
    refresh: () => void ws.refresh(),
    'new-file': () => s.root && promptNewFile(dirFor(null)),
    'new-folder': () => s.root && promptNewFolder(dirFor(null)),
    'close-tab': () => s.activeId && void ws.closeTab(s.activeId),
    'next-tab': () => ws.cycleTab(1),
    'prev-tab': () => ws.cycleTab(-1),
    'next-chapter': nextOrNewChapter,
    'zone-mode': () => caps.windowChrome && toggleZone(),
    'prev-chapter': () => void ws.gotoChapter(-1),
    'undo-action': () => void ws.undoAction(),
    'redo-action': () => void ws.redoAction(),
    find: () => openFind(false),
    replace: () => openFind(true),
    'go-to-line': promptGoToLine,
    'find-next': () => findStep(1),
    'find-prev': () => findStep(-1),
    'next-scene': () => gotoScene(1),
    'prev-scene': () => gotoScene(-1),
    settings: () => setShowSettings(true),
    'toggle-mode': () => {
      if (!activeTab) return;
      if (activeDoc && reportOf(activeDoc)) showRaw(activeTab.id, !rawReports.has(activeTab.id));
      else ws.setMode(activeTab.id, activeTab.mode === 'visual' ? 'source' : 'visual');
    },
    export: () => {
      if (activeTab) void exportFileNow(activeTab.file);
      else ws.setError('Open the file you want to export, or right-click it in the tree and choose Export…');
    },
    'focus-filter': () => filterRef.current?.focus()
  };
  const act = useRef(actions);
  act.current = actions;

  useEffect(() => window.cadrelWrite.onMenuAction((a) => act.current[a]()), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      let name: keyof typeof actions | null = null;
      if (manage && mod && e.altKey && !e.shiftKey && k === 'n') name = 'new-project';
      else if (mod && !e.shiftKey && !e.altKey && k === 'k') name = 'switch-project';
      else if (mod && !e.shiftKey && k === 's') name = 'save';
      else if (mod && k === 'o') name = 'change-folder';
      else if (mod && e.shiftKey && k === 'n') name = 'new-folder';
      else if (mod && k === 'n') name = 'new-file';
      else if (mod && k === 'w') name = 'close-tab';
      else if (mod && k === 'p') name = 'focus-filter';
      else if (mod && !e.shiftKey && k === 'e') name = 'export';
      else if (mod && !e.shiftKey && e.key === ',') name = 'settings';
      else if (mod && e.altKey && !e.shiftKey && k === 'z') name = 'undo-action';
      else if (mod && e.altKey && ((!e.shiftKey && k === 'y') || (e.shiftKey && k === 'z'))) name = 'redo-action';
      else if (mod && !e.shiftKey && !e.altKey && k === 'f') name = 'find';
      else if (mod && !e.shiftKey && !e.altKey && k === 'h') name = 'replace';
      else if (e.key === 'F3' && !mod) name = e.shiftKey ? 'find-prev' : 'find-next';
      else if (mod && !e.shiftKey && !e.altKey && k === 'g') name = 'go-to-line';
      else if (mod && e.shiftKey && k === 'm') name = 'toggle-mode';
      else if (e.ctrlKey && e.key === 'Tab') name = e.shiftKey ? 'prev-tab' : 'next-tab';
      else if (e.ctrlKey && e.key === 'PageDown') name = 'next-chapter';
      else if (e.ctrlKey && e.key === 'PageUp') name = 'prev-chapter';
      else if (e.key === 'F5') name = 'refresh';
      else if (e.key === 'F8' && !mod && !e.altKey && !e.shiftKey) name = 'zone-mode';
      if (!name) return;
      e.preventDefault();
      act.current[name]();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Ctrl+Up / Ctrl+Down jump between scene breaks while you are in the editor. Captured so the
  // editor's own handling of those keys (move by paragraph) never sees them.
  useEffect(() => {
    const onSceneKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.pane') || target.closest('.modal-backdrop')) return;
      e.preventDefault();
      e.stopPropagation();
      act.current[e.key === 'ArrowDown' ? 'next-scene' : 'prev-scene']();
    };
    window.addEventListener('keydown', onSceneKey, true);
    return () => window.removeEventListener('keydown', onSceneKey, true);
  }, []);

  // Esc in the editor closes an open find bar (Esc inside the bar is handled by the bar itself).
  const findOpenRef = useRef(false);
  findOpenRef.current = find.open;
  const closeFindRef = useRef(closeFind);
  closeFindRef.current = closeFind;
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !findOpenRef.current) return;
      const t = e.target as HTMLElement | null;
      if (!t?.closest('.pane') || t.closest('.find-bar') || t.closest('.modal-backdrop')) return;
      closeFindRef.current();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, []);

  // ---- sidebar resize --------------------------------------------------------------------

  const startDrag = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const move = (ev: PointerEvent) => ws.setSidebarWidth(ev.clientX, false);
      const up = (ev: PointerEvent) => {
        ws.setSidebarWidth(ev.clientX, true);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        document.body.classList.remove('resizing');
      };
      document.body.classList.add('resizing');
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    },
    [ws]
  );

  // ---- render ----------------------------------------------------------------------------

  const toolbarBusy = s.refreshing;

  // The Progress window's figures, worked out once and shared with the status bar (so the daily target always matches).
  const progressGoal = s.project ? goalFor(s.project.meta) : null;
  const progressSummary = progressGoal && s.progress ? summarize(s.progress.progress, progressGoal, s.progress.total ?? 0, localDate(new Date())) : null;

  return (
    <div className={`frame${caps.windowChrome ? '' : ' mobile'}${drawer ? ' drawer-open' : ''}${zone ? ' zone' : ''}`}>
    {caps.windowChrome ? (zone ? null :
      <TitleBar title={titleText} dirty={activeDirty} embedded={scoped} />
    ) : (
      <MobileBar
        title={titleText}
        dirty={activeDirty}
        showFiles={!!s.root}
        onFiles={() => setDrawer((d) => !d)}
        onHome={s.root ? () => void goHome() : undefined}
        onSave={() => void ws.save()}
        canSave={activeDirty}
        find={activeTab ? { open: find.open, onToggle: () => (find.open ? closeFind() : openFind(false)) } : undefined}
        sync={caps.sync && syncStatus ? { state: syncStatus.state, unsaved: syncStatus.summary?.checkedOut?.length ?? 0, onOpen: () => setShowSync(true) } : undefined}
        onAbout={() => setShowAbout(true)}
      />
    )}
    {!s.root ? (
      <div className="app-home">
        {s.error && (
          <div className="banner error" role="alert">
            {s.error} <button onClick={() => ws.setError(null)}>Dismiss</button>
          </div>
        )}
        {caps.sync && !caps.windowChrome && !caps.reader && syncStatus && !syncStatus.connected && started && !welcome && (
          <div className="banner info sync-banner" role="status">
            <span>Keep your projects in sync with Google Drive.</span> <button onClick={() => setShowSync(true)}>Set up sync</button>
          </div>
        )}
        {started && !welcome && (caps.reader || readMode ? (
          <ReaderHome shared={shared} onOpen={(dir) => void openProject(dir)} onJoin={caps.reader ? () => setShowJoin(true) : undefined} />
        ) : (
          <ProjectsHome {...homeProps} />
        ))}
      </div>
    ) : (
    <div className="app" style={{ gridTemplateColumns: zone ? 'minmax(0, 1fr)' : `${s.sidebarWidth}px 6px minmax(0, 1fr)` }}>
      <aside className="sidebar">
        <div className="toolbar">
          <ProjectSwitcher
            name={s.project ? s.project.meta.name : s.root?.name ?? ''}
            isProject={s.project !== null}
            projects={caps.reader || readMode ? sharedAsSummaries(shared) : scopedListing?.projects ?? []}
            currentPath={s.project?.path ?? null}
            openedOrder={openedOrder}
            onOpen={(p) => void openProject(p)}
            onHome={() => void goHome()}
            onNew={manage ? () => setShowNewProject(true) : undefined}
            onOpenFolder={caps.folderPicker ? () => void ws.openFolder() : undefined}
            onSettings={caps.reader ? undefined : () => s.project && setProjectSettings(s.project.path)}
            onProgress={caps.reader ? undefined : () => setShowProgress(true)}
            onCheckReference={s.root ? () => setShowReference(true) : undefined}
            scoped={scoped}
          />
          <Toolbar className="tool-row">
          <button
            onClick={() => void ws.refresh()}
            disabled={!s.root || toolbarBusy}
            title="Rescan the folder for new, renamed and deleted files (F5)"
          >
            <Icon name="refresh" /> {toolbarBusy ? 'Refreshing…' : 'Refresh'}
          </button>
          {caps.export && (
            <button onClick={() => actions.export()} disabled={!activeTab} title="Export the open file for KDP (Ctrl+E); or right-click any file in the tree">
              <Icon name="download" /> Export…
            </button>
          )}
          {caps.export && s.project && window.cadrelWrite.runOmnibus && (
            <button onClick={() => setOmnibusOpen(true)} title="Put several manuscripts together as one book and export it" aria-label="Create omnibus">
              <Icon name="pages" /> Omnibus…
            </button>
          )}
          {caps.importDocx && (
            <button
              onClick={() => void ws.importDocx(dirFor(null))}
              disabled={!s.root}
              title="Import Word documents (.docx) as Markdown files"
              aria-label="Import Word document"
            >
              <Icon name="upload" /> Import
            </button>
          )}
          {!noEdit && (
            <>
          <button onClick={() => promptNewFile(dirFor(null))} disabled={!s.root} title="New file (Ctrl+N)" aria-label="New file">
            <Icon name="filePlus" /> File
          </button>
          <button
            onClick={() => promptNewFolder(dirFor(null))}
            disabled={!s.root}
            title="New folder (Ctrl+Shift+N)"
            aria-label="New folder"
          >
            <Icon name="folderPlus" /> Folder
          </button>
            </>
          )}
        </Toolbar>
        </div>
        {s.root ? (
          <>
            <input
              ref={filterRef}
              className="filter"
              type="search"
              placeholder="Filter files (Ctrl+P)"
              aria-label="Filter files"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setFilter('');
                else if (e.key === 'ArrowDown' && rows[0]) {
                  e.preventDefault();
                  setFocusKey(rows[0].key);
                  (e.currentTarget.parentElement?.querySelector('[role=treeitem]') as HTMLElement | null)?.focus();
                }
              }}
            />
            {s.project && (
              <label className="ms-only" title="Show only the files set as manuscripts (right-click a file and choose Set as Manuscript)">
                <input type="checkbox" checked={msOnly} onChange={(e) => chooseMsOnly(e.target.checked)} /> Manuscripts only
              </label>
            )}
            {s.root.children.length === 0 ? (
              <p className="muted pad">This folder is empty. Use “＋ File” or “＋ Folder” to add something.</p>
            ) : rows.length === 0 ? (
              <p className="muted pad">{msOnly && s.project && !filter ? 'No files are set as manuscripts yet. Right-click a file and choose “Set as Manuscript”, or turn off Manuscripts only.' : `No files match “${filter}”.`}</p>
            ) : (
              <Tree
                rows={rows}
                focusKey={focusKey}
                activeKey={activeKey}
                dirtyFiles={dirtyFiles}
                lockOf={window.cadrelWrite.fileLock ? fileLocks.lock : undefined}
                onFocusKey={setFocusKey}
                onActivate={(r) => void activateRow(r)}
                onToggle={(r) => void ws.toggleExpanded(r.path, r.kind === 'file')}
                onContextMenu={(row, x, y) => !noEdit && setMenu({ row, x, y })}
                onRename={promptRename}
                onDelete={deleteRow}
                onMoveChapter={(r, d) => void moveRow(r, d)}
                isManuscript={(r) => r.kind === 'file' && !!s.project?.meta.activeManuscript && relativeTo(s.project.path, r.path) === s.project.meta.activeManuscript}
                isSetManuscript={(r) => r.kind === 'file' && !!s.project && manuscriptSet.has(relativeTo(s.project.path, r.path))}
              />
            )}
          </>
        ) : (
          <p className="muted pad">Pick a folder to browse its Markdown files.</p>
        )}
      </aside>

      {!caps.windowChrome && drawer && <div className="drawer-backdrop" onClick={() => setDrawer(false)} />}
      <div
        className="splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        aria-valuenow={s.sidebarWidth}
        tabIndex={0}
        onPointerDown={startDrag}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            ws.setSidebarWidth(s.sidebarWidth + (e.key === 'ArrowLeft' ? -16 : 16), true);
          }
        }}
      />

      <main className="content">
        {closedHere && (
          <div className="banner info" role="status">
            This book is closed, so it is read-only here. Reopen it on the book’s Overview in Cadrel to edit.
          </div>
        )}
        {s.error && (
          <div className="banner error" role="alert">
            {s.error} <button onClick={() => ws.setError(null)}>Dismiss</button>
          </div>
        )}
        {orphan && (
          <div className="banner warn" role="alert">
            Export settings for “{basename(orphan).replace(/\.export\.json$/i, '')}” no longer match a file (renamed outside {appName()}?).{' '}
            <button onClick={() => setRelink(orphan)}>Link to a file…</button>{' '}
            <button onClick={() => setIgnoredOrphans(new Set([...ignoredOrphans, orphan]))}>Ignore</button>
          </div>
        )}
        {s.notice && (
          <div className="banner info" role="status">
            {s.notice} <button onClick={() => ws.dismissNotice()}>Dismiss</button>
          </div>
        )}

        {!zone && <Tabs tabs={s.tabs} activeId={s.activeId} lockOf={window.cadrelWrite.fileLock ? fileLocks.lock : undefined} onActivate={(id) => { setPage(null); ws.activateTab(id); }} onClose={(id) => void ws.closeTab(id)} />}

        <div className="panes">
          {page && (
            <section className="pane report" aria-label={basename(page)}>
              <HtmlView file={page} version={s.root} onReveal={caps.folderPicker ? () => ws.reveal(page) : undefined} />
            </section>
          )}
          {!page && s.tabs.length === 0 && (
            <p className="muted pad">{s.root ? (caps.reader ? 'Select a chapter to read it.' : 'Select a chapter to edit it.') : 'Open a folder to get started.'}</p>
          )}
          {s.tabs.map((tab) => {
            const doc = s.docs.get(tab.file);
            const chapter = doc?.chapters[tab.chapter];
            if (!doc || !chapter) return null;
            const active = tab.id === s.activeId && !page;
            const inPair = rwShown && !page && !!rwPair && (tab.file === rwPair.original || tab.file === rwPair.rewrite);
            const isOriginal = inPair && tab.file === rwPair!.original;
            /** In rewrite mode the original is there to be read: it cannot be changed from its pane. */
            const fileLock = fileLocks.lock(tab.file);
            /** Checked in, someone else's, or changed without a check-out: it can be read but not changed. */
            const lockedByVault = !!fileLock && (fileLock.kind === 'free' || fileLock.kind === 'other' || fileLock.kind === 'unprotected');
            // a report is for reading, also as text
            const paneLocked = locked || isOriginal || lockedByVault || !!reportOf(doc);
            const rwLink = rewriteOk ? ws.rewriteLinkFor(tab.file) : null;
            const dirty = tab.draft !== null;
            const report = reportOf(doc);
            if (report && !rawReports.has(tab.id)) {
              return (
                <section key={tab.id} className="pane report" hidden={!active} aria-label={basename(tab.file)}>
                  <ReportView file={tab.file} report={report} canSave={caps.export} onEdit={() => showRaw(tab.id, true)} onAgain={(m) => void ws.analyzeFile(m)} />
                </section>
              );
            }
            return (
              <section key={tab.id} className={'pane' + (inPair ? (isOriginal ? ' rw-left' : ' rw-right') : '')} hidden={!active && !inPair} data-file={tab.file} aria-label={basename(tab.file) + (isOriginal ? ' (original, read only)' : inPair ? ' (rewrite)' : '')}>
                {!report && / - Analysis( \d+)?\.md$/i.test(tab.file) && (
                  <div className="banner warn" role="alert">
                    The report’s data is no longer in this file, so only its text can be shown.{' '}
                    <button type="button" onClick={() => void ws.analyzeFile(joinPath(dirname(tab.file).replace(/[\\/]Reports$/, ''), basename(tab.file).replace(/ - Analysis( \d+)?\.md$/i, '.md')))}>Analyse again</button>
                  </div>
                )}
                {tab.conflict?.kind === 'changed' && (
                  <div className="banner warn" role="alert">
                    {basename(tab.file)} was changed on disk while you have unsaved edits.{' '}
                    <button onClick={() => ws.resolveConflict(tab.id, 'reload')}>Reload from disk (discard my edits)</button>{' '}
                    <button onClick={() => ws.resolveConflict(tab.id, 'keep')}>Keep my version</button>
                  </div>
                )}
                {tab.conflict?.kind === 'missing' && (
                  <div className="banner warn" role="alert">
                    {basename(tab.file)} was deleted or moved. Saving will recreate it.{' '}
                    <button onClick={() => ws.resolveConflict(tab.id, 'dismiss')}>Dismiss</button>
                  </div>
                )}
                {fileLock && fileLock.kind !== 'unmanaged' && (
                  <FileLockBar
                    lock={fileLock}
                    name={basename(tab.file)}
                    busy={lockBusy}
                    error={lockError?.file === tab.file ? lockError.message : null}
                    onCheckOut={(keep) => void lockAct(tab.file, (a) => a.checkOut(tab.file, { keepChanges: keep }))}
                    onCheckIn={(comment) => void lockAct(tab.file, (a) => a.checkIn(tab.file, comment), () => ws.save(tab.id))}
                    onUndo={() => void lockAct(tab.file, (a) => a.undoCheckOut(tab.file))}
                    onRelease={window.cadrelWrite.fileLock?.release ? (reason) => void lockAct(tab.file, (a) => a.release!(tab.file, reason)) : undefined}
                  />
                )}
                <div className="pane-top">
                <div className="editor-head">
                  <h2>
                    {chapterLabel(chapter)}
                    {dirty && <span className="dirty" title="Unsaved changes"> ●</span>}
                    {inPair && <span className="chip rw-chip">{isOriginal ? 'Original, read only' : 'Rewrite'}</span>}
                  </h2>
                  {active && sceneMsg && (
                    <span className="scene-msg" role="status">
                      {sceneMsg}
                    </span>
                  )}
                  <Toolbar className="head-actions">
                    <button aria-label="Previous chapter" title="Previous chapter (Ctrl+PgUp)" disabled={tab.chapter === 0} onClick={() => void ws.gotoChapter(-1)}>
                      <Icon name="left" />
                    </button>
                    {tab.chapter >= doc.chapters.length - 1 ? (
                      <button aria-label="New chapter" title="This is the last chapter: add a new one after it (Ctrl+PgDn)" disabled={paneLocked} onClick={nextOrNewChapter}>
                        <Icon name="plus" />
                      </button>
                    ) : (
                      <button aria-label="Next chapter" title="Next chapter (Ctrl+PgDn)" onClick={nextOrNewChapter}>
                        <Icon name="right" />
                      </button>
                    )}
                    {!caps.windowChrome && !zone && (
                      <button aria-label="Go to line" onClick={promptGoToLine}>
                        Line…
                      </button>
                    )}
                    <button aria-label="Previous scene break" title="Previous scene break (Ctrl+↑)" onClick={() => gotoScene(-1)}>
                      <Icon name="up" /> Scene
                    </button>
                    <button aria-label="Next scene break" title="Next scene break (Ctrl+↓)" onClick={() => gotoScene(1)}>
                      <Icon name="down" /> Scene
                    </button>
                    {report && (
                      <button onClick={() => showRaw(tab.id, false)} title="Back to the formatted report">
                        Report
                      </button>
                    )}
                    {tab.mode === 'visual' && projectPath && (
                      <button
                        aria-label="Comments and suggestions"
                        aria-pressed={showReview}
                        title="Comments and suggestions"
                        onClick={() => setShowReview((v) => !v)}
                      >
                        Notes{openNotes > 0 ? ` (${openNotes})` : ''}
                      </button>
                    )}
                    {!paneLocked && !zone && tab.mode === 'visual' && caps.windowChrome && navs.current.get(tab.id)?.format && (
                      <span className="align-group" role="group" aria-label="Text alignment">
                        {([['left', 'alignLeft', 'Left'], ['center', 'alignCenter', 'Centre'], ['right', 'alignRight', 'Right'], ['justify', 'alignJustify', 'Justify']] as const).map(([a, icon, label]) => (
                          <button key={a} type="button" aria-label={`Align ${label.toLowerCase()}`} title={`Align ${label.toLowerCase()} (Ctrl+Shift+${a === 'left' ? 'L' : a === 'center' ? 'E' : a === 'right' ? 'R' : 'J'}); pick it again to remove`} onClick={() => navs.current.get(tab.id)?.format?.align(a)}>
                            <Icon name={icon} />
                          </button>
                        ))}
                      </span>
                    )}
                    {!paneLocked && !zone && tab.mode === 'visual' && caps.windowChrome && navs.current.get(tab.id)?.format && (
                      <select
                        aria-label="Insert a book element"
                        title="Insert a stat sheet, message, letter, verse, picture, part page, page break…"
                        value=""
                        onChange={(e) => {
                          const name = e.target.value as ElementName | 'footnote';
                          if (name === 'footnote') navs.current.get(tab.id)?.format?.insertFootnote();
                          else if (name) navs.current.get(tab.id)?.format?.insertElement(name);
                        }}
                      >
                        <option value="">Insert…</option>
                        <option value="footnote" title="A numbered note at the foot of the page">Footnote</option>
                        {INSERTABLE.map((el) => (
                          <option key={el.name} value={el.name} title={el.hint}>
                            {el.label}
                          </option>
                        ))}
                      </select>
                    )}
                    {rwLink && !noEdit && !zone && (
                      <button
                        aria-label="Rewrite mode"
                        aria-pressed={rwShown && inPair}
                        title={inPair ? 'Rewrite mode is on: this file and its original or rewrite are side by side. Click to turn it off.' : 'Show this file side by side with its original or rewrite'}
                        onClick={() => void ws.setRewriteMode(tab.file, !(rwShown && inPair))}
                      >
                        Rewrite
                      </button>
                    )}
                    {inPair && (
                      <button aria-label="Linked scrolling" aria-pressed={rwLinked} title="Scroll both together, and keep both on the same chapter" onClick={() => setRwLinked((v) => !v)}>
                        Linked
                      </button>
                    )}
                    {!paneLocked && !zone && (
                    <button
                      onClick={() => ws.setMode(tab.id, tab.mode === 'visual' ? 'source' : 'visual')}
                      title="Switch between formatted and raw Markdown (Ctrl+Shift+M)"
                    >
                      {tab.mode === 'visual' ? 'Source' : 'Visual'}
                    </button>
                    )}

                    {caps.windowChrome && (
                      <button className="zone-btn" aria-label="Zone Mode" aria-pressed={zone} title={zone ? 'Leave Zone Mode (F8)' : 'Zone Mode: full screen, just this file (F8)'} onClick={toggleZone}>
                        <Icon name={zone ? 'shrink' : 'expand'} /> Zone
                      </button>
                    )}
                  </Toolbar>
                    {!caps.reader && (
                      <button className="save-btn" onClick={() => void ws.save(tab.id)} disabled={!dirty}>
                        Save
                      </button>
                    )}
                </div>
                {active && find.open && (
                  <FindBar
                    form={find}
                    setForm={setFind}
                    handle={navs.current.get(tab.id)}
                    chapterIndex={tab.chapter}
                    chapterTexts={doc.chapters.map((c, i) => (i === tab.chapter && tab.draft !== null ? tab.draft : c.raw))}
                    fileName={basename(tab.file)}
                    gotoChapter={async (i) => {
                      await ws.openChapter(tab.file, i);
                      return ws.tabForFile(tab.file)?.chapter === i;
                    }}
                    replaceInFile={(o, r) => ws.replaceInFile(tab.file, o, r)}
                    onClose={closeFind}
                  />
                )}
                </div>
                {tab.mode === 'visual' || isOriginal ? (
                  <Editor
                    key={`${tab.id}@${tab.reloadKey}@v${isOriginal ? 'ro' : ''}${lockedByVault ? 'L' : ''}`}
                    initial={chapter.raw}
                    restore={tab.draft}
                    onChange={(md) => ws.setDraft(tab.id, md)}
                    saved={tab.saved}
                    onNav={(n) => registerNav(tab.id, n)}
                    readOnly={paneLocked}
                    onContextMenu={
                      projectPath && caps.windowChrome
                        ? ({ x, y, problem }) => {
                            const nav = navs.current.get(tab.id);
                            const sel = nav?.review?.selectionAt(x, y) ?? null;
                            setTextMenu({ x, y, sel, problem, locked: paneLocked, api: nav?.elements, element: nav?.elements?.at(x, y) ?? null });
                          }
                        : undefined
                    }
                    firstLine={firstRowOf(doc, tab.chapter, 'visual')}
                  />
                ) : (
                  <SourceEditor
                    key={`${tab.id}@${tab.reloadKey}@s`}
                    raw={chapter.raw}
                    draft={tab.draft}
                    onChange={(md) => ws.setDraft(tab.id, md)}
                    savedVersion={tab.saved?.version ?? 0}
                    onNav={(n) => registerNav(tab.id, n)}
                    firstLine={firstRowOf(doc, tab.chapter, 'source')}
                    readOnly={paneLocked}
                    onContextMenu={!paneLocked ? ({ x, y }) => {
                      const nav = navs.current.get(tab.id);
                      setTextMenu({ x, y, sel: null, api: nav?.elements, element: nav?.elements?.at(x, y) ?? null });
                    } : undefined}
                  />
                )}
              </section>
            );
          })}
        </div>

        {!caps.windowChrome && activeTab && !(activeDoc && reportOf(activeDoc) && !rawReports.has(activeTab.id)) && (
          <EditBar
            key={activeTab.id}
            format={activeTab.mode === 'visual' ? navs.current.get(activeTab.id)?.format : undefined}
            onComment={activeTab.mode === 'visual' && projectPath ? () => noteFromSelection(activeTab.id, 'comment') : undefined}
            onSuggest={activeTab.mode === 'visual' && projectPath ? () => noteFromSelection(activeTab.id, 'suggestion') : undefined}
            onFind={() => openFind(false)}
            onMake={activeTab.mode === 'visual' ? (x, y) => {
              const api = navs.current.get(activeTab.id)?.elements;
              setTextMenu({ x, y, sel: navs.current.get(activeTab.id)?.review?.selectionAt(x, y) ?? null, api, element: null });
            } : undefined}
          />
        )}

        {!zone && activeTab && activeDoc && activeChapter && (
          <StatusBar
            chapterIndex={activeTab.chapter}
            chapterCount={activeDoc.chapters.length}
            report={!!reportOf(activeDoc)}
            words={countWords(activeTab.draft ?? activeChapter.raw)}
            dirty={activeTab.draft !== null}
            autosaved={activeTab.autosavedAt !== null}
            eol={activeDoc.eol}
            mode={activeTab.mode}
            undoLabel={s.undoLabels[s.undoLabels.length - 1] ?? null}
            undoCount={s.undoLabels.length}
            redoLabel={s.redoLabels[s.redoLabels.length - 1] ?? null}
            onUndo={() => void ws.undoAction()}
            onRedo={() => void ws.redoAction()}
            project={
              s.project && s.progress && !caps.reader
                ? {
                    total: s.progress.total,
                    goal: goalFor(s.project.meta)?.targetWords ?? null,
                    today: writtenOn(s.progress.progress, localDate(new Date())),
                    dailyTarget: s.progress.total === null || !progressSummary || progressSummary.done ? null : progressSummary.requiredPerDay
                  }
                : null
            }
            onProgress={() => setShowProgress(true)}
            sync={caps.sync && caps.windowChrome && syncStatus ? { state: syncStatus.state, progress: syncStatus.progress, onOpen: () => setShowSync(true) } : undefined}
          />
        )}
      </main>

      {showReview && projectPath && activeTab?.mode === 'visual' && (
        <ReviewPanel
          state={reviewPanel}
          me={meHere}
          role={isReviewer ? 'reviewer' : 'owner'}
          notice={reviewNotice}
          request={noteRequest}
          onAi={caps.ai && !isReviewer ? () => setShowAi(true) : undefined}
          onGoTo={goToNote}
          focus={noteFocus}
          inChapter={notesInChapter}
          onRename={(name) => {
            const next = { ...me, name };
            setMe(next);
            saveIdentity(next);
          }}
          onClose={() => setShowReview(false)}
        />
      )}
      {textMenu && (
        <ContextMenu
          x={textMenu.x}
          y={textMenu.y}
          keepFocus
          items={textMenu.locked ? [
            // a chapter that cannot be changed: what can still be done with it, and nothing else
            { label: 'Copy', onClick: () => void document.execCommand('copy') },
            ...(textMenu.sel ? [{ label: 'Add comment…', onClick: () => textMenu.sel && openNote('comment', textMenu.sel) }] : [])
          ] : [
            ...(textMenu.problem
              ? [
                  ...textMenu.problem.suggestions.map((w) => ({ label: w, onClick: () => textMenu.problem!.replace(w) })),
                  { label: 'Ignore', onClick: () => textMenu.problem!.ignore() },
                  ...(textMenu.problem.kind === 'spelling'
                    ? [{ label: 'Add to dictionary', onClick: () => (textMenu.problem!.learn(), void window.cadrelWrite.addToDictionary?.(textMenu.problem!.word)) }]
                    : [])
                ]
              : []),
            ...(spelling?.word && !textMenu.problem
              ? [
                  ...(spelling.suggestions.length ? spelling.suggestions.map((w) => ({ label: w, onClick: () => void window.cadrelWrite.replaceMisspelling?.(w) })) : [{ label: 'No suggestions', disabled: true, onClick: () => undefined }]),
                  { label: 'Ignore', onClick: () => void window.cadrelWrite.ignoreWord?.(spelling.word) },
                  { label: 'Add to dictionary', onClick: () => void window.cadrelWrite.addToDictionary?.(spelling.word) }
                ]
              : []),
            ...elementItems(textMenu).filter((i) => i.row),
            { label: 'Cut', onClick: () => void document.execCommand('cut') },
            { label: 'Copy', onClick: () => void document.execCommand('copy') },
            { label: 'Paste', onClick: () => void document.execCommand('paste') },
            { label: 'Paste as plain text', onClick: () => void navigator.clipboard.readText().then((t) => t && document.execCommand('insertText', false, t), () => undefined) },
            ...elementItems(textMenu).filter((i) => !i.row),
            { label: 'Add comment…', disabled: !textMenu.sel, onClick: () => textMenu.sel && openNote('comment', textMenu.sel) },
            { label: 'Suggest a change…', disabled: !textMenu.sel?.oneBlock, onClick: () => textMenu.sel && openNote('suggestion', textMenu.sel) }
          ]}
          onClose={() => setTextMenu(null)}
        />
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.row)} onClose={() => setMenu(null)} />}
      {prompt && <PromptDialog spec={prompt} onClose={() => setPrompt(null)} />}
      {relink && (
        <RelinkDialog sidecar={relink} candidates={relinkCandidates} onLink={(md) => ws.relinkSidecar(relink, md)} onClose={() => setRelink(null)} />
      )}
      {exportFile && (
        <ExportDialog
          chapterLevel={s.chapterLevel}
          initialFile={exportFile}
          dirtyFiles={dirtyFiles}
          saveFile={async (f) => {
            const t = ws.tabForFile(f);
            return t ? ws.save(t.id) : true;
          }}
          onEditDetails={(f) => setBookFile(f)}
          detailsVersion={detailsVersion}
          onClose={() => setExportFile(null)}
        />
      )}
      {omnibusOpen && s.project && s.root && (
        <OmnibusDialog
          projectPath={s.project.path}
          projectName={s.project.meta.name}
          manuscripts={[...manuscriptSet].filter((m) => fileNodes(s.root!).some((f) => relativeTo(s.project!.path, f.path) === m))}
          otherFiles={fileNodes(s.root).filter((f) => !f.html && /\.(md|markdown)$/i.test(f.name) && !manuscriptSet.has(relativeTo(s.project!.path, f.path))).map((f) => relativeTo(s.project!.path, f.path))}
          saved={s.project.meta.omnibus}
          dirtyFiles={dirtyFiles}
          saveFile={async (f) => {
            const t = ws.tabForFile(f);
            return t ? ws.save(t.id) : true;
          }}
          onEditDetails={(f) => void editBookDetails(f)}
          detailsVersion={detailsVersion}
          onSaveRecipe={(r) => void ws.saveOmnibus(r)}
          onClose={() => setOmnibusOpen(false)}
        />
      )}
      {bookFile && (
        <BookDetailsDialog
          file={bookFile}
          onClose={() => setBookFile(null)}
          onSaved={() => {
            setDetailsVersion((v) => v + 1);
            void ws.refresh();
          }}
        />
      )}
    </div>
    )}
    {showAi && projectPath && <AiDialog project={projectPath} projectName={s.project?.meta.name ?? ''} onClose={() => setShowAi(false)} />}
    {betaFile && (
      <BetaReadDialog file={betaFile} fileName={betaFile.slice(betaFile.search(/[^\\/]*$/))} level={s.chapterLevel} onClose={() => setBetaFile(null)} />
    )}
    {showJoin && (
      <JoinDialog
        initialLink={inviteLink}
        onJoined={(sp) => {
          setMe(loadIdentity());
          setShared((l) => [...l.filter((x) => x.dir !== sp.dir), sp]);
          setShowJoin(false);
          void openProject(sp.dir);
        }}
        onClose={() => (setShowJoin(false), setInviteLink(''))}
      />
    )}
    {s.importing?.stage === 'busy' && <ImportBusy verb={s.importing.verb} progress={s.importing.progress} />}
    {s.importing?.stage === 'review' && (
      <ImportReviewDialog
        review={s.importing.review}
        onCancel={() => ws.cancelImport()}
        onApply={(d) => {
          const dir = (s.importing as { dir: string }).dir;
          void ws.applyImport(dir, d);
        }}
      />
    )}
    {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}
    {showSync && syncStatus && (caps.studio ? <StudioDialog status={syncStatus} onClose={() => setShowSync(false)} /> : <SyncDialog status={syncStatus} onClose={() => setShowSync(false)} />)}
    <style>{Object.entries(usual).map(([k, t]) => `.editor .md-fence-${k}[data-arg=""]::before { content: attr(data-label) ${JSON.stringify(` · ${t}`)}; }`).join('\n')}</style>
    {showSettings && <SettingsDialog
      file={activeTab?.file}
        onSave={async (d) => {
          const ok = await ws.applyAppDefaults(d);
          void reloadListing();
          return ok;
        }}
        beforeMove={() => ws.closeProject()}
        onClose={() => {
          setShowSettings(false);
          void reloadListing();
        }}
      />}
    {showNewProject && pConfig && (
      <NewProjectDialog
        config={pConfig}
        existingNames={existingNames}
        onClose={() => setShowNewProject(false)}
        onCreate={async (name, templateId) => {
          try {
            const made = await window.cadrelWrite.createProject(name, templateId);
            setShowNewProject(false);
            await ws.openProject(made.path);
            return null;
          } catch (e) {
            return cleanError(e);
          }
        }}
      />
    )}
    {showReference && s.root && <ReferenceWindow
      root={s.root}
      base={s.project?.path ?? s.root.path}
      onClose={() => setShowReference(false)}
      onMoved={() => void ws.refresh()}
      others={caps.reader || readMode ? [] : (seenListing?.projects ?? []).map((p) => ({ name: p.name, path: p.path }))}
      onCopy={s.project && manage ? async (name, text) => {
        const taken = new Set((s.root?.kind === 'dir' ? s.root.children : []).map((c) => c.name.toLowerCase()));
        const dot = name.lastIndexOf('.');
        let free = name;
        for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${name.slice(0, dot)} (${n})${name.slice(dot)}`;
        await window.cadrelWrite.createFile(s.project!.path, free, text);
        await ws.refresh();
      } : undefined}
    />}
    {showQuick && (
      <QuickSwitcher
        projects={caps.reader || readMode ? sharedAsSummaries(shared) : scopedListing?.projects ?? []}
        currentPath={s.project?.path ?? null}
        openedOrder={openedOrder}
        onOpen={(p) => void openProject(p)}
        onHome={() => void goHome()}
        onNew={manage ? () => (setShowQuick(false), setShowNewProject(true)) : undefined}
        onClose={() => setShowQuick(false)}
      />
    )}
    {projectSettings && (
      <ProjectSettingsDialog
        path={projectSettings}
        config={pConfig}
        onClose={() => setProjectSettings(null)}
        onChanged={(meta) => {
          if (s.project?.path === projectSettings) void ws.updateProjectMeta(meta).then(() => ws.refreshProgress());
          void reloadListing();
        }}
      />
    )}
    {showProgress && s.project && (
      <ProgressDialog
        project={s.project}
        progress={s.progress}
        summary={progressSummary}
        onClose={() => setShowProgress(false)}
        onSetGoal={() => (setShowProgress(false), setProjectSettings(s.project!.path))}
      />
    )}
    {welcome && (
      <WelcomeDialog
        config={pConfig}
        lastFolder={welcome.lastFolder}
        onDone={async (opened) => {
          setWelcome(null);
          await reloadListing();
          if (opened) await ws.openProject(opened);
        }}
      />
    )}
    {prompt && !s.root && <PromptDialog spec={prompt} onClose={() => setPrompt(null)} />}
    {(mode === 'matter' || mode === 'format') && (
      <div className="book-pages">
        {mode === 'matter' ? (
          <MatterPage scope={wscope} />
        ) : (
          <FormatPage
            scope={wscope}
            chapterLevel={s.chapterLevel}
            dirtyFiles={dirtyFiles}
            saveFile={async (f) => {
              const t = ws.tabForFile(f);
              return t ? ws.save(t.id) : true;
            }}
          />
        )}
      </div>
    )}
    </div>
  );
}
