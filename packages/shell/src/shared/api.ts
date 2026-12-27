import type { EditionSpec } from '@cadrel/kernel';
import type { BriefKind, BriefRecord, BriefVersion, CompareRow, DataCard, FileRef, FileVersion, ApprovalRecord, DecisionRecord, EditDecisionRecord, PassRecord, QueryCounts, QueryRecord, VerificationRecord, NewApproval, NewTask, TaskPatch, TaskState, AssignmentRecord, PenName, Person, RoleRecord, Team, WorkflowDraft, WorkflowRecord, WorkflowUsage } from '@cadrel/kernel';
import type { ThemeCustom } from '@cadrel/write/src/shared/theme';
import type { ThemeSource } from './theme';
import type { Attachment, AuditFilter, AuditRow, ProfilePatch, UserProfile, AssistantJob, AssistantSkill, AssistantToken, Digest } from '@cadrel/kernel';
import type { ProjectTemplate } from '@cadrel/write/src/shared/projects';
import type { AiRemoteStatus } from '@cadrel/write/src/shared/agent/config';
import type { ArcCampaign, ArcCounts, ArcReader, BriefComp, CompSet, DateProposalRecord, DecisionWindow, ItemStatus, LaunchReview, MarketDecision, MarketFigure, MarketReport, PlanView, ReleasePlan, RequestView, TemplateItem, PreflightCheck, ReviewCrossCheck, TaskRecord, TaskStatus, TaskComment, CheckItem, TaskActivity, NotificationRecord, ProductionTemplate, ProductionBody, ProjectPlan, PlanLevel, PlannedTask, TaskTrack, ReplanProposal, ProductionPhase, PhaseView, Asset, AssetApproval, AssetReplacement, AssetUse, Concept, Feedback, FileUse, PreflightResult, PreflightRun, CanonEntry, CanonFact, CanonProposal, ContinuityCheck, ContinuityFinding, FindingCounts, NoteStatus, NoteTarget, NoteView, ProjectTree, ResolvedViewScope, ScopeLink, ViewScope } from '@cadrel/kernel';

/** What the shell's own page (rail, Home, Dashboard) can ask of the shell. Write and Market keep their own bridges. */

/** The places the rail can go. The shell draws its own pages; Write, Market and Finance are modules in their own views. */
export const PAGES = ['home', 'overview', 'mybooks', 'planner', 'editing', 'canon', 'outline', 'beta', 'art', 'matter', 'format', 'preflight', 'launch', 'files', 'projects', 'notes', 'write', 'read', 'market', 'finance', 'assistants', 'admin', 'people', 'inbox', 'profile', 'settings'] as const;
export type Page = (typeof PAGES)[number];
export type ModuleId = 'write' | 'market' | 'finance';
export const isPage = (v: unknown): v is Page => typeof v === 'string' && (PAGES as readonly string[]).includes(v);
export const isModule = (p: Page): p is ModuleId => p === 'write' || p === 'market' || p === 'finance';
/**
 * The pages inside an open Series (docs/OVERHAUL-PLAN.md): they show the Series' header with its Book tabs, follow the Series and Book in scope, and
 * have no way to another Series. Everything else is the Studio's (or, for Market, global). In the order of making a book.
 */
export const SERIES_PAGES = ['overview', 'planner', 'canon', 'outline', 'write', 'editing', 'beta', 'art', 'matter', 'format', 'preflight', 'launch', 'files', 'notes'] as const satisfies readonly Page[];
export type PaletteMode = 'go' | 'keys';
export const isSeriesPage = (p: Page): boolean => (SERIES_PAGES as readonly Page[]).includes(p);
/** Pages that belong to no Series: visited from one, its header and tools stay, as the way back. */
const PASSING: readonly Page[] = ['market', 'inbox', 'profile', 'settings'];
/** Whether the window is still in a Series on `page`, given whether it was before. */
export const inSeriesAfter = (page: Page, was: boolean): boolean => isSeriesPage(page) || (was && PASSING.includes(page));

export interface WindowInfo {
  platform: string;
  overlay: boolean;
  maximized: boolean;
  fullscreen: boolean;
}

export interface WriteProjectRow {
  name: string;
  /** The name of the stage of the project this manuscript belongs to (from its workflow); null when it has none. */
  stage: string | null;
  stageColor: string | null;
  /** Words in the project's active manuscript, or null when none has been chosen (nothing is counted then). */
  words: number | null;
  /** Words the project aims for, or null if no goal is set. */
  goalWords: number | null;
  /** Milliseconds since epoch, or null if nothing has been written. */
  lastEdited: number | null;
  archived: boolean;
}

export interface MarketCategoryRow {
  /** The category's id in Market; what a project links to. */
  key: string;
  name: string;
  listedBooks: number;
  capturedBooks: number;
  listCaptures: number;
  lastListCapture: string | null;
}

/** A snapshot of both modules for Home and Dashboard. A module that cannot answer says so instead of throwing. */
export interface Overview {
  write: { ok: boolean; root: string | null; exists: boolean; projects: WriteProjectRow[]; error: string | null };
  market: {
    ok: boolean;
    libraryRoot: string | null;
    serverRunning: boolean;
    /** Why the capture server is not running when it should be (for example the port is taken), or null. */
    serverError: string | null;
    /** The program holding the capture port when that is why the server is not running, if known. */
    portHolder: { pid: number; name: string } | null;
    port: number | null;
    categories: MarketCategoryRow[];
    queued: number;
    error: string | null;
  };
}

/** What a project's manuscript folder says about itself. */
export interface ManuscriptMeta {
  notes: string;
  archived: boolean;
  templateName: string;
  createdAt: string;
}

/** A way to start a manuscript folder: Novel, Series, Short Story, Blank, or one of the person's own. */
export interface ManuscriptTemplate {
  id: string;
  name: string;
  description: string;
}

/**
 * Creating and managing projects. This is the one place projects are made and looked after (not in Write): a project may have a
 * manuscript folder, and these keep the project and its folder in step.
 */
export interface ManageApi {
  templates(): Promise<ManuscriptTemplate[]>;
  /** A project, and with `template` its manuscript folder too. */
  /** `workflowId` is chosen here, once: the project keeps it. Without one, the default for a project (or for a subproject, when it has a parent) is used. */
  create(o: { name: string; parentId?: string | null; kind?: string; template?: string | null; workflowId?: string | null }): Promise<{ id: string; folder: string | null }>;
  addManuscript(projectId: string, template: string): Promise<string>;
  /** Gives a Project with no Books its first: the Project's manuscript folder becomes the Book's, and the Book starts in the Project's stage. */
  addFirstBook(projectId: string, name?: string): Promise<{ id: string }>;
  /** Gives a Series a folder of its own and moves its bible, characters, worldbuilding, style sheet and arc into it from the Book that holds them. */
  giveSeriesFolder(projectId: string): Promise<{ folder: string; from: { bookId: string; bookName: string; folder: string } | null; moved: string[]; kept: string[] }>;
  rename(projectId: string, name: string): Promise<void>;
  archive(projectId: string, archived: boolean): Promise<void>;
  /** Deletes the project, its subprojects and notes, and moves their manuscript folders to the recycle bin. */
  remove(projectId: string): Promise<string[]>;
  duplicate(projectId: string): Promise<string>;
  manuscript(projectId: string): Promise<{ folder: string; meta: ManuscriptMeta & { templateId: string } } | null>;
  setManuscript(projectId: string, patch: { notes?: string }): Promise<void>;
  addMissingParts(projectId: string): Promise<string[]>;
  /** Opens the project's manuscript folder in Write, and with `file` (a path inside it) that file. */
  open(projectId: string, file?: string): Promise<void>;
  /** Show the folder in the file manager. */
  reveal(projectId: string): Promise<void>;
  unfiled(): Promise<{ projects: { name: string }[]; folders: { name: string }[] }>;
  adopt(folderName: string, parentId?: string | null): Promise<string>;
}

/** Everything the Projects and Notes pages need, in one read. */
export interface StudioState {
  tree: ProjectTree;
  /** Studio notes and the notes in Write's manuscripts, newest first; deleted ones left out. */
  notes: NoteView[];
  /** Who a note written here is by. */
  author: string;
  /** Open notes per project id, counting its subprojects too. Projects with none are absent. */
  openByProject: Record<string, number>;
}

export interface StudioApi {
  state(): Promise<StudioState>;
  createProject(o: { name: string; parentId?: string | null; kind?: string }): Promise<{ id: string }>;
  updateProject(id: string, change: { name?: string; kind?: string }): Promise<void>;
  moveProject(id: string, parentId: string | null, index?: number): Promise<void>;
  archiveProject(id: string, archived: boolean): Promise<void>;
  /** Returns the ids that were removed. Subprojects go too only with `cascade`. */
  deleteProject(id: string, cascade: boolean): Promise<string[]>;
  link(projectId: string, module: string, ref: string): Promise<void>;
  /** From every project, or from `projectId` only (a Market category can belong to several). */
  unlink(module: string, ref: string, projectId?: string): Promise<void>;
  addNote(o: { projectId: string | null; body: string; target?: NoteTarget | null; category?: string; pinned?: boolean }): Promise<{ id: string }>;
  setNoteStatus(id: string, status: NoteStatus): Promise<void>;
  replyToNote(id: string, body: string): Promise<void>;
  deleteNote(id: string): Promise<void>;
}

export interface ShellInfo {
  version: string;
  electron: string;
  platform: string;
}

export interface ThemeState {
  source: ThemeSource;
  custom?: ThemeCustom;
}

/** The signed-in person: their profile, and the name that goes on what they write. */
export interface UserView {
  profile: UserProfile;
  /** The name notes are written under: the profile's display name, or the Windows user name until one is set. */
  name: string;
  nameIsDefault: boolean;
  /** Attached files whose copy has gone missing or changed on disk. */
  problems: { id: string; name: string; problem: 'missing' | 'changed' }[];
}

export interface UserApi {
  get(): Promise<UserView>;
  update(patch: ProfilePatch): Promise<UserView>;
  /** Opens the file picker and attaches what is chosen; null if cancelled. */
  attach(): Promise<UserView | null>;
  /** Attaches dropped files (the page passes the File objects; the bridge turns them into paths). */
  attachDropped(files: File[]): Promise<UserView>;
  editAttachment(id: string, patch: { note?: string; name?: string; assistant?: boolean }): Promise<UserView>;
  /** Opens a picker for a picture, keeps it with the person's files and makes it their photo; null if cancelled. */
  chooseAvatar(): Promise<UserView | null>;
  /** Saves a copy of an attached file where the person chooses; false if cancelled. */
  download(id: string): Promise<boolean>;
  removeAttachment(id: string): Promise<UserView>;
  setAvatar(id: string | null): Promise<UserView>;
  open(id: string): Promise<void>;
  reveal(id: string): Promise<void>;
  /** The photo as a small data URL, or null. */
  avatar(): Promise<string | null>;
  onChange(cb: (v: UserView) => void): () => void;
}

export type { Attachment };

/** Settings → MCP: the things an AI tool may do to a person's documents. */
export interface McpAccess {
  /** Make new files in projects (never replacing one). */
  createFiles: boolean;
  /** Change the text of existing files. */
  editFiles: boolean;
  /** Send keyword suggestions into Market's Keywords tab, for the person to review. */
  suggestKeywords: boolean;
}

/** Where everything lives, for the Settings page. */
export interface AppFolders {
  /** This Studio's folder inside the Cadrel folder; Projects, Write and Market are inside it. */
  studioFolder: string;
  studioName: string;
  /** A move of the Cadrel folder waiting for the next start (nothing may be open while it moves), and the last move that failed. */
  pendingCadrelMove: string | null;
  moveError: string | null;
  /** The Cadrel folder: where the working folders below default to. */
  cadrelFolder: string;
  /** False when the person has put it somewhere of their own. */
  cadrelFolderIsDefault: boolean;
  /** Where project folders are made and kept. */
  projectsFolder: string;
  /** True when it is a choice of its own, not <Cadrel folder>/Projects. */
  projectsIsCustom: boolean;
  /** Write's own folder. */
  writeFolder: string;
  writeIsCustom: boolean;
  marketLibrary: string | null;
  marketIsCustom: boolean;
  studioFile: string;
  settingsFolder: string;
}

export type FolderKey = 'cadrel' | 'projects' | 'write' | 'market';

