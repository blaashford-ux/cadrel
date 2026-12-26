import type { HeadingWords } from '@cadrel/kernel';
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, safeStorage, shell, type WebContents } from 'electron';
import { presentMatter } from '../src/shared/matterPresent';

import os from 'node:os';
import path from 'node:path';
import type { DraftRecord, ExportOutput, Prefs, Session, ThemeSource } from '../src/shared/api';
import { printEditionsToPublish } from './printEditions';
import { DraftStore } from './drafts';
import { readWithStamp, statStamp, writeFileAtomic } from './files';
import { sanitizeBookDetails } from '../src/shared/export/model';
import type { ExportDeps } from './export/run';
import { makeExportDeps, pdfResources, setAssetsDir, setFontLibraryDir, setFontLibrarySync } from './export/deps';
import { FontLibrary, FontRefused, FONT_LIBRARY_DIR, type FontSyncResult, type FontVault } from './fontLibrary';
import { omnibusBooks, planExport, planOmnibus, previewExport, printPreviewExport, runExport, runLorem, runOmnibus } from './export/run';
import { sanitizeOmnibusRecipe } from '../src/shared/export/omnibus';
import { loadDetails, renameSidecar, saveDetails, setMarked, existingSidecar, readMatterLink, writeMatterLink, readDesignLink, writeDesignLink, saveEditions } from './export/sidecar';
import { DesignStore } from './designSets';
import { createBookLayers, projectDirOf } from './bookLayers';
import { ProfileStore } from './formatProfiles';
import { applyProfile, defaultProfileFor, firstVisit, findProfile, NeedsConfirmation, planFor, undoFormat, type FormatSources } from './formatApply';
import { STARTER_DESIGNS, starterMatter } from '../src/shared/formatProfiles';
import { anyCapability, FORMAT_CHANNEL_CAPS, refusalFor } from '../src/shared/formatPermissions';
import { DESIGN_PATHS, sanitizeDesignLink, type DesignLink } from '../src/shared/designSets';
import { sanitizeEditions } from '../src/shared/export/editions';
import { MatterStore } from './matterSets';
import { MATTER_KINDS, MATTER_PATHS, PAGE_GROUPS, pagePaths, sanitizeLink, type MatterLink } from '../src/shared/matterSets';

import { createFile, createFolder, renameNode } from './fsops';
import { importDocxFiles, reviewDocxFiles } from './importDocx';
import { sidecarPathFor } from '../src/shared/export/sidecar';
import { appendFileSync, promises as fsp } from 'node:fs';
import { installMenu } from './menu';
import { openHelp } from './help';
import { registerWindowChrome, setChromeTheme } from './windowChrome';
import { confirmDelete, confirmMarkEdited, confirmOverwrite, confirmRecover, confirmUnsaved } from './prompts';
import { scanFolder } from './scan';
import { bundledFor, computerHas, misspelt } from './spelling';
import type { AiServerInfo } from '../src/shared/agent/config';
import { buildKit, WRITE_BRAND, type KitBrand } from '../src/shared/agent/kit';
import { AiRemote } from './aiRemote';
import { SKILLS } from '../mcp/skills.generated';
import { makeReviews } from '../src/shared/backend/reviews';
import { makeProjects } from '../src/shared/backend/projects';
import { mergeReviewFiles, parseReviewFile, serializeReviewFile } from '../src/shared/review/comments';
import { nodeFs } from './nodeFs';
import { bundledFont, fontFiles, previewFile, setLibraryFonts } from '../src/shared/export/fonts';
import { listInstalledFonts } from './fonts';
import { sanitizeAppDefaults } from '../src/shared/appDefaults';
import { defaultRootFolder, sanitizeProjectsSettings, withOpened, type ProjectsConfig, type ProjectStage, type ProjectSummary, type ProjectMeta, type RootListing, type ProjectTemplate } from '../src/shared/projects';
import * as projects from './projects';
import { existingFolder, SettingsStore } from './settings';
import { sanitizeThemeCustom, type ThemeCustom } from '../src/shared/theme';
import { checkBeforeLaunch, downloadInstaller } from './update';
import { fetchLatestRelease, fetchReleaseFor, type UpdateInfo } from '../src/shared/update';
import { READER_BLOCKED_CHANNELS } from './readerMode';
import type { SyncService } from '../src/shared/sync/service';
import { createDesktopSync } from './syncHost';
import { reviewOff } from '../src/shared/syncStub';
import { createStudioReader, type JoinedStudio } from '../src/shared/review/studioReader';
import { SHARED_WITH_ME } from '../src/shared/sync/rules';
import type { AuthorKit, BetaReadState, FileLock, ReviewSharingApi } from '../src/shared/api';
import { TextBlockStore } from './textBlocks';
import { CommunityStore } from './communityStore';

/** What the module needs from whoever hosts it: the window it lives in, its own renderer, and where its files and AI server are. */
/**
 * Shows a file in the system's file manager. Not done under test: on a machine with no file manager (a CI runner) the request can wait
 * for an answer that never comes, which hung the AI Kit test for its whole timeout there.
 */
const revealInFolder = (p: string): void => {
  if (process.env.CADREL_TEST !== '1') shell.showItemInFolder(p);
};

/** Where files are kept in a Studio's vault: what the host knows about a file's check-out. Paths are the absolute paths Write uses. */
export interface FileControl {
  state(file: string): Promise<FileLock>;
  checkOut(file: string, o?: { keepChanges?: boolean }): Promise<FileLock>;
  checkIn(file: string, comment?: string): Promise<FileLock>;
  undoCheckOut(file: string): Promise<FileLock>;
  /** An administrator takes the lock from whoever holds it. Refused unless they may. */
  release(file: string, reason: string): Promise<FileLock>;
  /** The chapters Beta Readers are sent for a manuscript; null when the file is not in the vault. */
  betaRead?(file: string): Promise<BetaReadState | null>;
  setBetaRead?(file: string, level: number, chapters: string[]): Promise<BetaReadState>;
  /** Every beta reader's notes on a manuscript, to be taken into the project. */
  betaNotes?(file: string): Promise<{ personId: string; name: string; text: string }[]>;
}

export interface WriteHost {
  /** The window that owns Write's view (the shell window, or Write's own window when standalone). */
  getWindow(): BrowserWindow | null;
  /** Write's renderer. In the shell this is a view inside the window, not the window's own page. */
  getContents(): WebContents | null;
  /** True when Write is the whole application (it then also owns the application menu). */
  standalone: boolean;
  /** Where settings.json, drafts, shares and sync state live. Defaults to the app's userData folder. */
  dataDir?: string;
  /** Folder holding the bundled `fonts/` and `vendor/`. Defaults to the app's own `assets` folder. */
  assetsDir?: string;
  /**
   * The AI server. `file` is what AI apps launch (outside the asar when packaged). `kitServer` makes the file that goes
   * into the Claude Desktop extension (default: `file` itself, which then has to be plain JavaScript that runs under
   * Claude's own Node); a host whose server needs its own runtime passes a launcher. `brand` names the kit.
   * Default: Write's own server and the Cadrel Write brand.
   */
  mcp?: { file: string; kitServer?: () => Promise<Uint8Array>; brand?: KitBrand; /** More arguments for the server, appended to the ones Write passes (a host pins the server to its own data this way). */ extraArgs?: () => string[] };
  /**
   * When set, the host owns appearance (the Cadrel shell does): the light/dark choice and the custom colours are read from
   * and written to it instead of Write's own settings, and Settings → Appearance points there.
   */
  theme?: { get(): { source: ThemeSource; custom?: ThemeCustom }; set(change: { source?: ThemeSource; custom?: ThemeCustom | null }): void };
  /**
   * Where projects live when the person has not chosen a folder of their own: the host's default (Cadrel puts it at <Cadrel folder>/Write).
   * When set, Write needs no first-run setup, and the folder is created if it is missing.
   */
  defaultRoot?: () => string;
  /**
   * When set, the host says whether the person may do something in the Studio (a capability such as `format.edit`). Write asks before changing
   * a book's format settings, editions or design sets and before exporting. Without it (Write on its own) everything is allowed.
   */
  can?: (capability: string) => Promise<boolean>;
  /**
   * When set, the host is told after each export which print editions were made and what each laid out as (pages, trim, paper, bleed, ISBN), so it can
   * keep them for the Cover Designer. `bookKey` is the project's folder name and the manuscript's path in it. A failure here never fails the export.
   */
  /** A word added to the dictionary from a page of Write's own, for the Studio to keep. */
  learnWord?: (word: string) => void;
  /** Left alone until Cadrel closes. */
  ignoreWord?: (word: string) => void;
  /** The Studio's dictionary, for a checker. */
  words?: () => Promise<string[]>;
  onPrintEditions?: (bookKey: string, editions: { editionId: string; name: string; pages: number; spec: NonNullable<ExportOutput['spec']>; madeAt: string }[]) => Promise<boolean | string | void> | boolean | string | void;
  /** When set, files are kept in a Studio's vault: they are read-only until checked out, and Write shows Check out / Check in (the host does the work). */
  files?: FileControl;
  /**
   * When set, renames and deletes go through the host first, so the Studio's vault learns of them and they stay done after a sync. Each returns
   * false when the path is not the host's to keep, and Write does it itself.
   */
  tracked?: { rename(from: string, to: string): Promise<boolean>; remove(path: string, discard: (path: string) => Promise<void>): Promise<boolean> };
  /** When set, the host says whether a file may be saved now (a closed Book may not), and a save it refuses is not made. */
  writable?: (file: string) => Promise<boolean>;
  /** The series a manuscript's Book is in, and its number, from the host's records. */
  series?: (file: string) => Promise<{ name: string; number: number | null } | null>;
  /** True when the host keeps this Book's title, subtitle and author, so Write only shows them. */
  keepsIdentity?: (file: string) => Promise<boolean>;
  /** When set, the host decides where projects are kept, whatever Write's own Root Folder setting says (Cadrel's Projects folder). */
  projectsFolder?: () => string;
  /** When set, the project templates are the host's (Cadrel's Admin page governs them); Write's own are ignored and not editable. */
  templates?: () => ProjectTemplate[];
  /** When set, the host's workflow stage per project folder name. Write has no statuses of its own; this is shown read-only and never saved. */
  projectStages?: () => Promise<ReadonlyMap<string, ProjectStage>>;
  /** When set, Cadrel Write's own updater is off and says this (a host app updates as a whole). */
  updatesDisabledReason?: string;
  /**
   * Cadrel Reader: only for reading projects other people shared and giving feedback. The channels for writing, sharing, exporting, AI and
   * managing projects are not registered, invitations to edit are refused, the menu is the short one, and updates come from Reader's releases.
   */
  reader?: boolean;
  /**
   * The Studios the person has already joined in the host (Cadrel keeps their key), so Write can read what is shared with them there as a Beta
   * Reader: the Read tab lists those manuscripts, read-only with notes, exactly as Cadrel Reader does. Without it Write has nothing to read.
   */
  betaReading?: () => Promise<JoinedStudio[]>;
  /** The Studio's vault as a place for fonts every member shares (Cadrel supplies it; Write on its own has none, so uploads stay on this computer). */
  fontVault?: () => FontVault | null;
  /** The author's profile and published books, for the Book Details form (Cadrel gives them; Write on its own has neither). */
  author?: () => Promise<AuthorKit | null>;
  /** The cover and blurb of one of the author's books, for the Also By page. */
  bookCard?: (asin: string) => Promise<import('../src/shared/api').BookCard | null>;
  /**
   * Art, for a book's cover: the pictures in the Studio's Art that could be it, and the bytes of one (its approved version, else the newest), whether
   * or not it was ever exported from Art. `file` is the manuscript's absolute path. The Cadrel shell gives it; Write on its own has none.
   */
  art?: {
    covers(file: string): Promise<import('../src/shared/api').ArtCoverChoice[]>;
    image(file: string, assetId: string): Promise<{ bytes: Uint8Array; version: number | null; approved: boolean; name: string } | null>;
    /** Makes a picture from disk an asset of the manuscript's project; null when the folder belongs to none. */
    add?(file: string, source: string): Promise<string | null>;
  };
}

