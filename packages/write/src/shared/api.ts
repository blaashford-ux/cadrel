import type { ImportItem, ImportNote } from './importDocx';
import type { AppDefaults } from './appDefaults';
import type { Origin } from './export/layers';
import type { BookDetails } from './export/model';
import type { Progress } from './progress';
import type { AiRemoteStatus, AiServerInfo } from './agent/config';
import type { SharedProject } from './review/sharedProject';
import type { UpdateInfo, UpdateProgress } from './update';
import type { ProjectMeta, ProjectsConfig, ProjectsSettings, ProjectSummary, RootListing } from './projects';

export interface FileNode {
  kind: 'file';
  name: string;
  path: string;
  /** Marked for export (its `<name>.export.json` says so). */
  marked?: boolean;
  /** Another file with the same name already owns this export-settings file. */
  exportBlocked?: boolean;
  /** A web page (.html/.htm), such as a tracker page: listed and shown, never edited. */
  html?: boolean;
}

export interface DirNode {
  kind: 'dir';
  name: string;
  path: string;
  children: TreeNode[];
  /** Export-settings files in this folder whose manuscript no longer exists. */
  orphanSidecars?: string[];
}

export type TreeNode = FileNode | DirNode;

/** Cheap fingerprint of a file on disk, used to notice external changes. */
export interface FileStamp {
  mtimeMs: number;
  size: number;
}

/** Commands the native application menu can trigger in the renderer. */
export type MenuAction =
  | 'zone-mode'
  | 'change-folder'
  | 'refresh'
  | 'save'
  | 'new-file'
  | 'new-folder'
  | 'export'
  | 'settings'
  | 'new-project'
  | 'open-invitation'
  | 'projects-home'
  | 'switch-project'
  | 'project-settings'
  | 'project-progress'
  | 'undo-action'
  | 'redo-action'
  | 'find'
  | 'replace'
  | 'find-next'
  | 'go-to-line'
  | 'find-prev'
  | 'next-scene'
  | 'prev-scene'
  | 'close-tab'
  | 'next-tab'
  | 'prev-tab'
  | 'next-chapter'
  | 'prev-chapter'
  | 'sync'
  | 'about';

export type ExportKind = 'epub' | 'pdf' | 'docx';

export interface ExportProgress {
  /** Which output this is about, or 'prepare' for the shared first step. */
  kind: ExportKind | 'prepare';
  message: string;
}

/** A picture in Art that could be a book's cover: the image assets of the book's project (and the series above it), exported or not. */
export interface ArtCoverChoice {
  assetId: string;
  name: string;
  /** Art's kind for it (cover, interior…). Covers are listed first. */
  kind: string;
  /** Art's state: draft, in_review, approved. */
  state: string;
  /** The version that would be used: the approved one, else the newest. */
  version: number;
  approved: boolean;
  format: string;
  width: number | null;
  height: number | null;
}

/** What a Lorem Ipsum page count found: one print output (no file made) for each print edition. */
export interface LoremResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  words: number;
  chapters: number;
  outputs: ExportOutput[];
}

export interface ExportOutput {
  kind: ExportKind;
  /** The edition this file is (when the book has editions). */
  edition?: string;
  editionId?: string;
  path: string;
  bytes: number;
  /** Print PDF only. */
  pages?: number;
  gutter?: number;
  /** Print PDF only: what this edition laid out as, which the Studio keeps for the Cover Designer (see `EditionSpec` in the kernel). */
  spec?: { title: string; kind: 'paperback' | 'hardcover' | 'largePrint'; channel: string; trim: string; paper: string; bleed: boolean; isbn: string };
  warnings: string[];
  /** What the validators found in this file (EPUBCheck, the store's rules, accessibility; for print, the print preflight). */
  validation?: ExportValidation;
}

/** One thing a validator found. `chapter` is the chapter title when the problem is in one, so the page can open it. */
export interface ValidationProblem {
  source: 'epubcheck' | 'accessibility' | 'store' | 'print';
  ruleId: string;
  grade: 'error' | 'warning' | 'suggestion';
  what: string;
  location: string;
  measured?: string;
  expected?: string;
  chapter?: string;
}
export interface ExportValidation {
  /** EPUBCheck: 'ran' (with its version), or 'not run' with the reason. Never read "not run" as passed. */
  epubcheck: { status: 'ran'; version: string; errors: number; warnings: number } | { status: 'not run'; reason: string } | { status: 'not applicable' };
  /** The rule pack the store and accessibility rules came from, and when its limits were last read from the store ('' when never). */
  pack?: { id: string; title: string; verified: string };
  problems: ValidationProblem[];
}

export interface ExportResult {
  /** Whether the print size reached Art (for the Cover Designer); absent when there was none to send. */
  sizeSent?: boolean;
  /** Why not, when it was not. */
  sizeReason?: string;
  ok: boolean;
  /** Problems that stopped (part of) the export. */
  errors: string[];
  warnings: string[];
  outputs: ExportOutput[];
}

/** What an export would write, and where, before running it. */
export interface ExportPlan {
  dir: string;
  outputs: { kind: ExportKind; edition?: string; path: string; exists: boolean }[];
}