/** What administrators govern for the whole studio. Anyone can read it (creating a project needs the templates); only an administrator can change it. */
export interface AdminView {
  isAdmin: boolean;
  role: 'owner' | 'admin' | 'member';
  templates: ProjectTemplate[];
  defaultTemplateId: string;
}

export interface AdminApi {
  get(): Promise<AdminView>;
  save(change: { templates: ProjectTemplate[]; defaultTemplateId: string }): Promise<AdminView>;
  /** For the font pickers in the template editor. */
  fonts(): Promise<string[]>;
  fontPreview(family: string): Promise<string | null>;
}

/** How an AI app connects to Cadrel: one server for Write and Market. */
export interface AssistantsView {
  /** False when this build has no AI server. */
  available: boolean;
  /** The folder the assistant reads manuscripts from. */
  projectsFolder: string;
  claudeDesktop: string;
  claudeCode: string;
  codex: string;
  remote: AiRemoteStatus | null;
}

export interface AssistantsApi {
  get(): Promise<AssistantsView>;
  /** Saves the AI Kit (the Claude extension, the editing skills, the server, the steps) into Downloads and shows it; resolves to the folder. */
  saveKit(): Promise<string>;
  /** Saves just the Claude Desktop extension (Cadrel.mcpb) into Downloads and shows it; resolves to the file. */
  saveExtension(): Promise<string>;
  /** Saves the Market capture extension (a .zip, for Chrome's "Load unpacked" once unzipped) into Downloads and shows it; resolves to the file. */
  saveChromeExtension(): Promise<string>;
  setRemote(on: boolean): Promise<AiRemoteStatus>;
  resetRemoteToken(): Promise<AiRemoteStatus>;
}

export interface UpdateStatus {
  current: string;
  /** 'dev' builds follow development releases only; 'stable' follows stable ones. */
  channel: 'dev' | 'stable';
  latest: string | null;
  available: boolean;
  notes: string;
  pageUrl: string;
  /** Windows installers only; elsewhere the update is a download link. */
  canInstall: boolean;
  /** Why it could not check (offline, no release yet), in a sentence. */
  error: string | null;
}

export interface UpdateApi {
  check(): Promise<UpdateStatus>;
  /** Downloads, verifies and runs the installer; the app closes to let it. */
  install(): Promise<void>;
  onProgress(cb: (p: { received: number; total: number }) => void): () => void;
  /** The last check's answer without asking again (null before the first). */
  last(): Promise<UpdateStatus | null>;
  onAvailable(cb: (s: UpdateStatus) => void): () => void;
}

/** Where a Studio stands. 'local' is the one-person Studio on this computer (no server). */
export type StudioStatus = 'local' | 'not-provisioned' | 'provisioning' | 'ready' | 'error';

/** A Studio this Cadrel knows about: one the person owns (created here), or one they were invited to. */
export interface StudioEntry {
  id: string;
  name: string;
  role: 'owner' | 'member';
  status: StudioStatus;
  /** The Studio's address once it exists. */
  url: string | null;
  /** The owner's Cloudflare account (owners only). Shown masked; the API token is never kept. */
  accountId: string | null;
  createdAt: string;
  /** The last thing worth telling the person about this Studio, in a sentence. */
  note: string | null;
  /** The folder inside the Cadrel folder that holds this Studio's work: <Cadrel>/<this>/{Projects,Write,Market}. Fixed when the Studio is made. */
  folderName: string;
  /** What the person is in a Studio they were invited to (a role key); null for a Studio they own. */
  memberRole: string | null;
  /** The owner's key fingerprint: what an invitation is checked against. */
  fingerprint: string | null;
  /** Their Cloudflare API token is kept on this computer (encrypted) for upgrades. */
  tokenKept: boolean;
  /** What was built in the owner's Cloudflare account, so a build that stopped can be finished and an upgrade knows where to go. */
  resources: { worker: string; d1Id: string | null; d1Name: string; bucket: string } | null;
  /** The versions the Studio's server last reported, and the ones in this app; an upgrade is offered when the app's are newer. */
  server: { api: number; schema: number; revision?: number } | null;
  /** The address this Studio's server emails invitations from, once the owner has turned that on (and the server was uploaded with the email binding); otherwise null. */
  mailFrom: string | null;
  /** The Studio's records (people, roles, catalogue, work, files) are on its server and this computer uses them there. Always so for a Studio the person joined. */
  recordsOnServer: boolean;
}

/** One person in a Studio, as the owner sees them. */
export interface StudioMember {
  id: string;
  name: string;
  role: string;
  /** The person in the Studio's people this member is, when they joined with an invitation made for a person. */
  personId?: string | null;
  joinedAt: string;
  revokedAt: string | null;
}

export interface StudioInvite {
  id: string;
  role: string;
  /** The person the invitation was made for (a roleless one has no role of its own). */
  personId?: string | null;
  label: string;
  expiresAt: string;
}

/** A device (a phone) the owner linked to a Studio. */
export interface StudioDevice {
  id: string;
  label: string;
  linkedAt: string;
}

/** What the Studio's own server says about itself, when it can be reached. */
export interface StudioPeople {
  reachable: boolean;
  error: string | null;
  members: StudioMember[];
  invites: StudioInvite[];
}

export interface StudiosView {
  /** The Studio Manager (Settings → Server) is switched on. Off until an administrator turns it on. */
  managerEnabled: boolean;
  activeId: string;
  studios: StudioEntry[];
  /** The active Studio has its data here and now. False for one that is not provisioned or not connected: the pages say so instead of showing another Studio's data. */
  connected: boolean;
}

export interface StudiosApi {
  get(): Promise<StudiosView>;
  /** Switch to another Studio (anyone). */
  setActive(id: string): Promise<StudiosView>;
  onChange(cb: (v: StudiosView) => void): () => void;
  // The rest are the Studio Manager's: administrators only.
  enableManager(on: boolean): Promise<StudiosView>;
  create(name: string): Promise<StudiosView>;
  rename(id: string, name: string): Promise<StudiosView>;
  /** Forget a Studio on this computer. A provisioned Studio's data stays where it is in Cloudflare. */
  remove(id: string): Promise<StudiosView>;
  /**
   * Builds the Studio in the owner's Cloudflare account (a Worker, a D1 database and an R2 bucket of its own), or finishes a build that stopped.
   * The token is used for this and dropped, unless `keepToken` asks to keep it (encrypted on this computer) for upgrades.
   */
  provision(id: string, details: { accountId: string; apiToken: string; keepToken?: boolean }): Promise<StudiosView>;
  /** Puts a Worker upgrade (the version in this app) on a built Studio. Uses the kept token, or the one given. */
  upgrade(id: string, apiToken?: string): Promise<StudiosView>;
  forgetToken(id: string): Promise<StudiosView>;
  /** Who is in the Studio and what invitations are open (owner only; asks the Studio's server). */
  people(id: string): Promise<StudioPeople>;
  /** `projectId` gives the role on that one project only (a guest's one book); `days` ends it after that long. */
  createInvite(id: string, invite: { role: string; label: string; projectId?: string | null; days?: number | null }): Promise<{ link: string; expiresAt: string }>;
  /** An invitation for a person with no role: they see nothing until given one, per project, in Cadrel. `opens` is the app the link opens. */
  invitePerson(id: string, who: { personId?: string; name?: string; email?: string; opens: 'studio' | 'reader' }): Promise<{ link: string; expiresAt: string; personId: string }>;
  /** Turns the Studio's own invitation email on (from this address) or off (null): the server is uploaded again, with or without the email binding. The address must be on a domain onboarded in Cloudflare Email Service. */
  setMail(id: string, mail: { from: string | null; token?: string }): Promise<StudiosView>;
  /** Has the Studio's server email an invitation made with `invitePerson`, to the address on the person's record. */
  sendInviteEmail(id: string, mail: { link: string; senderName?: string }): Promise<{ to: string }>;
  /** Opens the person's mail app with an email that carries the invitation link (nothing is sent until they press Send). */
  emailInvite(id: string, mail: { to: string; link: string }): Promise<void>;
  /** Saves the Studio's records as they are on its server to a file the owner chooses (null if cancelled). */
  backupServer(id: string): Promise<{ file: string; rows: number; bytes: number } | null>;
  /** Replaces the server's records with a saved copy (null if cancelled). Cadrel restarts. */
  restoreServer(id: string): Promise<{ rows: number } | null>;
  /** Moves the Studio in use to its server: its records, the vault's files and its projects. Cadrel restarts into it. */
  moveRecords(id: string): Promise<{ rows: number; files: number; missing: string[]; view: StudiosView }>;
  /** A one-hour, one-use link that signs the owner's phone in as the owner. Shown once. */
  linkDevice(id: string, label: string): Promise<{ link: string; expiresAt: string }>;
  /** The owner's own devices that are linked to this Studio. */
  devices(id: string): Promise<StudioDevice[]>;
  removeDevice(id: string, deviceId: string): Promise<StudioDevice[]>;
  revokeInvite(id: string, inviteId: string): Promise<StudioPeople>;
  removeMember(id: string, memberId: string): Promise<StudioPeople>;
  /** Accepts an invitation link someone sent: checks the Studio is the one named, joins it and adds it to this computer's list. */
  join(link: string, details: { yourName: string; studioName?: string }): Promise<StudiosView>;
}

/** What a backup holds, read (and checked) before anything is restored. */
export interface BackupSummary {
  file: string;
  studioName: string;
  created: string;
  app: string;
  /** Project folder names in the backup. */
  projects: string[];
  files: number;
}

/** A project found in an MDEdit folder, with what importing it would do. */
export interface MdeditCandidate {
  source: string;
  name: string;
  asName: string;
  files: number;
  bytes: number;
  chapterFiles: number;
  hasGoal: boolean;
  reviewFiles: number;
  editedMarks: number;
  alreadyImportedAs: string | null;
  notCarried: string[];
}

/** Backing up the Studio, restoring from a backup, and bringing projects over from MDEdit. Every picker is a dialog the page cannot fill in itself. */
export interface BackupApi {
  /** Asks where to save, then backs up this Studio's data and project folders (all projects, or just the ones named). Null if cancelled. */
  make(o?: { projects?: string[] }): Promise<{ file: string; files: number; bytes: number } | null>;
  /** Asks for a backup file and checks it. Null if cancelled. */
  inspect(): Promise<BackupSummary | null>;
  /** Puts one project of a checked backup into this Studio's Projects folder, under a free name, and in the project tree. */
  restoreProject(file: string, project: string, parentId?: string | null): Promise<{ id: string; name: string }>;
  /** Restores a whole backup as a new Studio on this computer (nothing here is overwritten); switch to it from the Studio menu. */
  restoreAsStudio(file: string, name: string): Promise<StudiosView>;
  /** Asks for an MDEdit project folder, or a Root Folder holding several, and previews each project in it. Null if cancelled. */
  findMdedit(): Promise<MdeditCandidate[] | null>;
  /** Copies one previewed project into this Studio as a Cadrel project. The MDEdit original is not touched. */
  importMdedit(source: string, o?: { asNewCopy?: boolean; parentId?: string | null }): Promise<{ id: string; name: string }>;
}

/** One published book in the My Books list. `money` is null when the person's role may not see Finance's figures (not zero: absent). */
export type BookField = 'title' | 'subtitle' | 'author';
/** A Book's details as its Overview shows them: the master values, and where a manuscript's settings say something else. */
export interface BookRecordView {
  available: boolean;
  /** The Book has its entry in the catalogue (My Books). */
  linked: boolean;
  title: string;
  subtitle: string;
  author: string;
  series: { name: string; number: number | null } | null;
  authors: string[];
  editions: { id: string; format: string; isbn: string | null; asin: string | null; price: number | null; currency: string; publishedOn: string | null }[];
  conflicts: { field: BookField; values: { from: string; value: string }[] }[];
  matches: { bookId: string; title: string; author: string }[];
}
export interface BookRecordApi {
  get(projectId: string): Promise<BookRecordView>;
  save(projectId: string, patch: Partial<Record<BookField, string>>): Promise<BookRecordView>;
  link(projectId: string, bookId: string): Promise<BookRecordView>;
  /** One format's numbers: ISBN, ASIN, price and the day it was published. An empty string clears one. */
  saveEdition(projectId: string, editionId: string, patch: EditionNumbers): Promise<BookRecordView>;
  /** What the book's Write folder holds of its details: the target length and the language. */
  plan(projectId: string): Promise<BookPlan>;
  savePlan(projectId: string, patch: Partial<Pick<BookPlan, 'targetWords' | 'language'>>): Promise<BookPlan>;
}
export interface BookPlan {
  /** The Write folder, or null: then neither can be set yet. */
  folder: string | null;
  targetWords: number | null;
  language: string;
}
export interface EditionNumbers {
  isbn?: string;
  asin?: string;
  price?: string;
  publishedOn?: string;
}

