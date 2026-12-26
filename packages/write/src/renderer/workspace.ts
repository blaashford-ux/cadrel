import type { DirNode, DocxReviewResult, DraftRecord, EditorMode, FileStamp, ImportDocxResult, ImportProgress, Session, WorkspaceApi } from '../shared/api';
import { applyThemeCustom } from './applyTheme';
import {
  chapterBody,
  clampLevel,
  deleteChapter as deleteChapterIn,
  insertChapter,
  joinChapters,
  mapChapters,
  moveChapter as moveChapterIn,
  splitChapters,
  updateChapter,
  type MarkdownDoc
} from '../shared/chapters';
import type { AppDefaults } from '../shared/appDefaults';
import { compileFind, replaceAllInText, type FindOptions } from '../shared/find';
import type { Progress } from '../shared/progress';
import { chapterIds, isChapterEdited, isManuscriptPath, relativeTo, withChapterEdited, withManuscript, type ProjectMeta } from '../shared/projects';
import { chapterLabel } from './treeRows';
import { basename, dirname, isInside, joinPath, remapPath } from '../shared/paths';
import { addRewriteLink, dropRewriteLinksUnder, pairChapter, remapRewriteLinks, removeRewriteLink, rewriteFileName, rewriteLinkOf, type RewriteLink } from '../shared/rewrite';
import { collectFiles, collectOrphans, findNode, flattenPaths } from '../shared/tree';
import { analyzeManuscript, type ChapterInput } from '../shared/analysis/analyze';
import { renderReport } from '../shared/analysis/report';
import { embedAnalysis, extractAnalysis, textMark } from '../shared/analysis/embed';

export type Conflict = { kind: 'changed'; text: string; stamp: FileStamp } | { kind: 'missing' };

export interface Tab {
  id: string;
  file: string;
  chapter: number;
  mode: EditorMode;
  /** Unsaved editor output for the open chapter, or null when it matches what is on disk. */
  draft: string | null;
  /** Set after each successful save so the editor can reset its "clean" baseline. */
  saved: { version: number; markdown: string } | null;
  /** Bumped to remount the editor when its content is replaced from outside. */
  reloadKey: number;
  conflict: Conflict | null;
  /** When the current draft was last autosaved for crash recovery. */
  autosavedAt: number | null;
  /** The open chapter has been saved since it was opened. */
  savedHere: boolean;
  /** "Not Yet" was answered for this chapter, so it is not asked about again until it is left. */
  markDeclined: boolean;
}

/** Where a Word import has got to: reading (with progress when it is slow) or waiting for the author's decisions. */
export type ImportUi = { stage: 'busy'; verb: string; progress: ImportProgress | null } | { stage: 'review'; dir: string; review: DocxReviewResult };

export interface WorkspaceState {
  importing: ImportUi | null;
  root: DirNode | null;
  expanded: Set<string>;
  docs: Map<string, MarkdownDoc>;
  tabs: Tab[];
  activeId: string | null;
  error: string | null;
  notice: string | null;
  refreshing: boolean;
  sidebarWidth: number;
  /** The heading level that starts a chapter (File → Settings). */
  chapterLevel: number;
  /** Labels of the actions Undo Last Action would reverse, oldest first (at most UNDO_DEPTH). */
  undoLabels: string[];
  /** The open folder is a project (it carries `.cadrel/project.json`). */
  project: { path: string; meta: ProjectMeta } | null;
  /** The open project's word total and day-by-day history (null until counted). */
  progress: { progress: Progress; total: number | null; manuscript: string | null } | null;
  /** Labels of undone actions Redo would re-apply, oldest first. */
  redoLabels: string[];
  /** Rewrite mode is on for the link whose original is this file (relative to the project), so it and its rewrite are shown side by side. */
  rewriteOn: string | null;
}

/** How many structural actions (delete / move / add chapter, whole-file replace) can be undone. */
export const UNDO_DEPTH = 5;

interface UndoEntry {
  label: string;
  file: string;
  /** The whole file's text before and after the action. */
  before: string;
  after: string;
  chapterBefore: number | null;
  chapterAfter: number | null;
}

export interface WorkspaceOptions {
  /** Delay before unsaved edits are autosaved for crash recovery. */
  draftDelayMs?: number;
  /** Delay before the open-tabs layout is persisted. */
  sessionDelayMs?: number;
}

export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 640;
export const SIDEBAR_DEFAULT = 300;

const sameStamp = (a: FileStamp, b: FileStamp) => a.mtimeMs === b.mtimeMs && a.size === b.size;
const stripExt = (name: string) => name.replace(/\.(md|markdown)$/i, '');
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * All document state and logic: the folder tree, open tabs (one per file), unsaved drafts,
 * conflicts with outside changes, structural edits, and persistence. Framework-free so it can be
 * tested against a fake API; React just subscribes to it.
 */
export class Workspace {
  private state: WorkspaceState = {
    root: null,
    expanded: new Set(),
    docs: new Map(),
    tabs: [],
    activeId: null,
    error: null,
    notice: null,
    importing: null,
    refreshing: false,
    sidebarWidth: SIDEBAR_DEFAULT,
    chapterLevel: 1,
    undoLabels: [],
    redoLabels: [],
    rewriteOn: null,
    project: null,
    progress: null
  };
  private appLevel = 1;
  private progressTimer: ReturnType<typeof setTimeout> | undefined;
  private undoStack: UndoEntry[] = [];
  private redoStack: UndoEntry[] = [];
  private listeners = new Set<() => void>();
  private stamps = new Map<string, FileStamp>();
  private nextId = 1;
  private saving = new Set<string>();
  private checking = new Set<string>();
  private draftTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private draftsOnDisk = new Set<string>();
  private sessionTimer: ReturnType<typeof setTimeout> | undefined;
  private lastSession = '';
  private lastDirty = '';
  private analyzing = new Set<string>();
  private readonly draftDelay: number;
  private readonly sessionDelay: number;

  constructor(
    private readonly api: WorkspaceApi,
    opts: WorkspaceOptions = {}
  ) {
    this.draftDelay = opts.draftDelayMs ?? 1000;
    this.sessionDelay = opts.sessionDelayMs ?? 500;
  }

  // ---- store plumbing -------------------------------------------------------------------

  getState = (): WorkspaceState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  fail(error: string): void {
    this.set({ error });
  }

  /** Says something in the notice line. */
  note(notice: string): void {
    this.set({ notice });
  }

  private set(patch: Partial<WorkspaceState>): void {
    this.state = { ...this.state, ...patch };
    this.afterChange();
    this.listeners.forEach((l) => l());
  }

  private afterChange(): void {
    const dirty = this.state.tabs.filter((t) => t.draft !== null).map((t) => basename(t.file));
    const key = dirty.join('\u0000');
    if (key !== this.lastDirty) {
      this.lastDirty = key;
      this.api.setDirtyFiles?.(dirty);
    }
    this.scheduleSession();
  }

  tab(id: string | null): Tab | undefined {
    return id ? this.state.tabs.find((t) => t.id === id) : undefined;
  }
  activeTab(): Tab | undefined {
    return this.tab(this.state.activeId);
  }
  tabForFile(file: string): Tab | undefined {
    return this.state.tabs.find((t) => t.file === file);
  }
  private patchTab(id: string, patch: Partial<Tab> | ((t: Tab) => Partial<Tab>)): void {
    this.set({
      tabs: this.state.tabs.map((t) => (t.id === id ? { ...t, ...(typeof patch === 'function' ? patch(t) : patch) } : t))
    });
  }
  /** Splits text into chapters at the configured heading level. */
  private split(text: string): MarkdownDoc {
    return splitChapters(text, this.state.chapterLevel);
  }
  private setDoc(file: string, doc: MarkdownDoc): void {
    this.set({ docs: new Map(this.state.docs).set(file, doc) });
  }

  private publishUndo(): void {
    this.set({ undoLabels: this.undoStack.map((e) => e.label), redoLabels: this.redoStack.map((e) => e.label) });
  }
  private clearUndo(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.publishUndo();
  }

  setError(message: string | null): void {
    this.set({ error: message });
  }
  dismissNotice(): void {
    this.set({ notice: null });
  }