/** One entry of the application menu, as drawn by the in-window menu bar. */
export interface MenuNode {
  id: string;
  /** Without the `&` mnemonic marker or the `\t` shortcut hint. */
  label: string;
  /** Shortcut text shown on the right, e.g. "Ctrl+N". */
  hint?: string;
  /** The letter that opens a top-level menu with Alt (from "&File"). */
  mnemonic?: string;
  type: 'normal' | 'separator' | 'checkbox' | 'radio' | 'submenu';
  checked?: boolean;
  enabled: boolean;
  submenu?: MenuNode[];
}

/** How the window is dressed, so the custom title bar knows whether to draw its own buttons. */
export interface WindowInfo {
  platform: string;
  /** True when the OS draws the minimise/maximise/close buttons over our title bar (Windows). */
  overlay: boolean;
  maximized: boolean;
  fullscreen: boolean;
}

export type UnsavedChoice = 'save' | 'discard' | 'cancel';
export type ThemeSource = 'system' | 'light' | 'dark';
export type EditorMode = 'visual' | 'source';

/** Which tabs were open in a folder, so the app can put you back where you were. */
export interface Session {
  tabs: { file: string; chapter: number; mode: EditorMode }[];
  active: string | null;
  expanded: string[];
}

import type { ThemeCustom } from './theme';

export interface Prefs {
  sidebarWidth?: number;
  /** Colours the user changed in the light and dark themes (File → Settings → Appearance). */
  themeCustom?: ThemeCustom;
  /** True when the host app (Cadrel) owns the colours; Settings then points there instead of offering its own. */
  themeManaged?: boolean;
}

/** Unsaved text autosaved for crash recovery. One per file (the open chapter's edits). */
export interface DraftRecord {
  file: string;
  chapter: number;
  title: string;
  markdown: string;
  updatedAt: number;
}

/** Fields of a project's metadata that can be changed after it is created. */
export type ProjectPatch = Partial<Pick<ProjectMeta, 'notes' | 'archived' | 'goal' | 'activeManuscript' | 'manuscriptGoals' | 'manuscripts' | 'omnibus' | 'excludedFolders' | 'editedChapters' | 'rewriteLinks'>> & {
  overrides?: Partial<ProjectMeta['overrides']>;
};

export type { ProjectSummary };

/**
 * What the editor, the project model and sync need. Every platform implements this: the Windows app over Node's `fs`,
 * the Android app over the phone's storage.
 */
export interface CoreApi {
  /** The folder open when the app was last used, if it still exists. */
  getLastFolder(): Promise<string | null>;
  /** Scans a folder recursively for Markdown files and remembers it as the last folder. */
  scanFolder(root: string): Promise<DirNode>;
  readFile(path: string): Promise<{ text: string; stamp: FileStamp }>;
  /** Null when the file no longer exists. */
  statFile(path: string): Promise<FileStamp | null>;
  /** Atomically overwrites a Markdown file inside the opened folder. */
  writeFile(path: string, content: string): Promise<FileStamp>;

  /** New Markdown file in `dir` (".md" is added if missing). Fails if it exists. Returns its path. */
  createFile(dir: string, name: string, content?: string): Promise<string>;
  /** New folder in `dir`. Fails if the name is taken. Returns its path. */
  createFolder(dir: string, name: string): Promise<string>;
  /** Renames within the same folder. Returns the new path. */
  renameNode(path: string, newName: string): Promise<string>;
  /** Moves a report into its folder's Reports; null if it is there already or the name is taken. */
  moveToReports?(file: string): Promise<string | null>;
  /** Moves to the Recycle Bin. */
  trashNode(path: string): Promise<void>;
  /** Chapter heading level and the template new books start from. */
  getAppDefaults(): Promise<AppDefaults>;
  /** Saves them (sanitised) and returns what was stored. */
  setAppDefaults(defaults: AppDefaults): Promise<AppDefaults>;

  // ---- projects ----
  getProjectsConfig(): Promise<ProjectsConfig>;
  /** Saves part of the project settings (Root Folder, templates, …) and returns the result. */
  setProjectsConfig(patch: Partial<ProjectsSettings>): Promise<ProjectsConfig>;
  /** Projects and other folders directly inside the Root Folder. */
  listProjects(): Promise<RootListing>;
  /** Creates a project from a template in the Root Folder (all-or-nothing). */
  createProject(name: string, templateId: string): Promise<{ path: string; meta: ProjectMeta }>;
  getProjectMeta(path: string): Promise<ProjectMeta | null>;
  updateProject(path: string, patch: ProjectPatch): Promise<ProjectMeta>;
  renameProject(path: string, name: string): Promise<string>;
  duplicateProject(path: string, name: string): Promise<{ path: string; meta: ProjectMeta }>;
  /** Moves a project to the Recycle Bin. */
  deleteProject(path: string): Promise<void>;
  /** Marks an ordinary folder in the Root as a project. */
  convertFolder(path: string): Promise<ProjectMeta>;
  /** Adds template folders / starter files the project is missing; returns what was added. */
  addMissingTemplateParts(path: string, templateId: string): Promise<string[]>;
  /** Counts the project's words now, notes them in its history, and returns the history. */
  recordProgress(path: string): Promise<{ progress: Progress; total: number | null; manuscript: string | null }>;
  /** Moves every project in the Root to a new Root Folder (best effort; reports what failed). */
  moveProjects(newRoot: string): Promise<{ moved: string[]; failed: { name: string; error: string }[] }>;
  /** Remembers which project is open (so it can be reopened at startup). */
  setLastProject(path: string | null): void;