export interface MyBookRow {
  asin: string;
  title: string;
  penNames: string[];
  authors: string[];
  captured: boolean;
  overallRank: number | null;
  listRank: number | null;
  kindlePrice: number | null;
  ratingValue: number | null;
  ratingCount: number | null;
  money: null | { paidUnits: number; kenpPages: number; lastSaleDay: string | null; lastMonth: string | null; lastMonthUsd: number | null; lastMonthState: 'final' | 'estimated' | 'pending' | null };
}

export interface MyBooksList {
  /** False until Market has a library: there is nothing to list. */
  available: boolean;
  books: MyBookRow[];
  /** Whether Finance's figures are shown at all to this person. */
  financeVisible: boolean;
}

/** One format of a book in the catalogue. The ASIN is the join to Market and Finance. */
export interface CatalogueEdition { id: string; format: string; asin: string | null; isbn: string | null; price: number | null; currency: string; publishedOn: string | null }
/** A book in the catalogue, with its project's stage and progress and (when it has an ASIN Market knows) its listing and money. */
export interface CatalogueBookRow {
  bookId: string;
  title: string;
  subtitle: string;
  penName: string;
  seriesId: string | null;
  seriesName: string | null;
  position: number | null;
  editions: CatalogueEdition[];
  /** The ASIN that stands for the book in Market and Finance; null until an edition has one. */
  asin: string | null;
  market: MyBookRow | null;
  projectId: string | null;
  projectName: string | null;
  stage: string | null;
  stageColor: string | null;
  /** The kind of the stage (start, active, review, done, hold), so a gate or a count can tell a finished book from one in production. */
  stageCategory: string | null;
  words: number | null;
  goalWords: number | null;
}
export interface CatalogueList {
  /** False where this computer holds no records for the Studio: the page falls back to Market's list. */
  available: boolean;
  reason?: string;
  marketAvailable: boolean;
  financeVisible: boolean;
  may: { create: boolean; edit: boolean; archive: boolean };
  series: { id: string; name: string }[];
  books: CatalogueBookRow[];
  /** Books Market knows as yours that the catalogue does not have yet. */
  unlisted: { asin: string; title: string; penNames: string[] }[];
  /** Projects a book could be linked to (live and not linked to a book yet). */
  projects: { id: string; name: string }[];
}
export interface CatalogueDetail {
  book: CatalogueBookRow;
  series: { id: string; name: string }[];
  projects: { id: string; name: string }[];
  may: CatalogueList['may'];
}

/** Everything about one published book, assembled from Market and (for roles that may see it) Finance. Nothing is stored here. */
export interface BookPage {
  asin: string;
  title: string;
  penNames: string[];
  authors: string[];
  cover: string | null;
  source: 'report' | 'manual';
  addedAt: string;
  market: {
    captured: boolean;
    lastCaptured: string | null;
    overallRank: number | null;
    listRank: number | null;
    listCategory: string | null;
    kindlePrice: number | null;
    ratingValue: number | null;
    ratingCount: number | null;
    text: 'manuscript' | 'sample' | null;
    history: { capturedAt: string; price: number | null; rank: number | null; ratings: number | null }[];
    categories: { key: string; name: string }[];
  };
  /** Null when the person's role does not include royalties: the sections are left out, not shown empty. */
  finance: null | {
    hasData: boolean;
    paidUnits: number;
    kenpPages: number;
    firstSaleDay: string | null;
    lastSaleDay: string | null;
    /** Newest first. `state` says whether KDP has reported the month (final), it rests on an estimated KENP rate, or it is not in yet. */
    months: { month: string; usd: number; units: number; pages: number; state: 'final' | 'estimated' | 'pending' }[];
    totalUsd: number;
    /** The part of `totalUsd` that rests on estimates. */
    estimatedUsd: number;
    split: { fromMonth: string; shares: { name: string; pct: number }[] } | null;
    payees: string[];
    /** The KDP payments this book is in, newest first, with the book's part of each. `reconciled` is false until a payment report is imported. */
    payments: {
      reconciled: boolean;
      items: { number: string; paidOn: string; scheduled: boolean; allocated: boolean; changed: boolean; paymentNet: number; net: number }[];
      totalNet: number;
      awaitingUsd: number;
    };
  };
}

export interface BookSaveResult {
  /** The folder the files went into. */
  folder: string;
  files: string[];
}

/** My Books: the portal for a published book. It reads Market and Finance and saves through their own generators; it keeps no data. */
export interface MyBooksApi {
  /** The catalogue's books with Market and Finance joined by ASIN. Where this computer has no records, `available` is false and `list()` is the fallback. */
  catalogue(): Promise<CatalogueList>;
  catalogueBook(bookId: string): Promise<CatalogueDetail | null>;
  createBook(i: { title: string; subtitle?: string; penName?: string; seriesId?: string | null; position?: number | null }): Promise<{ id: string }>;
  createSeries(i: { name: string; description?: string }): Promise<{ id: string; name: string }>;
  updateBook(id: string, patch: { title?: string; subtitle?: string; penName?: string }): Promise<unknown>;
  moveBook(id: string, seriesId: string | null, position?: number | null): Promise<unknown>;
  addEdition(bookId: string, i: { format: string; asin?: string | null; isbn?: string | null; price?: number | null; currency?: string; publishedOn?: string | null }): Promise<unknown>;
  updateEdition(id: string, patch: { asin?: string | null; isbn?: string | null; price?: number | null; currency?: string; publishedOn?: string | null }): Promise<unknown>;
  archiveBook(id: string): Promise<void>;
  /** Deletes a book added by mistake from the catalogue and from Market and Finance, leaving no trace of it (the project it was made in stays). */
  deleteBook(id: string): Promise<{ asins: string[] }>;
  /** Links the book to the project it is made in (or unlinks with null). */
  linkProject(bookId: string, projectId: string | null): Promise<void>;
  /** Adds books Market knows as yours to the catalogue. */
  addFromMarket(asins: string[]): Promise<{ added: string[]; skipped: { asin: string; reason: string }[] }>;
  list(): Promise<MyBooksList>;
  book(asin: string): Promise<BookPage | null>;
  /** Publishes the figures that changed to the Studio, so the authors of the books see what they earned. Only where the Studio has a server and the role manages royalties. */
  publishFigures(): Promise<{ sent: boolean; published?: number; unchanged?: number; message: string }>;
  /** Asks for a folder, then saves the Market exports for the categories this book is listed in. Null if cancelled. */
  saveMarket(asin: string): Promise<BookSaveResult | null>;
  /** Asks for a folder, then saves this book's earnings and the statements of the authors on it (CSV and PDF). Null if cancelled, or refused when the role may not see Finance. */
  saveFinance(asin: string, o?: { months?: number }): Promise<BookSaveResult | null>;
  /** Everything the two above save, in one folder for this book. */
  saveAll(asin: string, o?: { months?: number }): Promise<BookSaveResult | null>;
  /** Opens the book's page on Amazon in the browser, where it can be captured with the extension. */
  openOnAmazon(asin: string): Promise<void>;
  /** Shows the book in Market's Library, or on its own page in Finance (only for roles that may see Finance). */
  openIn(module: 'market' | 'finance', asin: string): Promise<void>;
}

/** The studio's people, teams, roles and who holds what, as the Admin page shows them. `may` is what the person using the app may change. */
export type PeopleState =
  | { available: false; reason: string }
  | {
      available: true;
      /** The person using this computer. */
      me: string;
      /** The Studio's id: the scope of a studio-wide role. */
      studioId: string;
      people: Person[];
      deactivated: Person[];
      teams: Team[];
      penNames: PenName[];
      roles: RoleRecord[];
      assignments: AssignmentRecord[];
      /** Capabilities a newer version added that no administrator has placed or acknowledged yet. */
      review: string[];
      may: { people: boolean; teams: boolean; roles: boolean; audit: boolean };
    };

/** Every change goes through the permission-checked service as the person using the app; a refusal comes back as its reason in words. */
export interface PeopleApi {
  state(): Promise<PeopleState>;
  createPerson(i: { name: string; email?: string | null; kind?: string }): Promise<Person>;
  updatePerson(id: string, patch: { name?: string; email?: string | null; kind?: string }): Promise<Person>;
  setPersonActive(id: string, active: boolean): Promise<Person>;
  createPenName(i: { displayName: string; personIds?: string[] }): Promise<PenName>;
  setPenNamePeople(id: string, personIds: string[]): Promise<PenName>;
  createTeam(name: string): Promise<Team>;
  renameTeam(id: string, name: string): Promise<Team>;
  setTeamMember(teamId: string, personId: string, member: boolean): Promise<Team>;
  deleteTeam(id: string): Promise<void>;
  createRole(i: { name: string; description?: string; capabilities?: string[]; copyFrom?: string }): Promise<RoleRecord>;
  updateRole(id: string, patch: { name?: string; description?: string; capabilities?: string[] }): Promise<RoleRecord>;
  resetRole(id: string): Promise<RoleRecord>;
  /** A role that is still assigned needs `replacementId`: its people are moved to that role. */
  deleteRole(id: string, replacementId?: string): Promise<void>;
  acknowledgeCapabilities(caps: string[]): Promise<void>;
  grant(i: { subject: { kind: 'person' | 'team'; id: string }; roleId: string; scope: { kind: 'studio' | 'project' | 'file'; id: string }; expiresAt?: string | null }): Promise<AssignmentRecord>;
  revoke(id: string): Promise<void>;
  setExpiry(id: string, expiresAt: string | null): Promise<AssignmentRecord>;
  /** The audit log, newest first (needs `audit.read`): People & access → Audit. */
  audit(f?: AuditFilter): Promise<AuditRow[]>;
  /** Why this person can or cannot do something at the studio, or on one project. */
  explainAccess(personId: string, capability: string, projectId?: string | null): Promise<{ allowed: boolean; reason: string }>;
  /** Every capability the person holds at the studio, or on one project when `projectId` is given (`*` means all). */
  effectiveCapabilities(personId: string, projectId?: string | null): Promise<string[]>;
  /** The projects a person can see: those they are assigned to (and the Projects above an assigned Book, shown as containers), or all of them. */
  visibleProjects(personId: string): Promise<{ all: boolean; assigned: string[]; context: string[] }>;
}

/** The Studio's security policy (People & access → Security): the few rules the Studio itself enforces. */
export type PolicyState =
  | { available: false; reason: string }
  | {
      available: true;
      policy: { inviteDays: number; guestDays: number | null; staleCheckoutDays: number; assistantEnabled: boolean };
      /** Whether this person may change it (`studio.settings`). Everyone may read it. */
      may: boolean;
      limits: { inviteDays: { min: number; max: number }; guestDays: { min: number; max: number }; staleCheckoutDays: { min: number; max: number } };
    };
export interface PolicyApi {
  state(): Promise<PolicyState>;
  /** Changes the fields given and leaves the rest; refuses a value outside its limits and says why. */
  set(change: Partial<Extract<PolicyState, { available: true }>['policy']>): Promise<PolicyState>;
}

/** The workflows an administrator builds: the stages a book moves through and the gates between them. */
export type WorkflowState =
  | { available: false; reason: string }
  | {
      available: true;
      workflows: WorkflowRecord[];
      /** How many projects use each workflow, and how many are in each of its stages. */
      usage: Record<string, WorkflowUsage>;
      /** The roles a gate can name. */
      roles: { id: string; name: string }[];
      /** May the person using the app build workflows? Everyone may read them. */
      may: boolean;
    };

export interface WorkflowApi {
  state(): Promise<WorkflowState>;
  /** A blank workflow, or a copy of `copyFrom`. It is not the default until `setDefault`. */
  create(i: { name: string; description?: string; copyFrom?: string }): Promise<WorkflowRecord>;
  /** Saves the whole definition (stages, moves, gates). Dropping a stage that has projects in it needs `moveProjects` to say where they go. */
  save(id: string, draft: WorkflowDraft): Promise<WorkflowRecord>;
  /** Makes it the default for new projects, new subprojects, or both (the default when `levels` is left out). */
  setDefault(id: string, levels?: ('project' | 'subproject')[]): Promise<WorkflowRecord>;
  delete(id: string): Promise<void>;
}