export let settings: SettingsStore;
/** The optional online door for AI apps (off until the user turns it on). */
let aiRemote: AiRemote;
let drafts: DraftStore;
let host: WriteHost;
let dataDir = '';
/** The Studio's saved front and back matter sets. */
let matterStore: MatterStore | null = null;
/** The Studio's saved design sets. */
let designStore: DesignStore | null = null;
/** The Studio's saved format profiles and each Series' default. */
let profileStore: ProfileStore | null = null;
const pendingFiles: string[] = [];
/** A downloaded installer to start once the app has exited (see `update:install`). */
let installerToRun: string | null = null;

export function queueFile(file: string): void {
  if (!pendingFiles.includes(file)) pendingFiles.push(file);
  const win = host?.getWindow();
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    host.getContents()?.send('app:launchFiles');
  }
}

// Paths the renderer may read/write: only inside the folder the user picked.
let openRoot: string | null = null;

function inRoot(p: string, opts: { allowRoot?: boolean } = {}): string {
  if (!openRoot) throw new Error('No folder is open');
  const full = path.resolve(p);
  const rel = path.relative(openRoot, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Path is outside the opened folder');
  if (rel === '' && !opts.allowRoot) throw new Error('Refusing to operate on the root folder itself');
  return full;
}

// ---- Google Drive sync ------------------------------------------------------------------------------
// The Desktop OAuth client secret is injected when the app is built (scripts/build-electron.mjs); `CADREL_WRITE_GOOGLE_CLIENT_SECRET`
// works for `npm run dev`. For installed apps Google does not treat it as confidential.
const GOOGLE_SECRET = process.env.CADREL_WRITE_GOOGLE_CLIENT_SECRET_BUILD || process.env.CADREL_WRITE_GOOGLE_CLIENT_SECRET || '';

let sync: SyncService | null = null;
let syncRoot: string | null = null;
let syncReady: Promise<SyncService> | null = null;
let stopSyncStatus: (() => void) | null = null;

/** The sync service for the current Root Folder (a new one if the Root changed), loaded and polling. */
function ensureSync(): Promise<SyncService> {
  const root = projectsRoot();
  if (!syncReady || syncRoot !== root) {
    sync?.stop();
    stopSyncStatus?.();
    syncRoot = root;
    const svc = createDesktopSync({
      userData: dataDir,
      root,
      clientSecret: GOOGLE_SECRET,
      device: os.hostname(),
      openUrl: (url) => shell.openExternal(url),
      encrypt: (plain) => (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(plain) : null),
      decrypt: (data) => safeStorage.decryptString(data),
      trash: (file) => shell.trashItem(file)
    });
    sync = svc;
    stopSyncStatus = svc.onSyncStatus((st) => {
      host.getContents()?.send('sync:status', st);
    });
    syncReady = svc.load().then(() => {
      svc.startPolling(120_000);
      return svc;
    });
  }
  return syncReady;
}

/**
 * How an AI app launches the MCP server. The installed app runs it with itself in Node mode, so users need no Node.js;
 * the file sits outside app.asar (see `asarUnpack`) because an outside program can't read inside the archive.
 */
async function aiServer(): Promise<AiServerInfo | null> {
  // Cadrel Write's own server is a plain-JavaScript file that an outside program must be able to read, so it sits outside the asar. A host's server
  // is started by the app's own runtime, which reads inside the asar, and needs its dependencies from there, so its path is used as given.
  const file = host.mcp?.file ?? path.join(app.getAppPath(), 'dist-electron', 'mcp', 'cadrel-write-mcp.js').replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
  if (!(await fsp.stat(file).catch(() => null))) return null;
  const root = path.resolve(projectsRoot());
  const args = [file, '--root', root, ...(host.mcp?.extraArgs?.() ?? [])];
  return app.isPackaged ? { root, command: process.execPath, args, env: { ELECTRON_RUN_AS_NODE: '1' } } : { root, command: 'node', args };
}

/** Saves the AI Kit into the user's Downloads folder (replacing an earlier copy of the same files) and shows it. */
async function exportAiKit(): Promise<string> {
  const info = await aiServer();
  if (!info) throw new Error(`This build of ${host.mcp?.brand?.name ?? 'Cadrel Write'} doesn’t include the AI connection.`);
  const brand = host.mcp?.brand ?? WRITE_BRAND;
  const dest = path.join(app.getPath('downloads'), brand.folder);
  const files = buildKit({
    skills: SKILLS,
    server: host.mcp?.kitServer ? await host.mcp.kitServer() : await fsp.readFile(info.args[0]),
    version: app.getVersion(),
    root: info.root,
    serverPath: path.join(dest, `${brand.id}-mcp.js`),
    brand,
    extraArgs: host.mcp?.extraArgs?.(),
  });
  for (const f of files) {
    const target = path.join(dest, ...f.path.split('/'));
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, f.data);
  }
  revealInFolder(path.join(dest, 'README.txt'));
  return dest;
}

/** A project in the Root Folder (so the Sharing page can reach it with no folder open) or anything inside the open folder. */
function reviewPath(p: string): string {
  const full = path.resolve(p);
  const rel = path.relative(path.resolve(projectsRoot()), full);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel) && !rel.includes(path.sep)) return full;
  return inRoot(p, { allowRoot: true });
}

/** Sharing for review, built on the sync service's Google sign-in. */
/**
 * The author's side of beta reading: every Beta Reader's notes on the active manuscript are taken into the project as that reader's review
 * file, merged with what is already there, so they show in the Notes panel beside everyone else's. A reader's notes are theirs alone: this only
 * adds to the project, and the Studio keeps nothing of the author's in the reader's file.
 */
async function takeBetaNotes(dir: string): Promise<{ changed: boolean; errors: string[] }> {
  const out = { changed: false, errors: [] as string[] };
  try {
    const active = (await makeProjects(nodeFs).readMeta(dir))?.activeManuscript ?? null;
    if (!active || !host.files?.betaNotes) return out;
    const theirs = await host.files.betaNotes(path.join(dir, ...active.split('/')));
    if (theirs.length === 0) return out;
    const reviews = makeReviews(nodeFs);
    const have = new Map((await reviews.list(dir)).map((r) => [r.id, r.text]));
    for (const n of theirs) {
      const id = n.personId.replace(/[^A-Za-z0-9_-]/g, '');
      if (!id) continue;
      const incoming = parseReviewFile(n.text);
      if (!incoming) continue;
      const mine = parseReviewFile(have.get(id) ?? '');
      const text = serializeReviewFile(mine ? mergeReviewFiles(incoming, mine) : incoming);
      if (text !== have.get(id)) {
        await reviews.save(dir, id, text);
        out.changed = true;
      }
    }
  } catch (e) {
    out.errors.push(e instanceof Error ? e.message : String(e));
  }
  return out;
}

let studioReader: ReviewSharingApi | null = null;
/** Cadrel Reader reads and comments through a Cadrel Studio (an invited Beta Reader), not through Google Drive. */
function studioReaderHost(): ReviewSharingApi {
  return (studioReader ??= createStudioReader({
    fs: nodeFs,
    root: projectsRoot(),
    stateFile: path.join(dataDir, 'studios.json'),
    fetchFn: (input, init) => fetch(input, init),
    // the private key is sealed by the operating system's store where there is one
    seal: (plain) => (safeStorage.isEncryptionAvailable() ? `os:${safeStorage.encryptString(plain).toString('base64')}` : `plain:${plain}`),
    unseal: (sealed) => (sealed.startsWith('os:') ? safeStorage.decryptString(Buffer.from(sealed.slice(3), 'base64')) : sealed.replace(/^plain:/, '')),
    appName: 'Cadrel Reader'
  }));
}

/** A reader's Studio; for the author's Write there is nothing to join (their beta readers' notes are taken in by `review:exchange`). */
async function reviewHost(): Promise<ReviewSharingApi> {
  if (host.reader) return studioReaderHost();
  // not kept between calls: the Studio (and so the folder the manuscripts go in) is the host's current one
  if (host.betaReading) {
    return createStudioReader({
      fs: nodeFs, root: projectsRoot(), fetchFn: (input, init) => fetch(input, init), joined: host.betaReading,
      seal: (plain) => `plain:${plain}`, unseal: (sealed) => sealed.replace(/^plain:/, ''), appName: 'Cadrel'
    });
  }
  return reviewOff;
}