  /** Review files (comments and suggestions), one per reviewer, kept inside the project. */
  listReviews(project: string): Promise<{ id: string; text: string }[]>;
  saveReview(project: string, reviewerId: string, text: string): Promise<void>;
  /** Removes one reviewer's whole file (all the notes they wrote). */
  deleteReview(project: string, reviewerId: string): Promise<void>;

  getPrefs(): Promise<Prefs>;
  setPrefs(patch: Partial<Prefs>): void;
  getSession(folder: string): Promise<Session | null>;
  saveSession(folder: string, session: Session): void;

  saveDraft(draft: DraftRecord): Promise<void>;
  clearDraft(file: string): Promise<void>;
  listDrafts(): Promise<DraftRecord[]>;

  /** Native "Do you want to save changes?" dialog. */
  confirmUnsaved(fileName: string): Promise<UnsavedChoice>;
  /** Native "file changed on disk, overwrite?" dialog. */
  confirmOverwrite(fileName: string): Promise<boolean>;
  confirmDelete(name: string, kind: 'file' | 'folder' | 'chapter', hasUnsaved: boolean): Promise<boolean>;
  confirmRecover(fileName: string): Promise<boolean>;
  /** Editing stage: asks whether the chapter just left should be marked as edited. */
  confirmMarkEdited(chapterTitle: string): Promise<boolean>;
}

/** What Cadrel shows in Write's view: the editor, a Beta Reader's side, the front and back matter, or a Book's formatting. */
export type WriteMode = 'write' | 'read' | 'matter' | 'format';

export interface BookDetailsResult {
  /** The host keeps the title, subtitle and author (the Book's details): forms show them and do not change them. */
  kept?: boolean;
  details: BookDetails;
  inherited: BookDetails;
  origins: Record<string, Origin>;
  overrides: string[];
  exists: boolean;
  damaged: boolean;
  /** The saved front and back matter sets the book uses (null = its own). */
  matter?: import('./matterSets').MatterLink;
  /** The saved design set the book uses (null = its own). */
  design?: import('./designSets').DesignLink;
  /** The book's editions (one per output it already makes, until saved). */
  editions?: import('./export/editions').Edition[];
  editionsSaved?: boolean;
}

/** A manuscript of a project as the Matter page lists it. */
export interface MatterBook {
  file: string;
  rel: string;
  title: string;
  matter: import('./matterSets').MatterLink;
  design?: import('./designSets').DesignLink;
  /** Nothing is marked as a manuscript; this is the only Markdown file there is. */
  only?: boolean;
  /** The front and back pages this Book sets for itself, by name. */
  own?: string[];
}

/** Export for KDP (EPUB, print PDF, DOCX) and the book details it needs. Desktop only. */
export interface ExportApi {
  /**
   * The book's details as they export (app settings, then the project's, then the book's own), or fresh defaults if none
   * exist yet. `inherited` is the book without its own settings, `origins` says whether each inherited field comes from
   * the project or the app, and `overrides` lists the fields the book sets itself.
   */
  getBookDetails(file: string): Promise<BookDetailsResult>;
  /** A manuscript's text for the export, from any project in the Root Folder (the editor's own reads are kept to the open project). */
  readBookText?(file: string): Promise<string>;
  /** The EPUB as `details` (unsaved) would make it, page by page, for Cadrel's Format page. */
  /** The print layout (the PDF's own): pictures of the pages asked for arrive through `onImage` as each is ready; the result says how many pages there are and what is wrong on them. */
  printPreview?(file: string, details: BookDetails, pages: number[], edition: string, onImage: (page: number, dataUrl: string, blocks: import('./export/structure').PageBlock[]) => void, mode?: 'draft' | 'proof'): Promise<{ pages: number; where?: Record<string, number>; problems: import('./export/printProblems').PrintProblem[]; staleTweaks: import('./export/model').PrintTweak[]; errors: string[]; mode?: 'draft' | 'proof'; outline?: import('./export/structure').OutlineChapter[] }>;
  previewExport?(file: string, details: BookDetails, edition?: import('./export/editions').Edition): Promise<{ preview: import('./export/preview').EpubPreview | null; errors: string[]; warnings: string[] }>;
  /** `overrides` names the fields this book sets itself; the rest follow the project and the app. */
  saveBookDetails(file: string, details: BookDetails, overrides?: string[]): Promise<void>;
  /** Marks/unmarks a file for export (creates or updates its export-settings file). */
  setMarked(file: string, marked: boolean): Promise<{ backedUp: boolean }>;
  /** Attaches an orphaned export-settings file to a manuscript in the same folder. */
  relinkSidecar(sidecar: string, markdownFile: string): Promise<void>;
  /** Font families installed on this computer (empty if the OS can't list them). */
  listInstalledFonts(): Promise<string[]>;
  /** The regular face of a bundled font as a data: URL, so the form can preview it. */
  bundledFontPreview(family: string): Promise<string | null>;
  /** The Studio font library's faces on this computer. */
  fontLibrary(): Promise<import('./export/fontLibrary').LibraryFace[]>;
  /** Adds uploaded .ttf/.otf files; a font whose licence forbids embedding is refused with the reason. */
  addFonts(items: { name: string; bytes: Uint8Array }[]): Promise<FontUploadResult>;
  removeFont(id: string): Promise<void>;
  /** Brings the library level with the Studio's vault. `unavailable` when this app has no Studio vault. */
  syncFonts(): Promise<{ pushed: string[]; pulled: string[]; refused: { family: string; reason: string }[]; errors: string[]; unavailable?: boolean }>;
  /** Native image picker for the EPUB cover. */
  pickCoverImage(): Promise<string | null>;