/** Tasks, deadlines, approvals and decisions on a project and its subprojects, each labelled with the project it is on. */
export type OnProject<T> = T & { projectName: string };
export type WorkState =
  | { available: false; reason: string }
  | {
      available: true;
      me: string;
      people: { id: string; name: string }[];
      /** The people a task or sign-off on this project may be given to: those assigned to it. */
      assignable: { id: string; name: string }[];
      /** What the person using the app may do with work: task.edit (their own), task.assign (hand work over), task.manage (anyone's). */
      may: { edit: boolean; assign: boolean; manage: boolean };
      tasks: OnProject<TaskRecord>[];
      approvals: OnProject<ApprovalRecord>[];
      decisions: OnProject<Omit<DecisionRecord, 'projectId'> & { projectId: string | null }>[];
      /** The sign-off labels the project stands approved under now. */
      approved: string[];
    };
/** One editorial pass as the Editing page lists it. */
export interface EditingPassRow extends PassRecord {
  projectName: string;
  editorName: string;
  /** Items of each state in the pass. */
  counts: QueryCounts;
  /** Queries the author has not answered yet. */
  unanswered: number;
  /** Suggestions that have no decision yet. */
  undecided: number;
  /** What this person can do next on it, or null when nothing waits on them. */
  next: 'start' | 'deliver' | 'answer' | 'respond' | 'close' | null;
}
export type EditingState =
  | { available: false; reason: string }
  | {
      available: true;
      me: string;
      /** What this person may do on editorial passes anywhere (a role given on one book counts). */
      may: { run: boolean; assign: boolean; respond: boolean; approve: boolean };
      passes: EditingPassRow[];
      /** When the records are on the Studio's server: answers waiting to be sent, ones it turned down, and whether it could not be reached. */
      offline: { away: boolean; pending: number; refused: { id: string; call: 'answer' | 'decide'; queryId: string; error: string; response?: string; queuedAt: string }[] } | null;
    };
/** An item in a pass with the author's decision on it and what the check of the revision found. */
export interface EditingItem extends QueryRecord {
  decision: EditDecisionRecord | null;
  verified: VerificationRecord | null;
}
export type EditingPassState =
  | { available: false; reason: string }
  | { available: true; pass: EditingPassRow; items: EditingItem[]; may: { run: boolean; assign: boolean; respond: boolean; approve: boolean }; me: string; people: { id: string; name: string }[] };
/** What planning a pass can choose from: the projects the person may plan in, the manuscripts in the vault, and (once a project is chosen) who can edit it and the edit briefs it has. */
export type EditingPlanning =
  | { available: false; reason: string }
  | {
      available: true;
      projects: { id: string; name: string }[];
      files: { fileId: string; path: string; version: number }[];
      editors: { id: string; name: string }[];
      briefs: { id: string; title: string; version: number }[];
    };
export interface NewEditingPass {
  projectId: string;
  kind: PassRecord['kind'];
  fileId: string;
  editorId: string;
  /** The version to cover; the newest when left out. */
  fileVersion?: number;
  briefId?: string | null;
  title?: string;
}
/** An item the editor raises by selecting text: `start` and `end` are character offsets into the version's text. Without them it is a point about the whole pass. */
export interface NewEditingItem {
  kind: QueryRecord['kind'];
  start?: number;
  end?: number;
  body?: string;
  replacement?: string;
  category?: string;
}
/** The text of the version a pass covers, for reading it and for selecting passages. */
export interface EditingText {
  file: string | null;
  version: number;
  text: string;
}
/** A later version of the manuscript: what a pass can be compared with and checked against. */
export interface EditingLaterVersion {
  n: number;
  author: string;
  createdAt: string;
  comment: string;
}
/** Two versions side by side. Long runs of unchanged paragraphs are one `skip` row, with a paragraph of context kept either side of a change. */
export type EditingCompareRow = CompareRow | { kind: 'skip'; count: number };
export interface EditingCompare {
  from: number;
  to: number;
  rows: EditingCompareRow[];
  stats: { same: number; added: number; removed: number; changed: number; wordsAdded: number; wordsRemoved: number };
}
/** A book's briefs: the manuscript brief and the edit briefs, each with its newest text. */
export type EditingBriefs =
  | { available: false; reason: string }
  | { available: true; may: { manuscript: boolean; edit: boolean }; briefs: BriefRecord[]; people: { id: string; name: string }[] };
/** The changes the Editing page may ask for, by name. */
export type EditingCall = 'start' | 'deliver' | 'respond' | 'close' | 'cancel' | 'answer' | 'decide' | 'resolve' | 'withdraw';
/** What waits on the person using the app, across projects. */
export interface MineState {
  available: boolean;
  tasks: OnProject<TaskRecord>[];
  approvals: OnProject<ApprovalRecord>[];
  /** Tasks In review that name this person as their reviewer. */
  reviews: OnProject<TaskRecord>[];
}
/** The files of the Studio: the working folder, and every file's state for this person on this computer. */
export type VaultState =
  | { available: false; reason: string }
  | {
      available: true;
      /** The Studio's server cannot be reached: the list is what was last known, and anything that changes the vault has to wait. */
      offline?: boolean;
      dir: string;
      machine: string;
      me: string;
      people: { id: string; name: string }[];
      may: { force: boolean };
      /** Deleted files, newest first; each can be restored. */
      removed: { id: string; path: string; by: string; at: string }[];
      /** Pairs left by the old rename fault: the same contents in one Series, `stale` never changed since it was added. */
      duplicates: { keep: string; stale: string }[];
      /** Days after which a check-out is flagged as stale (the Studio's security policy). Nothing is ever released because of it. */
      staleDays: number;
      entries: {
        path: string;
        kind: 'manuscript' | 'asset';
        fileId: string | null;
        status: 'untracked' | 'not-local' | 'latest' | 'out-of-date' | 'checked-out-by-me' | 'checked-out-by-other' | 'modified-unprotected' | 'missing';
        version: number | null;
        localVersion: number | null;
        modified: boolean;
        lock: { personId: string; machine: string; since: string } | null;
        size: number | null;
        state: string | null;
      }[];
      /** Lock removals found on this computer just now: the unsaved copy was kept aside (`savedAs`, null if there was nothing unsaved). */
      kept: { path: string; savedAs: string | null; removedBy: string; reason: string }[];
      /** Every copy kept aside on this computer. */
      orphans: { path: string; savedAs: string; removedBy: string; removedAt: string; reason: string; version: number }[];
      /** How the Projects folder and the Studio are keeping in step (files are saved to the Studio automatically). */
      sync: VaultSyncStatus | null;
      /** The projects whose files are listed, for the project filter: the folder (the first part of every path in it) and the name to show. */
      projects: { folder: string; name: string }[];
      /** The paths (from the Projects folder) of the files set as manuscripts in their project, the active manuscript included. */
      manuscripts: string[];
    };
/** What the automatic saving of the Projects folder is doing and has done. */
export interface VaultSyncStatus {
  state: 'off' | 'idle' | 'syncing' | 'offline' | 'error';
  lastAt: number | null;
  message: string | null;
  summary: { added: number; received: number; unprotected: string[]; notesMerged: number; conflicts: { path: string; savedAs: string }[]; held: string[]; tooLarge: string[]; errors: { path: string; message: string }[] } | null;
}
export interface VaultApi {
  state(): Promise<VaultState>;
  /** Saves what changed in the Projects folder to the Studio and brings in what changed there, now. */
  syncNow(): Promise<VaultSyncStatus>;
  /** Puts a file from the working folder into the vault as its first version. */
  add(path: string, comment?: string): Promise<void>;
  /** Sets a file as a manuscript of its project, or takes it back out (the same setting Write's right-click menu changes). */
  setManuscript(path: string, on: boolean): Promise<void>;
  /** Takes a file to edit it (nobody else can then). With `keepChanges`, a file that was changed without a check-out is taken as it is. */
  checkOut(path: string, o?: { keepChanges?: boolean }): Promise<void>;
  /** Saves the file as a new version and releases it; nothing changed means it is released with no new version. */
  checkIn(path: string, comment?: string): Promise<{ unchanged: boolean }>;
  undoCheckOut(path: string): Promise<void>;
  discardLocalChanges(path: string): Promise<void>;
  /** Deletes a file or folder; it keeps its history and can be restored. */
  remove(path: string): Promise<void>;
  restore(fileIds: string[]): Promise<void>;
  /** Moves files into another project's folder, with their history. Returns where each went. */
  move(paths: string[], toFolder: string, keepBoth?: boolean): Promise<{ from: string; to: string }[]>;
  /** Updates read-only copies to the newest versions (files you have checked out are never touched). */
  getLatest(paths?: string[], o?: { fetchMissing?: boolean }): Promise<{ updated: string[]; skipped: { path: string; why: string }[] }>;
  /** An administrator releases someone else's check-out; their unsaved work is kept aside on their computer. Needs a reason. */
  forceRelease(path: string, reason: string): Promise<void>;
  history(path: string): Promise<FileVersion[]>;
  /** A file's versions, what it uses, where it is used (and whether each user names an older version) and its data card. */
  detail(path: string): Promise<{ versions: FileVersion[]; uses: FileRef[]; usedBy: FileRef[]; card: DataCard }>;
  /** `path` uses `to`, at a version or the latest. A reference never updates itself: `setReferenceVersion` is a person's choice. */
  addReference(path: string, to: string, version?: number | null, note?: string): Promise<void>;
  setReferenceVersion(path: string, to: string, version: number | null): Promise<void>;
  removeReference(path: string, to: string): Promise<void>;
  /** Replaces the data card; an empty value removes a field. */
  setCard(path: string, fields: Record<string, string>, projectId?: string | null): Promise<DataCard>;
  saveVersionAs(path: string, version: number, as: string): Promise<string>;
  /** Opens the working folder in the file manager. */
  openFolder(): Promise<void>;
}

/** One live project in the pipeline: where it is in its workflow and what is due on it. */
export interface PlanProject {
  id: string;
  name: string;
  /** The names of the projects above it, outermost first. */
  path: string[];
  kind: string;
  workflowId: string | null;
  stage: string | null;
  openTasks: number;
  late: number;
  /** The earliest date of an open task or deadline on the project itself, or null. */
  nextDue: string | null;
}
/** The pipeline and the calendar: every live project by workflow and stage, and every task and deadline that is not cancelled. */
export type PlanState =
  | { available: false; reason: string }
  | {
      available: true;
      me: string;
      today: string;
      people: { id: string; name: string }[];
      /** The workflows in use, with their stages in order. */
      workflows: { id: string; name: string; stages: { key: string; name: string; color: string; category: string }[] }[];
      projects: PlanProject[];
      tasks: OnProject<TaskRecord>[];
    };
// ---- canon and continuity (docs/M4-PLAN.md) ------------------------------------------------------------------------------------

/** What a person may do with the canon of the series being shown. */
export interface CanonMay {
  read: boolean;
  propose: boolean;
  /** Approve and reject proposals, and change canon in one step. */
  approve: boolean;
}
export interface CanonFactRow extends CanonFact {
  /** The file the fact's source passage is in, and whether the passage can still be found in that version (null: not looked at). */
  sourcePath: string | null;
  /** Where in the series it was established, in words ("Book One, chapter 3"), or null. */
  established: string | null;
}
export interface CanonEntryRow extends CanonEntry {
  facts: CanonFactRow[];
  /** Open proposals that touch this entry. */
  pending: number;
}
export interface CanonProposalRow extends CanonProposal {
  proposerName: string;
  /** The change in a sentence ("Add the character Mara", "Replace a fact about Mara"). */
  summary: string;
  /** The finding it came from, if a person accepted a continuity finding as canon. */
  fromFinding: boolean;
}
export type CanonState =
  | { available: false; reason: string }
  | {
      available: true;
      me: string;
      /** The series shown: the one the project in view belongs to. */
      current: { id: string; name: string };
      may: CanonMay;
      entries: CanonEntryRow[];
      /** Open proposals first, then the latest decided. */
      proposals: CanonProposalRow[];
      /** The books of the series, for saying where a fact was established. */
      books: { id: string; name: string }[];
      /** Open proposals this person may decide, across every series. */
      waitingOnMe: number;
    };