  setSidebarWidth(width: number, persist: boolean): void {
    const w = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(width)));
    this.set({ sidebarWidth: w });
    if (persist) this.api.setPrefs({ sidebarWidth: w });
  }

  // ---- settings ---------------------------------------------------------------------------

  /**
   * Saves the app defaults. Changing the chapter heading level re-splits every open file, so any
   * unsaved edits are resolved first (Save / Don't Save / Cancel); cancelling changes nothing.
   * Open tabs stay on the same spot in the text.
   */
  async applyAppDefaults(next: AppDefaults): Promise<boolean> {
    const level = clampLevel(next.chapterLevel);
    const effective = this.effectiveLevel(level);
    const changed = effective !== this.state.chapterLevel;
    if (changed && !(await this.resolveDirtyTabs())) return false;
    try {
      await this.api.setAppDefaults({ ...next, chapterLevel: level });
    } catch (e) {
      this.set({ error: `Could not save settings: ${e instanceof Error ? e.message : e}` });
      return false;
    }
    this.appLevel = level;
    if (changed) this.resplitAll(effective);
    return true;
  }

  /** The chapter heading level in force: the open project's own, if it has one, else the app's. */
  private effectiveLevel(appLevel = this.appLevel, project: { meta: ProjectMeta } | null = this.state.project): number {
    return clampLevel(project?.meta.overrides.chapterLevel ?? appLevel);
  }

  /** Re-splits every open file at `level` and keeps each tab on the same text. */
  private resplitAll(level: number): void {
    const old = this.state.docs;
    this.state = { ...this.state, chapterLevel: level };
    const docs = new Map<string, MarkdownDoc>();
    const startOf = (doc: MarkdownDoc, index: number) => doc.chapters.slice(0, index).reduce((n, c) => n + c.raw.length, 0);
    const moved = new Map<string, number>();
    for (const [file, doc] of old) {
      const text = joinChapters(doc);
      const fresh = this.split(text);
      docs.set(file, fresh);
      const tab = this.tabForFile(file);
      if (tab) {
        const offset = startOf(doc, tab.chapter);
        let at = 0;
        for (let i = 0, pos = 0; i < fresh.chapters.length; i++) {
          if (pos <= offset) at = i;
          pos += fresh.chapters[i].raw.length;
        }
        moved.set(tab.id, at);
      }
    }
    this.set({
      docs,
      tabs: this.state.tabs.map((t) =>
        moved.has(t.id) ? { ...t, chapter: moved.get(t.id)!, draft: null, saved: null, conflict: null, reloadKey: t.reloadKey + 1 } : t
      )
    });
  }

  // ---- projects ---------------------------------------------------------------------------

  /** Opens a project: its folder becomes the workspace, using the project's own chapter level. */
  async openProject(path: string): Promise<boolean> {
    if (!(await this.resolveDirtyTabs())) return false;
    try {
      const meta = await this.api.getProjectMeta(path);
      if (!meta) {
        this.set({ error: 'That folder is not a project.' });
        return false;
      }
      await this.openPath(path, true);
      void this.gatherReports();
      return true;
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return false;
    }
  }

  /** Reports made beside their manuscripts, before they had a folder of their own, move to Reports. */
  async gatherReports(): Promise<void> {
    const root = this.state.root;
    if (!root || root.kind !== 'dir' || !this.api.moveToReports) return;
    const found: string[] = [];
    const walk = (node: typeof root) => {
      for (const c of node.children) {
        if (c.kind === 'dir') {
          if (c.name !== 'Reports') walk(c);
        } else if (/ - Analysis( \d+)?\.md$/i.test(c.name)) found.push(c.path);
      }
    };
    walk(root);
    let moved = 0;
    for (const file of found) {
      try {
        if (this.tabForFile(file) || !extractAnalysis((await this.api.readFile(file)).text)) continue;
        if (await this.api.moveToReports(file)) moved++;
      } catch {
        // left where it is
      }
    }
    if (moved) await this.refresh();
  }

  /** Back to the Projects home: closes the open project or folder (unsaved edits are resolved first). */
  async closeProject(): Promise<boolean> {
    if (!(await this.resolveDirtyTabs())) return false;
    this.clearAllTimers();
    clearTimeout(this.progressTimer);
    this.stamps.clear();
    this.lastSession = '';
    this.undoStack = [];
    this.redoStack = [];
    this.state = { ...this.state, chapterLevel: this.effectiveLevel(this.appLevel, null) };
    this.set({ root: null, expanded: new Set(), docs: new Map(), tabs: [], activeId: null, error: null, notice: null, undoLabels: [], redoLabels: [], project: null, progress: null, rewriteOn: null });
    this.api.setLastProject(null);
    return true;
  }

  /** The open project's metadata changed (status, goal, overrides…). A new chapter level re-splits the open files. */
  async updateProjectMeta(meta: ProjectMeta): Promise<boolean> {
    const project = this.state.project;
    if (!project) return false;
    const level = this.effectiveLevel(this.appLevel, { meta });
    const changed = level !== this.state.chapterLevel;
    if (changed && !(await this.resolveDirtyTabs())) return false;
    this.set({ project: { ...project, meta } });
    if (changed) this.resplitAll(level);
    return true;
  }

  /** Makes `file` (or nothing, with null) the active manuscript: goals and progress follow it. Swaps without prompting. */
  async setActiveManuscript(file: string | null): Promise<boolean> {
    const project = this.state.project;
    if (!project) return false;
    try {
      const meta = await this.api.updateProject(project.path, { activeManuscript: file === null ? null : relativeTo(project.path, file) });
      this.set({ project: { ...project, meta }, progress: null });
      await this.refreshProgress();
      return true;
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return false;
    }
  }

  /** Whether `file` is one of the project's manuscripts: set as one, or the active manuscript. */
  isManuscript(file: string): boolean {
    const project = this.state.project;
    return !!project && isManuscriptPath(project.meta, relativeTo(project.path, file));
  }

  /** Sets a file as a manuscript (a book, as opposed to notes, an outline or a character sheet), or takes it back out. Any number of files can be. */
  async setManuscript(file: string, on: boolean): Promise<boolean> {
    const project = this.state.project;
    if (!project) return false;
    const rel = relativeTo(project.path, file);
    try {
      const current = (await this.api.getProjectMeta(project.path)) ?? project.meta;
      const patch: { manuscripts: string[]; activeManuscript?: null } = { manuscripts: withManuscript(current.manuscripts, rel, on) };
      // a file that is no longer a manuscript cannot stay the active one
      if (!on && current.activeManuscript === rel) patch.activeManuscript = null;
      const meta = await this.api.updateProject(project.path, patch);
      this.set({ project: { ...project, meta }, ...(patch.activeManuscript === null ? { progress: null } : {}) });
      if (patch.activeManuscript === null) await this.refreshProgress();
      return true;
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return false;
    }
  }

  /** Saves the omnibus recipe with the project, so the same omnibus can be made again. */
  async saveOmnibus(recipe: ProjectMeta['omnibus']): Promise<void> {
    const project = this.state.project;
    if (!project) return;
    try {
      const meta = await this.api.updateProject(project.path, { omnibus: recipe });
      this.set({ project: { ...project, meta } });
    } catch {
      // not saving a recipe does not stop the omnibus being made
    }
  }

  /** Counts the project's words and notes them in its history (soon, and not more than once in a while). */
  scheduleProgress(delay = 1500): void {
    if (!this.state.project) return;
    clearTimeout(this.progressTimer);
    this.progressTimer = setTimeout(() => void this.refreshProgress(), delay);
  }

  async refreshProgress(): Promise<void> {
    const project = this.state.project;
    if (!project) return;
    try {
      const r = await this.api.recordProgress(project.path);
      if (this.state.project?.path === project.path) this.set({ progress: r });
    } catch {
      // progress is a nicety: never interrupt writing for it
    }
  }

  // ---- startup, folders -----------------------------------------------------------------

  async init(opts: { restoreFolder?: boolean } = {}): Promise<void> {
    try {
      const defaults = await this.api.getAppDefaults();
      this.appLevel = clampLevel(defaults.chapterLevel);
      if (this.appLevel !== this.state.chapterLevel) this.set({ chapterLevel: this.appLevel });
      const prefs = await this.api.getPrefs();
      if (typeof prefs.sidebarWidth === 'number') this.setSidebarWidth(prefs.sidebarWidth, false);
      applyThemeCustom(prefs.themeCustom);
      if (opts.restoreFolder !== false) {
        const folder = await this.api.getLastFolder();
        if (folder) await this.openPath(folder, true);
      }
    } catch (e) {
      this.set({ error: String(e) });
    }
  }

  /** Scans `folder` and resets the workspace to it, optionally restoring its saved tabs. */
  async openPath(folder: string, restore = false): Promise<void> {
    // A folder with a project marker is a project: it brings its own chapter level and remembers its progress.
    const meta = await this.api.getProjectMeta(folder).catch(() => null);
    const project = meta ? { path: folder, meta } : null;
    this.state = { ...this.state, chapterLevel: this.effectiveLevel(this.appLevel, project) };
    const root = await this.api.scanFolder(folder);
    this.clearAllTimers();
    this.stamps.clear();
    this.lastSession = '';
    this.undoStack = [];
    this.redoStack = [];
    this.set({ root, expanded: new Set(), docs: new Map(), tabs: [], activeId: null, error: null, notice: null, undoLabels: [], redoLabels: [], project, progress: null, rewriteOn: null });
    if (project) {
      this.api.setLastProject(folder);
      void this.refreshProgress();
    }
    if (restore) await this.applySession(await this.api.getSession(folder), root);
    await this.recoverDrafts();
  }

  private async applySession(session: Session | null, root: DirNode): Promise<void> {
    if (!session) return;
    const exists = flattenPaths(root);
    this.set({ expanded: new Set(session.expanded.filter((p) => exists.has(p))) });
    const tabs: Tab[] = [];
    for (const t of session.tabs) {
      if (!exists.has(t.file)) continue;
      try {
        await this.loadDoc(t.file);
      } catch {
        continue;
      }
      const doc = this.state.docs.get(t.file)!;
      tabs.push(this.newTab(t.file, Math.min(t.chapter, doc.chapters.length - 1), t.mode));
    }
    const active = tabs.find((t) => t.file === session.active) ?? tabs[tabs.length - 1];
    this.set({ tabs, activeId: active?.id ?? null });
  }

  /**
   * Opens a file handed to the app from outside (double-click, "Open with", a second launch).
   * Inside the current folder it simply opens as a tab. Otherwise the file's folder becomes the open
   * folder, after the usual Save / Don't Save / Cancel check for unsaved tabs.
   */
  async openExternalFile(file: string): Promise<boolean> {
    const root = this.state.root;
    if (!root || !isInside(file, root.path)) {
      if (!(await this.resolveDirtyTabs())) return false;
      try {
        await this.openPath(dirname(file), true);
      } catch (e) {
        this.set({ error: `Could not open ${basename(file)}: ${e instanceof Error ? e.message : e}` });
        return false;
      }
    }
    this.expandPath(file);
    const existing = this.tabForFile(file);
    if (existing) {
      this.activateTab(existing.id);
      return true;
    }
    await this.openChapter(file, 0);
    return this.tabForFile(file) !== undefined;
  }

  /** Opens the files queued by the main process (command line / second instance). */
  async openLaunchFiles(): Promise<void> {
    let files: string[];
    try {
      files = (await this.api.takeLaunchFiles?.()) ?? [];
    } catch {
      return;
    }
    for (const f of files) await this.openExternalFile(f);
  }

  async openFolder(): Promise<void> {
    if (!(await this.resolveDirtyTabs())) return;
    try {
      const folder = (await this.api.pickFolder?.()) ?? null;
      if (folder) await this.openPath(folder, true);
    } catch (e) {
      this.set({ error: String(e) });
    }
  }

  // ---- reading --------------------------------------------------------------------------

  private newTab(file: string, chapter: number, mode: EditorMode = 'visual'): Tab {
    return {
      id: `t${this.nextId++}`,
      file,
      chapter,
      mode,
      draft: null,
      saved: null,
      reloadKey: 0,
      conflict: null,
      autosavedAt: null,
      savedHere: false,
      markDeclined: false
    };
  }

  /** Reads a file into the cache and records its disk stamp. Keeps the old doc if unchanged. */
  private async loadDoc(file: string): Promise<void> {
    const { text, stamp } = await this.api.readFile(file);
    this.stamps.set(file, stamp);
    const existing = this.state.docs.get(file);
    if (!existing || joinChapters(existing) !== text) this.setDoc(file, this.split(text));
  }

  async toggleExpanded(path: string, isFile: boolean): Promise<void> {
    const wasOpen = this.state.expanded.has(path);
    const next = new Set(this.state.expanded);
    if (wasOpen) next.delete(path);
    else next.add(path);
    this.set({ expanded: next });
    if (isFile && !wasOpen) {
      try {
        const tab = this.tabForFile(path);
        if (!(tab && tab.draft !== null)) await this.loadDoc(path); // re-read so chapters are never stale
      } catch (e) {
        this.set({ error: String(e) });
      }
    }
  }

  /** Makes sure these folders are expanded (used after creating or opening a file). */
  private expandPath(file: string): void {
    const root = this.state.root;
    if (!root) return;
    const next = new Set(this.state.expanded);
    for (let d = dirname(file); isInside(d, root.path) && d !== root.path; d = dirname(d)) next.add(d);
    this.set({ expanded: next });
  }

  // ---- tabs and chapters ----------------------------------------------------------------

  /** Opens `file` at `chapter` in its tab (creating the tab if needed) and activates it. */
  async openChapter(file: string, chapter: number): Promise<void> {
    chapter = this.withinRewrite(file, chapter);
    let tab = this.tabForFile(file);
    if (!tab) {
      try {
        await this.loadDoc(file);
      } catch (e) {
        this.set({ error: String(e) });
        return;
      }
      const doc = this.state.docs.get(file)!;
      const created = this.newTab(file, Math.max(0, Math.min(chapter, doc.chapters.length - 1)));
      const at = this.state.tabs.findIndex((t) => t.id === this.state.activeId);
      const tabs = this.state.tabs.slice();
      tabs.splice(at + 1, 0, created);
      this.set({ tabs, activeId: created.id, notice: null });
      return;
    }
    if (tab.chapter !== chapter) {
      if (!(await this.leaveTab(tab))) return;
      await this.offerMarkEdited(tab.id);
      tab = this.tabForFile(file);
      if (!tab) return;
      const doc = this.state.docs.get(file);
      const target = Math.max(0, Math.min(chapter, (doc?.chapters.length ?? 1) - 1));
      this.patchTab(tab.id, (t) => ({ chapter: target, draft: null, conflict: null, savedHere: false, markDeclined: false, reloadKey: t.reloadKey + 1 }));
    }
    this.set({ activeId: tab.id, notice: null });
  }

  /** Switching tabs never prompts: each tab keeps its own unsaved edits. */
  activateTab(id: string): void {
    const tab = this.tab(id);
    if (!tab || this.state.activeId === id) return;
    this.set({ activeId: id, notice: null });
    void this.checkFile(tab.file);
  }

  cycleTab(delta: 1 | -1): void {
    const { tabs, activeId } = this.state;
    if (tabs.length < 2) return;
    const i = tabs.findIndex((t) => t.id === activeId);
    this.activateTab(tabs[(i + delta + tabs.length) % tabs.length].id);
  }

  /** Closing a tab with unsaved edits asks Save / Don't Save / Cancel. Returns whether it closed. */
  async closeTab(id: string): Promise<boolean> {
    const tab = this.tab(id);
    if (!tab) return true;
    if (!(await this.leaveTab(tab))) return false;
    await this.offerMarkEdited(id);
    this.removeTabs([id]);
    return true;
  }

  // ---- edited chapters (the Editing stage) ----------------------------------------------

  /** The chapter's id and its file's relative path, if a project is open and the chapter exists. */
  private chapterRef(file: string, chapter: number): { rel: string; id: string; title: string } | null {
    const project = this.state.project;
    const doc = this.state.docs.get(file);
    const c = doc?.chapters[chapter];
    if (!project || !doc || !c) return null;
    return { rel: relativeTo(project.path, file), id: chapterIds(doc.chapters)[chapter], title: chapterLabel(c) };
  }

  /** Is this chapter marked as edited? */
  isChapterEdited(file: string, chapter: number): boolean {
    const project = this.state.project;
    const ref = this.chapterRef(file, chapter);
    return !!project && !!ref && isChapterEdited(project.meta, ref.rel, ref.id);
  }

  /** Marks or unmarks a chapter as edited. The marks are kept in the project, whatever its status. */
  async setChapterEdited(file: string, chapter: number, on: boolean): Promise<boolean> {
    const project = this.state.project;
    const ref = this.chapterRef(file, chapter);
    if (!project || !ref) return false;
    return this.patchEdited((edited) => withChapterEdited(edited, ref.rel, ref.id, on));
  }

  /** Marks every chapter of the file from the first up to and including `chapter` as edited (marks already set are kept). */
  async markEditedThrough(file: string, chapter: number): Promise<boolean> {
    const project = this.state.project;
    const doc = this.state.docs.get(file);
    if (!project || !doc || !doc.chapters[chapter]) return false;
    const rel = relativeTo(project.path, file);
    const ids = chapterIds(doc.chapters).slice(0, chapter + 1);
    return this.patchEdited((edited) => ids.reduce((acc, id) => withChapterEdited(acc, rel, id, true), edited));
  }

  /** Unmarks every chapter of the file from the first up to and including `chapter` (the complement of `markEditedThrough`). */
  async unmarkEditedThrough(file: string, chapter: number): Promise<boolean> {
    const project = this.state.project;
    const doc = this.state.docs.get(file);
    if (!project || !doc || !doc.chapters[chapter]) return false;
    const rel = relativeTo(project.path, file);
    const ids = chapterIds(doc.chapters).slice(0, chapter + 1);
    return this.patchEdited((edited) => ids.reduce((acc, id) => withChapterEdited(acc, rel, id, false), edited));
  }

  /** Changes the edited marks, starting from what is stored now (a sync may have brought marks from another device). */
  private async patchEdited(change: (current: Record<string, string[]>) => Record<string, string[]>): Promise<boolean> {
    const project = this.state.project;
    if (!project) return false;
    try {
      const current = (await this.api.getProjectMeta(project.path))?.editedChapters ?? project.meta.editedChapters;
      const meta = await this.api.updateProject(project.path, { editedChapters: change(current) });
      if (this.state.project?.path === project.path) this.set({ project: { ...this.state.project, meta } });
      return true;
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return false;
    }
  }

  /** In the Editing stage, leaving a chapter offers to mark it edited, whether or not you changed or saved anything (once; nothing is asked for a chapter already marked). */
  async offerMarkEdited(tabId: string): Promise<void> {
    const tab = this.tab(tabId);
    const project = this.state.project;
    if (!tab || !project || project.meta.stage?.category !== 'review' || tab.draft !== null || tab.markDeclined) return;
    const ref = this.chapterRef(tab.file, tab.chapter);
    if (!ref || isChapterEdited(project.meta, ref.rel, ref.id)) return;
    if (await this.api.confirmMarkEdited(ref.title)) await this.setChapterEdited(tab.file, tab.chapter, true);
    else this.patchTab(tabId, { markDeclined: true });
  }

  private removeTabs(ids: string[]): void {
    const { tabs, activeId } = this.state;
    const removed = tabs.filter((t) => ids.includes(t.id));
    removed.forEach((t) => this.dropDraft(t.file));
    const remaining = tabs.filter((t) => !ids.includes(t.id));
    let nextActive = activeId;
    if (activeId && ids.includes(activeId)) {
      const i = tabs.findIndex((t) => t.id === activeId);
      const after = tabs.slice(i + 1).find((t) => !ids.includes(t.id));
      const before = tabs.slice(0, i).reverse().find((t) => !ids.includes(t.id));
      nextActive = (after ?? before)?.id ?? null;
    }
    this.set({ tabs: remaining, activeId: nextActive });
    const pair = this.rewritePair();
    if (pair && !(remaining.some((t) => t.file === pair.original) && remaining.some((t) => t.file === pair.rewrite))) this.set({ rewriteOn: null });
  }

  // ---- rewrite mode ---------------------------------------------------------------------------

  /** The original and its rewrite as full paths, while rewrite mode is on; null when it is off or the link is gone. */
  rewritePair(): { original: string; rewrite: string } | null {
    const project = this.state.project;
    const on = this.state.rewriteOn;
    const link = project && on ? project.meta.rewriteLinks.find((l) => l.original === on) : undefined;
    return project && link ? { original: joinPath(project.path, link.original), rewrite: joinPath(project.path, link.rewrite) } : null;
  }

  /** The link a file is in (as the original or as the rewrite), with the other file as a full path; null if it is in none. */
  rewriteLinkFor(file: string): { role: 'original' | 'rewrite'; other: string } | null {
    const project = this.state.project;
    const at = project ? rewriteLinkOf(project.meta.rewriteLinks, relativeTo(project.path, file)) : null;
    return project && at ? { role: at.role, other: joinPath(project.path, at.other) } : null;
  }

  /** Changes the links, starting from what is stored now (a sync may have brought links from another computer). */
  private async patchRewriteLinks(change: (current: RewriteLink[]) => RewriteLink[]): Promise<boolean> {
    const project = this.state.project;
    if (!project) return false;
    try {
      const current = (await this.api.getProjectMeta(project.path))?.rewriteLinks ?? project.meta.rewriteLinks;
      const next = change(current);
      if (JSON.stringify(next) === JSON.stringify(current)) return true;
      const meta = await this.api.updateProject(project.path, { rewriteLinks: next });
      if (this.state.project?.path === project.path) this.set({ project: { ...this.state.project, meta } });
      if (this.state.rewriteOn && !meta.rewriteLinks.some((l) => l.original === this.state.rewriteOn)) this.set({ rewriteOn: null });
      return true;
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return false;
    }
  }

  /**
   * Starts a rewrite of `file`: makes the new file beside it (a copy of the text, or a blank page), links the two so either can bring up the
   * other later, and shows them side by side. Unsaved edits in the original are settled first, so the copy is what is on screen.
   */
  async startRewrite(file: string, from: 'copy' | 'blank'): Promise<boolean> {
    const project = this.state.project;
    if (!project) return false;
    const rel = relativeTo(project.path, file);
    const links = (await this.api.getProjectMeta(project.path))?.rewriteLinks ?? project.meta.rewriteLinks;
    const already = rewriteLinkOf(links, rel);
    if (already) {
      this.set({ error: `${basename(file)} is already linked to ${basename(already.other)} as a rewrite. Unlink them first.` });
      return false;
    }
    const tab = this.tabForFile(file);
    if (tab && !(await this.leaveTab(tab))) return false;
    const chapter = tab?.chapter ?? 0; // the rewrite opens at the chapter being read
    try {
      await this.refresh(); // so the name is chosen against what is in the folder now
      const dir = dirname(file);
      const folder = this.state.root ? findNode(this.state.root, dir) : undefined;
      const name = rewriteFileName(basename(file), new Set(folder && folder.kind === 'dir' ? folder.children.map((c) => c.name) : []));
      const text = from === 'copy' ? (await this.api.readFile(file)).text : `# ${stripExt(name)}\n\n`;
      const created = await this.api.createFile(dir, name, text);
      const linked = await this.patchRewriteLinks((current) => addRewriteLink(current, rel, relativeTo(project.path, created)));
      await this.refresh();
      this.expandPath(created);
      if (!linked) return false;
      return this.setRewriteMode(created, true, chapter);
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return false;
    }
  }

  /**
   * While rewrite mode is on, a file of the pair cannot go to a chapter past the end of the rewrite: the rewrite sets the limit. Any other
   * file, or any file while the mode is off, is not held. (To look ahead in the original, open it in a tab of its own: with the mode off it is
   * an ordinary file.)
   */
  private withinRewrite(file: string, chapter: number): number {
    const pair = this.rewritePair();
    if (!pair || (file !== pair.original && file !== pair.rewrite)) return chapter;
    const doc = this.state.docs.get(pair.rewrite);
    return doc ? pairChapter(chapter, doc.chapters.length) : chapter;
  }

  /**
   * Turns rewrite mode on or off for the link `file` is in, from either file. Turning it on brings up whichever of the two is not open, so it
   * works the same from the rewrite as from the original, and makes `file` the active one. The original is always shown as it is; the rewrite
   * (a blank page or a copy) sets how far the pair can go.
   */
  async setRewriteMode(file: string, on: boolean, chapterAt?: number): Promise<boolean> {
    const project = this.state.project;
    if (!project) return false;
    const at = rewriteLinkOf(project.meta.rewriteLinks, relativeTo(project.path, file));
    if (!at) {
      this.set({ error: `${basename(file)} is not linked to a rewrite.` });
      return false;
    }
    if (!on) {
      this.set({ rewriteOn: null });
      return true;
    }
    const original = joinPath(project.path, at.link.original);
    const rewrite = joinPath(project.path, at.link.rewrite);
    // the original becomes read only: unsaved edits in it are settled first, so a locked pane never holds work that is not saved
    const originalTab = this.tabForFile(original);
    if (originalTab && originalTab.draft !== null && !(await this.leaveTab(originalTab))) return false;
    // both documents are loaded before either pane is placed, so the limit (the rewrite's last chapter) is known and neither pane opens empty
    for (const f of [original, rewrite]) {
      if (this.state.docs.has(f)) continue;
      try {
        await this.loadDoc(f);
      } catch (e) {
        this.set({ error: String(e instanceof Error ? e.message : e) });
        return false;
      }
    }
    const rewriteDoc = this.state.docs.get(rewrite);
    if (!rewriteDoc || !this.state.docs.has(original)) return false;
    const chapter = pairChapter(chapterAt ?? this.tabForFile(file)?.chapter ?? 0, rewriteDoc.chapters.length);
    const other = file === original ? rewrite : original;
    await this.openChapter(other, chapter); // not yet in the mode, so nothing holds it back
    await this.openChapter(file, chapter);
    this.set({ rewriteOn: at.link.original });
    return true;
  }

  /** Takes the link away: the two files stay, as ordinary files. */
  async unlinkRewrite(file: string): Promise<boolean> {
    const project = this.state.project;
    if (!project) return false;
    const rel = relativeTo(project.path, file);
    return this.patchRewriteLinks((links) => removeRewriteLink(links, rel));
  }

  /** Shows `chapter` in the file's tab without making it the active one (the other pane of a rewrite follows the one being read). */
  async followChapter(file: string, chapter: number): Promise<void> {
    const tab = this.tabForFile(file);
    const doc = this.state.docs.get(file);
    if (!tab || !doc) return;
    const target = Math.max(0, Math.min(this.withinRewrite(file, chapter), doc.chapters.length - 1));
    if (target === tab.chapter) return;
    if (!(await this.leaveTab(tab))) return;
    this.patchTab(tab.id, (t) => ({ chapter: target, draft: null, conflict: null, savedHere: false, markDeclined: false, reloadKey: t.reloadKey + 1 }));
  }

  async gotoChapter(delta: 1 | -1): Promise<void> {
    const tab = this.activeTab();
    const doc = tab && this.state.docs.get(tab.file);
    if (!tab || !doc) return;
    const target = tab.chapter + delta;
    if (target < 0 || target >= doc.chapters.length) return;
    await this.openChapter(tab.file, target);
  }

  setMode(id: string, mode: EditorMode): void {
    const tab = this.tab(id);
    if (!tab || tab.mode === mode) return;
    this.patchTab(id, (t) => ({ mode, reloadKey: t.reloadKey + 1 }));
  }

  // ---- unsaved edits --------------------------------------------------------------------

  setDraft(id: string, markdown: string | null): void {
    const tab = this.tab(id);
    if (!tab || tab.draft === markdown) return;
    this.patchTab(id, { draft: markdown, ...(markdown === null ? { autosavedAt: null } : {}) });
    if (markdown === null) this.dropDraft(tab.file);
    else this.scheduleDraftSave(id);
  }

  private scheduleDraftSave(id: string): void {
    clearTimeout(this.draftTimers.get(id));
    this.draftTimers.set(
      id,
      setTimeout(() => void this.flushDraft(id), this.draftDelay)
    );
  }

  private async flushDraft(id: string): Promise<void> {
    this.draftTimers.delete(id);
    const tab = this.tab(id);
    if (!tab || tab.draft === null) return;
    const doc = this.state.docs.get(tab.file);
    const record: DraftRecord = {
      file: tab.file,
      chapter: tab.chapter,
      title: doc?.chapters[tab.chapter]?.title ?? '',
      markdown: tab.draft,
      updatedAt: Date.now()
    };
    try {
      await this.api.saveDraft(record);
      const still = this.tab(id);
      if (!still || still.draft === null) {
        // saved or closed while the write was in flight: don't leave a stale recovery file
        await this.api.clearDraft(record.file);
      } else {
        this.draftsOnDisk.add(record.file);
        this.patchTab(id, { autosavedAt: record.updatedAt });
      }
    } catch {
      // recovery is best-effort
    }
  }

  /** Forgets a file's autosaved draft (it was saved, discarded, or its tab closed). */
  private dropDraft(file: string): void {
    const tab = this.tabForFile(file);
    if (tab) {
      clearTimeout(this.draftTimers.get(tab.id));
      this.draftTimers.delete(tab.id);
    }
    if (this.draftsOnDisk.delete(file)) void this.api.clearDraft(file).catch(() => undefined);
  }

  /**
   * Asks what to do with a tab's unsaved edits. Nothing is thrown away here: a discard only takes
   * effect (see dropDraft) once the caller knows the whole operation is going ahead.
   */
  private async decide(tab: Tab): Promise<'clean' | 'saved' | 'discard' | 'cancel'> {
    if (tab.draft === null) return 'clean';
    const choice = await this.api.confirmUnsaved(basename(tab.file));
    if (choice === 'cancel') return 'cancel';
    if (choice === 'discard') return 'discard';
    return (await this.save(tab.id)) ? 'saved' : 'cancel'; // a failed save keeps you where you are
  }

  /** True if it's fine to leave this tab's content: it was clean, saved, or the user discarded it. */
  private async leaveTab(tab: Tab): Promise<boolean> {
    const decision = await this.decide(tab);
    if (decision === 'cancel') return false;
    if (decision === 'discard') this.dropDraft(tab.file);
    return true;
  }

  /**
   * Walks the unsaved tabs one by one (window close, changing folder). If the user cancels at any
   * point nothing is discarded; otherwise the discarded tabs' recovery drafts are dropped at the end.
   */
  async resolveDirtyTabs(): Promise<boolean> {
    const discarded: string[] = [];
    for (const t of this.state.tabs.filter((x) => x.draft !== null)) {
      this.activateTab(t.id);
      const current = this.tab(t.id);
      if (!current) continue;
      const decision = await this.decide(current);
      if (decision === 'cancel') return false;
      if (decision === 'discard') discarded.push(current.file);
    }
    discarded.forEach((f) => this.dropDraft(f));
    return true;
  }

  async handleCloseRequest(): Promise<boolean> {
    const ok = await this.resolveDirtyTabs();
    if (ok) this.flushSessionNow();
    return ok;
  }

  // ---- saving ---------------------------------------------------------------------------

  async save(id: string | null = this.state.activeId): Promise<boolean> {
    const tab = this.tab(id);
    if (!tab || tab.draft === null) return true; // nothing to save
    const doc = this.state.docs.get(tab.file);
    if (!doc || this.saving.has(tab.file)) return false;
    const text = tab.draft;
    this.saving.add(tab.file);
    try {
      // Never silently clobber an edit made outside the app.
      const known = this.stamps.get(tab.file);
      const now = await this.api.statFile(tab.file);
      if (known && now && !sameStamp(known, now)) {
        const onDisk = (await this.api.readFile(tab.file)).text;
        if (onDisk !== joinChapters(doc) && !(await this.api.confirmOverwrite(basename(tab.file)))) return false;
      }
      const updated = updateChapter(doc, tab.chapter, text);
      const out = joinChapters(updated);
      this.stamps.set(tab.file, await this.api.writeFile(tab.file, out));
      const fresh = this.split(out);
      this.setDoc(tab.file, fresh);
      const idx = Math.min(tab.chapter, fresh.chapters.length - 1);
      // If the edit added or removed a Heading 1 the editor no longer matches one chapter: reload it.
      const restructured = chapterBody(fresh.chapters[idx].raw) !== chapterBody(text);
      this.patchTab(tab.id, (t) => ({
        // anything typed while the save was in flight stays unsaved
        draft: restructured || t.draft === text ? null : t.draft,
        conflict: null,
        autosavedAt: null,
        saved: { version: (t.saved?.version ?? 0) + 1, markdown: text },
        savedHere: true,
        markDeclined: false,
        ...(restructured ? { chapter: idx, reloadKey: t.reloadKey + 1 } : {})
      }));
      this.dropDraft(tab.file);
      this.set({ error: null });
      this.scheduleProgress();
      void this.followRetitle(tab.file, doc, fresh, tab.chapter);
      return true;
    } catch (e) {
      this.set({ error: `Could not save: ${e}` });
      return false;
    } finally {
      this.saving.delete(tab.file);
    }
  }

  // ---- changes made outside the app -----------------------------------------------------

  /** Replaces a file's content from disk, dropping the tab's edits. */
  private applyDisk(file: string, text: string, stamp: FileStamp): void {
    const doc = this.split(text);
    this.stamps.set(file, stamp);
    this.set({ docs: new Map(this.state.docs).set(file, doc) });
    const tab = this.tabForFile(file);
    if (tab) {
      this.patchTab(tab.id, (t) => ({
        chapter: Math.min(t.chapter, doc.chapters.length - 1),
        draft: null,
        conflict: null,
        autosavedAt: null,
        reloadKey: t.reloadKey + 1
      }));
      this.dropDraft(file);
    }
  }

  /** Reloads silently when there are no unsaved edits; otherwise raises a conflict on the tab. */
  async checkFile(file: string): Promise<void> {
    if (this.checking.has(file) || this.saving.has(file)) return;
    this.checking.add(file);
    try {
      const tab = this.tabForFile(file);
      if (!tab) return;
      const known = this.stamps.get(file);
      const now = await this.api.statFile(file);
      if (!now) {
        if (known) {
          this.stamps.delete(file);
          this.patchTab(tab.id, { conflict: { kind: 'missing' } });
        }
        return;
      }
      if (known && sameStamp(known, now)) return;
      const pending = tab.conflict;
      if (pending?.kind === 'changed' && sameStamp(pending.stamp, now)) return;

      const { text, stamp } = await this.api.readFile(file);
      const doc = this.state.docs.get(file);
      const current = this.tabForFile(file);
      if (!current) return;
      if (doc && joinChapters(doc) === text) {
        this.stamps.set(file, stamp); // touched, content identical
        if (current.conflict?.kind === 'missing') this.patchTab(current.id, { conflict: null });
      } else if (current.draft === null) {
        this.applyDisk(file, text, stamp);
        this.set({ notice: `${basename(file)} changed on disk and was reloaded.` });
      } else {
        this.patchTab(current.id, { conflict: { kind: 'changed', text, stamp } });
      }
    } catch {
      // transient read error (file mid-write): try again next tick
    } finally {
      this.checking.delete(file);
    }
  }

  async checkAllOpenFiles(): Promise<void> {
    await Promise.all(this.state.tabs.map((t) => this.checkFile(t.file)));
    await this.reloadProjectState(); // edited marks an AI (or another device) changed show up without a manual refresh
  }

  resolveConflict(id: string, choice: 'reload' | 'keep' | 'dismiss'): void {
    const tab = this.tab(id);
    const c = tab?.conflict;
    if (!tab || !c) return;
    if (c.kind === 'changed' && choice === 'reload') this.applyDisk(tab.file, c.text, c.stamp);
    else {
      if (c.kind === 'changed' && choice === 'keep') this.stamps.set(tab.file, c.stamp);
      this.patchTab(id, { conflict: null });
    }
  }

  /** Rescans the folder and re-reads expanded/open files, keeping tabs and unsaved edits. */
  /**
   * Picks up changes to the open project's own record that were made elsewhere (a sync from another device brings its edited
   * marks, status, active manuscript and goals). Settings that reshape the open files (chapter level) are left to the settings dialog.
   */
  private async reloadProjectState(): Promise<void> {
    const project = this.state.project;
    if (!project) return;
    const fresh = await this.api.getProjectMeta(project.path).catch(() => null);
    if (!fresh || this.state.project?.path !== project.path) return;
    const pick = (m: ProjectMeta) => JSON.stringify([m.editedChapters, m.stage?.category, m.activeManuscript, m.manuscriptGoals, m.manuscripts, m.omnibus, m.goal, m.rewriteLinks]);
    if (pick(fresh) === pick(project.meta)) return;
    const { editedChapters, stage, activeManuscript, manuscriptGoals, manuscripts, omnibus, goal, rewriteLinks } = fresh;
    this.set({ project: { ...project, meta: { ...project.meta, editedChapters, stage, activeManuscript, manuscriptGoals, manuscripts, omnibus, goal, rewriteLinks } } });
    if (this.state.rewriteOn && !rewriteLinks.some((l) => l.original === this.state.rewriteOn)) this.set({ rewriteOn: null }); // unlinked on another computer
    if (activeManuscript !== project.meta.activeManuscript) void this.refreshProgress();
  }

  async refresh(): Promise<void> {
    const current = this.state.root;
    if (!current || this.state.refreshing) return;
    this.set({ refreshing: true });
    try {
      const root = await this.api.scanFolder(current.path);
      const exists = flattenPaths(root);
      this.set({ root, expanded: new Set([...this.state.expanded].filter((p) => exists.has(p))) });
      for (const file of [...this.state.docs.keys()]) {
        if (this.tabForFile(file)) {
          await this.checkFile(file); // reloads, or raises the changed/missing banner
        } else if (!exists.has(file)) {
          const docs = new Map(this.state.docs);
          docs.delete(file);
          this.stamps.delete(file);
          this.set({ docs });
        } else if (this.state.expanded.has(file)) {
          await this.loadDoc(file).catch(() => undefined);
        }
      }
      await this.reloadProjectState();
      this.set({ error: null });
    } catch (e) {
      this.set({ error: `Could not refresh: ${e}` });
    } finally {
      this.set({ refreshing: false });
    }
  }

  // ---- files ----------------------------------------------------------------------------

  async createFile(dir: string, name: string): Promise<boolean> {
    try {
      const title = stripExt(name.trim());
      const file = await this.api.createFile(dir, name, `# ${title}\n\n`);
      await this.refresh();
      this.expandPath(file);
      await this.openChapter(file, 0);
      return true;
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return false;
    }
  }

  /**
   * Imports Word documents into `dir` as Markdown files and opens the first one. The files are read first: when something in them is
   * doubtful (a chapter or scene break the importer isn't sure of) the author is asked, otherwise the import just happens. An import
   * report is saved beside each file. Returns false if nothing was imported (or the author has yet to decide).
   */
  async importDocx(dir: string): Promise<boolean> {
    if (!this.api.importDocx) return false;
    if (!this.api.importDocxReview || !this.api.importDocxApply) return this.runImport(dir, () => this.api.importDocx!(dir));
    const off = this.api.onImportProgress?.((p) => this.state.importing?.stage === 'busy' && this.set({ importing: { stage: 'busy', verb: 'Reading', progress: p } }));
    this.set({ importing: { stage: 'busy', verb: 'Reading', progress: null } });
    try {
      const review = await this.api.importDocxReview(dir);
      if (!review) return false;
      if (review.failed.length) this.set({ error: `Could not import:\n${review.failed.join('\n')}` });
      if (!review.files.length) return false;
      if (review.files.some((f) => f.ask.length)) {
        this.set({ importing: { stage: 'review', dir, review } });
        return false;
      }
      return await this.applyImport(dir, {});
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return false;
    } finally {
      off?.();
      if (this.state.importing?.stage === 'busy') this.set({ importing: null });
    }
  }

  /** The author's decisions are in: write the files. `decisions` is file → item id → use it. */
  async applyImport(dir: string, decisions: Record<string, Record<string, boolean>>): Promise<boolean> {
    const off = this.api.onImportProgress?.((p) => this.set({ importing: { stage: 'busy', verb: 'Importing', progress: p } }));
    try {
      return await this.runImport(dir, () => this.api.importDocxApply!(dir, decisions));
    } finally {
      off?.();
    }
  }

  cancelImport(): void {
    this.set({ importing: null });
  }

  private async runImport(dir: string, run: () => Promise<ImportDocxResult | null>): Promise<boolean> {
    void dir;
    try {
      this.set({ importing: { stage: 'busy', verb: 'Importing', progress: null } });
      const res = await run();
      if (!res) return false;
      if (res.created.length) {
        await this.refresh();
        for (const f of res.created) this.expandPath(f);
        await this.openChapter(res.created[0], 0);
      }
      if (res.failed.length) this.set({ error: `Could not import:\n${res.failed.join('\n')}` });
      else {
        const first = res.created.length === 1 ? basename(res.created[0]) : res.created.length + ' documents';
        const lost = (res.summaries ?? []).filter((x) => /word counts differ/.test(x));
        this.set({ notice: `Imported ${first}.${res.reports?.length ? ` The import report is ${res.reports.length === 1 ? basename(res.reports[0]) : 'beside each file'}.` : ''}${lost.length ? ` Check: ${lost.join('; ')}.` : ''}` });
      }
      return res.created.length > 0;
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return false;
    } finally {
      if (this.state.importing?.stage === 'busy') this.set({ importing: null });
    }
  }

  // ---- text analysis --------------------------------------------------------------------

  isAnalyzing(file: string): boolean {
    return this.analyzing.has(file);
  }

  /**
   * Analyses a manuscript's prose in the background and writes the report beside it as a new Markdown file,
   * which opens in a tab without taking focus. Returns the report's path, or null if it could not be made.
   */
  async analyzeFile(file: string): Promise<string | null> {
    if (this.analyzing.has(file)) {
      this.set({ notice: `${basename(file)} is already being analysed.` });
      return null;
    }
    this.analyzing.add(file);
    this.set({ notice: `Analysing ${basename(file)} in the background. The report will open in a new tab when it is ready.` });
    try {
      const { text } = await this.api.readFile(file);
      const doc = this.split(text);
      const open = this.tabForFile(file);
      const chapters: ChapterInput[] = doc.chapters.map((c, i) => ({
        title: c.title,
        isPreamble: c.isPreamble,
        raw: open && open.draft !== null && open.chapter === i ? open.draft : c.raw
      }));
      // a preamble with no prose (just a title page or nothing) would only add an empty row
      const inputs = chapters.filter((c) => !c.isPreamble || /\p{L}/u.test(c.raw.replace(/^\s*#.*$/gm, '')));
      const analysis = await analyzeManuscript(inputs);
      const meta = { source: basename(file), generated: localDay(new Date()), of: textMark(text) };
      const report = renderReport(analysis, { ...meta, level: this.state.chapterLevel }) + embedAnalysis(analysis, meta);
      // one report for a manuscript, under Reports: running it again replaces it, and the one before is kept
      const parent = dirname(file);
      const dir = joinPath(parent, 'Reports');
      const stem = stripExt(basename(file));
      const name = `${stem} - Analysis.md`;
      const has = (p: string) => (this.state.root ? findNode(this.state.root, p) : undefined);
      if (!has(dir)) await this.api.createFolder(parent, 'Reports').catch(() => undefined);
      const target = joinPath(dir, name);
      let created = target;
      const old = has(target) ? (await this.api.readFile(target)).text : null;
      if (old === null) created = await this.api.createFile(dir, name, report);
      else {
        await this.api.createFolder(dir, '.history').catch(() => undefined);
        const was = extractAnalysis(old)?.meta.generated ?? 'earlier';
        await this.api.createFile(joinPath(dir, '.history'), `${stem} - Analysis ${was} ${Date.now()}.md`, old).catch(() => undefined);
        await this.api.writeFile(target, report);
        const open = this.tabForFile(target);
        if (open) await this.loadDoc(target);
      }
      await this.refresh();
      this.expandPath(created);
      await this.openInBackground(created, file);
      this.set({ notice: `Analysis of ${basename(file)} is ready: ${basename(created)}` });
      return created;
    } catch (e) {
      this.set({ notice: null, error: `Could not analyse ${basename(file)}: ${e instanceof Error ? e.message : e}` });
      return null;
    } finally {
      this.analyzing.delete(file);
    }
  }

  /** Opens `file` as a new tab (next to `after`'s tab, if it has one) without switching to it. */
  async openInBackground(file: string, after?: string): Promise<void> {
    if (this.tabForFile(file)) return;
    await this.loadDoc(file);
    const created = this.newTab(file, 0);
    const tabs = this.state.tabs.slice();
    const at = after ? tabs.findIndex((t) => t.file === after) : -1;
    tabs.splice(at >= 0 ? at + 1 : tabs.length, 0, created);
    this.set({ tabs });
  }

  /** Creates a folder and reveals it in the tree. Returns its path, or null on failure. */
  async createFolder(dir: string, name: string): Promise<string | null> {
    try {
      const folder = await this.api.createFolder(dir, name.trim());
      await this.refresh();
      this.expandPath(folder); // opens the parents so the new folder is visible
      return folder;
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return null;
    }
  }

  /** Marks/unmarks a file for export. The tree is refreshed so its badge appears. */
  async setMarked(file: string, marked: boolean): Promise<boolean> {
    if (!this.api.setMarked) return false;
    try {
      const { backedUp } = await this.api.setMarked(file, marked);
      await this.refresh();
      if (backedUp) {
        this.set({ notice: `The old export settings for ${basename(file)} couldn’t be read and were replaced. A copy was kept as a .bak file next to it.` });
      }
      return true;
    } catch (e) {
      this.set({ error: `Could not ${marked ? 'mark' : 'unmark'} the file: ${e instanceof Error ? e.message : e}` });
      return false;
    }
  }

  markedFiles(): string[] {
    return this.state.root ? collectFiles(this.state.root, (f) => f.marked === true).map((f) => f.path) : [];
  }

  orphanSidecars(): string[] {
    return this.state.root ? collectOrphans(this.state.root) : [];
  }

  async relinkSidecar(sidecar: string, markdownFile: string): Promise<boolean> {
    if (!this.api.relinkSidecar) return false;
    try {
      await this.api.relinkSidecar(sidecar, markdownFile);
      await this.refresh();
      return true;
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return false;
    }
  }

  async renameNode(path: string, newName: string): Promise<boolean> {
    try {
      const to = await this.api.renameNode(path, newName);
      this.remap(path, to);
      await this.followActiveManuscript(path, to);
      await this.refresh();
      return true;
    } catch (e) {
      this.set({ error: String(e instanceof Error ? e.message : e) });
      return false;
    }
  }

  /** A chapter whose heading was edited keeps its edited mark under the new title. */
  private async followRetitle(file: string, before: MarkdownDoc, after: MarkdownDoc, chapter: number): Promise<void> {
    const project = this.state.project;
    if (!project || before.chapters.length !== after.chapters.length) return;
    const rel = relativeTo(project.path, file);
    const was = chapterIds(before.chapters)[chapter];
    const now = chapterIds(after.chapters)[chapter];
    if (was === now || !isChapterEdited(project.meta, rel, was)) return;
    await this.patchEdited((edited) => withChapterEdited(withChapterEdited(edited, rel, was, false), rel, now, true));
  }

  /** A renamed file (or folder): point the active manuscript and the edited-chapter marks at its new path. */
  private async followActiveManuscript(from: string, to: string): Promise<void> {
    const project = this.state.project;
    if (!project) return;
    const f = relativeTo(project.path, from);
    const t = relativeTo(project.path, to);
    const active = project.meta.activeManuscript;
    const moved = active ? remapPath(active, f, t) : null;
    const current = (await this.api.getProjectMeta(project.path))?.editedChapters ?? project.meta.editedChapters;
    const edited = Object.fromEntries(Object.entries(current).map(([k, v]) => [remapPath(k, f, t), v]));
    const patch: { activeManuscript?: string | null; manuscripts?: string[]; omnibus?: ProjectMeta['omnibus']; editedChapters?: Record<string, string[]>; rewriteLinks?: RewriteLink[] } = {};
    if (active && moved !== active) patch.activeManuscript = moved;
    const ms = (await this.api.getProjectMeta(project.path))?.manuscripts ?? project.meta.manuscripts;
    const msMoved = ms.map((x) => remapPath(x, f, t));
    if (msMoved.some((x, i) => x !== ms[i])) patch.manuscripts = msMoved;
    const om = (await this.api.getProjectMeta(project.path))?.omnibus ?? project.meta.omnibus;
    if (om && om.files.some((x) => remapPath(x, f, t) !== x)) patch.omnibus = { ...om, files: om.files.map((x) => remapPath(x, f, t)) };
    if (Object.keys(edited).some((k) => !(k in current))) patch.editedChapters = edited;
    const links = (await this.api.getProjectMeta(project.path))?.rewriteLinks ?? project.meta.rewriteLinks;
    const remapped = remapRewriteLinks(links, f, t);
    if (JSON.stringify(remapped) !== JSON.stringify(links)) {
      patch.rewriteLinks = remapped;
      if (this.state.rewriteOn) this.set({ rewriteOn: remapPath(this.state.rewriteOn, f, t) });
    }
    if (!Object.keys(patch).length) return;
    try {
      const meta = await this.api.updateProject(project.path, patch);
      this.set({ project: { ...project, meta } });
      if (patch.activeManuscript !== undefined) void this.refreshProgress();
    } catch {
      // the next progress count clears a manuscript that can't be found
    }
  }

  /** Points every record of `from` (a file, or a folder and its contents) at `to`. */
  private remap(from: string, to: string): void {
    const re = (p: string) => remapPath(p, from, to);
    const docs = new Map([...this.state.docs].map(([k, v]) => [re(k), v] as const));
    const stamps = new Map([...this.stamps].map(([k, v]) => [re(k), v] as const));
    this.stamps = stamps;
    for (const e of [...this.undoStack, ...this.redoStack]) e.file = re(e.file);
    const renamed = this.state.tabs.filter((t) => re(t.file) !== t.file);
    renamed.forEach((t) => this.dropDraft(t.file));
    this.set({
      docs,
      expanded: new Set([...this.state.expanded].map(re)),
      tabs: this.state.tabs.map((t) => ({ ...t, file: re(t.file) }))
    });
    // Re-autosave unsaved edits under the new name.
    renamed.forEach((t) => {
      if (t.draft !== null) this.scheduleDraftSave(t.id);
    });
  }

  /** A deleted file (or folder) is no longer a manuscript, and is not in the saved omnibus. */
  private async forgetManuscripts(rel: string): Promise<void> {
    const project = this.state.project;
    if (!project) return;
    try {
      const current = (await this.api.getProjectMeta(project.path)) ?? project.meta;
      const inside = (x: string) => x === rel || x.startsWith(`${rel}/`);
      const patch: { manuscripts?: string[]; omnibus?: ProjectMeta['omnibus'] } = {};
      if (current.manuscripts.some(inside)) patch.manuscripts = current.manuscripts.filter((x) => !inside(x));
      if (current.omnibus?.files.some(inside)) patch.omnibus = { ...current.omnibus, files: current.omnibus.files.filter((x) => !inside(x)) };
      if (!Object.keys(patch).length) return;
      this.set({ project: { ...project, meta: await this.api.updateProject(project.path, patch) } });
    } catch {
      // a name left in the list does no harm: nothing lists a file that is not there
    }
  }

  async deleteNode(path: string, kind: 'file' | 'folder'): Promise<boolean> {
    const affected = this.state.tabs.filter((t) => isInside(t.file, path));
    const hasUnsaved = affected.some((t) => t.draft !== null);
    if (!(await this.api.confirmDelete(basename(path), kind, hasUnsaved))) return false;
    try {
      await this.api.trashNode(path);
    } catch (e) {
      this.set({ error: `Could not delete: ${e instanceof Error ? e.message : e}` });
      return false;
    }
    this.removeTabs(affected.map((t) => t.id));
    const project = this.state.project;
    if (project) {
      const rel = relativeTo(project.path, path);
      await this.patchRewriteLinks((links) => dropRewriteLinksUnder(links, rel));
      await this.forgetManuscripts(rel);
    }
    this.undoStack = this.undoStack.filter((e) => !isInside(e.file, path));
    this.redoStack = this.redoStack.filter((e) => !isInside(e.file, path));
    this.publishUndo();
    await this.refresh();
    return true;
  }

  reveal(path: string): void {
    this.api.reveal?.(path);
  }

  // ---- chapter structure ----------------------------------------------------------------

  /**
   * Applies a structural edit to a file's chapters on disk. Unsaved edits in that file's tab are
   * resolved first (Save / Don't Save / Cancel), and the text is re-read so the edit applies to
   * what is really on disk.
   */
  private async editStructure(
    file: string,
    label: (doc: MarkdownDoc) => string,
    edit: (doc: MarkdownDoc) => { doc: MarkdownDoc; index: number | null; remapIndex: (old: number) => number } | null
  ): Promise<{ index: number | null } | null> {
    const tab = this.tabForFile(file);
    if (tab && !(await this.leaveTab(tab))) return null;
    try {
      const { text } = await this.api.readFile(file);
      const before = this.split(text);
      const result = edit(before);
      if (!result) return null;
      const actionLabel = label(before);
      const chapterBefore = this.tabForFile(file)?.chapter ?? null;
      const out = joinChapters(result.doc);
      const stamp = await this.api.writeFile(file, out);
      this.stamps.set(file, stamp);
      this.setDoc(file, this.split(out));
      const open = this.tabForFile(file);
      if (open) {
        const next = result.remapIndex(open.chapter);
        this.patchTab(open.id, (t) => ({
          chapter: Math.max(0, Math.min(next, this.split(out).chapters.length - 1)),
          draft: null,
          conflict: null,
          reloadKey: t.reloadKey + 1
        }));
      }
      if (out !== text) {
        this.undoStack.push({
          label: actionLabel,
          file,
          before: text,
          after: out,
          chapterBefore,
          chapterAfter: this.tabForFile(file)?.chapter ?? null
        });
        if (this.undoStack.length > UNDO_DEPTH) this.undoStack.shift();
        this.redoStack = [];
        this.publishUndo();
      }
      this.scheduleProgress();
      return { index: result.index };
    } catch (e) {
      this.set({ error: `Could not edit chapters: ${e instanceof Error ? e.message : e}` });
      return null;
    }
  }

  /**
   * Find & Replace across a whole file: every chapter's Markdown text is rewritten and saved. Unsaved
   * edits in the file's tab are resolved first (Save / Don't Save / Cancel). Returns how many
   * replacements were made, or null if it was cancelled or failed.
   */
  async replaceInFile(file: string, find: FindOptions, replacement: string): Promise<number | null> {
    if (compileFind(find)?.error) return null;
    let count = 0;
    const done = await this.editStructure(file, () => `Replace “${find.query}” with “${replacement}” in ${basename(file)}`, (doc) => {
      const next = mapChapters(doc, (raw) => {
        const r = replaceAllInText(raw, find, replacement);
        count += r.count;
        return r.text;
      });
      return { doc: next, index: null, remapIndex: (old) => old };
    });
    return done ? count : null;
  }

  async newChapter(file: string, afterIndex: number, title: string): Promise<boolean> {
    const r = await this.editStructure(file, () => `Add chapter “${title.trim()}”`, (doc) => {
      const ins = insertChapter(doc, afterIndex, title);
      return { doc: ins.doc, index: ins.index, remapIndex: (old) => (old >= ins.index ? old + 1 : old) };
    });
    if (!r || r.index === null) return false;
    this.expandPath(file);
    await this.openChapter(file, r.index);
    return true;
  }

  /** Returns the chapter's new index, or null if it could not be moved. */
  async moveChapter(file: string, index: number, delta: -1 | 1): Promise<number | null> {
    const r = await this.editStructure(file, (doc) => `Move chapter “${doc.chapters[index]?.title || 'untitled'}” ${delta < 0 ? 'up' : 'down'}`, (doc) => {
      const moved = moveChapterIn(doc, index, delta);
      if (!moved) return null;
      return {
        doc: moved.doc,
        index: moved.index,
        remapIndex: (old) => (old === index ? moved.index : old === index + delta ? index : old)
      };
    });
    return r?.index ?? null;
  }

  async deleteChapter(file: string, index: number): Promise<boolean> {
    const title = this.state.docs.get(file)?.chapters[index]?.title || 'this chapter';
    const tab = this.tabForFile(file);
    if (!(await this.api.confirmDelete(title, 'chapter', tab?.draft !== null && tab?.chapter === index))) return false;
    const r = await this.editStructure(file, () => `Delete chapter “${title}”`, (doc) => {
      const next = deleteChapterIn(doc, index);
      if (!next) return null;
      return { doc: next, index: null, remapIndex: (old) => (old > index ? old - 1 : old) };
    });
    return r !== null;
  }

  // ---- undo / redo of structural actions ------------------------------------------------

  /** Reverses the latest delete / move / add chapter or whole-file replace (up to UNDO_DEPTH of them). */
  undoAction(): Promise<boolean> {
    return this.stepUndo('undo');
  }
  redoAction(): Promise<boolean> {
    return this.stepUndo('redo');
  }

  private async stepUndo(dir: 'undo' | 'redo'): Promise<boolean> {
    const from = dir === 'undo' ? this.undoStack : this.redoStack;
    const entry = from[from.length - 1];
    if (!entry) {
      this.set({ notice: dir === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.' });
      return false;
    }
    const target = dir === 'undo' ? entry.before : entry.after;
    const expected = dir === 'undo' ? entry.after : entry.before;
    const tab = this.tabForFile(entry.file);
    if (tab && !(await this.leaveTab(tab))) return false;
    try {
      const { text } = await this.api.readFile(entry.file);
      if (text !== expected) {
        from.pop();
        this.publishUndo();
        this.set({ error: `Can’t ${dir} “${entry.label}”: ${basename(entry.file)} has been changed since.` });
        return false;
      }
      const stamp = await this.api.writeFile(entry.file, target);
      this.stamps.set(entry.file, stamp);
      const doc = this.split(target);
      this.setDoc(entry.file, doc);
      const open = this.tabForFile(entry.file);
      if (open) {
        const wanted = dir === 'undo' ? entry.chapterBefore : entry.chapterAfter;
        this.patchTab(open.id, (t) => ({
          chapter: Math.max(0, Math.min(wanted ?? t.chapter, doc.chapters.length - 1)),
          draft: null,
          conflict: null,
          reloadKey: t.reloadKey + 1
        }));
      }
      from.pop();
      (dir === 'undo' ? this.redoStack : this.undoStack).push(entry);
      this.publishUndo();
      this.scheduleProgress();
      this.set({ notice: `${dir === 'undo' ? 'Undid' : 'Redid'}: ${entry.label}` });
      return true;
    } catch (e) {
      this.set({ error: `Could not ${dir}: ${e instanceof Error ? e.message : e}` });
      return false;
    }
  }

  // ---- crash recovery -------------------------------------------------------------------

  /** Offers to restore edits that were autosaved but never written (e.g. after a crash). */
  async recoverDrafts(): Promise<void> {
    const root = this.state.root;
    if (!root) return;
    let drafts: DraftRecord[];
    try {
      drafts = await this.api.listDrafts();
    } catch {
      return;
    }
    for (const d of drafts) {
      if (!isInside(d.file, root.path)) continue; // belongs to another folder: keep it for later
      try {
        await this.loadDoc(d.file);
      } catch {
        await this.api.clearDraft(d.file).catch(() => undefined); // the file is gone
        continue;
      }
      if (!(await this.api.confirmRecover(basename(d.file)))) {
        await this.api.clearDraft(d.file).catch(() => undefined);
        continue;
      }
      const doc = this.state.docs.get(d.file)!;
      let idx = doc.chapters[d.chapter]?.title === d.title && !doc.chapters[d.chapter].isPreamble ? d.chapter : -1;
      if (idx < 0 && d.title === '' && doc.chapters[d.chapter]?.isPreamble) idx = d.chapter;
      if (idx < 0) idx = doc.chapters.findIndex((c) => !c.isPreamble && c.title === d.title);
      if (idx < 0) {
        await this.saveRecoveredAside(d);
        continue;
      }
      let tab = this.tabForFile(d.file);
      if (!tab) {
        tab = this.newTab(d.file, idx);
        this.set({ tabs: [...this.state.tabs, tab] });
      }
      this.patchTab(tab.id, (t) => ({ chapter: idx, draft: d.markdown, conflict: null, reloadKey: t.reloadKey + 1 }));
      this.draftsOnDisk.add(d.file);
      this.scheduleDraftSave(tab.id);
      this.expandPath(d.file);
      this.set({ activeId: tab.id, notice: `Recovered unsaved changes to ${basename(d.file)}.` });
    }
  }

  /** The chapter the draft belonged to no longer exists: keep the text as a new file instead. */
  private async saveRecoveredAside(d: DraftRecord): Promise<void> {
    const dir = dirname(d.file);
    const base = stripExt(basename(d.file));
    for (let n = 0; n < 20; n++) {
      const name = `${base} (recovered${n ? ` ${n + 1}` : ''}).md`;
      try {
        const path = await this.api.createFile(dir, name, d.markdown);
        await this.api.clearDraft(d.file).catch(() => undefined);
        await this.refresh();
        this.set({ notice: `The chapter "${d.title}" no longer exists, so your unsaved text was saved as ${basename(path)}.` });
        return;
      } catch {
        // name taken: try the next one
      }
    }
  }

  // ---- persistence ----------------------------------------------------------------------

  private currentSession(): Session | null {
    const { root, tabs, expanded, activeId } = this.state;
    if (!root) return null;
    return {
      tabs: tabs.map((t) => ({ file: t.file, chapter: t.chapter, mode: t.mode })),
      active: this.tab(activeId)?.file ?? null,
      expanded: [...expanded]
    };
  }

  private scheduleSession(): void {
    if (!this.state.root) return;
    clearTimeout(this.sessionTimer);
    this.sessionTimer = setTimeout(() => this.flushSessionNow(), this.sessionDelay);
  }

  flushSessionNow(): void {
    clearTimeout(this.sessionTimer);
    const session = this.currentSession();
    if (!session || !this.state.root) return;
    const json = JSON.stringify(session);
    if (json === this.lastSession) return;
    this.lastSession = json;
    this.api.saveSession(this.state.root.path, session);
  }

  private clearAllTimers(): void {
    this.draftTimers.forEach((t) => clearTimeout(t));
    this.draftTimers.clear();
    clearTimeout(this.sessionTimer);
    this.draftsOnDisk.clear();
  }
}