  /** For the omnibus dialog: each of these manuscripts (relative to the project) with its Book Details and how much text it has. Those that cannot be read are left out. */
  omnibusBooks?(project: string, files: string[]): Promise<import('./export/omnibus').OmnibusBookInfo[]>;
  /** Where an omnibus of these manuscripts would be written, and anything wrong with the recipe. */
  planOmnibus?(project: string, recipe: import('./export/omnibus').OmnibusRecipe): Promise<ExportPlan & { errors: string[]; warnings: string[] }>;
  /** Builds the omnibus: the manuscripts in the recipe as one book, with the omnibus's own details. */
  runOmnibus?(project: string, recipe: import('./export/omnibus').OmnibusRecipe): Promise<ExportResult>;
  /** Where an export would write. Pass the dialog's current (unsaved) details to preview them. */
  planExport(file: string, details?: BookDetails, editions?: import('./export/editions').Edition[]): Promise<ExportPlan>;
  /** Builds the enabled outputs from the book's saved details and the manuscript as saved on disk. */
  runExport(file: string): Promise<ExportResult>;
  /**
   * Lays the book out in print with Lorem Ipsum in place of its manuscript (chapters of 2,500 words, up to `words`), between its real front and back
   * matter, and gives each print edition's page count. Writes no files. The page counts go to the Studio, where Art sizes the paperback cover from them.
   */
  runLorem?(file: string, words: number): Promise<LoremResult>;
  /** The pictures in Art that could be this book's cover. Absent where Art is not reachable (Write on its own). */
  artCovers?(file: string): Promise<ArtCoverChoice[]>;
  /** A picture of one Art asset, to show in the picker. `dataUrl` is null when it is too large or not an image the page can show. */
  artCoverPicture?(file: string, assetId: string): Promise<{ dataUrl: string | null; version: number | null; approved: boolean }>;
  cancelExport(): void;
  onExportProgress(cb: (p: ExportProgress) => void): () => void;
  /** Show / open a file the last export produced. */
  revealOutput(path: string): void;
  openOutput(path: string): Promise<string>;
  /**
   * Saves a text-analysis report page as a self-contained `.html` file or a PDF, after asking where (a native Save dialog,
   * starting beside the manuscript). Resolves to the saved path, or null if the dialog was cancelled.
   */
  saveReport(kind: 'html' | 'pdf', suggestedName: string, html: string): Promise<string | null>;
}

/** Things that only make sense in the Windows app: its window and menu, the OS folder picker, Explorer, launch files. */
export interface ImportDocxResult {
  /** Paths of the Markdown files that were written. */
  created: string[];
  /** One message per document that could not be imported. */
  failed: string[];
  /** Paths of the import reports written beside them. */
  reports?: string[];
  /** One line per document: what was found (for the notice). */
  summaries?: string[];
}

/** What the importer found in one Word file, before anything is written. */
export interface DocxReview {
  /** The file as picked (sent back with the decisions). */
  file: string;
  name: string;
  chapters: number;
  sceneBreaks: number;
  /** Chapters and breaks it is sure of (a heading style, a clear typed form). */
  sure: number;
  /** Everything that needs the author's say: doubtful chapters and breaks, and headings that look misused. */
  ask: ImportItem[];
  words: { source: number; imported: number; match: boolean };
  carried: ImportNote[];
  skipped: ImportNote[];
}

export interface DocxReviewResult {
  files: DocxReview[];
  failed: string[];
}

/** Progress of reading Word files (0 to 1 for the file named). */
export interface ImportProgress {
  name: string;
  /** 1-based position among the files picked, and how many there are. */
  index: number;
  total: number;
  fraction: number;
}

/**
 * What Cadrel knows of the author that the Book Details form can use, given by the app that hosts Write (Cadrel's profile and My Books). Null where
 * there is no such host: then the form simply has no "from my profile" or "from My Books" choices.
 */
export interface AuthorKit {
  /** The profile's names, bio, and Patreon (what a Patreon back-matter page says). */
  profile: { displayName: string; penNames: string[]; bio: string; patreonUrl: string; patreonCta: string };
  /** The author's published books (My Books), for the Also By page. */
  books: AuthorKitBook[];
}
/** What the Also By page takes from My Books for one book, beyond its title and link. */
export interface BookCard {
  /** The cover as a small JPEG data URL, or null when none is saved. */
  cover: string | null;
  /** The book's description from its Amazon page, as plain text. */
  blurb: string;
}
export interface AuthorKitBook {
  asin: string;
  title: string;
  /** Where the book is sold. */
  url: string;
  /** The pen names it is published under, so the list can be narrowed to this book's author. */
  penNames: string[];
  series: string | null;
  /** Its place in the series, when known, so a series lists in reading order. */
  position: number | null;
}