export const CANON_CALLS = ['propose', 'apply', 'approve', 'reject', 'withdraw'] as const;
export type CanonCallName = (typeof CANON_CALLS)[number];

export interface ContinuityCheckRow extends ContinuityCheck {
  projectName: string;
  runByName: string;
  counts: FindingCounts;
}
export type ContinuityState =
  | { available: false; reason: string }
  | {
      available: true;
      me: string;
      may: { start: boolean };
      checks: ContinuityCheckRow[];
      /** The books this person may start a check of, and the manuscripts in the vault one could be run on (the service checks the file is the book's). */
      books: { id: string; name: string }[];
      manuscripts: { fileId: string; path: string; version: number; /** The project its data card names. */ projectId: string }[];
    };
/** A finding with what a person needs to judge it: the passage in its surroundings, and the canon facts it cites. */
export interface FindingView extends ContinuityFinding {
  context: { before: string; quote: string; after: string } | null;
  facts: { id: string; entry: string; text: string; status: 'canon' | 'retired'; established: string | null; sourcePath: string | null; passage: string | null }[];
  proposal: CanonProposalRow | null;
}
export type ContinuityCheckView =
  | { available: false; reason: string }
  | {
      available: true;
      check: ContinuityCheckRow;
      findings: FindingView[];
      /** What this person may do on it: decide findings, deliver, close, and re-check a later version. */
      may: { decide: boolean; deliver: boolean; close: boolean };
      /** The file's newest version, if later than the one the check covers (a re-check can be made against it). */
      newerVersion: number | null;
      people: { id: string; name: string }[];
    };
export const CONTINUITY_CALLS = ['start', 'deliver', 'decide', 'close', 'verify'] as const;
export type ContinuityCallName = (typeof CONTINUITY_CALLS)[number];
export interface CanonApi {
  /** The canon of the series the given project belongs to (the project in view). With none, the first series this person can read. */
  state(project?: string): Promise<CanonState>;
  /** One change to canon, by name: see CANON_CALLS. `propose` and `apply` take the series and the change; the rest take a proposal id (reject also a reason). */
  call(name: CanonCallName, ...args: unknown[]): Promise<unknown>;
}
export interface ContinuityApi {
  /** The checks, books and manuscripts of the project in view (a book, or a project and its books); with no project, all of them. */
  state(project?: string): Promise<ContinuityState>;
  check(id: string): Promise<ContinuityCheckView>;
  call(name: ContinuityCallName, ...args: unknown[]): Promise<unknown>;
}

/** A pass as a working view lists it: what it is, where, and how long it has waited. */
export interface LensPass {
  passId: string;
  projectId: string;
  projectName: string;
  kind: 'developmental' | 'line' | 'copy' | 'proof';
  title: string;
  editorName: string;
  /** Whole days since the pass was delivered (or since it was planned, where it has not been), so the oldest wait shows first. */
  waitingDays: number | null;
  unanswered: number;
  undecided: number;
}
/** A date a person is waiting on: a task of theirs, or a deadline of a book. */
export interface LensDue {
  id: string;
  title: string;
  projectId: string;
  projectName: string;
  due: string;
  /** Whole days past the date (0 on the day itself, negative before it). */
  daysLate: number;
}
/** What leads Home and the Dashboard for a person whose roles have a working view (see the kernel's `lensesFor`). */
export interface LensViews {
  author?: {
    /** Queries to answer, and suggestions to decide, in passes the editor has delivered. */
    answer: LensPass[];
    /** Every query answered and every suggestion decided: ready to be sent back. */
    respond: LensPass[];
    /** The person's own open tasks that are late or fall due within a week. */
    tasks: LensDue[];
  };
  editor?: {
    toStart: LensPass[];
    toDeliver: LensPass[];
    /** Delivered and waiting for the author. */
    withAuthor: LensPass[];
    /** Queries the author has answered since, which the editor has not yet resolved. */
    answered: number;
  };
  director?: {
    /** Books with open work past its date, the worst first. */
    lateBooks: { projectId: string; name: string; deadlines: LensDue[]; daysLate: number }[];
    /** Books with queries the author has not answered, the longest wait first. */
    unanswered: { projectId: string; name: string; queries: number; passes: number; oldestDays: number | null }[];
    totals: { lateBooks: number; unansweredQueries: number };
    /** Canon proposals this person may approve, across every series (0 where they may approve none). */
    canonWaiting: number;
    /** Art: assets awaiting approval, and EPUBs whose latest Preflight run has errors (0 and empty where this person sees none). */
    art: { inReview: number; notReady: LensNotReady[] };
    /** Launches near their date with late or blocked required items. */
    launchAtRisk: LensPlan[];
  };
  launch?: {
    /** Plans not yet reviewed, soonest release first, each with what is late and blocked. */
    upcoming: LensPlan[];
    /** Campaign asset requests nobody has fulfilled yet. */
    requests: { id: string; title: string; projectName: string; due: string | null }[];
    /** Launches more than a month past release that have no review yet. */
    reviewsDue: { planId: string; name: string; projectName: string }[];
  };
  art?: {
    /** Assets in review: a version waiting for someone to approve it. */
    toApprove: LensAsset[];
    /** Briefs with concepts offered and no concept chosen yet. */
    concepts: { briefId: string; title: string; projectId: string; projectName: string; waiting: number }[];
    /** Licences that have run out or will within 60 days, soonest first. */
    licences: (LensAsset & { days: number })[];
    /** Assets with uses that wait on their owners after a replacement. */
    toUpdate: (LensAsset & { uses: number })[];
  };
}
export interface LensPlan {
  planId: string;
  name: string;
  projectId: string;
  projectName: string;
  releaseDate: string;
  daysToRelease: number;
  late: number;
  blocked: number;
  outstanding: number;
  state: string;
}
export interface LensAsset {
  assetId: string;
  name: string;
  projectId: string;
  projectName: string;
}
export interface LensNotReady {
  fileId: string;
  path: string;
  projectId: string;
  projectName: string;
  errors: number;
}
export type LensState =
  | { available: false; reason: string }
  | { available: true; today: string; /** In order of reach: the first is the default. Empty: this person's role has no working view. */ lenses: ('director' | 'editor' | 'author' | 'art' | 'launch')[]; views: LensViews };
export interface LensApi {
  state(): Promise<LensState>;
}

/** The studio at a glance, for Home and the Dashboard. */
export type Pulse =
  | { available: false; reason: string }
  | {
      available: true;
      today: string;
      work: { open: number; late: number; dueSoon: number; approvalsPending: number; doneThisWeek: number };
      late: PulseTask[];
      upcoming: PulseTask[];
      approvals: { id: string; label: string; projectId: string; projectName: string; waiting: string[] }[];
      decisions: { id: string; title: string; outcome: string; projectName: string | null; decidedAt: string }[];
      pipeline: { id: string; name: string; total: number; stages: { key: string; name: string; color: string; category: string; count: number }[] }[];
      books: { total: number; published: number; unpublished: number; series: number; inProduction: number; unlisted: number; money: null | { month: string; usd: number; estimated: boolean } };
      people: { id: string; name: string }[];
    };
export interface PulseTask { id: string; title: string; kind: string; due: string | null; projectId: string; projectName: string; assigneeId: string | null }
/** Editorial passes: what waits on the person, one pass with its items, and the changes the page makes. A refusal comes back as the service gave it. */
export interface EditingApi {
  state(): Promise<EditingState>;
  pass(passId: string): Promise<EditingPassState>;
  start(passId: string): Promise<void>;
  deliver(passId: string): Promise<void>;
  /** The author has answered everything: the editor can see it and the pass can be closed. */
  respond(passId: string): Promise<void>;
  close(passId: string): Promise<void>;
  cancel(passId: string): Promise<void>;
  answer(queryId: string, response: string): Promise<void>;
  /** Accept, reject or defer an item. Rejecting or deferring needs a reason, and deferring a date. */
  decide(queryId: string, input: { outcome: 'accept' | 'reject' | 'defer'; reason?: string; revisit?: string }): Promise<void>;
  resolve(queryId: string): Promise<void>;
  withdraw(queryId: string): Promise<void>;
  /** Sends the answers waiting for the Studio's server now. */
  sendWaiting(): Promise<void>;
  dismissRefused(id: string): Promise<void>;
  /** What planning a pass can choose from; pass the project to get its editors and edit briefs. */
  planning(projectId?: string): Promise<EditingPlanning>;
  plan(input: NewEditingPass): Promise<{ id: string }>;
  /** The exact text of the version a pass covers. */
  text(passId: string): Promise<EditingText>;
  /** Raises queries, comments and suggestions in a pass that is in progress, from passages selected in `text`. */
  raise(passId: string, items: NewEditingItem[]): Promise<void>;
  /** The versions of the manuscript after the one the pass covers, newest first. */
  laterVersions(passId: string): Promise<EditingLaterVersion[]>;
  compare(passId: string, version: number): Promise<EditingCompare>;
  /** Checks the changes the author accepted against a later version, and keeps the result with the pass. */
  verify(passId: string, version: number): Promise<void>;
  briefs(projectId: string): Promise<EditingBriefs>;
  briefVersions(briefId: string): Promise<BriefVersion[]>;
  createBrief(input: { projectId: string; kind: BriefKind; title: string; body: string }): Promise<BriefRecord>;
  reviseBrief(briefId: string, input: { body: string; note?: string; title?: string; basedOn: number }): Promise<BriefRecord>;
}
export interface WorkApi {
  pulse(): Promise<Pulse>;
  plan(): Promise<PlanState>;
  state(projectId: string): Promise<WorkState>;
  mine(): Promise<MineState>;
  createTask(i: NewTask): Promise<TaskRecord>;
  updateTask(id: string, patch: TaskPatch): Promise<TaskRecord>;
  setState(id: string, state: TaskState): Promise<TaskRecord>;
  addDependency(id: string, dependsOnId: string): Promise<TaskRecord>;
  removeDependency(id: string, dependsOnId: string): Promise<TaskRecord>;
  requestApproval(i: NewApproval): Promise<ApprovalRecord>;
  /** Only a person the approval names can answer it; rejecting needs a reason. */
  respond(id: string, response: 'approved' | 'rejected', reason?: string): Promise<ApprovalRecord>;
  withdraw(id: string): Promise<ApprovalRecord>;
  /** Adds to the ledger. Entries are never changed; `supersedes` replaces an earlier one. */
  recordDecision(i: { projectId?: string | null; title: string; context?: string; outcome: string; supersedes?: string | null }): Promise<DecisionRecord>;
  // ---- the Planner (docs/OVERHAUL-PLAN.md section 7) ----
  /** Moves a task to a status. Its reviewer may answer a review (Done, or back to In progress / To do) without owning it. */
  setStatus(id: string, status: TaskStatus): Promise<TaskRecord>;
  /** Comments, checklist, watchers and what has happened to it. */
  detail(id: string): Promise<{ comments: TaskComment[]; checklist: CheckItem[]; watchers: string[]; activity: TaskActivity[] }>;
  /** Checklist progress by task, for cards. */
  checklists(ids: string[]): Promise<Record<string, { done: number; total: number }>>;
  comment(i: { taskId: string; body: string; parentId?: string | null }): Promise<TaskComment>;
  editComment(id: string, body: string): Promise<TaskComment>;
  deleteComment(id: string): Promise<void>;
  addCheck(taskId: string, text: string): Promise<CheckItem>;
  setCheck(id: string, patch: { text?: string; done?: boolean }): Promise<CheckItem>;
  removeCheck(id: string): Promise<void>;
  /** Watch a task (or stop); returns who watches it. */
  watch(taskId: string, on: boolean): Promise<string[]>;
  /** One's own notifications, newest first. */
  notifications(f?: { unread?: boolean; limit?: number }): Promise<NotificationRecord[]>;
  unreadCount(): Promise<number>;
  /** These, or all of them. */
  markRead(ids?: string[] | null): Promise<void>;
  // ---- the production template (docs/OVERHAUL-PLAN.md section 5) ----
  /** The Studio's newest template, or a given version (0 is the shipped default). */
  productionTemplate(version?: number | null): Promise<ProductionTemplate>;
  productionVersions(): Promise<{ version: number; name: string; createdAt: string; createdBy: string }[]>;
  /** Saves an edited template as a new version; refused if `basedOn` is no longer the newest. Needs workflow.design. */
  saveProductionTemplate(i: { name?: string; body: ProductionBody; basedOn: number }): Promise<ProductionTemplate>;
  plans(projectIds: string[]): Promise<ProjectPlan[]>;
  /** The tasks planning would make; phases that already have tasks are left out. */
  previewPlan(i: { /** Squeeze the dates into the days left. */ fit?: boolean; projectId: string; level: PlanLevel; target?: string | null }): Promise<PlannedTask[]>;
  /** Makes the template's tasks for a Series or Book. Needs task.manage there. */
  /** With `assistantKeys`, the tasks of those template keys go to the assistant straight away (docs/OVERHAUL-PLAN.md step 6). */
  planProject(i: { fit?: boolean; projectId: string; level: PlanLevel; target?: string | null; assignee?: string | null; assignees?: Partial<Record<TaskTrack, string | null>>; assistantKeys?: string[] }): Promise<{ plan: ProjectPlan; created: number; assistant?: { queued: number; reason: string | null } }>;
  /** Where a Series or Book stands, after closing what the work has finished (checked at most once a minute unless `force`). */
  productionState(projectId: string, force?: boolean): Promise<ProductionState>;
  /** Closes the planned tasks whose rule the records now meet. */
  syncProduction(projectId: string): Promise<{ taskId: string; title: string; reason: string }[] | null>;
  /** The re-plan a new release date makes; with no date, the date the slip makes necessary. */
  proposeReplan(projectId: string, to?: string | null): Promise<ReplanProposal>;
  applyReplan(projectId: string, proposal: ReplanProposal): Promise<ProjectPlan>;
}