/** Something on disk changed because of the user: sync soon (does nothing unless Google Drive is connected). */
const touched = () => sync?.syncSoon();
/** Channels that change the user's files: a pass follows them. */
const SYNC_TRIGGERS = new Set([
  'fs:writeFile', 'fs:createFile', 'fs:importDocx', 'fs:importDocxReview', 'fs:importDocxApply', 'fs:createFolder', 'fs:renameNode', 'fs:toReports', 'fs:trashNode', 'export:saveDetails', 'export:setMarked', 'export:relink', 'matter:link', 'design:link', 'design:save', 'design:delete', 'editions:save', 'format:apply', 'format:firstVisit', 'format:undo', 'format:saveProfile', 'format:deleteProfile', 'format:setDefault',
  'projects:create', 'projects:update', 'projects:rename', 'projects:duplicate', 'projects:delete', 'projects:convert', 'projects:progress', 'projects:addMissing'
]);

const defaultRoot = () => host?.defaultRoot?.() ?? defaultRootFolder(app.getPath('home'));
const projectsRoot = () => host?.projectsFolder?.() ?? settings.projects().rootFolder ?? defaultRoot();
/** Puts the host's stage on a project's metadata (by folder name); without a host there is none. */
let lastStages: ReadonlyMap<string, ProjectStage> | null = null;
const stagesNow = async (): Promise<ReadonlyMap<string, ProjectStage> | null> => {
  if (!host?.projectStages) return null;
  // When the stages cannot be fetched (the Studio's server is away or erroring) the last ones are kept: a project must not lose its stage, and with
  // it the edited / not edited dots, because one request failed.
  try {
    return (lastStages = await host.projectStages());
  } catch {
    return lastStages ?? new Map<string, ProjectStage>();
  }
};
const stagedList = async (listing: RootListing): Promise<RootListing> => {
  const stages = await stagesNow();
  return stages ? { ...listing, projects: listing.projects.map((p: ProjectSummary) => ({ ...p, meta: { ...p.meta, stage: stages.get(path.basename(p.path)) ?? null } })) } : listing;
};
const staged = async <T extends ProjectMeta | null>(dir: string, meta: T): Promise<T> => {
  const stages = await stagesNow();
  return meta && stages ? { ...meta, stage: stages.get(path.basename(dir)) ?? null } : meta;
};
const templatesList = (): ProjectTemplate[] => host?.templates?.() ?? settings.projects().templates;
const dirExists = (p: string) => fsp.stat(p).then((st) => st.isDirectory(), () => false);

/** A path that is a direct child of the Root Folder (a project), or the folder currently open. */
/** Makes a project folder from a template. The same call serves Write's own IPC and a host (Cadrel's Projects page). */
async function createProjectFolder(name: string, templateId: string) {
  const template = templatesList().find((t) => t.id === templateId);
  if (!template) throw new Error('That template no longer exists.');
  await fsp.mkdir(projectsRoot(), { recursive: true });
  return projects.createProject(projectsRoot(), String(name), template, { app: settings.appDefaults() });
}

let fontLibrary: FontLibrary;
let lastFontSync = 0;
let fontSyncing: Promise<FontSyncResult | null> | null = null;

/** Brings the font library level with the Studio's vault. `force` skips the half-minute rest between runs; null when there is no vault. */
async function syncFonts(force: boolean): Promise<FontSyncResult | null> {
  const vault = host.fontVault?.() ?? null;
  if (!vault) return null;
  if (!force && Date.now() - lastFontSync < 30_000) return null;
  fontSyncing ??= fontLibrary.sync(vault).finally(() => {
    lastFontSync = Date.now();
    fontSyncing = null;
  });
  return fontSyncing;
}

/** A font as a data URL for the preview line: a shipped font, or one from the Studio font library (null for any other). */
async function fontPreview(family: string): Promise<string | null> {
  setLibraryFonts(await fontLibrary.families());
  const b = bundledFont(String(family));
  if (!b) return null;
  const f = fontFiles(b)[0];
  const data = await fsp.readFile(path.join(b.library?.dir ?? path.join(pdfResources().fontsDir, b.slug), b.library ? f.file : previewFile(b))).catch(() => null);
  return data ? `data:font/${f.format === 'opentype' ? 'otf' : 'ttf'};base64,${data.toString('base64')}` : null;
}

/** A rename or delete, through the host when it keeps the path in a vault. */
async function moveTracked(from: string, to: string): Promise<void> {
  if (!(await host.tracked?.rename(from, to))) await nodeFs.rename(from, to);
}
async function trashTracked(p: string): Promise<void> {
  if (!(await host.tracked?.remove(p, (x) => shell.trashItem(x)))) await shell.trashItem(p);
}

async function renameProjectFolder(p: string, name: string): Promise<string> {
  const from = projectPath(p);
  const to = await projects.renameProject(from, String(name), moveTracked);
  if (openRoot && (openRoot === from || openRoot.startsWith(from + path.sep))) openRoot = to + openRoot.slice(from.length);
  return to;
}

/** A project the host asked Write to open, held until Write's page is there to take it. */
let pendingProject: string | null = null;
/** A file (relative to the project folder) to open once the project is open: set with the project, taken once. */
let pendingFile: string | null = null;
/** Cadrel Reader: an invitation link the app was opened with, until the window collects it. */
let pendingInvite: string | null = null;

function projectPath(p: string): string {
  const full = path.resolve(p);
  const root = path.resolve(projectsRoot());
  const rel = path.relative(root, full);
  const direct = rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel) && !rel.includes(path.sep);
  if (!direct && !(openRoot && full === openRoot)) throw new Error('That is not a project in the Root Folder');
  return full;
}

const bookLayers = createBookLayers({
  appDefaults: () => settings.appDefaults(),
  matterSets: async () => (await matterStore?.list()) ?? [],
  designSets: async () => (await designStore?.list()) ?? []
});
const { layersFor, defaultsFor } = bookLayers;

/** The book fields the enclosing project and the linked matter sets supply (so the book dialogs can say where each value comes from). */
async function projectFieldsFor(file: string): Promise<{ project: string[]; set: string[]; design: string[] }> {
  const { project, set, design } = await layersFor(file);
  return { project, set, design };
}

const isMarkdown = (p: string) => /\.(md|markdown)$/i.test(p);

/** Files with unsaved edits in the renderer. Reported by the renderer. */
let dirtyFiles: string[] = [];

function setTheme(theme: ThemeSource): void {
  if (host.theme) return host.theme.set({ source: theme });
  nativeTheme.themeSource = theme;
  settings.update((s) => {
    s.theme = theme;
  });
}