export interface DesktopApi {
  /** Saved text blocks for the Book Details form (wording used again and again). */
  listTextBlocks?(): Promise<import('./textBlocks').TextBlock[]>;
  saveTextBlock?(input: { kind: import('./textBlocks').BlockKind; name: string; text: string }): Promise<import('./textBlocks').TextBlock>;
  deleteTextBlock?(id: string): Promise<void>;
  /** The Studio's saved front and back matter sets, which books use in place of their own pages. */
  listMatterSets?(): Promise<import('./matterSets').MatterSet[]>;
  saveMatterSet?(input: { id?: string; kind?: import('./matterSets').MatterKind; name?: string; overrides?: Record<string, unknown> }): Promise<import('./matterSets').MatterSet>;
  deleteMatterSet?(id: string): Promise<void>;
  /** A project's manuscripts with the sets each uses. */
  matterBooks?(project: string): Promise<MatterBook[]>;
  /** The project's likely draft, relative to it, or null. */
  matterDraft?(project: string): Promise<string | null>;
  /** Points a book's front or back matter at a set (id) or back at its own (null; `copy` keeps the set's pages as the book's own). */
  linkMatter?(file: string, kind: import('./matterSets').MatterKind, id: string | null, copy?: boolean): Promise<import('./matterSets').MatterLink>;
  /** The Studio's saved design sets (whole-book looks). */
  listDesignSets?(): Promise<import('./designSets').DesignSet[]>;
  saveDesignSet?(input: { id?: string; name?: string; overrides?: Record<string, unknown> }): Promise<import('./designSets').DesignSet>;
  deleteDesignSet?(id: string): Promise<void>;
  /** Points a book at a design set (id) or back at its own look (null; `copy` keeps the set's look as the book's own). */
  linkDesign?(file: string, id: string | null, copy?: boolean): Promise<import('./designSets').DesignLink>;
  /** Format profiles (a design set, matter sets and editions under one name). */
  listFormatProfiles?(): Promise<import('./formatProfiles').FormatProfile[]>;
  saveFormatProfile?(input: { id?: string; name?: string; design?: string | null; front?: string | null; back?: string | null; editions?: string[] }): Promise<import('./formatProfiles').FormatProfile>;
  deleteFormatProfile?(id: string): Promise<void>;
  /** The profile a book takes with nothing chosen: its Series' default, else Classic. */
  defaultFormatProfile?(file: string): Promise<import('./formatProfiles').FormatProfile>;
  setDefaultFormatProfile?(file: string, id: string | null): Promise<void>;
  /** What applying a profile would change (nothing is changed). */
  planFormatProfile?(file: string, id: string): Promise<import('./formatProfiles').ProfilePlan>;
  /** Zero setup: a book with no settings takes its Series' default profile. Null when it already has settings. */
  firstFormatVisit?(path: string): Promise<{ profile: string; undo: string | null } | null>;
  applyFormatProfile?(file: string, id: string, replaceOwn?: boolean): Promise<{ plan: import('./formatProfiles').ProfilePlan; undo: string | null }>;
  undoFormat?(file: string, undo: string): Promise<boolean>;
  /** What the person may do with a book's format: change it, export, manage design sets. */
  formatCaps?(): Promise<{ edit: boolean; export: boolean; design: boolean }>;
  /** Saves a book's editions. */
  saveEditions?(file: string, editions: import('./export/editions').Edition[]): Promise<import('./export/editions').Edition[]>;
  /** The Studio's community links (Discord, a reader group…) for the Community back-matter page. Saving replaces the whole list. */
  /** Adds a picture from disk to Art; the new asset's id, or null where there is no Art to add it to. */
  addArtCover?(file: string, source: string): Promise<string | null>;
  listCommunities?(): Promise<import('./community').CommunityLink[]>;
  saveCommunities?(links: { id?: string; name: string; url: string }[]): Promise<import('./community').CommunityLink[]>;
  /** The author's profile and My Books, where Write is hosted by Cadrel. Null otherwise. */
  authorKit?(): Promise<AuthorKit | null>;
  /** The cover and blurb of one of those books (by ASIN), for the Also By page. Null where there is no My Books. */
  bookCard?(asin: string): Promise<BookCard | null>;
  /** Shows the OS folder picker. Resolves to the chosen folder or null if cancelled. */
  pickFolder(): Promise<string | null>;
  /** Shows the item in File Explorer. */
  reveal(path: string): void;
  /**
   * Asks for one or more Word (.docx) files and writes each into `dir` as a Markdown file of the same name
   * (headings, bold / italic and so on kept). Null when the picker is cancelled.
   */
  importDocx(dir: string): Promise<ImportDocxResult | null>;
  /** Picks Word files and reads them without writing anything: what chapters and scene breaks they hold, and which of those need a decision. Null when the picker is cancelled. */
  importDocxReview(dir: string): Promise<DocxReviewResult | null>;
  /** Imports the files `importDocxReview` picked, using the decisions (file → item id → use it or not), and saves an import report beside each. */
  importDocxApply(dir: string, decisions: Record<string, Record<string, boolean>>): Promise<ImportDocxResult>;
  /** Progress while Word files are read (only reported for reads that take a moment). */
  onImportProgress(cb: (p: ImportProgress) => void): () => void;
  /** How an AI app starts Cadrel Write's MCP server; null when this build doesn't include it. */
  getAiServer(): Promise<AiServerInfo | null>;
  /** Writes the AI Kit (Claude extension, skills, server, settings) into Downloads, shows it, and returns the folder. */
  exportAiKit(): Promise<string>;
  /** Online access for apps that can't run a program on this PC (ChatGPT, Custom GPTs). Off until the user turns it on. */
  getAiRemote(): Promise<AiRemoteStatus>;
  setAiRemote(enabled: boolean): Promise<AiRemoteStatus>;
  /** Replaces the access token, so any app using the old one is locked out. */
  resetAiRemoteToken(): Promise<AiRemoteStatus>;