/** Where a Series or Book stands in production (docs/OVERHAUL-PLAN.md section 5). */
export interface ProductionState {
  plan: ProjectPlan | null;
  level: PlanLevel;
  phases: ProductionPhase[];
  view: PhaseView;
  /** Days the open work has slipped past its dates. */
  slipDays: number;
  today: string;
  templateVersion: number;
  /** Tasks this look closed because the work is there. */
  closed: { taskId: string; title: string; reason: string }[];
  /** The project's own top-level tasks (cancelled ones left out): what each tool's phase checklist lists. */
  tasks: TaskRecord[];
  /** For a planned Book: the workflow stage its phase puts it in (it follows its phases; docs/OVERHAUL-PLAN.md 5.4). Null otherwise. */
  stage: string | null;
  /** Whether this look moved the Book to that stage. */
  stageMoved?: boolean;
}

/** A note on a document: a comment attached to a passage of it. */
export interface DocNote { id: string; kind: 'comment' | 'suggestion'; status: string; reviewer: string; quote: string; body: string; replies: { author: string; body: string }[]; createdAt: string }

/** A Series' or Book's documents in its Write folder (docs/OVERHAUL-PLAN.md step 5). A refusal rejects with its message. */
export interface DocsApi {
  list(projectId: string): Promise<{ folder: string | null; files: { file: string; kind: string; size: number }[]; exports: { name: string; format: string; modified: string }[]; designated: Partial<Record<DocRole, { projectId: string; file: string }>> }>;
  read(projectId: string, file: string): Promise<{ file: string; text: string } | null>;
  /** Saves a document, keeping the old copy; `create` refuses to overwrite one that is there. */
  save(projectId: string, file: string, text: string, create?: boolean): Promise<{ file: string; created: boolean }>;
  /** Starts a chapter outline from the three-act skeleton. */
  newOutline(projectId: string, title: string): Promise<{ file: string }>;
  /** Renames or moves a file in the folder; nothing is overwritten. */
  rename(projectId: string, from: string, to: string): Promise<{ file: string }>;
  /** Deletes a file, keeping a copy in the folder's .cadrel/trash. */
  remove(projectId: string, file: string): Promise<void>;
  /** The notes on a document, the same ones Write's Notes panel shows. */
  notes(projectId: string, file: string): Promise<DocNote[]>;
  /** Adds the author's comment to a document, attached to `quote` (the first line when empty); returns the document's notes. */
  addNote(projectId: string, file: string, quote: string, body: string): Promise<DocNote[]>;
  /** Resolves, reopens or deletes a note a person made. */
  setNote(projectId: string, id: string, status: 'open' | 'resolved' | 'deleted'): Promise<void>;
  /** Reads a file of another project (the Series' or one of its Books'), as the Series' picker offers it. */
  readFrom(projectId: string, file: string): Promise<{ file: string; text: string } | null>;
  /** Chooses (or with null, clears) an existing file as this project's series bible or outline. The file may be in the Series' or any of its Books' folders. */
  designate(projectId: string, role: DocRole, ref: { projectId: string; file: string } | null): Promise<void>;
}

/** A project's workflow and where it is in it, as the pages show them. */
export interface ProjectStageView {
  workflowId: string;
  workflowName: string;
  stage: { key: string; name: string; color: string; category: 'start' | 'active' | 'review' | 'done' | 'hold' } | null;
}
export interface StageMoveOption { key: string; name: string; color: string; category: 'start' | 'active' | 'review' | 'done' | 'hold'; allowed: boolean; reasons: string[] }

/** Where projects are in their workflows, and the moves between stages. A move is checked against the workflow's gates and the person's roles. */
export interface StagesApi {
  /** Every project's stage (by project id), for the tree and the lists. */
  views(): Promise<Record<string, ProjectStageView>>;
  /** Where one project can go, and for each move whether it is open now and what is in the way. Null for a project with no workflow. */
  /** `followsPhases`: a planned Book, whose stage moves on by itself as its required tasks are done; only on hold, closing and back are moves by hand. */
  options(projectId: string): Promise<{ workflowName: string; current: ProjectStageView['stage']; options: StageMoveOption[]; followsPhases?: boolean } | null>;
  move(projectId: string, to: string): Promise<void>;
  /** Closes a Book: moves it to the first Done stage open to this person from where it is. */
  close(bookId: string): Promise<void>;
  /** Reopens a closed Book into one of the stages open from its Done stage. */
  reopen(bookId: string, to: string): Promise<void>;
  /** Takes the stage off a Project above its Books (made before stages moved to Books). */
  clear(projectId: string): Promise<void>;
}

/** The scope with the names to show for it, so a page or module view needs nothing else to label it. */
export interface ScopeView extends ResolvedViewScope {
  projectName: string | null;
  /** The chosen Book's name, or null for all books. */
  bookName: string | null;
  /** The name of each of the Project's Books (open and closed), by id, for the Series header's tabs. */
  bookNames: Record<string, string>;
  /** Every module's records that are inside the scope (the Write folders and Market categories of this Project and Book). */
  links: ScopeLink[];
  /** Records of projects the person cannot see: no view lists them, even when it shows everything. */
  hidden: { module: string; ref: string }[];
}

/** The Project and Book the app is showing (docs/UI-MODEL.md). One scope for the whole app: the shell's pages and the module views follow it. */
export interface ScopeApi {
  get(): Promise<ScopeView>;
  /** Changes the Project and/or the Book; answers with the scope that resulted (a Book that is not the Project's is dropped). */
  set(change: Partial<ViewScope>): Promise<ScopeView>;
  /** Opens the native menu for choosing the Project and Book at a point in the window (native, so it draws above the module views). */
  openMenu(at: { x: number; y: number }): Promise<void>;
  /** Called whenever the scope changes, whoever changed it (another page, a project archived). */
  onChange(cb: (scope: ScopeView) => void): () => void;
}


// ---- art, assets and Preflight (docs/M5-PLAN.md) ------------------------------------------------------------------------------

/** What a person may do with the assets of the project being shown. */
export interface ArtMay {
  read: boolean;
  /** Upload a version as an asset, add uses, submit concepts, propose a replacement. */
  write: boolean;
  comment: boolean;
  /** Approve or revoke a version, decide a replacement, choose a concept. */
  approve: boolean;
  /** Licences, retiring. */
  manage: boolean;
  /** Write cover and art briefs. */
  brief: boolean;
}
export interface AssetRow extends Asset {
  projectName: string;
  /** Where it lives in the vault, and its newest version. */
  path: string;
  latestVersion: number;
  /** Versions that stand approved, newest last. */
  approved: { version: number; hash: string; at: string; byName: string }[];
  /** The newest approved version, or null. */
  approvedNow: number | null;
  /** Days until the licence runs out (negative once it has), or null for none. */
  licenceDaysLeft: number | null;
  licenceExpired: boolean;
  /** Declared uses that wait on their owners ("needs update"), and all declared uses. */
  needUpdate: number;
  uses: number;
  openFeedback: number;
  /** A newer version exists than the one approved. */
  newerThanApproved: boolean;
  /** What would be missed if it were deleted: approved, in use, in another design, a chosen concept, checked out. */
  holds?: string[];
}
export interface ArtCandidate {
  fileId: string;
  path: string;
  version: number;
}
export interface ArtBriefRow {
  id: string;
  title: string;
  kind: 'cover' | 'art';
  /** The newest version of the brief. */
  version: number;
  concepts: number;
  chosen: boolean;
  updatedAt: string;
}
export type ArtState =
  | { available: false; reason: string }
  | {
      available: true;
      me: string;
      /** The project in view: the book, or the series with its books. */
      project: { id: string; name: string };
      may: ArtMay;
      assets: AssetRow[];
      briefs: ArtBriefRow[];
      /** Image and design files in the project that are not assets yet. */
      candidates: ArtCandidate[];
      /** Assets whose licence runs out within 60 days, or already has. */
      licencesDue: { assetId: string; name: string; days: number }[];
      /** Deleted assets, newest first; they come back whole. */
      deleted: { id: string; name: string; fileId: string; deletedAt: string }[];
      /** Retired: used once, not to be used again. */
      retired: { id: string; name: string }[];
    };
export interface VersionRow {
  n: number;
  hash: string;
  at: string;
  byName: string;
  comment: string;
  approved: boolean;
}
export interface FeedbackRow extends Feedback {
  byName: string;
}
export interface ConceptRow extends Concept {
  path: string;
  byName: string;
  feedback: FeedbackRow[];
}
export type AssetView =
  | { available: false; reason: string }
  | {
      available: true;
      asset: AssetRow;
      may: ArtMay;
      versions: VersionRow[];
      approvals: (AssetApproval & { byName: string })[];
      uses: AssetUse[];
      fileUses: FileUse[];
      replacements: (AssetReplacement & { proposerName: string })[];
      feedback: FeedbackRow[];
    };
export type BriefView =
  | { available: false; reason: string }
  | {
      available: true;
      brief: { id: string; title: string; kind: 'cover' | 'art'; projectId: string; version: number; body: string; note: string; writtenAt: string; writtenByName: string };
      versions: { n: number; body: string; note: string; writtenAt: string; writtenByName: string }[];
      concepts: ConceptRow[];
      may: ArtMay;
      /** Files in the project a concept could be made of. */
      candidates: ArtCandidate[];
    };
export const ART_CALLS = [
  'create', 'update', 'submit', 'retire', 'unretire', 'delete', 'restore', 'approve', 'revoke', 'addUse', 'setUseState', 'proposeReplacement', 'decideReplacement', 'withdrawReplacement', 'comment', 'resolveFeedback',
  'createBrief', 'reviseBrief', 'submitConcept', 'decideConcept', 'chooseConcept'
] as const;
export type ArtCallName = (typeof ART_CALLS)[number];
export type PreviewView =
  | { kind: 'image'; mime: string; dataUrl: string; width: number | null; height: number | null; format: string; note?: string }
  | { kind: 'none'; reason: string; format?: string; width?: number | null; height?: number | null };
export interface ArtApi {
  /** The assets of the project in view (the book, or the series with its books). */
  state(project?: string): Promise<ArtState>;
  asset(id: string): Promise<AssetView>;
  brief(id: string): Promise<BriefView>;
  /** A change, by name: see ART_CALLS. Each takes what the service call takes (the asset id first, where there is one). */
  call(name: ArtCallName, ...args: unknown[]): Promise<unknown>;
  /** A picture of one version of a file: the file itself if it is a picture, or what a Photoshop file carries inside it. */
  preview(fileId: string, version: number): Promise<PreviewView>;
  /** Saves one version of an asset to a place the person chooses (a save dialog); false if they cancel. */
  exportVersion(fileId: string, version: number): Promise<boolean>;
}

// ---- the Cover Designer (docs/COVER-DESIGNER-PLAN.md) -------------------------------------------------------------------------