function registerIpc(): void {
  const winOf = (e: Electron.IpcMainInvokeEvent) => BrowserWindow.fromWebContents(e.sender);
  /** `ipcMain.handle` that also nudges Google Drive sync after the handlers that change the user's files. */
  const handle = (channel: string, listener: (e: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown) =>
    ipcMain.handle(channel, async (e, ...args) => {
      const need = FORMAT_CHANNEL_CAPS[channel];
      if (need && host.can && !(await anyCapability(need, host.can))) throw new Error(refusalFor(channel));
      const result = await listener(e, ...args);
      if (SYNC_TRIGGERS.has(channel)) touched();
      return result;
    });

  handle('dialog:pickFolder', async (e) => {
    const win = winOf(e);
    const opts = { properties: ['openDirectory' as const] };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return res.canceled || res.filePaths.length === 0 ? null : path.resolve(res.filePaths[0]);
  });
  handle('settings:getLastFolder', () => existingFolder(settings.get().lastFolder));
  handle('fs:scanFolder', async (_e, root: string) => {
    const tree = await scanFolder(path.resolve(root));
    openRoot = path.resolve(root);
    settings.update((s) => {
      s.lastFolder = openRoot!;
    });
    return tree;
  });
  handle('fs:readFile', (_e, p: string) => readWithStamp(inRoot(p)));
  const reviews = makeReviews(nodeFs);
  handle('review:list', (_e, project: string) => reviews.list(reviewPath(project)));
  handle('review:delete', (_e, project: string, id: string) => reviews.remove(reviewPath(project), id));
  handle('ai:server', aiServer);
  handle('ai:exportKit', exportAiKit);
  handle('ai:remote:get', () => aiRemote.status());
  handle('ai:remote:set', (_e, enabled: boolean) => aiRemote.setEnabled(enabled === true));
  handle('ai:remote:reset', () => aiRemote.resetToken());
  handle('review:save', (_e, project: string, id: string, text: string) => reviews.save(reviewPath(project), id, text));
  handle('fs:statFile', (_e, p: string) => statStamp(inRoot(p)));
  handle('fs:writeFile', async (_e, p: string, content: string) => {
    const full = inRoot(p);
    if (!isMarkdown(full)) throw new Error('Refusing to write a non-Markdown file');
    if (host.writable && !(await host.writable(full))) throw new Error('This book is closed, so it cannot be changed. Reopen it on the Overview to edit it.');
    // in a Studio's vault a file is changed by checking it out; this is the last guard, the editor is read-only until it is
    const lock = host.files ? await host.files.state(full) : null;
    if (lock && (lock.kind === 'free' || lock.kind === 'other' || lock.kind === 'unprotected')) {
      throw new Error(lock.kind === 'other' ? `${lock.by} has this file checked out. You can read it, and change it once they have checked it in.` : 'This file is checked in. Check it out to change it.');
    }
    return writeFileAtomic(full, content);
  });
  handle('files:state', (_e, p: string) => (host.files ? host.files.state(inRoot(p)) : { kind: 'unmanaged' as const }));
  handle('files:checkOut', (_e, p: string, o?: { keepChanges?: boolean }) => (host.files ? host.files.checkOut(inRoot(p), { keepChanges: o?.keepChanges === true }) : { kind: 'unmanaged' as const }));
  handle('files:checkIn', (_e, p: string, comment?: string) => (host.files ? host.files.checkIn(inRoot(p), typeof comment === 'string' ? comment : '') : { kind: 'unmanaged' as const }));
  handle('files:release', (_e, p: string, reason: string) => (host.files ? host.files.release(inRoot(p), typeof reason === 'string' ? reason : '') : { kind: 'unmanaged' as const }));
  handle('files:betaRead', (_e, p: string) => (host.files?.betaRead ? host.files.betaRead(inRoot(p)) : null));
  handle('files:setBetaRead', (_e, p: string, level: number, chapters: string[]) => {
    if (!host.files?.setBetaRead) throw new Error('Beta reading needs the Studio’s vault.');
    return host.files.setBetaRead(inRoot(p), Number.isInteger(level) ? level : 1, Array.isArray(chapters) ? chapters.filter((k) => typeof k === 'string') : []);
  });
  handle('files:undo', (_e, p: string) => (host.files ? host.files.undoCheckOut(inRoot(p)) : { kind: 'unmanaged' as const }));
  handle('fs:createFile', (_e, dir: string, name: string, content?: string) =>
    createFile(inRoot(dir, { allowRoot: true }), name, content)
  );
  // Word files picked for an import, so Apply can only name files the person chose
  const pickedDocx = new Set<string>();
  const pickDocx = async (e: Electron.IpcMainInvokeEvent): Promise<string[] | null> => {
    const win = winOf(e);
    const opts = { title: 'Import Word documents', properties: ['openFile' as const, 'multiSelections' as const], filters: [{ name: 'Word documents', extensions: ['docx'] }] };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths;
  };
  handle('fs:importDocx', async (e, dir: string) => {
    const target = inRoot(dir, { allowRoot: true });
    const files = await pickDocx(e);
    if (!files) return null;
    return importDocxFiles(target, files, {}, (p) => e.sender.send('import:progress', p));
  });
  handle('fs:importDocxReview', async (e, dir: string) => {
    inRoot(dir, { allowRoot: true });
    const files = await pickDocx(e);
    if (!files) return null;
    pickedDocx.clear();
    for (const f of files) pickedDocx.add(f);
    return reviewDocxFiles(files, (p) => e.sender.send('import:progress', p));
  });
  handle('fs:importDocxApply', async (e, dir: string, decisions: Record<string, Record<string, boolean>>) => {
    const target = inRoot(dir, { allowRoot: true });
    const safe: Record<string, Record<string, boolean>> = {};
    for (const [file, d] of Object.entries(decisions && typeof decisions === 'object' ? decisions : {})) {
      if (!pickedDocx.has(file)) continue;
      safe[file] = Object.fromEntries(Object.entries(d ?? {}).filter(([, v]) => typeof v === 'boolean'));
    }
    const sources = [...pickedDocx];
    pickedDocx.clear();
    return importDocxFiles(target, sources, safe, (p) => e.sender.send('import:progress', p));
  });
  handle('fs:createFolder', (_e, dir: string, name: string) =>
    createFolder(inRoot(dir, { allowRoot: true }), name)
  );
  handle('fs:renameNode', async (_e, p: string, newName: string) => {
    const from = inRoot(p);
    const to = await renameNode(from, newName, moveTracked);
    if (isMarkdown(from)) await renameSidecar(from, to).catch(() => undefined); // export settings follow the file
    return to;
  });
  /** An analysis report left beside its manuscript (where they used to be made) goes to the folder's Reports, with its history. */
  handle('fs:toReports', async (_e, p: string) => {
    const from = inRoot(p);
    const dir = path.join(path.dirname(from), 'Reports');
    const to = path.join(dir, path.basename(from));
    if (path.basename(path.dirname(from)) === 'Reports' || (await fsp.stat(to).then(() => true, () => false))) return null;
    await fsp.mkdir(dir, { recursive: true });
    await moveTracked(from, to);
    return to;
  });
  handle('fs:trashNode', async (_e, p: string) => {
    const full = inRoot(p);
    await trashTracked(full);
    if (isMarkdown(full)) {
      const sidecar = await existingSidecar(full);
      if (sidecar) await trashTracked(sidecar).catch(() => undefined);
    }
  });

  // --- export: book details ---
  /**
   * A manuscript anywhere in the Root Folder, not only in the open project: Cadrel's Matter and Export pages work on every Book of a Series,
   * whatever is open in the editor (or with nothing open).
   */
  const inBooks = (p: string): string => {
    const full = path.resolve(p);
    for (const base of [openRoot, projectsRoot()]) {
      if (!base) continue;
      const rel = path.relative(path.resolve(base), full);
      if (rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)) return full;
    }
    throw new Error('That file is not in the Root Folder');
  };
  const mdPath = (p: string) => {
    const full = inBooks(p);
    if (!isMarkdown(full)) throw new Error('Only Markdown files can be exported');
    return full;
  };
  handle('export:getDetails', async (_e, p: string) => {
    const file = mdPath(p);
    const loaded = await loadDetails(file, await defaultsFor(file), await projectFieldsFor(file));
    return (await host.keepsIdentity?.(file).catch(() => false)) ? { ...loaded, kept: true } : loaded;
  });
  handle('export:saveDetails', async (_e, p: string, details: unknown, overrides?: unknown) =>
    saveDetails(
      mdPath(p),
      sanitizeBookDetails(details),
      Array.isArray(overrides) ? overrides.filter((x): x is string => typeof x === 'string') : undefined,
      await defaultsFor(mdPath(p))
    )
  );
  handle('export:setMarked', async (_e, p: string, marked: boolean) =>
    setMarked(mdPath(p), marked === true, await defaultsFor(mdPath(p)), await projectFieldsFor(mdPath(p)))
  );
  handle('export:readBook', async (_e, p: string) => (await readWithStamp(mdPath(p))).text);
  handle('export:relink', async (_e, sidecar: string, md: string) => {
    const from = inRoot(sidecar);
    const target = sidecarPathFor(mdPath(md));
    if (!from.toLowerCase().endsWith('.export.json')) throw new Error('Not an export-settings file');
    try {
      await fsp.lstat(target);
      throw new Error('That file already has export settings.');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    await fsp.rename(from, target);
  });
  // --- export ---
  const communities = new CommunityStore(path.join(dataDir, 'community-links.json'));
  // what the export needs besides the book: the profile's Patreon (where there is a profile) and the Studio's community links
  const authorLinks = async () => {
    const profile = host.author ? (await host.author().catch(() => null))?.profile : null;
    return { patreonUrl: profile?.patreonUrl ?? '', patreonCta: profile?.patreonCta ?? '', communities: await communities.list() };
  };
  const exportDeps = (): ExportDeps => {
    const art = host.art;
    const base = makeExportDeps(undefined, (file) => defaultsFor(file), authorLinks);
    // the series and number come from the host's records, so the finished book names them without a second copy to keep up to date
    const loadDetails = async (file: string) => {
      const details = await base.loadDetails(file);
      const series = await host.series?.(file).catch(() => null);
      // approving a cover in Art uses it: a Book that has chosen none gets the approved one
      const cover = details.export.epub.coverImage ? undefined : (await art?.covers(file).catch(() => []))?.find((c) => c.approved && c.kind === 'cover');
      const chosen = cover ? { ...details, export: { ...details.export, epub: { ...details.export.epub, coverImage: `art:${cover.assetId}` } } } : details;
      return series ? { ...chosen, series } : chosen;
    };
    return { ...base, loadDetails, ...(art ? { artImage: (file: string, id: string) => art.image(file, id) } : {}) };
  };
  printSizing = {
    async editions(file) {
      const deps = exportDeps();
      const changed = await Promise.all([file, await existingSidecar(file)].map((p) => (p ? fsp.stat(p).then((s) => s.mtimeMs, () => 0) : 0)));
      const all = (await deps.loadEditions?.(file).catch(() => undefined)) ?? [];
      return { changedAt: new Date(Math.max(...changed)).toISOString(), stores: [...new Set(all.filter((x) => x.kind === 'ebook').map((x) => x.channel))], editions: all.filter((x) => x.kind !== 'ebook' && x.kind !== 'word').map((x) => ({ editionId: x.id, name: x.name, kind: x.kind, trim: x.trim, paper: x.paper })) };
    },
    async layOut(file, editionId, signal) {
      const deps = exportDeps();
      const r = await printPreviewExport(file, deps, await deps.loadDetails(file), [1], () => undefined, editionId, 'proof', signal);
      if (signal.aborted) return { ok: false, reason: 'Cancelled.' };
      if (!r.laidOut?.pages) return { ok: false, reason: r.errors[0] ?? 'That edition could not be laid out.' };
      const told = await tellHostPrintEditions(file, [r.laidOut]);
      if (told !== true && told !== undefined) return { ok: false, reason: `It was laid out, but its size could not be saved: ${typeof told === 'string' ? told : 'the Studio did not take it'}.` };
      return { ok: true, pages: r.laidOut.pages };
    }
  };
  handle('community:list', () => communities.list());
  handle('text:replace', (e, word: unknown) => void e.sender.replaceMisspelling(String(word)));
  handle('text:learn', (e, word: unknown) => {
    e.sender.session.addWordToSpellCheckerDictionary(String(word));
    host.learnWord?.(String(word));
  });
  handle('text:ignore', (e, word: unknown) => {
    e.sender.session.addWordToSpellCheckerDictionary(String(word));
    host.ignoreWord?.(String(word));
  });
  // the shipped dictionaries stand in where this computer's checker has not got the book's language
  const failedDictionaries = new Set<string>();
  const watched = new WeakSet<object>();
  handle('text:bundled', (e, language: unknown) => {
    const session = e.sender.session;
    if (!watched.has(session)) {
      watched.add(session);
      session.on('spellcheck-dictionary-download-failure', (_x, code) => void failedDictionaries.add(code));
    }
    const want = String(language);
    if (computerHas(want, session.availableSpellCheckerLanguages, failedDictionaries)) return 'computer';
    return bundledFor(want) ? 'bundled' : 'none';
  });
  handle('text:check', async (_e, language: unknown, words: unknown) => misspelt(String(language), Array.isArray(words) ? words.filter((w): w is string => typeof w === 'string') : []));
  handle('text:words', async () => (await host.words?.().catch(() => [])) ?? []);
  handle('text:language', (e, language: unknown) => {
    // the book's own language, where this computer's checker knows it
    const want = String(language);
    const has = e.sender.session.availableSpellCheckerLanguages;
    const use = has.find((l) => l === want) ?? has.find((l) => l.startsWith(`${want.split('-')[0]}-`)) ?? has.find((l) => l === want.split('-')[0]);
    if (use) e.sender.session.setSpellCheckerLanguages([use]);
  });
  handle('community:save', (_e, links: unknown) => communities.save(links));
  // --- saved text blocks and the author's profile, for the Book Details form ---
  const blocks = new TextBlockStore(path.join(dataDir, 'text-blocks.json'));
  handle('blocks:list', () => blocks.list());
  handle('blocks:save', (_e, input: { kind?: unknown; name?: unknown; text?: unknown }) => blocks.save({ kind: input?.kind, name: input?.name, text: input?.text }));
  handle('blocks:delete', (_e, id: string) => blocks.remove(String(id)));
  // --- saved front and back matter sets, and which ones each book uses ---
  const matter = (matterStore = new MatterStore(path.join(dataDir, 'matter-sets.json'), undefined, async () => starterMatter((await host.author?.().catch(() => null))?.profile)));
  handle('matter:list', () => matter.list());
  handle('matter:save', (_e, input: { id?: unknown; kind?: unknown; name?: unknown; overrides?: unknown }) =>
    matter.save({ id: input?.id, kind: input?.kind, name: input?.name, overrides: input?.overrides })
  );
  handle('matter:delete', (_e, id: string) => matter.remove(String(id)));
  // --- saved design sets (whole-book looks), the one a book uses, and its editions ---
  const design = (designStore = new DesignStore(path.join(dataDir, 'design-sets.json'), undefined, STARTER_DESIGNS));
  const profiles = (profileStore = new ProfileStore(path.join(dataDir, 'format-profiles.json')));
  const formatSources: FormatSources = { designSets: () => design.list(), matterSets: () => matter.list(), profiles: () => profiles.list(), defaultProfileFor: (p) => profiles.defaultFor(p), defaultsFor };
  handle('design:list', () => design.list());
  handle('design:save', (_e, input: { id?: unknown; name?: unknown; overrides?: unknown }) => design.save({ id: input?.id, name: input?.name, overrides: input?.overrides }));
  handle('design:delete', (_e, id: string) => design.remove(String(id)));
  /** Points a book at a design set (its own look fields are dropped so the set shows through), or off one (`copy` keeps the set's look as the book's own). */
  handle('design:link', async (_e, p: string, id: unknown, copy?: unknown) => {
    const file = mdPath(p);
    const sets = await design.list();
    const target = typeof id === 'string' ? sets.find((s) => s.id === id) : undefined;
    if (typeof id === 'string' && !target) throw new Error('That design set no longer exists.');
    const current = await readDesignLink(file);
    const link = sanitizeDesignLink({ design: target?.id ?? null });
    const was = current.design ? sets.find((s) => s.id === current.design) : undefined;
    await writeDesignLink(file, link, await defaultsFor(file, undefined, link), { clear: DESIGN_PATHS, keep: !target && copy === true && was ? was.overrides : undefined });
    return link;
  });
  handle('format:caps', async () => {
    const can = host.can ?? (async () => true);
    const any = (caps: readonly string[]) => anyCapability(caps, can);
    return { edit: await any(FORMAT_CHANNEL_CAPS['export:saveDetails']), export: await any(FORMAT_CHANNEL_CAPS['export:run']), design: await any(FORMAT_CHANNEL_CAPS['design:save']) };
  });
  // --- format profiles: one name for a design set, matter sets and editions ---
  handle('format:profiles', () => profiles.list());
  handle('format:saveProfile', (_e, input: { id?: unknown; name?: unknown; design?: unknown; front?: unknown; back?: unknown; editions?: unknown }) => profiles.save(input ?? {}));
  handle('format:deleteProfile', (_e, id: string) => profiles.remove(String(id)));
  /** A Book with no settings yet takes its Series' default profile (zero setup). Null when it already has settings. */
  handle('format:firstVisit', async (_e, p: string) => {
    const r = await firstVisit(formatSources, mdPath(p));
    return r ? { profile: r.profile.name, undo: r.undo } : null;
  });
  handle('format:defaultProfile', async (_e, p: string) => defaultProfileFor(formatSources, mdPath(p)));
  /** Makes a profile the default of the Series the book is in (null clears it). */
  handle('format:setDefault', async (_e, p: string, id: unknown) => {
    const dir = await projectDirOf(mdPath(p));
    if (!dir) throw new Error('This book is not in a project.');
    if (typeof id === 'string') await findProfile(formatSources, id);
    await profiles.setDefault(path.basename(dir), typeof id === 'string' ? id : null);
  });
  /** What a profile would change for this book, without changing anything. */
  handle('format:plan', async (_e, p: string, id: string) => planFor(formatSources, mdPath(p), await findProfile(formatSources, String(id))));
  handle('format:apply', async (_e, p: string, id: string, replaceOwn?: unknown) => {
    try {
      return await applyProfile(formatSources, mdPath(p), await findProfile(formatSources, String(id)), { replaceOwn: replaceOwn === true });
    } catch (e) {
      if (e instanceof NeedsConfirmation) throw new Error(e.message);
      throw e;
    }
  });
  handle('format:undo', async (_e, p: string, id: string) => undoFormat(mdPath(p), String(id)));
  handle('editions:save', async (_e, p: string, editions: unknown) => saveEditions(mdPath(p), sanitizeEditions(editions), await defaultsFor(mdPath(p))));
  const onlyMarkdown = async (dir: string): Promise<string | null> => {
    const md = (await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])).filter((e) => e.isFile() && isMarkdown(e.name) && !/^(outline|notes|premise|series arc|readme)\b/i.test(e.name));
    return md.length === 1 ? md[0]!.name : null;
  };
  /** The file of a project that looks like its draft, when no manuscript is set: offered with one button (docs/UX-PLAN.md H8). */
  handle('matter:draft', async (_e, project: string) => {
    const dir = inBooks(project);
    for (const sub of ['', 'Manuscript', 'Manuscripts']) {
      const found = (await fsp.readdir(path.join(dir, sub), { withFileTypes: true }).catch(() => [])).filter((e) => e.isFile() && isMarkdown(e.name) && /^(draft|manuscript|book)\b/i.test(e.name)).map((e) => e.name).sort()[0];
      if (found) return sub ? `${sub}/${found}` : found;
    }
    return null;
  });
  /** The manuscripts of a project, each with its title and the sets it uses. */
  handle('matter:books', async (_e, project: string) => {
    const dir = inBooks(project);
    const meta = await projects.readMeta(dir);
    if (!meta) return [];
    const out: { file: string; rel: string; title: string; matter: MatterLink; design: DesignLink; only?: boolean; own: string[] }[] = [];
    // nothing marked as a manuscript, but one Markdown file in the folder: that is the one, and the page says so
    const only = meta.manuscripts.length ? null : await onlyMarkdown(dir);
    for (const rel of only ? [only] : meta.manuscripts) {
      if (!rel || rel.startsWith('/') || rel.split('/').some((x) => x === '' || x === '.' || x === '..') || !isMarkdown(rel)) continue;
      const file = path.join(dir, ...rel.split('/'));
      if (!(await fsp.lstat(file).then((st) => st.isFile(), () => false))) continue;
      const loaded = await loadDetails(file, await defaultsFor(file));
      const own = MATTER_KINDS.flatMap((k) => PAGE_GROUPS[k].filter((g) => pagePaths(k, g.prefix).some((x) => loaded.overrides.includes(x))).map((g) => g.label));
      out.push({ file, rel, title: loaded.details.title, matter: loaded.matter, design: loaded.design, own, ...(only ? { only: true } : {}) });
    }
    return out;
  });
  /**
   * Points a book's front or back matter at a saved set (its own settings for those pages are dropped, so the set shows through), or takes
   * it off one: `copy` keeps the set's pages as the book's own, otherwise the book goes back to the project's settings.
   */
  handle('matter:link', async (_e, p: string, kind: unknown, id: unknown, copy?: unknown) => {
    const file = mdPath(p);
    if (kind !== 'front' && kind !== 'back') throw new Error('Choose front or back matter.');
    const sets = await matter.list();
    const target = typeof id === 'string' ? sets.find((s) => s.id === id && s.kind === kind) : undefined;
    if (typeof id === 'string' && !target) throw new Error('That set no longer exists.');
    const current = await readMatterLink(file);
    const link = sanitizeLink({ ...current, [kind]: target?.id ?? null });
    const was = current[kind] ? sets.find((s) => s.id === current[kind]) : undefined;
    await writeMatterLink(file, link, await defaultsFor(file, link), {
      clear: MATTER_PATHS[kind],
      keep: !target && copy === true && was ? was.overrides : undefined
    });
    return link;
  });
  handle('author:bookCard', async (_e, asin: unknown) => (host.bookCard && typeof asin === 'string' ? await host.bookCard(asin).catch(() => null) : null));
  handle('author:kit', async () => (host.author ? await host.author().catch(() => null) : null));
  let exportAbort: AbortController | null = null;
  const exportedFiles = new Set<string>(); // only files produced by an export may be revealed/opened
  handle('export:plan', (_e, p: string, unsaved?: unknown, editions?: unknown) =>
    planExport(mdPath(p), exportDeps(), unsaved ? sanitizeBookDetails(unsaved) : undefined, Array.isArray(editions) ? sanitizeEditions(editions) : undefined)
  );
  handle('export:preview', (_e, p: string, unsaved: unknown, edition?: unknown) => previewExport(mdPath(p), exportDeps(), sanitizeBookDetails(unsaved), sanitizeEditions([edition])[0]));
  let previewAbort: AbortController | null = null;
  handle('export:printPreview', async (e, p: string, unsaved: unknown, pages: unknown, edition: unknown, requestId: unknown, mode?: unknown) => {
    const want = Array.isArray(pages) ? pages.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).slice(0, 12) : [1];
    // only the newest preview matters: the one before it stops, so layouts don't pile up behind each other
    previewAbort?.abort();
    previewAbort = new AbortController();
    const r = await printPreviewExport(
      mdPath(p),
      exportDeps(),
      sanitizeBookDetails(unsaved),
      want.length ? want : [1],
      (page, png, blocks) => e.sender.send('export:printPreviewImage', { requestId, page, png: Buffer.from(png).toString('base64'), blocks }),
      typeof edition === 'string' ? edition : '',
      mode === 'draft' ? 'draft' : 'proof',
      previewAbort.signal
    );
    if (r.laidOut) void tellHostPrintEditions(mdPath(p), [r.laidOut]);
    return r;
  });
  /** Hands the host the print editions an export made (what each laid out as). Never throws: the Studio being away must not fail an export. */
  /** Says whether the sizes reached Art; nothing when there was no print size to send. */
  const tellHostPrintEditions = async (file: string, outputs: ExportOutput[]): Promise<boolean | string | undefined> => {
    if (!host.onPrintEditions) return undefined;
    try {
      const found = printEditionsToPublish(file, await projectDirOf(file), outputs, new Date().toISOString());
      if (!found) return undefined;
      const told = await host.onPrintEditions(found.bookKey, found.made);
      return typeof told === 'string' ? told : told !== false;
    } catch {
      // the Studio is away or the person may not publish; the files were made all the same
      return false;
    }
  };
  handle('art:addCover', async (_e, p: string, source: string) => (host.art?.add ? await host.art.add(mdPath(p), String(source)).catch(() => null) : null));
  handle('art:covers', async (_e, p: string) => (host.art ? await host.art.covers(mdPath(p)).catch(() => []) : []));
  handle('art:coverPicture', async (_e, p: string, id: unknown) => {
    const got = host.art && typeof id === 'string' ? await host.art.image(mdPath(p), id).catch(() => null) : null;
    if (!got) return { dataUrl: null, version: null, approved: false };
    const b = got.bytes;
    const mime = b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : null;
    return { dataUrl: mime && b.length <= 12 * 1024 * 1024 ? `data:${mime};base64,${Buffer.from(b).toString('base64')}` : null, version: got.version, approved: got.approved };
  });
  /** Checks out each existing export file the vault keeps (the EPUB) before an export replaces it. Returns the reason the export must not go on, or null. */
  const checkOutExports = async (file: string): Promise<string | null> => {
    const files = host.files;
    if (!files) return null;
    const plan = await planExport(file, exportDeps());
    for (const o of plan.outputs) {
      if (!o.exists) continue;
      const st = await files.state(o.path).catch(() => ({ kind: 'unmanaged' }) as FileLock);
      if (st.kind === 'other') return `${path.basename(o.path)} is checked out by ${st.by}, so it can’t be replaced until they check it in.`;
      if (st.kind === 'free' || st.kind === 'unprotected') await files.checkOut(o.path, { keepChanges: st.kind === 'unprotected' }).catch(() => undefined);
    }
    return null;
  };
  handle('export:run', async (e, p: string) => {
    const file = mdPath(p);
    if (exportAbort) return { ok: false, errors: ['Another export is already running.'], warnings: [], outputs: [] };
    exportAbort = new AbortController();
    try {
      // an EPUB that is already in the Studio's vault is read-only until checked out: take it, so the new file is a change to a checked-out file and
      // not an unprotected one. One someone else holds is not overwritten.
      const held = await checkOutExports(file);
      if (held) return { ok: false, errors: [held], warnings: [], outputs: [] };
      const result = await runExport(file, exportDeps(), (prog) => e.sender.send('export:progress', prog), exportAbort.signal);
      result.outputs.forEach((o) => exportedFiles.add(path.resolve(o.path)));
      const sizeSent = await tellHostPrintEditions(file, result.outputs);
      return sizeSent === undefined ? result : typeof sizeSent === 'string' ? { ...result, sizeSent: false, sizeReason: sizeSent } : { ...result, sizeSent };
    } catch (err) {
      return { ok: false, errors: [err instanceof Error ? err.message : String(err)], warnings: [], outputs: [] };
    } finally {
      exportAbort = null;
    }
  });
  /**
   * A page count from Lorem Ipsum: the book laid out in print with stand-in text of this many words (chapters of 2,500) between its real front and
   * back matter. Writes no files, and tells the Studio the page counts so Art can size the paperback cover from them.
   */
  handle('export:lorem', async (e, p: string, words: unknown) => {
    const file = mdPath(p);
    if (exportAbort) return { ok: false, errors: ['Another export is already running.'], warnings: [], words: 0, chapters: 0, outputs: [] };
    exportAbort = new AbortController();
    try {
      const result = await runLorem(file, typeof words === 'number' ? words : 0, exportDeps(), (prog) => e.sender.send('export:progress', prog), exportAbort.signal);
      if (result.ok) void tellHostPrintEditions(file, result.outputs);
      return result;
    } catch (err) {
      return { ok: false, errors: [err instanceof Error ? err.message : String(err)], warnings: [], words: 0, chapters: 0, outputs: [] };
    } finally {
      exportAbort = null;
    }
  });
  // --- an omnibus: several manuscripts of one project as one book ---
  /** A project folder inside the root, and the recipe with only manuscripts that are Markdown files in it. */
  const omnibusArgs = (project: string, raw: unknown) => {
    const dir = inRoot(project);
    const recipe = sanitizeOmnibusRecipe(raw, (p) => p !== '' && !p.startsWith('/') && !/^[A-Za-z]:/.test(p) && p.split('/').every((x) => x !== '' && x !== '.' && x !== '..'));
    if (!recipe) throw new Error('That is not an omnibus.');
    for (const f of recipe.files) mdPath(path.join(dir, ...f.split('/')));
    return { dir, recipe };
  };
  handle('omnibus:books', (_e, project: string, files: unknown) => {
    const dir = inRoot(project);
    const rels = (Array.isArray(files) ? files : []).filter((f): f is string => typeof f === 'string' && f !== '' && !f.startsWith('/') && f.split('/').every((x) => x !== '' && x !== '.' && x !== '..') && /\.(md|markdown)$/i.test(f));
    return omnibusBooks(dir, rels, exportDeps());
  });
  handle('omnibus:plan', (_e, project: string, raw: unknown) => {
    const { dir, recipe } = omnibusArgs(project, raw);
    return planOmnibus(dir, recipe, exportDeps());
  });
  handle('omnibus:run', async (e, project: string, raw: unknown) => {
    if (exportAbort) return { ok: false, errors: ['Another export is already running.'], warnings: [], outputs: [] };
    exportAbort = new AbortController();
    try {
      const { dir, recipe } = omnibusArgs(project, raw);
      const result = await runOmnibus(dir, recipe, exportDeps(), (prog) => e.sender.send('export:progress', prog), exportAbort.signal);
      result.outputs.forEach((o) => exportedFiles.add(path.resolve(o.path)));
      return result;
    } catch (err) {
      return { ok: false, errors: [err instanceof Error ? err.message : String(err)], warnings: [], outputs: [] };
    } finally {
      exportAbort = null;
    }
  });
  ipcMain.on('export:cancel', () => exportAbort?.abort());
  ipcMain.on('export:reveal', (_e, p: string) => {
    if (exportedFiles.has(path.resolve(p))) revealInFolder(path.resolve(p));
  });
  handle('export:open', (_e, p: string) => (exportedFiles.has(path.resolve(p)) ? shell.openPath(path.resolve(p)) : Promise.resolve('Not an exported file')));
  handle('report:save', async (e, kind: string, suggested: string, html: string) => {
    if ((kind !== 'html' && kind !== 'pdf') || typeof html !== 'string' || typeof suggested !== 'string') throw new Error('Bad report request');
    const win = winOf(e);
    const base = path.basename(suggested).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'Analysis';
    const name = base.replace(/\.(html?|pdf)$/i, '') + (kind === 'pdf' ? '.pdf' : '.html');
    const opts = {
      defaultPath: path.join(openRoot ?? app.getPath('documents'), name),
      filters: kind === 'pdf' ? [{ name: 'PDF', extensions: ['pdf'] }] : [{ name: 'Web page', extensions: ['html'] }]
    };
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (res.canceled || !res.filePath) return null;
    if (kind === 'html') {
      await fsp.writeFile(res.filePath, html, 'utf8');
      return res.filePath;
    }
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'cadrel-report-'));
    const printer = new BrowserWindow({ show: false, width: 1000, height: 1400, webPreferences: { sandbox: true, contextIsolation: true, javascript: false, spellcheck: false } });
    try {
      const page = path.join(tmp, 'report.html');
      await fsp.writeFile(page, html, 'utf8');
      await printer.loadFile(page);
      const pdf = await printer.webContents.printToPDF({ printBackground: true, pageSize: 'Letter', margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } });
      await fsp.writeFile(res.filePath, pdf);
      return res.filePath;
    } finally {
      if (!printer.isDestroyed()) printer.destroy();
      await fsp.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
    }
  });
  handle('fonts:installed', () => listInstalledFonts());
  handle('fonts:preview', (_e, family: string) => fontPreview(family));
  // --- the Studio font library: uploads are checked for their embedding licence, then shared through the Studio vault ---
  handle('fonts:library', async () => {
    void syncFonts(false).catch(() => undefined);
    return fontLibrary.list();
  });
  handle('fonts:add', async (_e, items: { name?: unknown; bytes?: unknown }[]) => {
    const added: { family: string; note: string; use: string }[] = [];
    const refused: { name: string; reason: string }[] = [];
    for (const it of Array.isArray(items) ? items.slice(0, 40) : []) {
      const name = typeof it?.name === 'string' ? it.name.slice(0, 200) : 'font';
      const raw = it?.bytes;
      const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
      if (!bytes) {
        refused.push({ name, reason: 'That file could not be read.' });
        continue;
      }
      if (bytes.length > 30 * 1024 * 1024) {
        refused.push({ name, reason: 'That file is larger than 30 MB, which is too big for a font.' });
        continue;
      }
      try {
        const r = await fontLibrary.add(bytes);
        added.push({ family: r.face.family, note: r.note, use: r.face.use });
      } catch (e) {
        if (e instanceof FontRefused) refused.push({ name, reason: e.message });
        else throw e;
      }
    }
    const shared = added.length > 0 ? await syncFonts(true).catch(() => null) : null;
    return { added, refused, shared: shared ? shared.pushed.length > 0 || shared.errors.length === 0 : null, errors: shared?.errors ?? [] };
  });
  handle('fonts:remove', (_e, id: string) => fontLibrary.remove(String(id)));
  handle('fonts:sync', async () => (await syncFonts(true)) ?? { pushed: [], pulled: [], refused: [], errors: [], unavailable: true });
  handle('export:pickCover', async (e) => {
    const win = winOf(e);
    const opts = { properties: ['openFile' as const], filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png'] }] };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
  });
  ipcMain.on('shell:reveal', (_e, p: string) => {
    try {
      revealInFolder(inRoot(p, { allowRoot: true }));
    } catch {
      // ignore bad paths
    }
  });

  // --- projects ---
  const config = async (): Promise<ProjectsConfig> => ({ ...settings.projects(), templates: templatesList(), defaultTemplateId: templatesList().some((t) => t.id === settings.projects().defaultTemplateId) ? settings.projects().defaultTemplateId : templatesList()[0]!.id, setupDone: settings.projects().setupDone || !!host.defaultRoot, root: projectsRoot(), defaultRoot: defaultRoot(), rootExists: await dirExists(projectsRoot()) });
  handle('projects:config', config);
  handle('projects:setConfig', async (_e, patch: Record<string, unknown>) => {
    const next = sanitizeProjectsSettings({ ...settings.projects(), ...(patch && typeof patch === 'object' ? patch : {}) });
    if (next.rootFolder) {
      if (!path.isAbsolute(next.rootFolder)) throw new Error('The Root Folder must be a full path.');
      await fsp.mkdir(next.rootFolder, { recursive: true });
    }
    settings.update((s) => {
      s.projects = next;
    });
    return config();
  });
  handle('projects:list', async () => stagedList(await projects.listProjects(projectsRoot())));
  handle('projects:create', (_e, name: string, templateId: string) => createProjectFolder(name, templateId));
  handle('projects:meta', async (_e, p: string) => (path.isAbsolute(p) ? await staged(p, await projects.readMeta(path.resolve(p))) : null)); // read-only, any folder
  handle('projects:update', (_e, p: string, patch: Record<string, unknown>) => projects.updateMeta(projectPath(p), patch as never));
  handle('projects:rename', (_e, p: string, name: string) => renameProjectFolder(p, name));
  handle('projects:duplicate', (_e, p: string, name: string) => projects.duplicateProject(projectPath(p), String(name)));
  handle('projects:delete', (_e, p: string) => projects.deleteProject(projectPath(p), trashTracked));
  handle('projects:convert', (_e, p: string) => projects.convertToProject(projectPath(p)));
  handle('projects:addMissing', (_e, p: string, templateId: string) => {
    const t = templatesList().find((x) => x.id === templateId);
    if (!t) throw new Error('That template no longer exists.');
    return projects.addMissingTemplateParts(projectPath(p), t);
  });
  handle('projects:progress', (_e, p: string) => projects.recordProgress(projectPath(p)));
  handle('projects:move', async (_e, newRoot: string) => {
    if (typeof newRoot !== 'string' || !path.isAbsolute(newRoot)) throw new Error('Choose a full folder path.');
    return projects.moveProjects(projectsRoot(), path.resolve(newRoot));
  });
  ipcMain.on('projects:setLast', (_e, p: string | null) => {
    settings.update((s) => {
      const cur = settings.projects();
      s.projects = { ...cur, lastProject: typeof p === 'string' ? p : null, recentProjects: withOpened(cur.recentProjects, typeof p === 'string' ? p : null) };
    });
  });

  handle('app:getDefaults', () => settings.appDefaults());
  handle('app:setDefaults', (_e, raw: unknown) => {
    const next = sanitizeAppDefaults(raw);
    settings.update((s) => {
      s.appDefaults = next;
    });
    return next;
  });
  handle('prefs:get', () => {
    const prefs = settings.get().prefs ?? {};
    if (!host.theme) return prefs;
    const { themeCustom: _own, ...rest } = prefs;
    const custom = host.theme.get().custom;
    return { ...rest, ...(custom ? { themeCustom: custom } : {}), themeManaged: true };
  });
  ipcMain.on('prefs:set', (_e, patch: Partial<Prefs>) => {
    if (typeof patch?.sidebarWidth === 'number' && Number.isFinite(patch.sidebarWidth)) {
      settings.update((s) => {
        s.prefs = { ...s.prefs, sidebarWidth: patch.sidebarWidth };
      });
    }
    if (patch && 'themeCustom' in patch) {
      const themeCustom = sanitizeThemeCustom(patch.themeCustom);
      if (host.theme) return void host.theme.set({ custom: themeCustom ?? null });
      settings.update((s) => {
        const { themeCustom: _old, ...rest } = s.prefs ?? {};
        s.prefs = themeCustom ? { ...rest, themeCustom } : rest;
      });
      setChromeTheme(themeCustom); // the title-bar buttons and the window background follow the custom colours
    }
  });
  handle('session:get', (_e, folder: string) => settings.get().sessions?.[folder] ?? null);
  ipcMain.on('session:save', (_e, folder: string, session: Session) => {
    if (typeof folder === 'string' && session && Array.isArray(session.tabs)) settings.setSession(folder, session);
  });

  // Markdown files named on the command line (double-click / "Open with") are queued here until the
  // renderer collects them, so none are lost if they arrive before the UI is ready.
  handle('app:takeOpenProject', () => {
    const p = pendingProject;
    pendingProject = null;
    return p;
  });
  handle('app:takeOpenFile', () => {
    const f = pendingFile;
    pendingFile = null;
    return f;
  });
  handle('review:takeInviteLink', () => {
    const link = pendingInvite;
    pendingInvite = null;
    return link;
  });
  handle('app:takeLaunchFiles', async () => {
    const files = pendingFiles.splice(0);
    const ok: string[] = [];
    for (const f of files) if (await fsp.stat(f).then((st) => st.isFile(), () => false)) ok.push(f);
    return ok;
  });

  handle('drafts:save', (_e, d: DraftRecord) => drafts.save(d));
  handle('drafts:clear', (_e, file: string) => drafts.clear(file));
  handle('drafts:list', () => drafts.list());

  handle('dialog:confirmUnsaved', (e, name: string) => confirmUnsaved(winOf(e), name));
  handle('dialog:confirmOverwrite', (e, name: string) => confirmOverwrite(winOf(e), name));
  handle('dialog:confirmDelete', (e, name: string, kind: 'file' | 'folder' | 'chapter', unsaved: boolean) =>
    confirmDelete(winOf(e), name, kind, unsaved)
  );
  handle('dialog:confirmRecover', (e, name: string) => confirmRecover(winOf(e), name));
  handle('dialog:confirmMarkEdited', (e, title: string) => confirmMarkEdited(winOf(e), title));
  // --- Google Drive sync ---
  handle('review:exchange', async (_e, project: string) => {
    const dir = reviewPath(project);
    const drive = await (await reviewHost()).exchangeReviews(dir);
    if (host.reader || !host.files?.betaNotes) return drive;
    if (dir.split(/[\\/]/).includes(SHARED_WITH_ME)) return drive; // a manuscript someone shared with this person: there are no readers' notes of theirs to take in
    const beta = await takeBetaNotes(dir);
    return { ...drive, changed: drive.changed || beta.changed, errors: [...drive.errors, ...beta.errors] };
  });
  handle('review:listShared', async () => (await reviewHost()).listShared());
  handle('review:join', async (_e, link: string, name: string) => (await reviewHost()).joinReview(link, name));
  // ---- Updating from the latest GitHub release ----
  handle('update:version', () => app.getVersion());
  handle('update:check', () => {
    if (host.updatesDisabledReason) throw new Error(host.updatesDisabledReason);
    if (host.reader) return fetchReleaseFor(fetch, 'windows', app.getVersion(), 'reader');
    return fetchLatestRelease(fetch, 'windows', app.getVersion());
  });
  handle('update:install', async (e, info: UpdateInfo) => {
    if (host.updatesDisabledReason) throw new Error(host.updatesDisabledReason);
    const file = await downloadInstaller(info, {
      fetchFn: fetch,
      dir: path.join(os.tmpdir(), 'cadrel-update'),
      onProgress: (p) => {
        if (!e.sender.isDestroyed()) e.sender.send('update:progress', p);
      }
    });
    // Read it back once more right before running it: waits out any antivirus scan, and refuses a file that has changed.
    try {
      updateLog(`downloaded ${path.basename(file)}: ${await checkBeforeLaunch(file)}`);
    } catch (err) {
      updateLog(`not run: ${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
    // Start the installer only after we have exited (so no file is in use). Quitting goes through the usual
    // unsaved-changes prompt; if the user cancels that, `guardClose` clears this again.
    installerToRun = file;
    app.quit();
  });
  handle('sync:status', async () => (await ensureSync()).getSyncStatus());
  handle('sync:connect', async () => (await ensureSync()).connectSync());
  handle('sync:now', async () => (await ensureSync()).syncNow());
  handle('sync:confirm', async () => (await ensureSync()).confirmDeletes());
  handle('sync:disconnect', async () => (await ensureSync()).disconnectSync());

  ipcMain.on('app:setDirtyFiles', (_e, names: string[]) => {
    dirtyFiles = Array.isArray(names) ? names.filter((n) => typeof n === 'string') : [];
  });
}


// ---- hosting ---------------------------------------------------------------------------

/** One line per update step in <data folder>\update.log, so a failed update can be diagnosed afterwards. */
export function updateLog(line: string): void {
  try {
    appendFileSync(path.join(dataDir, 'update.log'), `${new Date().toISOString()} v${app.getVersion()} ${line}\n`);
  } catch {
    /* logging must never get in the way of updating */
  }
}

export interface WriteModule {
  queueFile(file: string): void;
  /** Cadrel Reader: hands the window an invitation link (from a `cadrel-reader:` link that opened or was sent to the app). */
  queueInvite(link: string): void;
  /** Does the editor hold unsaved edits? */
  hasUnsaved(): boolean;
  /** The projects in the Root Folder (for a host's overview). */
  listProjects(): ReturnType<typeof projects.listProjects>;
  /** A manuscript's title, subtitle and author as its export settings have them, for a host that keeps the Book's details. */
  bookIdentity(file: string): Promise<{ saved: boolean; title: string; subtitle: string; author: string }>;
  setBookIdentity(file: string, patch: Partial<{ title: string; subtitle: string; author: string }>): Promise<void>;
  /** The matter pages a manuscript has: filled in (by the book, its sets or the app) or written as a chapter. */
  matterPages(file: string): Promise<string[]>;
  /** Further headings the Studio's matter pages go by, for Preflight. */
  headingWords(): HeadingWords;
  /** The print editions a manuscript has, laid out or not, and when its text or format last changed (docs/UX-PLAN.md step 22). */
  printEditions(file: string): Promise<{ changedAt: string; stores: string[]; editions: { editionId: string; name: string; kind: string; trim: string; paper: string }[] }>;
  /** Lays one print edition out, as its preview does, and hands the host its pages. Cancelled by `signal`. */
  layOutEdition(file: string, editionId: string, signal: AbortSignal): Promise<{ ok: true; pages: number } | { ok: false; reason: string }>;
  /** A manuscript's language, as its export settings have it (step 5: set once in Book details). */
  bookLanguage(file: string): Promise<string>;
  setBookLanguage(file: string, language: string): Promise<void>;
  /** The folder the projects live in (the person's choice, else the host's default). */
  projectsRoot(): string;
  /** The Studio's community links, edited in Cadrel's Settings. */
  communityLinks(): Promise<{ id: string; name: string; url: string }[]>;
  saveCommunityLinks(links: { id?: string; name: string; url: string }[]): Promise<{ id: string; name: string; url: string }[]>;
  ensureRoot(): Promise<void>;
  templates(): ProjectTemplate[];
  createProject(name: string, templateId: string): ReturnType<typeof projects.createProject>;
  renameProject(path: string, name: string): Promise<string>;
  duplicateProject(path: string, name: string): ReturnType<typeof projects.duplicateProject>;
  deleteProject(path: string): ReturnType<typeof projects.deleteProject>;
  updateProject(path: string, patch: Record<string, unknown>): ReturnType<typeof projects.updateMeta>;
  readProject(path: string): ReturnType<typeof projects.readMeta>;
  convertFolder(path: string): ReturnType<typeof projects.convertToProject>;
  addMissingTemplateParts(path: string, templateId: string): ReturnType<typeof projects.addMissingTemplateParts>;
  /** True while Write follows the host's default folder (the person has not chosen one of their own). */
  usesDefaultRoot(): boolean;
  /** Moves every project from one projects folder to another (used when the host's default folder moves). */
  moveProjects(oldRoot: string, newRoot: string): ReturnType<typeof projects.moveProjects>;
  /** Asks Write to open a project (Write holds the request until its page is ready). */
  /** `file` is a path inside the project (with `/`) to open in the editor once the project is open. */
  openProject(path: string, file?: string): void;
  /** Asks the editor to resolve unsaved edits (save / discard / cancel). Resolves true if the window may close. */
  requestClose(): Promise<boolean>;
  /** Wires up what belongs to Write's page: F1 opens Help, and coming back to the window syncs. */
  attach(contents: WebContents, win: BrowserWindow): void;
  /** The host changed the colours: tell the page and recolour the window chrome. */
  themeChanged(custom: ThemeCustom | undefined): void;
  /** The sync service, if Google Drive sync was ever started (for a final pass on quit). */
  syncService(): SyncService | null;
  /** A downloaded installer to run once the app has exited, if the user chose to update. */
  takeInstaller(): string | null;
  /** For a host page that edits templates: the font list and a bundled font's preview. */
  fontPreview(family: string): Promise<string | null>;
  /** The AI connection: how an AI app launches the server, the kit saved to Downloads, and the online door for ChatGPT. For a host's Extensions page. */
  ai: {
    server(): Promise<AiServerInfo | null>;
    saveKit(): Promise<string>;
    remote: { status(): ReturnType<AiRemote['status']>; setEnabled(on: boolean): ReturnType<AiRemote['setEnabled']>; resetToken(): ReturnType<AiRemote['resetToken']> };
  };
  flush(): Promise<void>;
  stop(): void;
}

/** Set once Write's handlers are registered, since it uses what they export with. */
let printSizing: { editions: WriteModule['printEditions']; layOut: WriteModule['layOutEdition'] };

/** Closing with unsaved tabs asks the renderer to resolve them first. */
function requestClose(): Promise<boolean> {
  const contents = host.getContents();
  if (dirtyFiles.length === 0 || !contents || contents.isDestroyed() || contents.isCrashed()) return Promise.resolve(true);
  return new Promise((resolve) => {
    ipcMain.once('app:closeDecision', (_e, ok: boolean) => {
      if (ok !== true) installerToRun = null; // the user backed out of closing, so an update in progress is off
      resolve(ok === true);
    });
    contents.send('app:closeRequested');
  });
}

/** Loads Write's settings and registers its IPC, menu and window-chrome handlers for the given host. Call once. */
export async function createWriteModule(h: WriteHost): Promise<WriteModule> {
  host = h;
  dataDir = h.dataDir ?? app.getPath('userData');
  if (h.assetsDir) setAssetsDir(h.assetsDir);
  fontLibrary = new FontLibrary(path.join(dataDir, FONT_LIBRARY_DIR));
  setFontLibraryDir(path.join(dataDir, FONT_LIBRARY_DIR));
  setFontLibrarySync(() => syncFonts(false));
  settings = new SettingsStore(path.join(dataDir, 'settings.json'));
  aiRemote = new AiRemote({ file: path.join(dataDir, 'ai-remote.json'), fs: nodeFs, root: () => projectsRoot(), version: app.getVersion() });
  await settings.load();
  drafts = new DraftStore(path.join(dataDir, 'drafts'));
  nativeTheme.themeSource = h.theme ? h.theme.get().source : settings.get().theme ?? 'system';
  setChromeTheme(h.theme ? h.theme.get().custom : settings.get().prefs?.themeCustom);

  registerIpc();
  if (h.reader) for (const channel of READER_BLOCKED_CHANNELS) ipcMain.removeHandler(channel);
  if ((host.defaultRoot && !settings.projects().rootFolder) || host.projectsFolder) await fsp.mkdir(projectsRoot(), { recursive: true }).catch(() => undefined);
  void aiRemote.load(); // comes back up only if the user left it on
  registerWindowChrome(() => host.getWindow(), () => host.getContents());
  installMenu(
    { get: () => (host.theme ? host.theme.get().source : settings.get().theme ?? 'system'), set: setTheme },
    { getContents: () => host.getContents(), asApplicationMenu: host.standalone, reader: h.reader === true, scoped: !host.standalone }
  );
  void ensureSync().then((svc) => svc.syncNow()); // does nothing unless Google Drive is connected
  return {
    queueFile,
    queueInvite(link) {
      pendingInvite = link;
      const win = host.getWindow();
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        host.getContents()?.send('review:inviteLink');
      }
    },
    hasUnsaved: () => dirtyFiles.length > 0,
    listProjects: () => projects.listProjects(projectsRoot()),
    async bookIdentity(file) {
      const loaded = await loadDetails(path.resolve(file), await defaultsFor(path.resolve(file)));
      return { saved: loaded.exists, title: loaded.details.title, subtitle: loaded.details.subtitle, author: loaded.details.author };
    },
    headingWords: () => settings.appDefaults().headingWords ?? {},
    async matterPages(file) {
      const full = path.resolve(file);
      const { details } = await loadDetails(full, await defaultsFor(full));
      return presentMatter(details, await fsp.readFile(full, 'utf8').catch(() => ''), settings.appDefaults().headingWords);
    },
    printEditions: (file) => printSizing.editions(path.resolve(file)),
    layOutEdition: (file, editionId, signal) => printSizing.layOut(path.resolve(file), editionId, signal),
    async bookLanguage(file) {
      const full = path.resolve(file);
      return (await loadDetails(full, await defaultsFor(full))).details.export.epub.language;
    },
    async setBookLanguage(file, language) {
      const full = path.resolve(file);
      const defaults = await defaultsFor(full);
      const loaded = await loadDetails(full, defaults);
      loaded.details.export.epub.language = String(language).slice(0, 35);
      await saveDetails(full, loaded.details, [...new Set([...loaded.overrides, 'export.epub.language'])], defaults);
    },
    async setBookIdentity(file, patch) {
      const full = path.resolve(file);
      const defaults = await defaultsFor(full);
      const loaded = await loadDetails(full, defaults);
      const overrides = patch.author === undefined ? loaded.overrides : [...new Set([...loaded.overrides, 'author'])];
      await saveDetails(full, { ...loaded.details, ...patch }, overrides, defaults);
    },
    communityLinks: () => new CommunityStore(path.join(dataDir, 'community-links.json')).list(),
    saveCommunityLinks: (links) => new CommunityStore(path.join(dataDir, 'community-links.json')).save(links),
    projectsRoot,
    ensureRoot: async () => void (await fsp.mkdir(projectsRoot(), { recursive: true })),
    templates: templatesList,
    createProject: createProjectFolder,
    renameProject: renameProjectFolder,
    duplicateProject: (p, name) => projects.duplicateProject(projectPath(p), String(name)),
    deleteProject: (p) => projects.deleteProject(projectPath(p), trashTracked),
    updateProject: (p, patch) => projects.updateMeta(projectPath(p), patch as never),
    readProject: (p) => projects.readMeta(path.resolve(p)),
    convertFolder: (p) => projects.convertToProject(projectPath(p)),
    addMissingTemplateParts: (p, templateId) => {
      const t = templatesList().find((x) => x.id === templateId);
      if (!t) throw new Error('That template no longer exists.');
      return projects.addMissingTemplateParts(projectPath(p), t);
    },
    usesDefaultRoot: () => !settings.projects().rootFolder,
    fontPreview,
    ai: {
      server: aiServer,
      saveKit: exportAiKit,
      remote: { status: () => aiRemote.status(), setEnabled: (on) => aiRemote.setEnabled(on === true), resetToken: () => aiRemote.resetToken() }
    },
    moveProjects: (from, to) => projects.moveProjects(path.resolve(from), path.resolve(to)),
    openProject(p, file) {
      pendingProject = path.resolve(p);
      pendingFile = typeof file === 'string' && file && !file.split('/').some((x) => !x || x === '.' || x === '..') ? file : null;
      host.getContents()?.send('app:openProject');
    },
    requestClose,
    themeChanged(custom) {
      setChromeTheme(custom);
      const c = host.getContents();
      if (c && !c.isDestroyed()) c.send('theme:custom', custom);
    },
    attach(contents, win) {
      contents.on('before-input-event', (e, input) => {
        // F1 opens Write's help, which describes writing and sharing: Cadrel Reader has none to open.
        if (!host.reader && input.type === 'keyDown' && input.key === 'F1' && !input.control && !input.alt && !input.shift) {
          e.preventDefault();
          openHelp();
        }
      });
      win.on('focus', () => sync?.syncSoon(1000)); // edits made elsewhere (another device) show up when you come back
    },
    syncService: () => sync,
    takeInstaller: () => installerToRun,
    flush: () => settings.flush(),
    stop: () => void aiRemote.stop()
  };
}