  /** Markdown files given on the command line (double-click / "Open with"); each is returned once. */
  takeLaunchFiles(): Promise<string[]>;
  /** A project the host app (Cadrel's Projects page) asked Write to open, once; null when there is none. */
  takeOpenProject?(): Promise<string | null>;
  /** A file inside that project (relative, with `/`) the host asked to have opened with it, once; null when there is none. */
  takeOpenFile?(): Promise<string | null>;
  onOpenProject?(cb: () => void): () => void;
  /** Fires when another launch hands a file to this running instance. */
  onLaunchFiles(cb: () => void): () => void;
  /** The host app changed the colours (only a host that manages the theme sends this). */
  onThemeCustom?(cb: (custom: ThemeCustom | undefined) => void): () => void;

  /** Tells the main process which files have unsaved edits so closing the window can ask first. */
  setDirtyFiles(fileNames: string[]): void;
  /** Main asks the renderer to resolve unsaved tabs before the window closes. */
  onCloseRequested(cb: () => void): () => void;
  /** true = all tabs resolved, go ahead and close; false = the user cancelled. */
  reportCloseDecision(ok: boolean): void;
  /** The application menu, to draw in the title bar. */
  getMenu(): Promise<MenuNode[]>;
  /** Runs a menu item (by `MenuNode.id`) exactly as if it had been clicked in a native menu. */
  clickMenu(id: string): void;
  windowInfo(): Promise<WindowInfo>;
  /** The misspelt word under a right click in a page that draws its own menu, and what it could be. */
  onSpelling?(cb: (s: { word: string; suggestions: string[] }) => void): () => void;
  replaceMisspelling?(word: string): Promise<void>;
  addToDictionary?(word: string): Promise<void>;
  dictionaryWords?(): Promise<string[]>;
  ignoreWord?(word: string): Promise<void>;
  setSpellLanguage?(language: string): Promise<void>;
  /** Who checks this language: the computer, the dictionaries that come with Cadrel, or nobody. */
  spellingSource?(language: string): Promise<'computer' | 'bundled' | 'none'>;
  /** The words of these that are spelt wrongly, with suggestions (the shipped dictionaries). */
  checkSpelling?(language: string, words: string[]): Promise<Record<string, string[]>>;
  onWindowState(cb: (info: WindowInfo) => void): () => void;
  /** 'fullscreen' and 'windowed' set the full-screen state outright (Zone Mode uses them). */
  windowControl(action: 'minimize' | 'maximize' | 'close' | 'fullscreen' | 'windowed'): void;
  /** Native menu item clicked. Returns an unsubscribe function. */
  onMenuAction(cb: (action: MenuAction) => void): () => void;
}

/** Updating the app from its latest GitHub release (the Windows installer, or the Android APK). */
export interface UpdateApi {
  /** The running app's version, e.g. "0.4.3". */
  getAppVersion(): Promise<string>;
  /** Asks GitHub for the newest release and the file that fits this device. Rejects with a readable message if offline. */
  checkForUpdate(): Promise<UpdateInfo>;
  /**
   * Downloads the release's file for this device, checks it against the release's checksums and hands it to the system
   * installer (Windows: the app closes and the installer opens; Android: the system install screen opens).
   */
  installUpdate(info: UpdateInfo): Promise<void>;
  onUpdateProgress(cb: (p: UpdateProgress) => void): () => void;
}

export interface SyncSummary {
  uploaded: number;
  downloaded: number;
  deleted: number;
  /** Conflict copies made (prose changed on two devices). */
  conflicts: string[];
  /** Files left alone, with the reason. */
  skipped: { path: string; reason: string }[];
  errors: { path: string; message: string }[];
  /** A new `Cadrel Write` folder was made in Drive because none was visible to this app. */
  rootCreated: boolean;
  /** How long the pass took. */
  durationMs: number;
  /** Cadrel Studio: the files this device has checked out (with `changed` when they differ from the version they were taken from), and any changed here with no check-out. */
  checkedOut?: { id: string; name: string; path: string; changed: boolean }[];
  unprotected?: { id: string; name: string; path: string }[];
}

export interface SyncStatus {
  /** Signed in to Google Drive and syncing. */
  connected: boolean;
  state: 'off' | 'idle' | 'syncing' | 'error' | 'confirm';
  lastSyncAt: number | null;
  /** A short human message for `error` (and sign-in problems). */
  message: string | null;
  summary: SyncSummary | null;
  /** Files a pass wanted to delete but held back for the user's go-ahead (`state: 'confirm'`). */
  pendingDeletes: string[];
  /** Goes up when files on this device changed (at most every few seconds during a long pass), so the UI knows to refresh. */
  localChanges: number;
  /** While syncing: how many of this pass's changes are done. */
  progress: { done: number; total: number } | null;
}