export interface CoverPicture {
  fileId: string;
  path: string;
  version: number;
}
export interface CoverDesignRow {
  fileId: string;
  path: string;
  /** The flattened picture saved with it: the asset the Art page governs. */
  imagePath: string;
  version: number;
  name: string;
  /** Why the wrap no longer fits the book it was sized for (empty when it fits, or was not sized from an edition). */
  stale?: string[];
}
export interface CoverOwnBook {
  bookKey: string;
  title: string;
  /** When its text or format last changed: a count made before this is out of date. */
  changedAt: string;
  /** The stores its eBook editions are for. */
  stores?: string[];
  editions: { editionId: string; name: string; kind: string; trim: string; paper: string }[];
}
export type CoverContext =
  | { available: false; reason: string }
  | {
      available: true;
      project: { id: string; name: string };
      may: { write: boolean };
      /** Pictures in this project's files that a design can use. */
      pictures: CoverPicture[];
      designs: CoverDesignRow[];
      /** The print editions Write has published for this Studio (their final pages, trim and paper), to size a wrap from. */
      editions: EditionSpec[];
      /** The published sizes could not be read, and why. */
      editionsError?: string;
      /** This Book's own manuscripts and their print editions, laid out or not (step 22). */
      own?: CoverOwnBook[];
      /** What a title block is filled from, where it can be read. */
      fields: { title: string; series: string; author: string };
    };
export interface CoverImageData {
  path: string;
  mime: string;
  bytes: Uint8Array;
  width: number;
  height: number;
  /** The vault version and hash read, so a design can tell when a picture changed. */
  version: number;
  hash: string;
}
export interface CoverOpened {
  text: string;
  path: string;
  fileId: string;
  version: number;
  assetId: string | null;
  /** For each picture the design names: here, missing from the vault, or changed since the design was saved. */
  pictures: { path: string; state: 'ok' | 'missing' | 'changed' }[];
}
export interface CoverSaveInput {
  projectId: string;
  /** A new design's name (it becomes the file name); ignored when `designPath` is given. */
  name: string;
  designPath?: string | null;
  /** The design, as the text of its file. */
  design: string;
  /** The flattened picture (PNG or JPEG), and for a paperback the front cover alone. */
  image: Uint8Array;
  front?: Uint8Array | null;
  comment?: string;
}
export interface CoverSaved {
  assetId: string;
  designPath: string;
  imagePath: string;
  frontPath: string | null;
  version: number;
}
export interface AssetCopied {
  assetId: string;
  path: string;
  /** False when the original has a licence and this person's role may not record one, so the copy has none yet. */
  licenceCopied: boolean;
}
export interface CoverImportInput {
  projectId: string;
  name: string;
  bytes: Uint8Array;
  role: 'picture' | 'template';
}
export interface CoverFontData {
  family: string;
  /** A number, or a range for a variable font. */
  weight: number | string;
  style: 'normal' | 'italic';
  dataUrl: string;
}
/** Every author and pen name the app knows. */
export type KnownNames = () => Promise<string[]>;
export interface CoverApi {
  /** What the designer is offered for the project in view. */
  context(project?: string): Promise<CoverContext>;
  open(path: string): Promise<CoverOpened>;
  /** One vault picture, to draw. */
  image(path: string): Promise<CoverImageData>;
  /** Puts a picture (or a paperback template) into the project's files and returns where it is. */
  importPicture(input: CoverImportInput): Promise<{ path: string; width: number; height: number; hash: string }>;
  /** Saves the design and its picture as new versions; the first save makes the cover an asset. */
  save(input: CoverSaveInput): Promise<CoverSaved>;
  /** A new, separate asset from the newest version of this one, with its own file, and its own design when it has one. */
  duplicateAsset(assetId: string, name: string): Promise<AssetCopied>;
  /** The fonts that come with the app (starter and body text), as data the page can use inside the picture. */
  fonts(families: string[]): Promise<CoverFontData[]>;
  /** Lays a print edition out in the background to count its pages (docs/UX-PLAN.md step 22). */
  layOut(bookKey: string, editionId: string): Promise<{ ok: true; pages: number } | { ok: false; reason: string }>;
  cancelLayOut(): Promise<void>;
  /** A cover asked for from Format: which edition, and the design it already has. Given once. */
  pending?(): Promise<{ bookKey: string; editionId: string; path: string | null } | null>;
}

export interface PreflightFileRow {
  fileId: string;
  path: string;
  version: number;
  /** The newest run on this file, or null. */
  latest: PreflightRun | null;
}
export interface PreflightEdition {
  id: string;
  label: string;
  bookTitle: string;
  projectId: string | null;
}
export interface PackInfo {
  id: string;
  title: string;
  version: string;
  verified: string;
  /** Whole months since the limits were read, or null when never. */
  ageMonths: number | null;
  sources: { rule: string; url: string; read: string; note?: string }[];
  notChecked: string[];
}
export type PreflightState =
  | { available: false; reason: string }
  | {
      available: true;
      me: string;
      project: { id: string; name: string };
      may: { read: boolean; run: boolean };
      /** EPUB files in the project in view. */
      files: PreflightFileRow[];
      editions: PreflightEdition[];
      pack: PackInfo;
      /** Every rule pack a run can be checked against (KDP, Apple Books, Kobo, Google Play Books, Barnes & Noble). */
      packs: PackInfo[];
      /** epubcheck is installed on this computer, so a run adds its messages. */
      epubcheck: boolean;
    };
export type PreflightRunView =
  | { available: false; reason: string }
  | { available: true; run: PreflightRun; results: PreflightResult[]; path: string; editionLabel: string | null; pack: PackInfo; may: { run: boolean }; byName: string; coverPath: string | null; /** Whether epubcheck added its messages to the run just made; null when looking at an earlier run. */ epubcheck: 'used' | 'not installed' | 'failed' | null };
export interface PreflightApi {
  state(project?: string): Promise<PreflightState>;
  /** Checks one version of an EPUB (the newest, by default) against an edition's records and the approved cover, and records the run. */
  run(fileId: string, editionId: string | null, packId?: string | null): Promise<PreflightRunView>;
  get(runId: string): Promise<PreflightRunView>;
  waive(runId: string, seq: number, reason: string): Promise<PreflightRunView>;
  /** The Studio's own checks: those Cadrel ships and those added. */
  checks(): Promise<PreflightChecksView>;
  /** `create` (a check), `update` (an id and a patch) or `archive` (an id). Needs launch.manage. */
  checkCall(name: 'create' | 'update' | 'archive', ...args: unknown[]): Promise<unknown>;
}
export type PreflightChecksView = { available: false; reason: string } | { available: true; checks: PreflightCheck[]; may: { manage: boolean } };


// ---- launch and market (docs/M6-PLAN.md) -----------------------------------------------------------------------------------------

export interface LaunchMay {
  read: boolean;
  /** Plans, ARC rounds, requests, reviews, decisions, templates; reader details. */
  manage: boolean;
  /** Approve a plan (and apply a change of date to one that was approved). */
  approve: boolean;
  /** Publish Market figures from this computer's library; save a report. */
  capture: boolean;
}
export interface PlanSummary {
  plan: ReleasePlan;
  projectName: string;
  editionLabel: string | null;
  counts: Record<ItemStatus, number>;
  /** Required items not done. */
  outstanding: number;
  late: number;
  blocked: number;
  daysToRelease: number;
  changedSinceApproval: boolean;
}
export interface LaunchBriefRow {
  id: string;
  title: string;
  kind: 'launch' | 'campaign';
  version: number;
  projectName: string;
  comps: number;
  updatedAt: string;
}
/** A manuscript marked to a project (its data card names the project), a launch can be planned for. */
export interface LaunchManuscript {
  fileId: string;
  path: string;
  /** The file's name without its folder or extension. */
  name: string;
  /** The project the manuscript is marked to: the plan is made for it. */
  projectId: string;
  projectName: string;
}
export type LaunchState =
  | { available: false; reason: string }
  | {
      available: true;
      me: string;
      project: { id: string; name: string };
      /** Every manuscript marked in the whole top-level project the one in view sits under (its books and anything inside them), so any of them can be chosen. */
      manuscripts: LaunchManuscript[];
      /** The manuscript the plans are narrowed to (one of `manuscripts`), or null for every plan of the project in view. */
      manuscript: string | null;
      may: LaunchMay;
      plans: PlanSummary[];
      templates: { id: string; key: string | null; name: string; version: number; items: number; /** The items, to edit them. */ list: TemplateItem[] }[];
      /** The editions of the books in view, to choose a plan's edition from. */
      editions: { id: string; label: string; asin: string | null; projectId: string | null }[];
      /** People who may be given a plan's work (assigned to the book). */
      people: { id: string; name: string }[];
      briefs: LaunchBriefRow[];
      requests: (RequestView & { projectName: string; assigneeName: string | null })[];
    };
export interface LaunchItemRow {
  view: PlanView['items'][number];
  assigneeName: string | null;
}
export type LaunchPlanView =
  | { available: false; reason: string }
  | {
      available: true;
      plan: ReleasePlan;
      projectName: string;
      editionLabel: string | null;
      asin: string | null;
      may: LaunchMay;
      items: LaunchItemRow[];
      outstanding: LaunchItemRow[];
      counts: Record<ItemStatus, number>;
      revision: string;
      changedSinceApproval: boolean;
      daysToRelease: number;
      approvedByName: string | null;
      proposals: (DateProposalRecord & { proposerName: string })[];
      campaigns: (ArcCampaign & { counts: ArcCounts; cross: ReviewCrossCheck })[];
      requests: (RequestView & { assigneeName: string | null })[];
      review: LaunchReview | null;
      /** Figures of the edition: how many have been published and the newest. */
      figures: { count: number; latest: MarketFigure | null };
    };
export type LaunchBriefView =
  | { available: false; reason: string }
  | {
      available: true;
      brief: { id: string; title: string; kind: 'launch' | 'campaign'; projectId: string; version: number; body: string; note: string; writtenAt: string; writtenByName: string };
      versions: { n: number; body: string; note: string; writtenAt: string; writtenByName: string }[];
      comps: BriefComp[];
      may: LaunchMay;
      /** A newer figure than the one pinned exists for each of these ASINs. */
      newer: string[];
    };
export type LaunchMarketView =
  | { available: false; reason: string }
  | {
      available: true;
      project: { id: string; name: string };
      may: LaunchMay;
      editions: { id: string; label: string; asin: string | null; figures: number; latest: MarketFigure | null }[];
      compSets: CompSet[];
      reports: Omit<MarketReport, 'payload'>[];
      decisions: (MarketDecision & { editionLabel: string; byName: string })[];
    };
export const LAUNCH_CALLS = [
  'createPlan', 'updatePlan', 'assign', 'mark', 'approve', 'goLive', 'doubles', 'mergeDouble', 'cancel', 'proposeDate', 'applyDate', 'rejectDate', 'ask', 'cancelRequest', 'createCampaign', 'reportReviews', 'closeCampaign',
  'addReader', 'setReader', 'eraseReader', 'openReview', 'refreshReview', 'writeReview', 'finishReview', 'createBrief', 'reviseBrief', 'pinComps', 'createCompSet', 'saveReport', 'decide',
  'createTemplate', 'reviseTemplate', 'archiveTemplate', 'parseChecklist', 'addItem', 'updateItem', 'removeItem'
] as const;
export type LaunchCallName = (typeof LAUNCH_CALLS)[number];
export interface LaunchApi {
  /** The release plans of the project in view (the book, or the series with its books), with what is outstanding. */
  /** `manuscript` (a vault file id) narrows the plans to that manuscript's. */
  state(project?: string, manuscript?: string): Promise<LaunchState>;
  plan(id: string): Promise<LaunchPlanView>;
  /** Reader names and emails of an ARC round: managers only, and logged. */
  readers(campaignId: string): Promise<{ readers: ArcReader[] } | { available: false; reason: string }>;
  brief(id: string): Promise<LaunchBriefView>;
  market(project?: string): Promise<LaunchMarketView>;
  /** A change, by name: see LAUNCH_CALLS. */
  call(name: LaunchCallName, ...args: unknown[]): Promise<unknown>;
  /** Offers an asset's version against a request; the file is measured here, and one that does not meet the spec is refused with what was found. */
  deliver(requestId: string, assetId: string, version: number): Promise<unknown>;
  /** Publishes this computer's captured figures for the books in view to the Studio. */
  publishFigures(project?: string): Promise<{ added: number; skipped: number; books: number } | { available: false; reason: string }>;
  decisionWindow(decisionId: string, days: number): Promise<DecisionWindow | { available: false; reason: string }>;
}