/** Keeping the Root Folder in step with Google Drive. Desktop and phone get the same engine (docs/sync-rules.md). */
export interface SyncApi {
  getSyncStatus(): Promise<SyncStatus>;
  /** Signs in to Google (the first time this shows Google's screens) and runs the first sync. */
  connectSync(): Promise<SyncStatus>;
  syncNow(): Promise<SyncStatus>;
  /** Runs the deletes a pass held back. */
  confirmDeletes(): Promise<SyncStatus>;
  /** Stops syncing and forgets this device's sync memory. Files stay where they are, here and in Drive. */
  disconnectSync(): Promise<void>;
  onSyncStatus(cb: (s: SyncStatus) => void): () => void;
}

/**
 * Beta reading through a Cadrel Studio. The author's side is Studio roles plus Write's Manage Beta Read (`FileLockApi`); this is the reader's:
 * joining from an invitation, the manuscripts they were given, and exchanging notes. Where it is the author's Write, `exchangeReviews` takes
 * the beta readers' notes into the project.
 */
export interface ReviewSharingApi {
  /** Exchanges notes (and, for a reader, the latest text) with the Studio for one open project. A no-op when nothing is shared. */
  exchangeReviews(project: string): Promise<{ changed: boolean; revoked: boolean; errors: string[] }>;
  /** Manuscripts a Studio's author opened to this person. */
  listShared(): Promise<SharedProject[]>;
  /** Joins a Studio from a `cadrel-reader://join` invitation and brings the first shared manuscript down into "Shared With Me". */
  joinReview(link: string, name: string): Promise<SharedProject>;
  /**
   * Cadrel Reader: an invitation link the app was opened with (a `cadrel-reader:` link clicked in a message), or null. Taking it clears it.
   */
  /** Cadrel's Read tab shows Write's window as a Beta Reader's: which one it is showing now, and when it changes. Only the Cadrel app has them. */
  getMode?(): Promise<WriteMode>;
  onMode?(cb: (mode: WriteMode) => void): () => void;
  /** Inside Cadrel a Book's front and back matter, title page and export are set on the Format page: Write asks the shell to go there. */
  goToFormat?(): Promise<void>;
  /** Shows Write (from Format), where the request left in `writeRequest` is taken up. */
  goToWrite?(): Promise<void>;
  takeInviteLink?(): Promise<string | null>;
  /** Cadrel Reader: called when an invitation link arrives while the app is already open. */
  onInviteLink?(cb: () => void): () => void;
}

/** Which optional parts of the app a platform provides, so the UI can leave out what is missing. */
export interface Capabilities {
  /** Export for KDP (`ExportApi`). */
  export: boolean;
  /** Custom title bar, in-window menu, window buttons and menu shortcuts. */
  windowChrome: boolean;
  /** Choosing any folder as the workspace, and showing items in the file manager. */
  folderPicker: boolean;
  /** Opening files handed over by double-click / "Open with". */
  launchFiles: boolean;
  /** Installed-font listing for exports. */
  fonts: boolean;
  /** Importing Word documents. */
  importDocx: boolean;
  /** Google Drive sync (`SyncApi`). */
  sync: boolean;
  /** Sharing for review (`ReviewSharingApi`); needs sync. */
  review: boolean;
  /** Updating from the latest GitHub release (`UpdateApi`). */
  update: boolean;
  /** Connecting AI reviewers (the MCP server); needs the desktop app. */
  ai: boolean;
  /** Creating and managing projects here. False inside Cadrel, where the Projects page does that and Write only opens them. */
  manageProjects: boolean;
  /**
   * Cadrel Reader: the app is only for reading projects other people shared and giving feedback on them. Every project is read-only,
   * and nothing for writing, sharing or exporting is shown.
   */
  reader?: boolean;
  /**
   * Cadrel Write on the phone, connected to a Cadrel Studio: the projects and files are the Studio's (`StudioApi`), Studios are joined by invitation
   * and switched between, and the project list is the Studio's (nothing here creates, renames or deletes a project).
   */
  studio?: boolean;
}

export interface FontUploadResult {
  added: { family: string; note: string; use: 'all' | 'print' }[];
  refused: { name: string; reason: string }[];
  /** Whether the new fonts reached the Studio's vault (null when there is no Studio vault, so they stay on this computer). */
  shared: boolean | null;
  errors: string[];
}

export const DESKTOP_CAPABILITIES: Capabilities = { export: true, windowChrome: true, folderPicker: true, launchFiles: true, fonts: true, importDocx: true, sync: true, review: true, update: true, ai: true, manageProjects: false };
/** Cadrel Reader on Windows: read what was shared with you, comment and suggest. No writing, sharing, export, import or AI. */
export const READER_CAPABILITIES: Capabilities = { export: false, windowChrome: true, folderPicker: false, launchFiles: false, fonts: false, importDocx: false, sync: true, review: true, update: true, ai: false, manageProjects: false, reader: true };
/** Cadrel Reader on the phone. */
export const READER_MOBILE_CAPABILITIES: Capabilities = { ...READER_CAPABILITIES, windowChrome: false };
/** The phone: the editor and projects, nothing desktop-specific. */
export const MOBILE_CAPABILITIES: Capabilities = { export: false, windowChrome: false, folderPicker: false, launchFiles: false, fonts: false, importDocx: false, sync: true, review: false, update: true, ai: false, manageProjects: true };

/** Cadrel Write on the phone, with the projects and files of a Cadrel Studio. Writing, no managing projects, no Drive, no export. */
export const STUDIO_MOBILE_CAPABILITIES: Capabilities = { ...MOBILE_CAPABILITIES, sync: true, review: false, manageProjects: false, studio: true };

/**
 * How a file stands for this person, where its files are kept in a Studio's vault: a file is read-only until it is checked out, edited, and
 * checked in as a new version. Only a check-in makes a version; nothing local is versioned.
 */
export type FileLock =
  /** Not under check-out here (a file the vault has not taken yet, or a place that keeps none): written as usual. */
  | { kind: 'unmanaged' }
  /** Checked in: the newest version, read-only until checked out. */
  | { kind: 'free'; version: number }
  /** Checked out by this person on this device: editable; `changed` says it differs from the version it was taken from. */
  | { kind: 'mine'; version: number; since: string; changed: boolean }
  /** Checked out by someone else, or by this person on another device: readable only. */
  | { kind: 'other'; version: number; by: string; since: string; /** The person may take the lock from them (an administrator: a lost device must not keep a file locked). */ canRelease?: boolean }
  /** Changed here without a check-out (something got round the read-only): left as it is until checked out keeping the changes. */
  | { kind: 'unprotected'; version: number | null };

export interface FileLockApi {
  state(path: string): Promise<FileLock>;
  /** Takes the file to edit it. With `keepChanges`, a file that was changed without a check-out is taken as it is. */
  checkOut(path: string, o?: { keepChanges?: boolean }): Promise<FileLock>;
  /** Saves what is in the file as a new version and gives it up. Nothing changed: it is given up and no version is made. */
  checkIn(path: string, comment?: string): Promise<FileLock>;
  /** Gives it up without a new version; the copy goes back to the newest version. */
  undoCheckOut(path: string): Promise<FileLock>;
  /** An administrator takes the lock from whoever holds it (a lost device), with a reason. Their unchecked-in work is kept aside on their device, never deleted. */
  release?(path: string, reason: string): Promise<FileLock>;
  /** Beta reading (where the file is in a Studio's vault): the chapters Beta Readers are sent. `null` when the file is not among the Studio’s files. */
  betaRead?(path: string): Promise<BetaReadState | null>;
  /** Replaces the chapters Beta Readers are sent (the chapter heading level they were ticked at, and the keys that are on). */
  setBetaRead?(path: string, level: number, chapters: string[]): Promise<BetaReadState>;
}

/** The chapters of a manuscript that Beta Readers may read: the keys switched on (every other chapter, and any added later, is off). */
export interface BetaReadState {
  level: number;
  chapters: string[];
}

/** A Studio this phone has joined. */
export interface StudioInfo {
  id: string;
  name: string;
  /** What the person is in this Studio ("Author", "Guest"…), as the Studio's server named it when they joined. */
  role: string;
  /** The name the person gave when they joined. */
  me: string;
  /** The owner's key, as XXXX-XXXX-XXXX-XXXX: what the invitation promised and the phone checks. */
  fingerprint: string;
  url: string;
  active: boolean;
}

/** Joining Studios by invitation and switching between them. Only the phone app has this (`capabilities.studio`). */
export interface StudioApi {
  list(): Promise<StudioInfo[]>;
  /** Joins from an invitation link (`cadrel://join?...`) and opens that Studio. Throws, in words, if the link is not right or the Studio is not the one it names. */
  join(link: string, yourName: string): Promise<StudioInfo>;
  /** Opens another Studio the phone has joined. */
  switchTo(id: string): Promise<void>;
  /** Forgets a Studio on this phone: its key and its copy of the files. Nothing on the Studio changes; the owner can remove the person there. */
  leave(id: string): Promise<void>;
}

/**
 * What `Workspace` (the editor's state and logic) needs: the core, plus a few desktop extras it uses when present
 * (the close guard, launch files, the folder picker, Explorer, export markers). On the phone they are simply absent.
 */
export type WorkspaceApi = CoreApi &
  Partial<Pick<DesktopApi, 'setDirtyFiles' | 'takeLaunchFiles' | 'pickFolder' | 'reveal' | 'importDocx' | 'importDocxReview' | 'importDocxApply' | 'onImportProgress'>> &
  Partial<Pick<ExportApi, 'setMarked' | 'relinkSidecar'>>;

/**
 * The full surface the renderer talks to. On the phone the `ExportApi` / `DesktopApi` parts are inert stubs and the
 * UI checks `capabilities` before showing anything that needs them.
 */
export type WriteApi = CoreApi & ExportApi & DesktopApi & SyncApi & ReviewSharingApi & UpdateApi & { capabilities: Capabilities; studio?: StudioApi; /** Check out / check in, where the files are kept in a Studio's vault. */ fileLock?: FileLockApi };

declare global {
  interface Window {
    cadrelWrite: WriteApi;
  }
}