// ---- the Editing desk (an editor's view of a manuscript and its notes) ----------------------------------------------------------

/** A manuscript an editor can open: a file in a project's Manuscript folder, with how many notes are on it. */
export interface DeskManuscript { project: string; file: string; name: string; words: number; chapters: number; notes: number; open: number }
export interface DeskChapter { index: number; title: string; /** The chapter as the text the notes are anchored to: formatting marks removed, paragraphs on separate lines. */ text: string; words: number }
export interface DeskReply { author: string; body: string; createdAt: string }
export interface DeskNote {
  id: string;
  kind: 'comment' | 'suggestion';
  status: 'open' | 'resolved' | 'accepted' | 'rejected';
  /** The chapter the note is in and where its text is in that chapter now; -1 when its text is gone. */
  chapter: number;
  start: number;
  end: number;
  /** `same` where it was written, `moved` (the text has shifted), `gone` (it was cut): the notes that need a look. */
  state: 'same' | 'moved' | 'gone';
  quote: string;
  body: string;
  replacement?: string;
  category?: string;
  editType?: 'developmental' | 'line' | 'copy' | 'proof';
  round?: string;
  origin: 'human' | 'ai' | 'outside';
  author: string;
  createdAt: string;
  replies: DeskReply[];
}
export interface DeskText { project: string; file: string; name: string; chapters: DeskChapter[]; notes: DeskNote[]; /** The rounds used so far in this manuscript's notes. */ rounds: string[]; me: string }
export interface NewDeskNote {
  kind: 'comment' | 'suggestion';
  quote: string;
  body?: string;
  replacement?: string;
  category?: string;
  editType?: string;
  round?: string;
  /** A little text before and after the quote, to tell repeated phrases apart; and the chapter it is in. */
  before?: string;
  after?: string;
  chapter?: number;
}
export interface DeskImportResult { project: string; file: string; words: number; chapters: number; /** Tracked changes and comments found in the document. */ found: number; added: number; /** The changes that could not be placed in the text, each with why. */ notPlaced: string[] }
export interface ReportSectionView { id: string; title: string; body: string }
export interface ReportAnalysisView { generated: string; words: number; sentences: number; readingGrade: number; averageSentence: number; dialogueShare: number; adverbsPer1000: number; passiveShare: number; findings: { level: 'look' | 'note'; text: string }[] }
export interface ReportStatsView {
  total: number;
  byStatus: Record<'open' | 'accepted' | 'rejected' | 'resolved', number>;
  byKind: { comment: number; suggestion: number };
  byEditType: Record<string, number>;
  byRound: Record<string, number>;
  bySource: { human: number; ai: number; outside: number };
  suggestions: { open: number; accepted: number; rejected: number };
  themes: { topic: string; count: number; examples: string[] }[];
  perChapter: { index: number; title: string; count: number; open: number }[];
  open: { chapter: number; chapterTitle: string; kind: 'comment' | 'suggestion'; editType?: string; quote: string; body: string }[];
}
export interface DeskReport {
  project: string;
  file: string;
  data: { manuscript: string; editor: string; round?: string; summary?: string; sections: ReportSectionView[]; analysis?: ReportAnalysisView; updatedAt: string };
  stats: ReportStatsView;
  /** The summary written from the numbers, shown when the editor has not written one. */
  autoSummary: string;
  /** The report is kept in the project already (it is made the first time it is changed or exported). */
  saved: boolean;
}
/** What the editor types into the report. Anything left out stays as it was. */
export interface ReportPatch { summary?: string; round?: string; editor?: string; sections?: ReportSectionView[]; removeAnalysis?: boolean }
export interface DeskApi {
  /** Manuscripts only, of the Write projects named (the Project and Book on screen), or of every project. */
  manuscripts(folders?: string[]): Promise<DeskManuscript[]>;
  read(project: string, file: string): Promise<DeskText>;
  addNotes(project: string, file: string, notes: NewDeskNote[]): Promise<{ added: number; errors: string[] }>;
  setStatus(project: string, id: string, status: DeskNote['status']): Promise<void>;
  tag(project: string, id: string, tags: { editType?: string | null; round?: string | null; category?: string | null }): Promise<void>;
  reply(project: string, id: string, body: string): Promise<void>;
  remove(project: string, id: string): Promise<void>;
  /** Asks for a Word document and brings it into the project, with its tracked changes and comments as notes. Null if cancelled. */
  upload(project: string): Promise<DeskImportResult | null>;
  /** Asks where to save, then writes the manuscript with its open notes as a Word file. Null if cancelled. */
  exportDocx(project: string, file: string): Promise<{ path: string; placed: number; skipped: number } | null>;
  report(project: string, file: string): Promise<DeskReport>;
  saveReport(project: string, file: string, patch: ReportPatch): Promise<DeskReport>;
  attachAnalysis(project: string, file: string): Promise<DeskReport>;
  /** Asks where to save, then writes the report as a PDF. Null if cancelled. */
  exportReportPdf(project: string, file: string): Promise<string | null>;
}

/** The assistant as a team member (docs/OVERHAUL-PLAN.md section 6, step 6), as the pages see it. */
/** An edit's notes as Cadrel put them in Write's notes panel: how many went in, on which files, and any whose quote was not found in the text. */
export interface PlacedNotes {
  at: string;
  /** The Book's Write folder they went into. */
  folder: string;
  files: string[];
  /** The ids of the notes placed (Write's), so sending the edit back can take them out. */
  ids: string[];
  failed: { file: string; quote: string; body?: string; replacement?: string; error: string }[];
}
/** A job as the pages see it: with its notes in Write, once placed. */
export type AssistantJobView = AssistantJob & { placed?: PlacedNotes | null };

export interface AssistantPageState {
  available: boolean;
  reason?: string;
  me: string;
  settings: { autoRun: boolean; unclaimedMinutes: number; model: string; digest: boolean };
  /** Whether a key is kept for the built-in runner (never the key itself). */
  hasKey: boolean;
  /** The built-in runner can run here now. */
  canRunHere: boolean;
  /** Skills Cadrel runs itself, with no model and no API key (Format's pre-format cleanup). */
  localSkills: string[];
  /** The jobs running on this computer now. */
  running: string[];
  /** Claude Duet's connector address, where the Studio has a server; null otherwise. */
  connector: string | null;
  tokens: AssistantToken[];
  skills: AssistantSkill[];
  /** The jobs this person gave, still open, newest first. */
  jobs: AssistantJobView[];
  /** Each Series: whether it is confidential, and whether this person may change that. */
  series: { id: string; name: string; confidential: boolean; may: boolean }[];
}
export interface AssistantApi {
  state(): Promise<AssistantPageState>;
  /** The jobs on a task, or on projects. */
  jobs(f: { taskId?: string; projectIds?: string[] }): Promise<AssistantJobView[]>;
  job(id: string): Promise<AssistantJobView | null>;
  mayWorkOn(projectId: string): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Gives a task to the assistant: it starts as soon as the task waits on nothing. */
  queue(i: { taskId: string; skill?: string | null; brief?: string }): Promise<AssistantJob>;
  /** Runs a job on this computer (the built-in runner). */
  runHere(id: string): Promise<AssistantJob>;
  stop(id: string): Promise<boolean>;
  /** Writes the proposed files into the Write folder (an edit's notes are already in Write) and closes the task. */
  accept(id: string): Promise<{ written: string[]; notes: number }>;
  /** Sends a proposal (or a failed job) back to the queue with a note. */
  sendBack(id: string, note?: string): Promise<AssistantJob>;
  cancel(id: string): Promise<AssistantJob>;
  setSettings(patch: Partial<AssistantPageState['settings']>): Promise<AssistantPageState>;
  /** Keeps the key in the operating system's store; empty removes it. */
  setApiKey(key: string): Promise<AssistantPageState>;
  /** A token for Claude Duet's connector. It is shown once. */
  makeToken(label: string): Promise<{ token: string; record: AssistantToken }>;
  revokeToken(id: string): Promise<void>;
  setConfidential(projectId: string, on: boolean): Promise<AssistantPageState>;
  digest(): Promise<Digest>;
  onChanged(cb: () => void): () => void;
}

export interface CadrelApi {
  assistant: AssistantApi;
  scope: ScopeApi;
  studios: StudiosApi;
  stages: StagesApi;
  workflow: WorkflowApi;
  policy: PolicyApi;
  lens: LensApi;
  canon: CanonApi;
  continuity: ContinuityApi;
  art: ArtApi;
  cover: CoverApi;
  knownNames: KnownNames;
  preflight: PreflightApi;
  launch: LaunchApi;
  work: WorkApi;
  docs: DocsApi;
  /** The Studio's community links (Discord, a reader group…): each Book's back matter only switches them on or off. */
  communities: { list(): Promise<{ id: string; name: string; url: string }[]>; save(links: { id?: string; name: string; url: string }[]): Promise<{ id: string; name: string; url: string }[]> };
  editing: EditingApi;
  desk: DeskApi;
  vault: VaultApi;
  /** The Studio's dictionary (step 24). */
  dictionary: { enabled(): Promise<boolean>; setEnabled(on: boolean): Promise<void>; list(): Promise<{ word: string; scopeId: string }[]>; add(word: string, scopeId?: string): Promise<void>; remove(word: string, scopeId?: string): Promise<void> };
  people: PeopleApi;
  myBooks: MyBooksApi;
  backup: BackupApi;
  studio: StudioApi;
  manage: ManageApi;
  theme: {
    get(): Promise<ThemeState>;
    set(change: { source?: ThemeSource; custom?: ThemeCustom | null }): Promise<ThemeState>;
    onChange(cb: (t: ThemeState) => void): () => void;
  };
  user: UserApi;
  /** What AI tools (the MCP server) may do to documents. Everything that changes a file is off until the person turns it on. */
  mcp: {
    get(): Promise<McpAccess>;
    set(change: Partial<McpAccess>): Promise<McpAccess>;
  };
  prefs: {
    folders(): Promise<AppFolders>;
    /** Opens a folder picker and moves the Cadrel folder there; null if cancelled. Write and Market follow it unless they were given folders of their own. */
    choose(which: FolderKey): Promise<AppFolders | null>;
    /** Back to the default place inside the Cadrel folder. */
    reset(which: FolderKey): Promise<AppFolders>;
    /** Restart Cadrel (to finish moving the Cadrel folder). */
    restart(): Promise<void>;
    /** The other Studios on this computer that have a Market library, whose captures can be brought into this Studio's. */
    marketStudios(): Promise<{ id: string; name: string; library: string }[]>;
    /** Copies another Studio's Market captures into this Studio's library (pages already here are kept; the other library is not changed). */
    marketFromStudio(id: string): Promise<{ added: number; alreadyHad: number; skipped: number }>;
    /** Sends this Studio's Market captures to its server and fetches the ones other people sent. Null where the Studio has no server for it. */
    shareCaptures(): Promise<{ sent: number; fetched: number; added: number; alreadyHad: number; skipped: number } | null>;
  };
  admin: AdminApi;
  assistants: AssistantsApi;
  market: {
    /** Tries Market's capture server again, for example after freeing the port some other program was holding it on. */
    reconnect(): Promise<void>;
    /** Stops Market's capture server deliberately, without closing its library, so the port is free right away for another program. */
    forceDisconnect(): Promise<void>;
    /** Quits the program holding Market's capture port (looked up now) and starts the server again. */
    freePort(): Promise<void>;
  };
  update: UpdateApi;
  bookRecord: BookRecordApi;
  navigate(page: Page): Promise<void>;
  /** Ctrl+K and F1, pressed anywhere in the window (a module's view too): the shell's own page shows them, over everything. */
  palette: { onOpen(cb: (mode: PaletteMode) => void): () => void; close(): Promise<void> };
  current(): Promise<Page>;
  onPage(cb: (page: Page) => void): () => void;
  overview(): Promise<Overview>;
  info(): Promise<ShellInfo>;
  windowInfo(): Promise<WindowInfo>;
  windowControl(action: 'minimize' | 'maximize' | 'close'): void;
  onWindowState(cb: (info: WindowInfo) => void): () => void;
}

/** The jobs a file can be chosen for. */
export type DocRole = 'bible' | 'outline' | 'blurb' | 'keywords' | 'premise' | 'arc';
