import { createDictionary } from './dictionary';
import { movePreview } from '../shared/movePreview';
import { attachTextMenu } from '@cadrel/write/electron/textMenu';
import { bookRecord, linkBookRecord, saveBookRecord, saveBookEdition, seriesOf, type RecordDeps } from './bookRecord';
/**
 * The Cadrel shell: one window that hosts the modules. The shell draws the rail and its own pages; Write and
 * Market each live in their own view with their own preload, styles and bridge, so neither knows the other exists.
 * Both modules' main-process halves run in this process from startup (the capture server must keep listening
 * whichever page is showing).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promises as fsp, appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { app, BrowserWindow, Menu, WebContentsView, dialog, ipcMain, nativeImage, nativeTheme, safeStorage, screen, shell, webContents } from 'electron';
import { createWriteModule, type WriteModule } from '@cadrel/write/electron/module';
import { chromeColors, drawsOwnChrome, markOwnChrome, onChromeTheme, shellColor, watchWindow, windowInfo } from '@cadrel/write/electron/windowChrome';
import { fileFromArgv } from '@cadrel/write/electron/launch';
import { vaultFonts } from '@cadrel/write/electron/fontVault';
import { FONT_LIBRARY_DIR } from '@cadrel/write/electron/fontLibrary';
import { runFormatExport } from '@cadrel/write/electron/export/headless';
import { servePdf, socketPathFor } from '@cadrel/write/electron/export/pdfBridge';
import { buildPrintPreview } from '@cadrel/write/electron/export/pdf';
import { makeExportDeps, pdfResources, setAssetsDir, setFontLibraryDir } from '@cadrel/write/electron/export/deps';
import { createMarketModule, type MarketModule } from '@cadrel/market-desktop/src/main/module.js';
import { createFinanceModule, type FinanceModule } from '@cadrel/finance-desktop/src/main/module.js';
import { launcherSource, readHandshake } from '@cadrel/market-desktop/src/main/launcher.js';
import type { McpBrand } from '@cadrel/market-desktop/src/main/service.js';
import type { KitBrand } from '@cadrel/write/src/shared/agent/kit';
import { sanitizeThemeCustom, type ThemeCustom } from '@cadrel/write/src/shared/theme';
import { isModule, isPage, inSeriesAfter, type AppFolders, type FolderKey, type ModuleId, type Overview, type Page, type ProjectStageView, type ThemeState, type UserView, type EditionNumbers, type BookPlan } from '../shared/api';
import { isThemeSource, marketCss, type ThemeSource } from '../shared/theme';
import { moduleBounds, SERIES_BAR_HEIGHT } from './layout';
import { CONTROLS_HEIGHT, WINDOW_RADIUS, controlsBounds, controlsUrl } from './controls';
import { marketUnavailable, summariseMarket, summariseWrite, writeUnavailable } from './overview';
import { runShellSmoke } from './smoke';
import { SettingsStore, sanitizeAssistant } from './settings';
import { ScopeHost, scopeMenu } from './scope';
import { StudioService } from './studio';
import { ProjectManager, type WriteFolders } from './manage';
import { nodeFs } from '@cadrel/write/electron/nodeFs';
import { AI_ACCESS_FILE, accessReader, sanitizeAccess, type AiAccess } from '@cadrel/write/src/shared/agent/access';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { NOTES_VERSION, linksOf, getProject, NoteError, viewScopeOf, type ViewScope, PROJECT_TREE_VERSION, ProjectError, STUDIO_SCHEMA_VERSION, UserError, type UserProfile } from '@cadrel/kernel';
import { PeopleHost } from './people';
import { ProjectStages } from './stages';
import { folderHasOutline, projectOutlines } from './outlines';
import { ProjectDocs } from './projectDocs';
import { AssistantHost } from './assistantHost';
import { jsonPlacedStore } from './assistantRunner';
import { agentRunner, fakeRunner } from './agentRunner';
import { localRunners } from './localRunners';
import type { LocalSources } from './production';
import type { DocRole } from './projectDocs';
import { callWorkflow } from './workflowCalls';
import { Editorial } from './editorial';
import { EditingDesk } from './editingDesk';
import { ProjectWork } from './projectWork';
import { buildPulse } from './pulse';
import { createTracked } from './tracked';
import { VaultHost, type ManuscriptSource } from './vaultHost';
import { ProjectSync, isNotesFile, vaultIgnores } from './projectSync';
import { migrateVaultFolder } from './vaultMigration';
import { createFileControl } from './fileLocks';
import { bookPage, financeAccess, listBooks, saveBook } from './mybooks';
import { AuthorFigures, publishFigures, type PublishResult } from './bookFinance';
import { SizeOutbox } from './editionSpecs';
import { ArtCovers } from './artCovers';
import { buildAuthorKit, plainBlurb } from './authorKit';
import { addFromMarket, catalogueCall, deleteBookEverywhere, catalogueDetail, catalogueList, type Sources } from './catalogueBooks';
import { BACKUP_EXTENSION, studioBackupSources, studioRestoreTargets, createBackup, describeBackup, findMdeditProjects, importMdeditProject, previewMdeditImport, restoreBackup, restoreProject } from './backup';
import { UserStore } from '@cadrel/studio';
import { AdminStore, type Role } from './admin';
import { Updater } from './updater';
import { StudioRegistry, isMailFrom } from './studios';
import { SLOW_REFRESH_MS, MIN_REFRESH_GAP_MS } from '../shared/refresh';
import { buildStudio, upgradeStudio, type CloudflareOptions } from './cloudflare';
import { Secrets } from './secrets';
import { joinStudio, StudioClient } from './studioClient';
import { inviteMailto } from './inviteMail';
import { AssistantDoor } from './assistantDoor';
import { loadLens } from './lens';
import { artLens } from './art';
import { Canon } from './canon';
import { Art } from './art';
import { CoverDesign } from './coverDesign';
import { Preflight } from './preflight';
import { setEpubcheckRoots } from './epubcheck';
import { Launch, launchLens } from './launch';
import type { JoinedStudio } from '@cadrel/write/src/shared/review/studioReader';
import { syncCaptures } from './sharedCaptures';
import { backupServerRecords, moveRecordsToServer, restoreServerRecords } from './moveRecords';
import { checkPolicyChange, generateKeyPair, type KeyPair } from '@cadrel/kernel';

const here = path.dirname(fileURLToPath(import.meta.url));
const TEST = process.env.CADREL_TEST === '1';
// `Cadrel.exe --smoke-test=<file>` runs a headless self-test of the installed app and exits (see smoke.ts).
const smokeArg = process.argv.find((a) => a.startsWith('--smoke-test='));
// `Cadrel.exe --format-export <request.json>` lays out one print PDF for the AI server with no window, writes `<request.json>.result.json` and exits.
let pdfServer: { close(): void } | null = null;
const exportReqArg = process.argv.indexOf('--format-export') >= 0 ? process.argv[process.argv.indexOf('--format-export') + 1] : undefined;

// A development build (its version ends -dev.N) is a separate program beside the stable one: its own name and Windows identity, so both
// can be installed and each has its own Start menu entry. It deliberately uses the stable app's data folder (%APPDATA%\Cadrel), so it sees
// the same Studios, settings, projects and Market library. Two programs on one set of data means only one can be open at a time (the
// single-instance lock below is per data folder), and a dev build that changes how data is stored changes it for the stable app too.
const DEV_BUILD = /-dev(\.|$)/.test(app.getVersion());
app.setName(DEV_BUILD ? 'Cadrel Dev' : 'Cadrel');
if (process.platform === 'win32') app.setAppUserModelId(DEV_BUILD ? 'com.blaashford.cadrel.dev' : 'com.blaashford.cadrel');
if (DEV_BUILD && !process.env.CADREL_USER_DATA) app.setPath('userData', path.join(app.getPath('appData'), 'Cadrel'));
if (process.env.CADREL_USER_DATA) app.setPath('userData', process.env.CADREL_USER_DATA);

// Everything Cadrel keeps for a person lives under one folder (%APPDATA%\Cadrel): the shell's settings, the studio, the user, and one
// folder for each module. The AI server finds Market's config at <that folder>/market/config.json and Write's settings at
// <that folder>/write/settings.json (CADREL_USER_DATA moves the whole folder, for tests).
const userData = process.env.CADREL_USER_DATA ?? app.getPath('userData');
/**
 * The active Studio's data folder: <userData>/studios/<id>. Its projects and notes, its profile, its Write and Market data and its
 * settings are all inside it, and nothing is shared between Studios. Which Studio is active is chosen at start-up (switching restarts
 * Cadrel), so no module ever holds two Studios' data at once.
 */
let studioDir = '';
const writeData = () => path.join(studioDir, 'write');
const marketData = () => path.join(studioDir, 'market');

let win: BrowserWindow | null = null;
let settings: SettingsStore;
/** The active Studio's own settings (where its Projects and Write folders are, if the person moved them). */
let studioSettings: SettingsStore;
let studio: StudioService;
/** What the app is showing: the Project and Book every page and module view follows (docs/UI-MODEL.md). */
let scope: ScopeHost;
/** Checks the scope against the Studio's projects after something may have changed them; never lets a failure reach the caller. */
const rescope = (): void => void scope?.refresh().catch(() => undefined);
let users: UserStore;
let admin: AdminStore;
let studios: StudioRegistry;
let updater: Updater;
/** A verified installer to start once the app has exited. */
let installerToRun: string | null = null;
let manager: ProjectManager;
/** Keeps the Projects folder and the Studio's vault the same thing: files are saved to the Studio as they are written. */
let projectSync: ProjectSync | null = null;
let stages: ProjectStages;
/** Set when the active Studio's records are on its server: the way to it, and whether this person owns it. */
let serverLink: { client: StudioClient; owner: boolean; studioId: string } | null = null;
let syncTimer: ReturnType<typeof setInterval> | null = null;
let syncFocus: (() => void) | null = null;
let userCache: UserProfile | null = null;

async function refreshUser(): Promise<UserProfile> {
  userCache = await users.read();
  return userCache;
}

async function userView(): Promise<UserView> {
  const profile = await refreshUser();
  return { profile, name: authorName(), nameIsDefault: !profile.displayName, problems: await users.verify() };
}

/** Attaches each file in turn; one that cannot be attached does not stop the rest, and the first refusal is reported after. */
async function attachAll(paths: string[]): Promise<UserView> {
  let first: unknown;
  for (const p of paths) {
    try {
      await users.attach(p);
    } catch (e) {
      first ??= e;
    }
  }
  const v = await userView();
  win?.webContents.send('shell:user', v);
  if (first) throw first;
  return v;
}
let write: WriteModule;
let market: MarketModule;
let finance: FinanceModule;
const peopleHost = new PeopleHost();
/** The assistant's way to a Studio on a server: it signs with the key this app holds, so the assistant's own process never does. */
const assistantDoor = new AssistantDoor(() => peopleHost.serverClient);
let page: Page = 'home';
let quitting = false;
const views: Partial<Record<ModuleId, WebContentsView>> = {};

// ---- appearance: one setting for the whole app --------------------------------------------------
// Light/dark follows nativeTheme (which reaches every view). The colours are the shell's to set: it paints its own page,
// tells Write (which already understands the model), and maps the same colours onto Market's differently named variables.
const themeState = (): ThemeState => ({ source: settings.get().theme ?? 'system', ...(settings.get().themeCustom ? { custom: settings.get().themeCustom } : {}) });
// Finance is drawn with Market's stylesheet, so it takes the same mapping.
const paintedCss: Partial<Record<ModuleId, string>> = {};

function paintMarketStyled(id: 'market' | 'finance'): void {
  const c = views[id]?.webContents;
  if (!c || c.isDestroyed()) return;
  const old = paintedCss[id];
  void c.insertCSS(marketCss(settings.get().themeCustom)).then((key) => {
    paintedCss[id] = key;
    if (old) void c.removeInsertedCSS(old).catch(() => undefined);
  });
}
const paintMarket = (): void => (paintMarketStyled('market'), paintMarketStyled('finance'));

function setTheme(change: { source?: ThemeSource; custom?: ThemeCustom | null }): ThemeState {
  settings.update((s) => {
    if (change.source !== undefined && isThemeSource(change.source)) {
      if (change.source === 'system') delete s.theme;
      else s.theme = change.source;
    }
    if (change.custom !== undefined) {
      const custom = sanitizeThemeCustom(change.custom);
      if (custom) s.themeCustom = custom;
      else delete s.themeCustom;
    }
  });
  nativeTheme.themeSource = settings.get().theme ?? 'system';
  write.themeChanged(settings.get().themeCustom);
  paintMarket();
  if (win && !win.isDestroyed()) win.webContents.send('shell:theme', themeState());
  return themeState();
}

// ---- the one MCP server --------------------------------------------------------------------
// Write's AI Kit and Market's "connect to Claude" both end up here: one server, one Claude Desktop extension, one name.
const MCP_DESCRIPTION = 'Lets Claude read your Cadrel manuscripts and leave review notes in them (it only creates or edits files if you allow it in Settings → MCP), and search your Kindle market research.';
const CADREL_MCP: McpBrand = { id: 'cadrel', name: 'Cadrel', description: MCP_DESCRIPTION, file: 'Cadrel.mcpb' };
const KIT_BRAND: KitBrand = { id: 'cadrel', name: 'Cadrel', folder: 'Cadrel AI Kit', description: MCP_DESCRIPTION };
/** Limits the AI server's My Books to this Studio's pen names, where this computer holds the Studio's records. */
const penNameArgs = (): string[] => { const p = peopleHost.penNameScope(); return p ? ['--pen-names', JSON.stringify(p)] : []; };
const mcpFile = () => path.join(here, 'mcp.mjs');
/**
 * Which Studio the AI server serves is not written into an AI app's configuration (that is written once, and Studios switch). The configuration says
 * only `--active <this file>`, and the app keeps the file as the arguments of the Studio it is running: that Studio's projects, notes, records, pen names
 * and library, nothing else. The Claude Desktop extension's launcher watches the file and starts the server again when it changes; a configuration made
 * by hand picks the Studio up the next time the AI app starts the server. The file belongs to the whole app, not to a Studio.
 */
const activeFile = () => path.join(userData, 'mcp-active.json');
const activeArgs = (): string[] => {
  const library = market?.service.status().libraryRoot;
  return ['--root', projectsFolder(), '--studio', studioFile(), '--ai-access', aiAccessFile(), '--community-links', path.join(writeData(), 'community-links.json'), '--format-data', writeData(), '--fonts', path.join(here, 'assets', 'fonts'), '--pdf-socket', socketPathFor(writeData()), '--app-launch', JSON.stringify({ command: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] }), ...peopleHost.mcpArgs(recordsFile(), path.join(studioDir, 'vault-blobs')), ...penNameArgs(), ...(library ? ['--library', library] : [])];
};
/** Writes the active Studio's server arguments, if they are not what the file already says (so an unchanged Studio never restarts the AI server). */
function publishActiveStudio(): void {
  try {
    const text = JSON.stringify({ studio: studios.active().name, args: activeArgs() }, null, 2);
    if (readFileSync(activeFile(), 'utf8') === text) return;
    writeActiveFile(text);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      try {
        writeActiveFile(JSON.stringify({ studio: studios.active().name, args: activeArgs() }, null, 2));
        return;
      } catch (w) {
        e = w;
      }
    }
    updateLog(`could not write the active Studio file: ${e instanceof Error ? e.message : String(e)}`);
  }
}
function writeActiveFile(text: string): void {
  mkdirSync(path.dirname(activeFile()), { recursive: true });
  const tmp = `${activeFile()}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, activeFile()); // whole or not at all: the launcher never reads half a file
}
/** How an AI app starts the server: the installed app's own runtime acting as Node (it carries the native modules), the system Node in development. */
const mcpLaunch = () => ({
  command: app.isPackaged ? process.execPath : 'node',
  args: [mcpFile(), '--active', activeFile()],
  env: (app.isPackaged ? { ELECTRON_RUN_AS_NODE: '1' } : {}) as Record<string, string>,
  follow: activeFile()
});
/**
 * The file inside the Claude Desktop extension: a small launcher that starts the server above with the installed app's runtime.
 * The server takes seconds to open the library, which Claude Desktop will not wait for, so the launcher answers the handshake first.
 * Arguments the extension's settings add (the projects folder) are passed on to the server.
 */
async function kitLauncher(): Promise<Uint8Array> {
  publishActiveStudio();
  const launch = mcpLaunch();
  const handshake = await readHandshake(launch);
  // The log is beside the active file, not in a Studio's folder: the launcher outlives a switch.
  return Buffer.from(launcherSource({ label: 'Cadrel', command: launch.command, args: launch.args, env: launch.env, handshake, logFile: path.join(userData, 'logs', 'mcp-launcher.log'), followFile: launch.follow }), 'utf8');
}

/** Who a note written in the app is by: the profile's name, else the Windows user. */
const authorName = () => userCache?.displayName || os.userInfo().username || 'Me';

/** Write, as the project manager needs it. */
function writeFolders(): WriteFolders {
  return {
    projectsRoot: () => write.projectsRoot(),
    templates: () => write.templates().map((t) => ({ id: t.id, name: t.name, description: t.description })),
    listFolders: async () => {
      const l = await write.listProjects();
      return { projects: l.projects.map((p) => ({ name: p.name, path: p.path })), others: l.folders };
    },
    createProject: (name, template) => write.createProject(name, template),
    renameProject: (p, name) => write.renameProject(p, name),
    duplicateProject: (p, name) => write.duplicateProject(p, name),
    deleteProject: (p) => write.deleteProject(p),
    readProject: async (p) => {
      const m = await write.readProject(p);
      return m ? { notes: m.notes, archived: m.archived, templateName: m.templateName, createdAt: m.createdAt, templateId: m.templateId } : null;
    },
    updateProject: (p, patch) => write.updateProject(p, patch),
    convertFolder: (p) => write.convertFolder(p),
    addMissingTemplateParts: (p, id) => write.addMissingTemplateParts(p, id),
    openProject: (p, f) => write.openProject(p, f)
  };
}

// ---- updating -------------------------------------------------------------------------------------

/** What the person is in the active Studio: its Owner if they made it, otherwise the role they were invited with. */
function studioRole(): Role {
  const a = studios.active();
  return a.role === 'owner' ? 'owner' : a.memberRole === 'admin' ? 'admin' : 'member';
}

/** One line per update step in <data folder>\update.log, so a failed update can be diagnosed afterwards. */
function updateLog(line: string): void {
  try {
    appendFileSync(path.join(userData, 'update.log'), `${new Date().toISOString()} v${app.getVersion()} ${line}\n`);
  } catch {
    /* logging must never get in the way of updating */
  }
}

/** For tests: answers GitHub's release questions from a JSON file (an array of releases) so no network is needed. */
function fakeReleases(file: string): typeof fetch {
  return (async (url: string | URL | Request) => {
    const all = JSON.parse(readFileSync(file, 'utf8')) as { prerelease?: boolean }[];
    const body = String(url).includes('/releases/latest') ? all.find((r) => !r.prerelease) : all;
    return body ? { ok: true, status: 200, json: async () => body } : { ok: false, status: 404, json: async () => ({}) };
  }) as unknown as typeof fetch;
}

/** Looks for an update now and then, and tells the page when there is one (the rail and Settings show it). */
function watchForUpdates(): void {
  const look = () => void updater.check().then((st) => st.available && win && !win.isDestroyed() && win.webContents.send('shell:update:available', st), () => undefined);
  if (!TEST || process.env.CADREL_TEST_RELEASES) setTimeout(look, TEST ? 500 : 15_000);
  if (!TEST) setInterval(look, 6 * 60 * 60 * 1000).unref();
}

// ---- the Cadrel folder ----------------------------------------------------------------------------
// Everything a person works with lives in one folder, <home>\Cadrel by default (wherever their home folder is, so a profile kept on
// another drive is followed). Each Studio has its own folder inside it: <Cadrel>\<Studio>\Projects, \Write and \Market. None needs setting
// up. The Cadrel folder can be moved (it moves at the next start, when nothing is open), and the Projects, Write and Market folders of
// the active Studio can each be placed elsewhere, which a move of the Cadrel folder then leaves alone.
const defaultCadrelFolder = () => process.env.CADREL_FOLDER ?? path.join(app.getPath('home'), 'Cadrel');
const cadrelFolder = () => settings.get().cadrelFolder ?? defaultCadrelFolder();
const studioFolder = () => path.join(cadrelFolder(), studios.active().folderName);
const projectsDefault = () => path.join(studioFolder(), 'Projects');
const writeDefault = () => path.join(studioFolder(), 'Write');
const marketDefault = () => path.join(studioFolder(), 'Market');
const projectsFolder = () => studioSettings.get().projectsFolder ?? projectsDefault();
const writeFolder = () => studioSettings.get().writeFolder ?? writeDefault();
const studioFile = () => path.join(studioDir, 'studio.json');
const recordsFile = () => path.join(studioDir, 'records.db');
/** What this computer keeps of the Studio's editorial records for reading offline, and the answers waiting to be sent. */
const editorialOfflineFile = () => path.join(studioDir, 'editorial-offline.json');
/** What the person lets AI tools create or edit; the MCP server reads it on every change, so a switch applies at once. Missing means nothing is allowed. */
const aiAccessFile = () => path.join(studioDir, AI_ACCESS_FILE);
const accessNow = async (): Promise<AiAccess> => accessReader(nodeFs, aiAccessFile())();
const sameDir = (a: string, b: string) => path.resolve(a) === path.resolve(b);
/** The shell's own last word on a move of the Cadrel folder that did not work. */
let moveError: string | null = null;

async function folders(): Promise<AppFolders> {
  const m = market.service.status().libraryRoot;
  return {
    studioFolder: studioFolder(),
    studioName: studios.active().name,
    pendingCadrelMove: settings.get().pendingCadrelMove ? settings.get().pendingCadrelMove!.to ?? defaultCadrelFolder() : null,
    moveError,
    cadrelFolder: cadrelFolder(),
    cadrelFolderIsDefault: !settings.get().cadrelFolder,
    projectsFolder: projectsFolder(),
    projectsIsCustom: !!studioSettings.get().projectsFolder,
    writeFolder: writeFolder(),
    writeIsCustom: !!studioSettings.get().writeFolder,
    marketLibrary: m ?? null,
    marketIsCustom: !!m && !sameDir(m, marketDefault()),
    studioFile: studioFile(),
    settingsFolder: studioDir
  };
}

/** Moves a whole folder to a new place (a rename, or a copy then delete across drives). The new place must be new or empty. */
async function relocate(from: string, to: string): Promise<void> {
  if (sameDir(from, to)) return;
  if (!path.isAbsolute(to)) throw new Error('Choose a full folder path.');
  if (to.startsWith(path.resolve(from) + path.sep) || path.resolve(from).startsWith(to + path.sep)) throw new Error('The new place cannot be inside the old one, or the other way round.');
  const there = await fsp.readdir(to).catch(() => null);
  if (there && there.length) throw new Error(`${to} is not empty. Choose a new or empty folder.`);
  const here = await fsp.stat(from).then((st) => st.isDirectory(), () => false);
  await fsp.mkdir(path.dirname(to), { recursive: true });
  if (!here) return void (await fsp.mkdir(to, { recursive: true }));
  if (there) await fsp.rmdir(to);
  try {
    await fsp.rename(from, to);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw new Error(`Could not move ${from}: ${(e as Error).message} (is something open in it?)`);
    await fsp.cp(from, to, { recursive: true });
    await fsp.rm(from, { recursive: true, force: true });
  }
}

/** Market copies its library; an earlier move leaves the old copy behind, so one in the way is put aside (never deleted). */
async function moveMarket(dest: string): Promise<void> {
  if (await fsp.readdir(dest).then((f) => f.length > 0, () => false)) await fsp.rename(dest, `${dest} (old copy ${new Date().toISOString().slice(0, 10)}-${Date.now() % 100000})`);
  await fsp.mkdir(dest, { recursive: true });
  await market.service.moveTo(dest);
}

/**
 * Keeps the project tree and the server's the same. The owner's tree is the Studio's: it is published when it changes here (and when the
 * AI server changed the file), and everyone else's is replaced by what the server shows them and cannot be edited here. A Studio that could
 * not be reached when the app started is tried again.
 */
function startServerSync(link: NonNullable<typeof serverLink>): void {
  let lastPublished = '';
  let lastTick = 0;
  let treeSeen: string | null = null;
  let publishing: ReturnType<typeof setTimeout> | null = null;
  const publish = async () => {
    const tree = (await studio.studio.read()).tree;
    const text = JSON.stringify(tree);
    if (text === lastPublished) return;
    await link.client.publishTree(tree);
    lastPublished = text;
  };
  if (link.owner) {
    studio.studio.onTreeChange = () => {
      if (publishing) clearTimeout(publishing);
      publishing = setTimeout(() => void publish().catch(() => undefined), 400);
    };
  } else {
    studio.studio.treeLock = () => 'The projects of this Studio are kept by its owner.';
  }
  const tick = async () => {
    lastTick = Date.now();
    try {
      if (!peopleHost.isRemote) {
        const opened = await peopleHost.openRemote({ client: link.client, studioId: link.studioId, offlineFile: editorialOfflineFile() });
        if (!opened.ok) return;
        if (win && !win.isDestroyed()) win.webContents.send('shell:studios', studios.view());
      }
      if (link.owner) await publish();
      else {
        // Ask whether anything changed (two rows on the server) before fetching the tree again (which makes it work out what this person may see).
        // The counter is read before the tree, so a change in between is simply fetched on the next tick. A Studio without counters is fetched every time.
        const v = await link.client.version().catch(() => null);
        if (v && v.data === treeSeen) return;
        const replaced = await studio.studio.replaceTree(await link.client.tree());
        treeSeen = v?.data ?? null;
        if (replaced && win && !win.isDestroyed()) win.webContents.send('shell:studios', studios.view());
      }
    } catch {
      /* away: tried again at the next tick */
    }
  };
  void tick();
  // Not a short timer (every one is a database read on the Studio's server): slowly while the window is up, and when it gets focus again.
  const looking = () => !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized();
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => { if (looking()) void tick(); }, SLOW_REFRESH_MS);
  if (syncFocus) app.off('browser-window-focus', syncFocus);
  syncFocus = () => { if (Date.now() - lastTick >= MIN_REFRESH_GAP_MS) void tick(); };
  app.on('browser-window-focus', syncFocus);
}

/**
 * The vault works in the Projects folder itself: nothing is added by hand and nothing is checked out. What the vault knows about the folder is kept in the
 * Studio's own folder, not in the Projects folder.
 */
/** Renames and deletes inside the Projects folder go through the vault, when there is a Studio to keep it. */
const tracked = createTracked({ dir: () => projectsFolder(), vault: () => (peopleHost?.service ? new VaultHost(peopleHost, vaultWhere()).localVault : null) });
function vaultWhere() {
  return { dir: projectsFolder(), blobsDir: path.join(studioDir, 'vault-blobs'), machine: os.hostname(), stateDir: path.join(studioDir, 'vault-state'), ignore: vaultIgnores, alwaysWritable: isNotesFile };
}

/** The folders in the Projects folder that are projects, and the project each belongs to. */
async function projectFolders(): Promise<Map<string, string | null>> {
  const { projects } = await writeFolders().listFolders();
  const tree = (await studio.studio.read()).tree;
  const owner = new Map<string, string>();
  for (const p of tree.projects) {
    const l = linksOf(tree, p.id, 'write')[0];
    if (l) owner.set(l.ref.toLowerCase(), p.id);
  }
  return new Map(projects.map((f) => [f.name, owner.get(f.name.toLowerCase()) ?? null]));
}

/** Brings the old Vault folder's files across (once) and starts saving the Projects folder to the Studio as it changes. */
async function startProjectSync(): Promise<void> {
  projectSync?.stop();
  const where = vaultWhere();
  const note = await migrateVaultFolder({ oldDir: path.join(studioFolder(), 'Vault'), newDir: where.dir, stateDir: where.stateDir, marker: path.join(studioDir, 'vault-one-folder.json') }).catch(() => null);
  if (note) updateLog(`vault folder moved into Projects: ${note.copied} copied, ${note.same} already there, ${note.differing.length} differ and stay in the old Vault folder`);
  projectSync = new ProjectSync({
    vault: () => new VaultHost(peopleHost, where).localVault,
    dir: where.dir,
    projects: projectFolders,
    offline: () => peopleHost.offline,
    remoteVersion: async () => (serverLink ? (await serverLink.client.version()).data : null),
    onStatus: (s) => { if (win && !win.isDestroyed()) win.webContents.send('shell:vault:sync', s); }
  });
  if (!TEST || process.env.CADREL_TEST_PROJECT_SYNC) projectSync.start();
}

/** Moving anything out from under the editor with changes unsaved would lose them. */
function mustBeIdle(): void {
  if (write.hasUnsaved()) throw new Error('Save your changes in Write first, then continue.');
}

/** Rewrites a path that sits under the old Cadrel folder so it sits under the new one (anything else is left alone). */
const rebase = (p: string | undefined | null, from: string, to: string): string | undefined => {
  if (!p) return undefined;
  const rel = path.relative(from, p);
  return !rel.startsWith('..') && !path.isAbsolute(rel) ? path.join(to, rel) : p;
};

/**
 * Finishes a move of the Cadrel folder that was asked for last time. It runs at the start, before anything is opened, because a folder
 * with open files (Market's library, Write's open project) cannot be moved on Windows. Every Studio's own record of where things are is
 * updated with it. A move that fails leaves everything where it was and says why in Settings.
 */
async function applyPendingCadrelMove(): Promise<void> {
  const pending = settings.get().pendingCadrelMove;
  if (!pending) return;
  const from = cadrelFolder();
  const to = path.resolve(pending.to ?? defaultCadrelFolder());
  try {
    await relocate(from, to);
    for (const st of studios.view().studios) {
      const dir = path.join(userData, 'studios', st.id);
      const cfg = path.join(dir, 'market', 'config.json');
      try {
        const c = JSON.parse(await fsp.readFile(cfg, 'utf8')) as { libraryRoot?: string };
        const next = rebase(c.libraryRoot, from, to);
        if (next && next !== c.libraryRoot) await fsp.writeFile(cfg, JSON.stringify({ ...c, libraryRoot: next }, null, 2));
      } catch {
        /* this Studio has no Market library yet */
      }
      const own = new SettingsStore(path.join(dir, 'settings.json'));
      await own.load();
      const projects = rebase(own.get().projectsFolder, from, to);
      const write = rebase(own.get().writeFolder, from, to);
      if (projects !== own.get().projectsFolder || write !== own.get().writeFolder) {
        own.update((x) => {
          if (projects) x.projectsFolder = projects;
          if (write) x.writeFolder = write;
        });
        await own.flush();
      }
    }
    settings.update((x) => {
      if (pending.to === null || sameDir(to, defaultCadrelFolder())) delete x.cadrelFolder;
      else x.cadrelFolder = to;
    });
  } catch (e) {
    moveError = `The Cadrel folder was not moved: ${(e as Error).message}`;
  }
  settings.update((x) => {
    delete x.pendingCadrelMove;
  });
  await settings.flush();
}

/** Puts one of the active Studio's folders in a new place (null: back inside the Studio's folder). */
async function moveFolder(which: FolderKey, next: string | null): Promise<AppFolders> {
  if (which === 'cadrel') {
    // Moved at the next start. Asking again, or asking for where it already is, changes the request, never the files.
    const to = next === null ? null : path.resolve(next);
    settings.update((s) => {
      if ((to === null && !s.cadrelFolder) || (to !== null && sameDir(to, cadrelFolder()))) delete s.pendingCadrelMove;
      else s.pendingCadrelMove = { to };
    });
    moveError = null;
    return folders();
  }
  mustBeIdle();
  const key = which === 'projects' ? 'projectsFolder' : which === 'write' ? 'writeFolder' : null;
  if (which === 'market') {
    await moveMarket(path.resolve(next ?? marketDefault()));
    return folders();
  }
  const from = which === 'projects' ? projectsFolder() : writeFolder();
  const to = path.resolve(next ?? (which === 'projects' ? projectsDefault() : writeDefault()));
  await relocate(from, to);
  studioSettings.update((s) => {
    if (next === null || sameDir(to, which === 'projects' ? projectsDefault() : writeDefault())) delete s[key!];
    else s[key!] = to;
  });
  await ensureFolders();
  return folders();
}

/** The folders exist from the first launch, so there is nothing to set up and nothing missing to explain. */
async function ensureFolders(): Promise<void> {
  await Promise.all([projectsFolder(), writeFolder()].map((d) => fsp.mkdir(d, { recursive: true }).catch(() => undefined)));
}

// ---- Studios: keys, secrets and Cloudflare -------------------------------------------------------
const cipher = { available: () => safeStorage.isEncryptionAvailable(), encrypt: (p: string) => safeStorage.encryptString(p), decrypt: (b: Buffer) => safeStorage.decryptString(b) };
/** A Studio's secrets (its key for this computer, and the Cloudflare token if kept) live in its own data folder. Under test a marked plain file stands in for the operating system's store. */
const secretsFor = (id: string) => new Secrets(path.join(userData, 'studios', id, 'secrets'), cipher, TEST);
/** The way to a Studio's server from this computer (the key it was built or joined with), or null if this Studio has none. */
async function serverClient(e: { id: string; url: string | null }): Promise<StudioClient | null> {
  const key = await studioKey(e.id);
  return key && e.url ? new StudioClient({ url: e.url, key, fetchFn: fetch }) : null;
}

async function studioKey(id: string): Promise<KeyPair | null> {
  try {
    const k = JSON.parse((await secretsFor(id).get('studio-key')) ?? 'null') as KeyPair | null;
    return k?.publicKey && k.privateKey ? k : null;
  } catch {
    return null;
  }
}
/** A member's person in a Studio, by the Studio's id here: what their notes are filed under. Asked of the server once per run. */
const personIn = new Map<string, string>();
/**
 * The Studio to read what is shared with this person in: the one in use, when they were invited to it (not their own). They joined it once, here,
 * and the same key reads in it; the Read tab lists the manuscripts the owner has opened to them as a Beta Reader. An owner has none to read.
 */
async function readingStudios(): Promise<JoinedStudio[]> {
  const v = studios.view();
  const e = v.studios.find((x) => x.id === v.activeId);
  if (!e || e.role !== 'member' || !e.url || !v.connected) return [];
  const key = await studioKey(e.id);
  if (!key) return [];
  let personId = personIn.get(e.id);
  if (!personId) {
    personId = (await new StudioClient({ url: e.url, key, fetchFn: fetch }).me()).personId;
    personIn.set(e.id, personId);
  }
  return [{ studioId: e.id, url: e.url, fingerprint: e.fingerprint ?? '', name: e.name, me: authorName(), personId, publicKey: key.publicKey, sealedPrivateKey: `plain:${key.privateKey}` }];
}
const fingerprintOf = async (k: KeyPair) => (await import('@cadrel/kernel')).fingerprint(k.publicKey);
const studioWorkerSource = () => fsp.readFile(path.join(here, 'studio-worker.mjs'), 'utf8');
/** Cloudflare's real address, unless a test points the app at a stand-in (CADREL_TEST_CF=http://127.0.0.1:<port>). */
function cloudflareOptions(): CloudflareOptions {
  const fake = TEST ? process.env.CADREL_TEST_CF : undefined;
  return { fetchFn: fetch, ...(fake ? { base: `${fake}/client/v4`, workerUrl: (w: string) => `${fake}/w/${w}`, sleep: async () => undefined } : {}) };
}

/** Restarts Cadrel (to finish a move, or to open another Studio). Under test the process just ends and the test starts it again. */
async function restartApp(): Promise<void> {
  await Promise.all([studios.flush(), settings.flush(), studioSettings.flush()]);
  if (!TEST) app.relaunch();
  app.quit();
}

const iconPath = () => (app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(here, 'assets', 'icon.png'));
const resourcesDir = () => (app.isPackaged ? process.resourcesPath : path.join(here, 'resources'));
// EPUBCheck and its Java runtime ship in the resources folder (see scripts/build.mjs); Write and Preflight both find them there
setEpubcheckRoots([resourcesDir()]);

// ---- the window and its views ---------------------------------------------------------------

function restoredBounds(): Partial<Electron.Rectangle> & { width: number; height: number } {
  const w = settings.get().window;
  const primary = screen.getPrimaryDisplay().workArea;
  // Never open larger than the screen it lands on (a small laptop, or a saved size from a bigger monitor): a window taller than the
  // screen has its bottom, and the controls there, out of reach.
  const fit = (size: { width: number; height: number }, a: Electron.Rectangle) => ({ width: Math.min(size.width, a.width), height: Math.min(size.height, a.height) });
  const fallback = fit({ width: 1280, height: 820 }, primary);
  if (!w) return fallback;
  const wanted = { width: Math.max(800, w.width), height: Math.max(500, w.height) };
  if (w.x === undefined || w.y === undefined) return fit(wanted, primary);
  // Only reuse the saved position if it still lands on a connected display.
  const on = screen.getAllDisplays().find((d) => {
    const a = d.workArea;
    return w.x! < a.x + a.width - 50 && w.x! + wanted.width > a.x + 50 && w.y! >= a.y - 10 && w.y! < a.y + a.height - 50;
  });
  if (!on) return fit(wanted, primary);
  const a = on.workArea;
  const size = fit(wanted, a);
  return { ...size, x: Math.min(Math.max(w.x, a.x), a.x + a.width - size.width), y: Math.min(Math.max(w.y, a.y), a.y + a.height - size.height) };
}

function saveWindowState(): void {
  if (!win || win.isDestroyed()) return;
  const b = win.getNormalBounds();
  settings.update((s) => {
    s.window = { ...b, ...(win!.isMaximized() ? { maximized: true } : {}) };
  });
}

function layout(): void {
  if (!win || win.isDestroyed()) return;
  const { width, height } = win.getContentBounds();
  // A module's view is square; its outer corners are rounded off to match the window's (not when maximised, where the window has none).
  const radius = windowIsRounded() ? WINDOW_RADIUS : 0;
  for (const v of Object.values(views)) {
    v?.setBounds(moduleBounds({ width, height }, moduleTop()));
    v?.setBorderRadius(radius);
  }
  controls?.setBounds(controlsBounds({ width }));
  paintControls();
}

// ---- the window's own buttons (Windows) ---------------------------------------------------------
// The window is transparent and frameless, so its rounded outline and its minimise / maximise / close buttons are ours. The buttons
// live in a small view kept above every other view.
let controls: WebContentsView | null = null;
let controlsKey = '';
const windowIsRounded = () => !!win && !win.isDestroyed() && drawsOwnChrome(win) && !win.isMaximized() && !win.isFullScreen();

function paintControls(): void {
  if (!controls || controls.webContents.isDestroyed() || !win || win.isDestroyed()) return;
  const look = { ...chromeColors(), maximized: win.isMaximized() };
  const key = JSON.stringify(look);
  if (key === controlsKey) return;
  controlsKey = key;
  void controls.webContents.loadURL(controlsUrl(look));
}

function addControls(w: BrowserWindow): void {
  controls = new WebContentsView({ webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  controls.setBackgroundColor('#00000000');
  controls.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  controls.webContents.on('will-navigate', (e) => {
    if (!e.url.startsWith('data:')) e.preventDefault();
  });
  w.contentView.addChildView(controls);
  controls.setBounds({ x: 0, y: 0, width: 0, height: CONTROLS_HEIGHT });
  const off = onChromeTheme(paintControls);
  w.on('closed', () => {
    off();
    controls = null;
  });
}

/** Keeps the buttons above a module view that has just been added (the last view added is the top one). */
function raiseControls(): void {
  if (controls && win && !win.isDestroyed()) win.contentView.addChildView(controls);
}

/** Creates a module's view the first time it is needed. The module's main half is already running. */
function ensureView(id: ModuleId): WebContentsView {
  const existing = views[id];
  if (existing) return existing;
  const dir = path.join(here, 'modules', id);
  const view = new WebContentsView({
    // Write's window is told by the shell whether it shows Write or the Read tab: this argument is how its preload knows it is inside the shell
    webPreferences: { preload: path.join(dir, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, ...(id === 'write' ? { additionalArguments: ['--cadrel-shell'] } : {}) }
  });
  view.setBackgroundColor(shellColor());
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  view.webContents.on('will-navigate', (e) => e.preventDefault());
  view.webContents.on('render-process-gone', (_e, d) => market?.log.error(`${id} renderer gone`, d.reason));
  // Every module view reaches the window's top-right corner, where the window buttons (a separate view) sit. A drag region under another view is the
  // window's caption to Windows and takes the mouse from it, so the corner must not be one, in any module.
  // Market and Finance have no title bar of their own, so on Windows their tab bars must also clear the window buttons and be draggable.
  view.webContents.on('did-finish-load', () => {
    if (!win || !windowInfo(win).overlay) return;
    const tabs = id === 'market' || id === 'finance' ? 'header.tabs{padding-right:150px;-webkit-app-region:drag}header.tabs button{-webkit-app-region:no-drag}' : '';
    void view.webContents.insertCSS(`${tabs}#cadrel-window-corner{position:fixed;top:0;right:0;width:150px;height:40px;-webkit-app-region:no-drag;z-index:2147483647}`);
    void view.webContents.executeJavaScript("if(!document.getElementById('cadrel-window-corner')){const d=document.createElement('div');d.id='cadrel-window-corner';d.setAttribute('aria-hidden','true');document.body.appendChild(d)}").catch(() => undefined);
  });
  if (id === 'market' || id === 'finance') view.webContents.on('did-finish-load', () => paintMarketStyled(id));
  void view.webContents.loadFile(path.join(dir, 'renderer', 'index.html'));
  if (id === 'write') write.attach(view.webContents, win!);
  textMenu(view.webContents);
  watchKeys(view.webContents);
  views[id] = view;
  win!.contentView.addChildView(view);
  view.setBounds(moduleBounds(win!.getContentBounds(), moduleTop()));
  view.setBorderRadius(windowIsRounded() ? WINDOW_RADIUS : 0);
  raiseControls();
  return view;
}

/** Pages that show a Studio's own data. A Studio that is not connected here has none, so they say so instead of showing another Studio's. */
const STUDIO_PAGES = new Set<Page>(['home', 'overview', 'planner', 'editing', 'canon', 'outline', 'beta', 'art', 'matter', 'format', 'preflight', 'launch', 'files', 'projects', 'notes', 'write', 'read', 'market', 'finance']);

/**
 * Write's window shows the author's side (Write), a Beta Reader's (Read), the Series' front and back matter (Matter) or a Book made into
 * its final form, with the EPUB previewed and exported (Format): the same window, told which.
 */
type WriteMode = 'write' | 'read' | 'matter' | 'format';
let writeMode: WriteMode = 'write';
const WRITE_MODES = new Set<Page>(['write', 'read', 'matter', 'format']);
/** The Read tab is for a Studio the person was invited to: what its owner shares with them is read there. An owner has no one to read. */
const canRead = (): boolean => {
  const v = studios.view();
  return v.studios.find((x) => x.id === v.activeId)?.role === 'member';
};

// ---- books' earnings: the publisher publishes them to the Studio, an Author reads the books they wrote -------------------------
/** Whether the person using the app is a publisher in the sense of Finance (sees all of it); an Author of a Studio with a server sees their own books only. */
const financeRole = (): boolean => financeAccess(studios.active().role === 'owner' ? 'owner' : studios.active().memberRole);
const sentFigures = new Map<string, string>();
let figuresStudio = '';
let authorReader: { studio: string; figures: AuthorFigures } | null = null;
/** An Author's reader of the Studio's figures, or null for a publisher and for a Studio with no server (they see their own library). */
function authorFigures(): AuthorFigures | null {
  const calls = peopleHost.financeCalls();
  const id = studios.active().id;
  if (!calls || financeRole()) return null;
  if (authorReader?.studio !== id) authorReader = { studio: id, figures: new AuthorFigures(calls) };
  return authorReader.figures;
}
/** Sends the Studio the figures that changed since it was last sent them. Only for whoever may manage royalties, and only where there is a server. */
async function publishToAuthors(): Promise<PublishResult | { notSent: string }> {
  const calls = peopleHost.financeCalls();
  if (!calls) return { notSent: 'This Studio has no server, so there are no other authors to publish to.' };
  if (!(await peopleHost.may('royalties.manage'))) return { notSent: 'Your role does not manage royalties, so you cannot publish figures to the Studio.' };
  const id = studios.active().id;
  if (figuresStudio !== id) { sentFigures.clear(); figuresStudio = id; }
  return publishFigures(market.service, calls, sentFigures);
}
let figuresTimer: NodeJS.Timeout | null = null;
/** After a KDP report is imported (or a rate set), publish once the person has stopped changing things for a few seconds. A failure is left for the button to say. */
function publishFiguresSoon(): void {
  if (!peopleHost.onServer) return;
  if (figuresTimer) clearTimeout(figuresTimer);
  figuresTimer = setTimeout(() => void publishToAuthors().catch(() => undefined), 3000);
  figuresTimer.unref();
}

/** Right click on any text: spelling and the edit commands (docs/UX-PLAN.md step 23). */
const spellingOff = () => path.join(app.getPath('userData'), 'spelling-off');
/** Every author and pen name the app knows, from the Studio's people and books and from Finance, so each is typed once (docs/UX-PLAN.md step 11). */
async function knownNames(): Promise<string[]> {
  const svc = peopleHost.service?.as(peopleHost.me);
  const all = await Promise.all([
    svc?.people.list().then((l) => l.map((p) => p.name)).catch(() => []),
    svc?.people.penNameNames().catch(() => []),
    svc?.catalogue.books().then((l) => l.map((b) => b.penName)).catch(() => []),
    Promise.resolve().then(() => (market.service.status().libraryRoot ? [...market.service.ownBooks().flatMap((b) => b.penNames), ...(market.service.people() as { name: string; penNames: string[] }[]).flatMap((p) => [p.name, ...p.penNames])] : [])).catch(() => [])
  ]);
  const seen = new Map<string, string>();
  for (const n of all.flatMap((x) => x ?? [])) if (n?.trim() && !seen.has(n.trim().toLowerCase())) seen.set(n.trim().toLowerCase(), n.trim());
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** Book sizes waiting to reach the Studio (docs/UX-PLAN.md step 21). */
const sizesFile = () => path.join(app.getPath('userData'), 'sizes-waiting.json');
const sizes = new SizeOutbox({ read: () => fsp.readFile(sizesFile(), 'utf8').catch(() => null), write: (text) => fsp.writeFile(sizesFile(), text, 'utf8') }, () => ({ service: peopleHost.service, me: peopleHost.me }));
const dictionary = createDictionary(() => peopleHost, () => [...new Set(webContents.getAllWebContents().map((c) => c.session))], {
  names: async () => {
    const canon = peopleHost.service?.as(peopleHost.me).canon;
    if (!canon) return [];
    const top = (await studio.tree()).projects.filter((p) => !p.parentId && p.status !== 'archived');
    const found = await Promise.all(top.map((p) => canon.listEntries({ projectId: p.id }).catch(() => [])));
    return found.flat().flatMap((e) => [e.name, ...e.aliases]);
  },
  enabled: { get: () => !existsSync(spellingOff()), set: (on) => (on ? rmSync(spellingOff(), { force: true }) : writeFileSync(spellingOff(), '')) }
});
const textMenu = (contents: Electron.WebContents): void => {
  attachTextMenu(contents, (items) => Menu.buildFromTemplate(items).popup({ window: win ?? undefined }), (word) => void dictionary.add(word).catch(() => undefined), (word) => dictionary.ignore(word));
  contents.on('did-finish-load', () => void dictionary.sync());
};

/** Ctrl+K, F1 and Ctrl+comma work wherever the keyboard is: in the shell's page or in a module's view. */
function watchKeys(contents: Electron.WebContents): void {
  contents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || !win || win.isDestroyed()) return;
    const ctrl = (input.control || input.meta) && !input.alt && !input.shift;
    const mode = ctrl && input.key.toLowerCase() === 'k' ? 'go' : input.key === 'F1' ? 'keys' : null;
    // Write has its own settings, on the same key, when it has the keyboard
    if (ctrl && input.key === ',' && contents !== views.write?.webContents) return (e.preventDefault(), showPage('settings'));
    if (!mode) return;
    e.preventDefault();
    for (const v of Object.values(views)) v?.setVisible(false);
    win.webContents.focus();
    win.webContents.send('shell:palette', mode);
  });
}

/** Inside a Series the shell's header sits across the top, and a module's view (Write) sits below it. */
let seriesContext = false;
const moduleTop = (): number => (seriesContext ? SERIES_BAR_HEIGHT : 0);

function showPage(next: Page): void {
  if ((next === 'admin' || next === 'people') && !admin.isAdmin()) next = 'home'; // only administrators have the Admin and People pages
  if (next === 'read' && !canRead()) next = 'write';
  if (!win || win.isDestroyed()) return;
  page = next;
  seriesContext = inSeriesAfter(next, seriesContext);
  layout();
  for (const id of ['write', 'market', 'finance'] as const) views[id]?.setVisible(false);
  if (next === 'finance') authorFigures()?.invalidate(); // an Author looking at Finance sees what has been published since they last looked
  // Read, Matter and Export are Write's window, in another mode
  const shown: ModuleId | null = WRITE_MODES.has(next) ? 'write' : isModule(next) ? next : null;
  if (WRITE_MODES.has(next)) {
    writeMode = next as WriteMode;
    const wc = views.write?.webContents;
    if (wc && !wc.isDestroyed()) wc.send('shell:writeMode', writeMode);
  }
  if (shown && !studios.view().connected) {
    win.webContents.focus(); // the page explains; the module's view stays hidden
  } else if (shown) {
    const v = ensureView(shown);
    v.setVisible(true);
    v.webContents.focus();
  } else {
    win.webContents.focus();
  }
  win.webContents.send('shell:page', next);
  settings.update((s) => {
    s.page = next;
  });
}

function createWindow(): void {
  win = new BrowserWindow({
    ...restoredBounds(),
    // the least size never exceeds the screen, or a small display could not fit the window
    minWidth: Math.min(800, screen.getPrimaryDisplay().workArea.width),
    minHeight: Math.min(500, screen.getPrimaryDisplay().workArea.height),
    title: DEV_BUILD ? 'Cadrel Dev' : 'Cadrel',
    // Windows: a frameless, transparent window, so the corners can be rounded (Windows itself rounds nothing here) and the window
    // buttons can share the border's colour. The shell page draws the outline and `addControls` the buttons. Elsewhere (development
    // only) a normal frame.
    ...(process.platform === 'win32' ? { frame: false, transparent: true, backgroundColor: '#00000000' } : { backgroundColor: shellColor() }),
    icon: iconPath(),
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  if (settings.get().window?.maximized) win.maximize();
  const w = win;
  if (process.platform === 'win32') {
    markOwnChrome(w);
    addControls(w);
    layout();
  }
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  watchWindow(w); // tells the shell's own page about maximise / fullscreen
  w.on('closed', () => {
    for (const k of Object.keys(views) as ModuleId[]) delete views[k];
    if (win === w) win = null;
  });

  // Views do not follow the window by themselves; and Write's title bar needs to hear about maximise too.
  const relayout = () => {
    layout();
    const v = views.write;
    if (v && !v.webContents.isDestroyed()) v.webContents.send('window:state', windowInfo(w));
  };
  w.on('resize', relayout);
  w.on('maximize', relayout);
  w.on('unmaximize', relayout);
  w.on('enter-full-screen', relayout);
  w.on('leave-full-screen', relayout);
  w.on('restore', relayout);
  let timer: NodeJS.Timeout | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(saveWindowState, 800);
  };
  w.on('resize', later);
  w.on('move', later);

  // Closing with unsaved edits in Write: bring Write forward and let it ask.
  let waiting = false;
  let confirmed = false;
  w.on('close', (e) => {
    saveWindowState();
    if (confirmed || !write.hasUnsaved() || w.webContents.isCrashed()) return;
    e.preventDefault();
    if (waiting) return;
    waiting = true;
    showPage('write');
    void write.requestClose().then((ok) => {
      waiting = false;
      if (!ok) installerToRun = null; // the person backed out of closing, so the update in progress is off
      if (ok) {
        confirmed = true;
        w.close();
      }
    });
  });

  w.webContents.once('did-finish-load', () => showPage(settings.get().page));
  watchKeys(w.webContents);
  textMenu(w.webContents);
  void w.loadFile(path.join(here, 'renderer', 'index.html'));
}

// ---- IPC the shell's own page may call ----------------------------------------------------------

/** The stage (name and colour) of the Cadrel project each Write folder belongs to, looked up by folder name. */
async function stageByFolder(): Promise<{ (folder: string): { name: string; color: string } | null; all(): Map<string, NonNullable<ProjectStageView['stage']>> }> {
  const tree = await studio.tree();
  const views = await stages.views();
  const byFolder = new Map<string, NonNullable<ProjectStageView['stage']>>();
  for (const l of tree.links) {
    const s = l.module === 'write' ? views[l.projectId]?.stage : null;
    if (s) byFolder.set(l.ref, s);
  }
  return Object.assign((folder: string) => byFolder.get(folder) ?? null, { all: () => byFolder });
}

async function overview(): Promise<Overview> {
  const [w, m] = await Promise.all([
    stageByFolder().then((stageOf) => write.listProjects().then((l) => summariseWrite(l, stageOf)), () => write.listProjects().then((l) => summariseWrite(l), writeUnavailable)).catch(writeUnavailable),
    (async () => {
      const status = market.service.status();
      try {
        return summariseMarket({ status, categories: market.service.categories(), queue: market.service.queue() });
      } catch {
        // No library chosen yet, or it is being rebuilt: the module is up, it just has nothing to show.
        return summariseMarket({ status });
      }
    })().catch(marketUnavailable)
  ]);
  // A manuscript folder that belongs to a project this person cannot see is not listed, nor is its words counted.
  const hidden = new Set((await studio.hiddenLinks().catch(() => [])).filter((l) => l.module === 'write').map((l) => l.ref));
  return { write: hidden.size ? { ...w, projects: w.projects.filter((p) => !hidden.has(p.name)) } : w, market: m };
}

function registerShellIpc(): void {
  // Only the shell's own page may drive the shell; a module's view must not be able to switch pages or read the other module.
  const fromShell = (e: Electron.IpcMainInvokeEvent) => !!win && e.sender === win.webContents;
  const guard = <A extends unknown[], R>(fn: (...a: A) => R) => (e: Electron.IpcMainInvokeEvent, ...a: A): R => {
    if (!fromShell(e)) throw new Error('not allowed');
    return fn(...a);
  };
  ipcMain.handle('shell:navigate', guard((p: unknown) => {
    if (!isPage(p)) throw new Error('unknown page');
    showPage(p);
  }));
  ipcMain.handle('shell:current', guard(() => page));
  // the module view was hidden so the palette could be seen: put the page back as it was (a choice made in the palette has already moved on)
  ipcMain.handle('shell:palette:close', guard(() => showPage(page)));
  ipcMain.handle('shell:overview', guard(() => overview()));
  // Projects and notes. A broken rule (a duplicate name, a move into itself) is told to the page as a message, not thrown through IPC.
  const studioOp = <A extends unknown[], R>(channel: string, fn: (...a: A) => Promise<R>) =>
    ipcMain.handle(channel, async (e, ...a: unknown[]) => {
      if (!fromShell(e)) throw new Error('not allowed');
      try {
        const done = await fn(...(a as A));
        rescope();
        return done;
      } catch (err) {
        if (err instanceof ProjectError || err instanceof NoteError || (err instanceof Error && /^There is no project/.test(err.message))) return { __error: err.message };
        throw err;
      }
    });
  // Creating and managing projects. Write's own messages (a name Windows will not allow) are meant to be read, so any refusal reaches the page as text.
  const manageOp = <A extends unknown[], R>(name: string, fn: (...a: A) => Promise<R>) =>
    ipcMain.handle(`shell:manage:${name}`, async (e, ...a: unknown[]) => {
      if (!fromShell(e)) throw new Error('not allowed');
      try {
        const done = await fn(...(a as A));
        rescope();
        return done;
      } catch (err) {
        return { __error: err instanceof Error ? err.message : String(err) };
      }
    });
  /** Like manageOp, for any channel name: every refusal reaches the page as text. */
  /** Calls that only read: they cannot move the scope, so the app does not re-check it after them. */
  const READ_ONLY = /^(docs:(list|read|readFrom|notes)|work:(state|plan|pulse|mine)|vault:(state|history|detail)|editing:(state|pass|text|planning|later|compare|briefs|briefVersions))$/;
  const manageLike = <A extends unknown[], R>(name: string, fn: (...a: A) => Promise<R>) =>
    ipcMain.handle(`shell:${name}`, async (e, ...a: unknown[]) => {
      if (!fromShell(e)) throw new Error('not allowed');
      try {
        const done = await fn(...(a as A));
        if (!READ_ONLY.test(name)) rescope();
        return done;
      } catch (err) {
        return { __error: err instanceof Error ? err.message : String(err) };
      }
    });
  // Studios: anyone can switch; the Studio Manager's changes are for administrators.
  let lastShown = '';
  const studiosChanged = (v: ReturnType<StudioRegistry['view']>) => {
    if (win && !win.isDestroyed()) win.webContents.send('shell:studios', v);
    // A module's view must appear or go away with the Studio; the page needs telling only when that changes.
    const shown = `${v.activeId}:${v.connected}`;
    if (shown !== lastShown) {
      lastShown = shown;
      showPage(page);
    }
    return v;
  };
  const adminOnly = () => {
    if (!admin.isAdmin()) throw new Error('Only an administrator can manage Studios.');
  };
  manageLike('studios:get', async () => studios.view());
  manageLike('studios:setActive', async (id: string) => {
    if (String(id) === studios.view().activeId) return studios.view();
    mustBeIdle();
    const v = studios.setActive(String(id));
    // Switching Studios opens the other Studio's folders from the start, so nothing of this one stays in memory.
    setTimeout(() => void restartApp(), 50);
    return v;
  });
  manageLike('studios:enableManager', async (on: boolean) => (adminOnly(), studiosChanged(studios.enableManager(on === true))));
  manageLike('studios:create', async (name: string) => (adminOnly(), studiosChanged(studios.create(name))));
  manageLike('studios:rename', async (id: string, name: string) => (adminOnly(), studiosChanged(studios.rename(String(id), name))));
  manageLike('studios:remove', async (id: string) => (adminOnly(), studiosChanged(studios.remove(String(id)))));
  // Building and looking after a Studio in the owner's own Cloudflare account, and the people in it.
  manageLike('studios:provision', async (id: string, d: { accountId: string; apiToken: string; keepToken?: boolean }) => {
    adminOnly();
    const { accountId, apiToken } = StudioRegistry.checkCredentials(d);
    const entry = studios.get(String(id));
    if (entry.role !== 'owner' || entry.status === 'local') throw new Error('Only a Studio you created can be built in Cloudflare.');
    if (entry.status === 'provisioning') throw new Error('This Studio is already being built.');
    const secrets = secretsFor(entry.id);
    // The owner's key is made before anything is uploaded and kept, so a build that stops half way is finished with the same key.
    let key = await studioKey(entry.id);
    if (!key) {
      key = await generateKeyPair();
      await secrets.put('studio-key', JSON.stringify(key));
    }
    studiosChanged(studios.update(entry.id, { status: 'provisioning', accountId, note: 'Starting…' }));
    try {
      const built = await buildStudio({ ...cloudflareOptions(), step: (t) => studiosChanged(studios.update(entry.id, { note: t })) }, { accountId, apiToken, studioId: entry.id, ownerKey: key.publicKey, workerSource: await studioWorkerSource() });
      let kept = false;
      let note: string | null = null;
      if (d.keepToken) {
        try {
          await secrets.put('cf-token', apiToken);
          kept = true;
        } catch (e) {
          note = `The Studio is built, but the token was not kept: ${(e as Error).message}`;
        }
      } else await secrets.delete('cf-token');
      return studiosChanged(studios.update(entry.id, { status: 'ready', url: built.url, resources: built.resources, server: built.server, fingerprint: await fingerprintOf(key), tokenKept: kept, note }));
    } catch (e) {
      studiosChanged(studios.update(entry.id, { status: 'error', note: (e as Error).message }));
      throw e;
    }
  });
  manageLike('studios:upgrade', async (id: string, token?: string) => {
    adminOnly();
    const entry = studios.get(String(id));
    const secrets = secretsFor(entry.id);
    const apiToken = (typeof token === 'string' && token.trim()) || (await secrets.get('cf-token'));
    if (!apiToken) throw new Error('Paste your Cloudflare API token to upgrade this Studio (it was not kept on this computer).');
    const key = await studioKey(entry.id);
    if (!key || !entry.accountId) throw new Error('This Studio has no owner key or account here, so it cannot be upgraded from this computer.');
    const built = await upgradeStudio(cloudflareOptions(), { accountId: entry.accountId, apiToken: apiToken.trim(), studioId: entry.id, ownerKey: key.publicKey, workerSource: await studioWorkerSource(), mailFrom: entry.mailFrom }, entry); // an upgrade keeps the email binding the owner turned on
    return studiosChanged(studios.update(entry.id, { server: built.server, note: null }));
  });
  // The Studio's own invitation email on or off. The server is uploaded again with or without the email binding; the address is kept so every later
  // upgrade has it too. Cloudflare refuses the upload when the account cannot send (the domain is not onboarded in Email Service, or no paid plan):
  // that is said in its words and nothing here changes.
  manageLike('studios:setMail', async (id: string, mail: { from?: unknown; token?: unknown }) => {
    adminOnly();
    const entry = studios.get(String(id));
    if (entry.role !== 'owner') throw new Error('Only the Studio’s owner can change this.');
    const from = typeof mail?.from === 'string' && mail.from.trim() ? mail.from.trim() : null;
    if (from && !isMailFrom(from)) throw new Error('That is not an email address to send from. Use one on the domain you onboarded in Cloudflare Email Service, such as invites@yourdomain.com.');
    const secrets = secretsFor(entry.id);
    const apiToken = (typeof mail?.token === 'string' && mail.token.trim()) || (await secrets.get('cf-token'));
    if (!apiToken) throw new Error('Paste your Cloudflare API token to change this (it was not kept on this computer).');
    const key = await studioKey(entry.id);
    if (!key || !entry.accountId) throw new Error('This Studio has no owner key or account here, so it cannot be changed from this computer.');
    const built = await upgradeStudio(cloudflareOptions(), { accountId: entry.accountId, apiToken: apiToken.trim(), studioId: entry.id, ownerKey: key.publicKey, workerSource: await studioWorkerSource(), mailFrom: from }, entry);
    return studiosChanged(studios.update(entry.id, { server: built.server, mailFrom: from, note: null }));
  });
  // Has the Studio's server email an invitation just made, to the address on the person's record.
  manageLike('studios:sendInviteEmail', async (id: string, mail: { link?: unknown; senderName?: unknown }) => {
    adminOnly();
    const { e, client } = await clientFor(String(id));
    const link = String(mail?.link ?? '');
    const inv = (await import('@cadrel/kernel')).parseInvitation(link);
    if (!inv) throw new Error('That is not a Cadrel invitation link.');
    return client.mailInvite(inv.code, /^cadrel-reader:/i.test(link.trim()) ? 'reader' : 'studio', e.name, typeof mail?.senderName === 'string' && mail.senderName.trim() ? mail.senderName : authorName());
  });
  manageLike('studios:forgetToken', async (id: string) => {
    adminOnly();
    await secretsFor(String(id)).delete('cf-token');
    return studiosChanged(studios.update(String(id), { tokenKept: false }));
  });
  const clientFor = async (id: string) => {
    const e = studios.get(id);
    const key = await studioKey(id);
    if (e.role !== 'owner' || !e.url || !key) throw new Error('This Studio has not been built yet.');
    return { e, client: new StudioClient({ url: e.url, key, fetchFn: fetch }) };
  };
  manageLike('studios:people', async (id: string) => {
    adminOnly();
    try {
      return { reachable: true, error: null, ...(await (await clientFor(String(id))).client.people()) };
    } catch (e) {
      return { reachable: false, error: (e as Error).message, members: [], invites: [] };
    }
  });
  manageLike('studios:createInvite', async (id: string, i: { role: string; label: string; projectId?: string | null; days?: number | null }) => {
    adminOnly();
    const { e, client } = await clientFor(String(id));
    return client.invite(String(i?.role), String(i?.label ?? ''), e.name, { projectId: typeof i?.projectId === 'string' && i.projectId ? i.projectId : null, days: typeof i?.days === 'number' && i.days > 0 ? i.days : null });
  });
  // Write's window asks which side it shows (the Read tab or Write) when it starts; only that window may ask.
  ipcMain.handle('shell:writeMode', (e) => (views.write && e.sender === views.write.webContents ? writeMode : 'write'));
  // Write's "Export…" and "Book Details…" lead to the Format page, where a Book is made into its final form. Only that window, and only that page.
  ipcMain.handle('shell:writeGoToFormat', (e) => {
    if (!views.write || e.sender !== views.write.webContents) throw new Error('not allowed');
    showPage('format');
  });
  // …and Format's "Edit in Write" leads back to it.
  ipcMain.handle('shell:writeGoToWrite', (e) => {
    if (!views.write || e.sender !== views.write.webContents) throw new Error('not allowed');
    showPage('write');
  });
  manageLike('studios:invitePerson', async (id: string, who: { personId?: unknown; name?: unknown; email?: unknown; opens?: unknown }) => {
    adminOnly();
    const { e, client } = await clientFor(String(id));
    return client.invitePerson(
      { ...(typeof who?.personId === 'string' && who.personId ? { id: who.personId } : {}), ...(typeof who?.name === 'string' ? { name: who.name } : {}), ...(typeof who?.email === 'string' ? { email: who.email } : {}) },
      e.name,
      who?.opens === 'reader' ? 'reader' : 'studio'
    );
  });
  // Opens the person's own mail app with the invitation written out: Cadrel sends nothing itself.
  manageLike('studios:emailInvite', async (id: string, mail: { to: string; link: string }) => {
    adminOnly();
    const { e } = await clientFor(String(id));
    await shell.openExternal(inviteMailto(String(mail?.to), String(mail?.link), e.name));
  });
  // The records on a Studio's server, backed up to a file the owner keeps, and put back from one.
  manageLike('studios:backupServer', async (id: string) => {
    adminOnly();
    const { e, client } = await clientFor(String(id));
    if (!e.recordsOnServer) throw new Error('This Studio’s records are on this computer; use Settings → Backup and import.');
    let file = picked('CADREL_TEST_BACKUP_TO');
    if (!file) {
      const r = await dialog.showSaveDialog(win!, { title: 'Back up this Studio’s records', defaultPath: path.join(app.getPath('documents'), `${e.name} records ${stamp()}.json`), filters: [{ name: 'Studio records', extensions: ['json'] }] });
      if (r.canceled || !r.filePath) return null;
      file = r.filePath;
    }
    return { file, ...(await backupServerRecords({ client, file, studio: { id: e.id, name: e.name } })) };
  });
  manageLike('studios:restoreServer', async (id: string) => {
    adminOnly();
    mustBeIdle();
    const { e, client } = await clientFor(String(id));
    if (!e.recordsOnServer) throw new Error('This Studio’s records are on this computer.');
    let file = picked('CADREL_TEST_RESTORE_FROM');
    if (!file) {
      const r = await dialog.showOpenDialog(win!, { title: 'Put back the Studio’s records', filters: [{ name: 'Studio records', extensions: ['json'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return null;
      file = r.filePaths[0];
    }
    const done = await restoreServerRecords({ client, file });
    setTimeout(() => void restartApp(), 50);
    return done;
  });
  // Moving the Studio on this computer to its server: from then on everyone, the owner too, uses the records there.
  manageLike('studios:moveRecords', async (id: string) => {
    adminOnly();
    mustBeIdle();
    const e = studios.get(String(id));
    if (e.id !== studios.view().activeId) throw new Error('Open this Studio first: its records are on this computer only while it is the one in use.');
    if (e.role !== 'owner' || e.status !== 'ready') throw new Error('Only the owner of a built Studio can move its records to its server.');
    if (e.recordsOnServer) throw new Error('This Studio’s records are already on its server.');
    if (!peopleHost.me || peopleHost.isRemote) throw new Error('This Studio has no records on this computer to move.');
    const { client } = await clientFor(e.id);
    const copy = path.join(os.tmpdir(), `cadrel-records-${Date.now()}.db`);
    if (!(await peopleHost.snapshot(copy))) throw new Error('This Studio has no records on this computer to move.');
    try {
      const moved = await moveRecordsToServer({ client, recordsCopy: copy, ownerPersonId: peopleHost.me, blobsDir: path.join(studioDir, 'vault-blobs'), tree: (await studio.studio.read()).tree });
      studios.update(e.id, { recordsOnServer: true, note: moved.missing.length ? `${moved.missing.length} file version${moved.missing.length === 1 ? ' was' : 's were'} not found on this computer and could not be sent.` : null });
      setTimeout(() => void restartApp(), 50); // reopen the Studio through its server
      return { ...moved, view: studiosChanged(studios.view()) };
    } finally {
      await fsp.rm(copy, { force: true });
    }
  });
  // The owner's phone: a one-hour link that signs another device in as the owner (it keeps its own key; this computer's key is never copied).
  manageLike('studios:linkDevice', async (id: string, label: string) => {
    adminOnly();
    const { e, client } = await clientFor(String(id));
    if (e.role !== 'owner') throw new Error('Only the owner of a Studio can link a phone to it.');
    return client.linkDevice(String(label ?? '').slice(0, 80), e.name);
  });
  manageLike('studios:devices', async (id: string) => {
    adminOnly();
    return (await clientFor(String(id))).client.devices();
  });
  manageLike('studios:removeDevice', async (id: string, deviceId: string) => {
    adminOnly();
    const { client } = await clientFor(String(id));
    await client.removeDevice(String(deviceId));
    return client.devices();
  });
  manageLike('studios:revokeInvite', async (id: string, inviteId: string) => {
    adminOnly();
    const { client } = await clientFor(String(id));
    await client.revokeInvite(String(inviteId));
    return { reachable: true, error: null, ...(await client.people()) };
  });
  manageLike('studios:removeMember', async (id: string, memberId: string) => {
    adminOnly();
    const { client } = await clientFor(String(id));
    await client.removeMember(String(memberId));
    return { reachable: true, error: null, ...(await client.people()) };
  });
  // Joining is for anyone: the person was invited by someone else, and is not an administrator of anything yet.
  manageLike('studios:join', async (link: string, d: { yourName: string; studioName?: string }) => {
    const yourName = String(d?.yourName ?? '').trim();
    if (!yourName) throw new Error('Say what you are called in this Studio.');
    const inv = (await import('@cadrel/kernel')).parseInvitation(String(link));
    if (!inv) throw new Error('That is not a Cadrel invitation link. It starts with cadrel://join');
    const name = (d?.studioName?.trim() || inv.studioName || 'Studio').slice(0, 60);
    studios.checkNewMember(name, inv.url); // before anything is sent: a name clash must not leave a half-joined Studio
    const joined = await joinStudio({ link: String(link), yourName, fetchFn: fetch });
    const before = new Set(studios.view().studios.map((x) => x.id));
    const view = studios.addMember({ name, url: joined.url, fingerprint: joined.fingerprint, memberRole: joined.role, studioId: joined.studioId });
    const added = view.studios.find((x) => !before.has(x.id))!;
    await secretsFor(added.id).put('studio-key', JSON.stringify(joined.key));
    return studiosChanged(view);
  });
  // People and roles. Every change is made by the service as the person using the app, so the page only shows what the service allows.
  manageLike('workflow:state', async () => {
    const st = await peopleHost.workflowState();
    if (!st.available) return st;
    const usage: Record<string, Awaited<ReturnType<ProjectStages['usage']>>> = {};
    for (const w of st.workflows) usage[w.id] = await stages.usage(w.id);
    return { ...st, usage };
  });
  manageLike('lens:state', async () => {
    const work = () => new ProjectWork(studio, peopleHost, stages);
    return loadLens({ mayAnywhere: (c) => peopleHost.mayOn(c), editing: () => editorial().state(), plan: () => work().plan(), canonWaiting: async () => (await peopleHost.service?.as(peopleHost.me).canon.waitingForMe())?.length ?? 0, art: () => artLens(studio, peopleHost, peopleHost.service ? vaultHost() : null), launch: () => launchLens(studio, peopleHost) }, peopleHost.me, new Date().toISOString().slice(0, 10));
  });
  manageLike('policy:state', async () => peopleHost.policyState());
  manageLike('policy:set', async (change: unknown) => peopleHost.setPolicy(checkPolicyChange(change)));
  manageLike('workflow:call', async (name: string, ...args: unknown[]) => callWorkflow(String(name), args, peopleHost, stages));
  // Where projects are in their workflows. A move is checked against the workflow's gates and the person's roles before the tree changes.
  manageLike('stages:views', async () => stages.views());
  manageLike('stages:options', async (projectId: string) => {
    const r = await stages.options(String(projectId));
    return r && { workflowName: r.workflow.name, current: r.current, options: r.options, followsPhases: r.followsPhases };
  });
  manageLike('stages:move', async (projectId: string, to: string) => stages.move(String(projectId), String(to)));
  manageLike('stages:close', async (bookId: string) => stages.closeBook(String(bookId)));
  manageLike('stages:reopen', async (bookId: string, to: string) => stages.reopenBook(String(bookId), String(to)));
  manageLike('stages:clear', async (projectId: string) => stages.clearStage(String(projectId)));
  /** Which files are manuscripts: read from, and written to, each Write project's own metadata, so this agrees with Write's right-click menu. */
  const manuscriptSource: ManuscriptSource = {
    projects: async () => {
      const { projects } = await write.listProjects();
      return (await Promise.all(projects.map(async (p) => {
        const m = await write.readProject(p.path).catch(() => null);
        return m ? { folder: p.name, name: m.name || p.name, manuscripts: [...new Set([...m.manuscripts, ...(m.activeManuscript ? [m.activeManuscript] : [])])] } : null;
      }))).filter((x): x is NonNullable<typeof x> => !!x);
    },
    set: async (folder, rel, on) => {
      const { projects } = await write.listProjects();
      const p = projects.find((x) => x.name === folder);
      const m = p ? await write.readProject(p.path) : null;
      if (!p || !m) throw new Error('That project could not be found.');
      const list = on ? [...m.manuscripts.filter((x) => x !== rel), rel] : m.manuscripts.filter((x) => x !== rel);
      // a file that is no longer a manuscript cannot stay the project's active one
      await write.updateProject(p.path, { manuscripts: list, ...(!on && m.activeManuscript === rel ? { activeManuscript: null } : {}) });
    }
  };
  const vaultHost = () => new VaultHost(peopleHost, vaultWhere(), manuscriptSource);
  manageLike('dictionary:enabled', async () => dictionary.enabled());
  manageLike('dictionary:setEnabled', async (on: boolean) => dictionary.setEnabled(on === true));
  manageLike('dictionary:list', async () => dictionary.list());
  manageLike('dictionary:add', async (word: string, scopeId?: string) => dictionary.add(String(word), scopeId ? String(scopeId) : undefined));
  manageLike('dictionary:remove', async (word: string, scopeId?: string) => dictionary.remove(String(word), scopeId ? String(scopeId) : undefined));
  manageLike('vault:state', async () => {
    const s = await vaultHost().state();
    return s.available ? { ...s, sync: projectSync?.current() ?? null } : s;
  });
  manageLike('vault:sync', async () => (projectSync ? projectSync.sync() : { state: 'off', lastAt: null, message: null, summary: null }));
  manageLike('vault:call', async (name: string, ...args: unknown[]) => vaultHost().call(String(name), args));
  manageLike('vault:setManuscript', async (p: string, on: boolean) => vaultHost().setManuscript(String(p), on === true));
  manageLike('vault:history', async (p: string) => vaultHost().history(String(p)));
  manageLike('vault:detail', async (p: string) => vaultHost().detail(String(p)));
  manageLike('vault:open', async () => {
    const dir = projectsFolder();
    await fsp.mkdir(dir, { recursive: true });
    if (!TEST) await shell.openPath(dir);
  });
  manageLike('work:state', async (projectId: string) => new ProjectWork(studio, peopleHost, stages).state(String(projectId)));
  manageLike('work:plan', async () => new ProjectWork(studio, peopleHost, stages).plan());
  manageLike('work:pulse', async () => {
    const pw = new ProjectWork(studio, peopleHost, stages);
    const plan = await pw.plan();
    const work = peopleHost.work;
    if (!plan.available || !work) return buildPulse({ plan, approvals: [], decisions: [], catalogue: { available: false, marketAvailable: false, financeVisible: false, may: { create: false, edit: false, archive: false }, series: [], books: [], unlisted: [], projects: [] } });
    const nameOf = new Map(plan.projects.map((x) => [x.id, x.name]));
    const label = <T extends { projectId: string | null }>(r: T) => ({ ...r, projectName: (r.projectId && nameOf.get(r.projectId)) || '' });
    // a role that may not see approvals or decisions has none on its Dashboard; it is not an error
    const [approvals, decisions, catalogue] = await Promise.all([work.approvals({ state: 'pending' }).catch(() => [] as Awaited<ReturnType<typeof work.approvals>>), work.decisions({ current: true }).catch(() => [] as Awaited<ReturnType<typeof work.decisions>>), catalogueList(await catalogueSources())]);
    return buildPulse({ plan, approvals: approvals.filter((a) => nameOf.has(a.projectId)).map(label), decisions: decisions.map(label), catalogue });
  });
  /** The Editing page's logic, with this Studio's vault for the manuscripts, their versions and their text. */
  const editorial = () => new Editorial(studio, peopleHost, peopleHost.service ? vaultHost() : null);
  const canon = () => new Canon(studio, peopleHost, peopleHost.service ? vaultHost() : null);
  manageLike('canon:state', async (seriesRef?: string) => canon().state(seriesRef ? String(seriesRef) : undefined));
  manageLike('canon:call', async (name: string, ...args: unknown[]) => canon().call(String(name), args));
  manageLike('continuity:state', async (project?: string) => canon().continuity(project ? String(project) : undefined));
  manageLike('continuity:check', async (id: string) => canon().check(String(id)));
  manageLike('continuity:call', async (name: string, ...args: unknown[]) => canon().continuityCall(String(name), args));
  const art = () => new Art(studio, peopleHost, peopleHost.service ? vaultHost() : null);
  manageLike('art:state', async (project?: string) => art().state(project ? String(project) : undefined));
  manageLike('art:asset', async (id: string) => art().asset(String(id)));
  manageLike('art:brief', async (id: string) => art().brief(String(id)));
  manageLike('art:call', async (name: string, ...args: unknown[]) => art().call(String(name), args));
  /** Save one version of an asset where the person chooses; false if they cancel. */
  manageLike('art:export', async (fileId: string, version: number) => {
    const { name, bytes } = await art().exportVersion(String(fileId), Number(version));
    const r = await dialog.showSaveDialog(win!, { title: 'Export this asset', defaultPath: path.join(app.getPath('downloads'), name) });
    if (r.canceled || !r.filePath) return false;
    await fsp.writeFile(r.filePath, bytes);
    return true;
  });
  manageLike('art:preview', async (fileId: string, version: number) => art().preview(String(fileId), Number(version)));
  /** The Cover Designer: opened and saved through this Studio's vault, so the cover is a governed asset from its first save. */
  /** The manuscripts of a project's Write folder, as the Cover Designer sizes wraps from them. */
  const ownBooks = async (projectId: string) => {
    const folder = linksOf(await studio.tree(), projectId, 'write')[0]?.ref;
    const found = folder ? (await write.listProjects()).projects.find((x) => x.name === folder) : undefined;
    if (!found) return [];
    const listed = found.meta.manuscripts?.length ? found.meta.manuscripts : found.meta.activeManuscript ? [found.meta.activeManuscript] : [];
    return Promise.all(listed.map(async (m) => {
      const file = path.join(found.path, m);
      const [{ changedAt, editions, stores }, identity] = await Promise.all([write.printEditions(file), write.bookIdentity(file)]);
      return { bookKey: `${folder}/${m.split(path.sep).join('/')}`, title: identity.title || m.replace(/\.[^.]+$/, ''), changedAt, stores, editions };
    }));
  };
  const cover = () => new CoverDesign(studio, peopleHost, peopleHost.service ? vaultHost() : null, vaultWhere().dir, path.join(here, 'assets'), ownBooks);
  let layingOut: AbortController | null = null;
  manageLike('cover:layOut', async (bookKey: string, editionId: string) => {
    const root = write.projectsRoot();
    const file = path.resolve(root, String(bookKey));
    if (!file.startsWith(path.resolve(root) + path.sep)) return { ok: false as const, reason: 'That book is not in the projects folder.' };
    layingOut?.abort();
    layingOut = new AbortController();
    return write.layOutEdition(file, String(editionId), layingOut.signal);
  });
  manageLike('cover:cancelLayOut', async () => void layingOut?.abort());
  manageLike('cover:context', async (project?: string) => {
    await sizes.flush().catch(() => undefined);
    return cover().context(project ? String(project) : undefined);
  });
  manageLike('cover:open', async (p: string) => cover().open(String(p)));
  manageLike('cover:image', async (p: string) => cover().image(String(p)));
  manageLike('cover:import', async (input: Parameters<CoverDesign['importPicture']>[0]) => cover().importPicture(input));
  manageLike('cover:save', async (input: Parameters<CoverDesign['save']>[0]) => cover().save(input));
  manageLike('cover:duplicate', async (id: string, name: string) => cover().duplicateAsset(String(id), String(name ?? '')));
  manageLike('cover:fonts', async (families: string[]) => cover().fonts(Array.isArray(families) ? families.map(String) : []));
  const preflight = () => Object.assign(new Preflight(studio, peopleHost, peopleHost.service ? vaultHost() : null), {
    headingWords: () => write.headingWords(),
    chosen: async (ids: string[], role: 'blurb' | 'keywords') => {
      for (const id of ids) {
        const folder = await docsFolder(id);
        const text = folder ? await projectDocs.chosenText(folder, role) : null;
        if (text) return text;
      }
      return null;
    }
  });
  manageLike('preflight:state', async (project?: string) => preflight().state(project ? String(project) : undefined));
  manageLike('preflight:run', async (fileId: string, editionId: string | null, packId?: string | null) => preflight().run(String(fileId), editionId ? String(editionId) : null, packId ? String(packId) : null));
  manageLike('preflight:checks', async () => preflight().checks());
  manageLike('preflight:checkCall', async (name: string, ...args: unknown[]) => preflight().checkCall(String(name), args));
  manageLike('preflight:get', async (runId: string) => preflight().get(String(runId)));
  const launch = () => new Launch(studio, peopleHost, peopleHost.service ? vaultHost() : null, market.service.status().libraryRoot ? { history: (asin) => market.service.book(asin)?.history ?? [] } : null);
  manageLike('launch:state', async (project?: string, manuscript?: string) => launch().state(project ? String(project) : undefined, manuscript ? String(manuscript) : undefined));
  manageLike('launch:plan', async (id: string) => launch().plan(String(id)));
  manageLike('launch:readers', async (id: string) => launch().readers(String(id)));
  manageLike('launch:brief', async (id: string) => launch().brief(String(id)));
  manageLike('launch:market', async (project?: string) => launch().market(project ? String(project) : undefined));
  manageLike('launch:call', async (name: string, ...args: unknown[]) => launch().call(String(name), args));
  manageLike('launch:deliver', async (requestId: string, assetId: string, version: number) => launch().deliver(String(requestId), String(assetId), Number(version)));
  manageLike('launch:publishFigures', async (project?: string) => launch().publishFigures(project ? String(project) : undefined));
  manageLike('launch:window', async (id: string, days: number) => launch().decisionWindow(String(id), Number(days)));
  manageLike('preflight:waive', async (runId: string, seq: number, reason: string) => preflight().waive(String(runId), Number(seq), String(reason ?? '')));
  /** The Editing desk: the manuscripts of this Studio's Write projects and their notes (the project folders are the truth; nothing is copied). */
  const desk = async () => {
    const l = await write.listProjects();
    if (!l.exists) throw new Error('There is no Write folder to edit in yet. Open Write and make a project first.');
    return new EditingDesk({
      fs: nodeFs,
      root: l.root,
      editor: authorName,
      keep: async (abs, bytes) => {
        await fsp.mkdir(path.dirname(abs), { recursive: true });
        await fsp.writeFile(abs, bytes);
      },
      designated: async (project) => (await manuscriptSource.projects()).find((p) => p.folder === project)?.manuscripts ?? []
    });
  };
  manageLike('desk:manuscripts', async (folders?: string[]) => (await desk()).manuscripts(Array.isArray(folders) ? folders.map(String) : undefined));
  manageLike('desk:read', async (p: string, f: string) => (await desk()).read(String(p), String(f)));
  manageLike('desk:addNotes', async (p: string, f: string, notes: never) => (await desk()).addNotes(String(p), String(f), notes));
  manageLike('desk:setStatus', async (p: string, id: string, status: 'open' | 'resolved' | 'accepted' | 'rejected') => (await desk()).setStatus(String(p), String(id), status));
  manageLike('desk:tag', async (p: string, id: string, tags: never) => (await desk()).tag(String(p), String(id), tags));
  manageLike('desk:reply', async (p: string, id: string, body: string) => (await desk()).reply(String(p), String(id), String(body)));
  manageLike('desk:remove', async (p: string, id: string) => (await desk()).remove(String(p), String(id)));
  manageLike('desk:upload', async (p: string) => {
    const r = await dialog.showOpenDialog(win!, { title: 'Choose a Word document', filters: [{ name: 'Word documents', extensions: ['docx'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return (await desk()).importDocx(String(p), new Uint8Array(await fsp.readFile(r.filePaths[0])), path.basename(r.filePaths[0]));
  });
  manageLike('desk:exportDocx', async (p: string, f: string) => {
    const made = await (await desk()).exportDocx(String(p), String(f));
    const r = await dialog.showSaveDialog(win!, { title: 'Save the manuscript with its notes', defaultPath: path.join(app.getPath('documents'), made.name), filters: [{ name: 'Word document', extensions: ['docx'] }] });
    if (r.canceled || !r.filePath) return null;
    await fsp.writeFile(r.filePath, made.bytes);
    return { path: r.filePath, placed: made.placed, skipped: made.skipped };
  });
  manageLike('desk:report', async (p: string, f: string) => (await desk()).report(String(p), String(f)));
  manageLike('desk:saveReport', async (p: string, f: string, patch: never) => (await desk()).saveReport(String(p), String(f), patch));
  manageLike('desk:attachAnalysis', async (p: string, f: string) => (await desk()).attachAnalysis(String(p), String(f)));
  manageLike('desk:exportReportPdf', async (p: string, f: string) => {
    const page = await (await desk()).reportPage(String(p), String(f));
    const r = await dialog.showSaveDialog(win!, { title: 'Save the Editing Report', defaultPath: path.join(app.getPath('documents'), page.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'cadrel-editing-report-'));
    const printer = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { sandbox: true, contextIsolation: true, javascript: false, spellcheck: false } });
    try {
      const file = path.join(tmp, 'report.html');
      await fsp.writeFile(file, page.html, 'utf8');
      await printer.loadFile(file);
      await fsp.writeFile(r.filePath, await printer.webContents.printToPDF({ printBackground: true, pageSize: 'Letter', margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 } }));
      return r.filePath;
    } finally {
      if (!printer.isDestroyed()) printer.destroy();
      await fsp.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
    }
  });
  manageLike('editing:state', async () => editorial().state());
  manageLike('editing:pass', async (passId: string) => editorial().pass(String(passId)));
  manageLike('editing:call', async (name: string, ...args: unknown[]) => editorial().call(String(name), args));
  manageLike('editing:send', async () => editorial().sendWaiting());
  manageLike('editing:planning', async (projectId?: string) => editorial().planning(projectId ? String(projectId) : undefined));
  manageLike('editing:plan', async (input: never) => editorial().plan(input));
  manageLike('editing:text', async (passId: string) => editorial().text(String(passId)));
  manageLike('editing:raise', async (passId: string, items: never) => editorial().raise(String(passId), items));
  manageLike('editing:later', async (passId: string) => editorial().laterVersions(String(passId)));
  manageLike('editing:compare', async (passId: string, version: number) => editorial().compare(String(passId), version));
  manageLike('editing:verify', async (passId: string, version: number) => editorial().verify(String(passId), version));
  manageLike('editing:briefs', async (projectId: string) => editorial().briefs(String(projectId)));
  manageLike('editing:briefVersions', async (id: string) => editorial().briefVersions(String(id)));
  manageLike('editing:createBrief', async (input: never) => editorial().createBrief(input));
  manageLike('editing:reviseBrief', async (id: string, input: never) => editorial().reviseBrief(String(id), input));
  manageLike('editing:dismiss', async (id: string) => editorial().dismissRefused(String(id)));
  manageLike('names:known', async () => knownNames());
  const recordDeps = async (): Promise<RecordDeps> => {
    const svc = peopleHost.service?.as(peopleHost.me);
    return {
      tree: await studio.tree(),
      catalogue: svc?.catalogue ?? null,
      penNames: async () => (await svc?.people.penNameNames()) ?? [],
      manuscripts: async (folder) => {
        const found = (await write.listProjects()).projects.find((x) => x.name === folder);
        if (!found) return [];
        const listed = found.meta.manuscripts?.length ? found.meta.manuscripts : found.meta.activeManuscript ? [found.meta.activeManuscript] : [];
        return listed.map((m) => path.join(found.path, m));
      },
      read: (file) => write.bookIdentity(file),
      write: (file, patch) => write.setBookIdentity(file, patch)
    };
  };
  manageLike('bookRecord:get', async (id: string) => bookRecord(await recordDeps(), String(id)));
  manageLike('bookRecord:save', async (id: string, patch: Record<string, string>) => saveBookRecord(await recordDeps(), String(id), patch ?? {}));
  manageLike('bookRecord:link', async (id: string, bookId: string) => linkBookRecord(await recordDeps(), String(id), String(bookId)));
  manageLike('bookRecord:saveEdition', async (id: string, editionId: string, patch: EditionNumbers) => saveBookEdition(await recordDeps(), String(id), String(editionId), patch ?? {}));
  const bookPlan = async (id: string): Promise<BookPlan> => {
    const folder = linksOf(await studio.tree(), id, 'write')[0]?.ref ?? null;
    const found = folder ? (await write.listProjects()).projects.find((x) => x.name === folder) : undefined;
    if (!found) return { folder: null, targetWords: null, language: '' };
    const listed = found.meta.manuscripts?.length ? found.meta.manuscripts : found.meta.activeManuscript ? [found.meta.activeManuscript] : [];
    return { folder, targetWords: found.meta.goal?.targetWords ?? null, language: listed[0] ? await write.bookLanguage(path.join(found.path, listed[0])).catch(() => '') : '' };
  };
  manageLike('bookRecord:plan', (id: string) => bookPlan(String(id)));
  manageLike('bookRecord:savePlan', async (id: string, patch: { targetWords?: number | null; language?: string }) => {
    const folder = linksOf(await studio.tree(), String(id), 'write')[0]?.ref ?? null;
    const found = folder ? (await write.listProjects()).projects.find((x) => x.name === folder) : undefined;
    if (!found) throw new Error('This book has no Write folder yet.');
    if (patch.targetWords !== undefined) {
      const words = patch.targetWords === null ? 0 : Math.round(Number(patch.targetWords));
      if (!Number.isFinite(words) || words < 0) throw new Error('A target length is a number of words.');
      const today = new Date().toISOString().slice(0, 10);
      await write.updateProject(found.path, { goal: words ? { ...(found.meta.goal ?? { startDate: today }), targetWords: words } : null });
    }
    if (patch.language !== undefined) {
      const listed = found.meta.manuscripts?.length ? found.meta.manuscripts : found.meta.activeManuscript ? [found.meta.activeManuscript] : [];
      for (const m of listed) await write.setBookLanguage(path.join(found.path, m), String(patch.language));
    }
    return bookPlan(String(id));
  });
  manageLike('work:mine', async () => new ProjectWork(studio, peopleHost, stages).mine());
  /** What this computer knows for the production rules: Write's word counts and goals, and whether a folder has an outline. */
  const projectDocs = new ProjectDocs(projectsFolder, tracked);
  const localSources: LocalSources = { write: async () => summariseWrite(await write.listProjects()).projects, hasOutline: folderHasOutline(projectsFolder), docs: (folder) => projectDocs.facts(folder), sheets: (folder) => projectDocs.sheets(folder), matter: async (folder) => {
    const found = (await write.listProjects()).projects.find((x) => x.name === folder);
    const listed = found?.meta.manuscripts?.length ? found.meta.manuscripts : found?.meta.activeManuscript ? [found.meta.activeManuscript] : [];
    return [...new Set((await Promise.all(listed.map((m) => write.matterPages(path.join(found!.path, m)).catch(() => [] as string[])))).flat())];
  } };
  /** A Series' or Book's documents in its Write folder (docs/OVERHAUL-PLAN.md step 5): the tools read and save the ones their phase needs. */
  const docsFolder = async (projectId: string) => {
    const tree = await studio.tree();
    if (!getProject(tree, String(projectId))) throw new Error('There is no such project.');
    return linksOf(tree, String(projectId), 'write')[0]?.ref ?? null;
  };
  const needFolder = async (projectId: string) => (await docsFolder(projectId)) ?? (() => { throw new Error('This has no Write folder yet. Give it a manuscript folder first.'); })();
  manageLike('docs:list', async (projectId: string) => {
    const l = await projectDocs.list(await docsFolder(projectId));
    // a chosen file is named by the project whose folder holds it, so the page can read it through that project
    const tree = await studio.tree();
    const owner = (folder: string) => tree.links.find((k) => k.module === 'write' && k.ref === folder)?.projectId ?? null;
    const designated: Partial<Record<DocRole, { projectId: string; file: string }>> = {};
    for (const [role, ref] of Object.entries(l.designated) as [DocRole, { folder: string; file: string }][]) {
      const id = owner(ref.folder);
      if (id) designated[role] = { projectId: id, file: ref.file };
    }
    return { ...l, designated };
  });
  manageLike('docs:read', async (projectId: string, file: string) => projectDocs.read(await needFolder(projectId), String(file)));
  manageLike('docs:save', async (projectId: string, file: string, text: string, create?: boolean) => projectDocs.save(await needFolder(projectId), String(file), String(text), create === true));
  manageLike('docs:newOutline', async (projectId: string, title: string) => projectDocs.newOutline(await needFolder(projectId), String(title || 'Untitled')));
  manageLike('docs:rename', async (projectId: string, from: string, to: string) => projectDocs.rename(await needFolder(projectId), String(from), String(to)));
  manageLike('docs:notes', async (projectId: string, file: string) => projectDocs.notes(await needFolder(projectId), String(file)));
  manageLike('docs:addNote', async (projectId: string, file: string, quote: string, body: string) => projectDocs.addNote(await needFolder(projectId), String(file), String(quote), String(body), authorName()));
  manageLike('docs:setNote', async (projectId: string, id: string, status: 'open' | 'resolved' | 'deleted') => projectDocs.setNote(await needFolder(projectId), String(id), status));
  manageLike('docs:remove', async (projectId: string, file: string) => projectDocs.remove(await needFolder(projectId), String(file)));
  manageLike('docs:readFrom', async (projectId: string, file: string) => projectDocs.read(await needFolder(projectId), String(file)));
  manageLike('communities:list', () => write.communityLinks());
  manageLike('communities:save', (links: { id?: string; name: string; url: string }[]) => write.saveCommunityLinks(links));
  manageLike('docs:designate', async (projectId: string, role: DocRole, ref: { projectId: string; file: string } | null) => {
    const own = await needFolder(projectId);
    const tree = await studio.tree();
    // only a file in this project's own folder or in its Books' folders can be chosen
    const target = ref ? await needFolder(ref.projectId) : null;
    if (ref && ref.projectId !== projectId && getProject(tree, ref.projectId)?.parentId !== projectId) throw new Error('Choose a file from this series or one of its books.');
    await projectDocs.designate(own, role, ref && target ? { folder: target, file: ref.file } : null);
  });
  manageLike('work:call', async (name: string, ...args: unknown[]) => new ProjectWork(studio, peopleHost, stages, localSources).call(String(name), args));
  /**
   * The assistant as a team member (docs/OVERHAUL-PLAN.md step 6): adds the files to the jobs this person gave, offers and runs the built-in runner,
   * writes an accepted proposal into the Write folder, and puts the weekly digest in the Inbox. The API key is kept in the operating system's store.
   */
  const assistantKey = new Secrets(path.join(userData, 'assistant'), cipher, TEST);
  const writeLinkOf = (tree: Awaited<ReturnType<typeof studio.tree>>, id: string | null | undefined) => (id ? linksOf(tree, id, 'write')[0]?.ref ?? null : null);
  const assistantHost = new AssistantHost({
    service: () => peopleHost.assistant,
    me: () => peopleHost.me,
    tree: () => studio.tree(),
    task: async (id) => (await peopleHost.work?.task(id).catch(() => null)) ?? null,
    files: {
      folders: async (projectId) => {
        const tree = await studio.tree();
        const p = getProject(tree, projectId);
        return [writeLinkOf(tree, p?.id), writeLinkOf(tree, p?.parentId)].filter((x): x is string => !!x);
      },
      read: async (folder, file) => (await projectDocs.read(folder, file))?.text ?? null,
      manuscript: async (folder) => projectDocs.manuscript(folder, (await manuscriptSource.projects().catch(() => [])).find((p) => p.folder === folder)?.manuscripts ?? []),
      markdown: async (folder) => projectDocs.markdown(folder, (await manuscriptSource.projects().catch(() => [])).find((p) => p.folder === folder)?.manuscripts ?? []),
      save: async (folder, file, text) => void (await projectDocs.save(folder, file, text, false)),
      placeNotes: (folder, skill, notes) => projectDocs.placeNotes(folder, skill, notes),
      withdrawNotes: (folder, ids) => projectDocs.withdrawNotes(folder, ids)
    },
    placed: jsonPlacedStore(path.join(userData, 'assistant', 'placed-notes.json')),
    settings: () => settings.get().assistant ?? {},
    saveSettings: (change) => settings.update((s) => {
      const a = { ...(s.assistant ?? {}) };
      change(a);
      s.assistant = sanitizeAssistant(a);
    }),
    apiKey: { get: () => assistantKey.get('anthropic-api-key'), put: (k) => assistantKey.put('anthropic-api-key', k), delete: () => assistantKey.delete('anthropic-api-key') },
    localRunners: localRunners({ folders: async (projectId) => { const tree = await studio.tree(); const p = getProject(tree, projectId); return [writeLinkOf(tree, p?.id), writeLinkOf(tree, p?.parentId)].filter((x): x is string => !!x); }, markdown: async (folder) => projectDocs.markdown(folder, (await manuscriptSource.projects().catch(() => [])).find((p) => p.folder === folder)?.manuscripts ?? []) }),
    makeRunner: (apiKey, model) => agentRunner({ apiKey, ...(model ? { model } : {}), clientApp: `cadrel/${app.getVersion()}` }),
    fakeRunner: TEST && process.env.CADREL_FAKE_ASSISTANT === '1' ? fakeRunner : null,
    server: () => {
      const a = studios.active();
      return a.recordsOnServer && a.url ? a.url : null;
    },
    mayMarkConfidential: async (projectId) => (await peopleHost.mayOn('catalogue.edit', projectId)) || (await peopleHost.may('security.policy')),
    setConfidential: (projectId, on) => studio.studio.setConfidential(projectId, on),
    changed: () => {
      if (win && !win.isDestroyed()) win.webContents.send('shell:assistant:changed');
    }
  });
  manageLike('assistant:state', async () => assistantHost.state());
  manageLike('assistant:call', async (name: string, ...args: unknown[]) => assistantHost.call(String(name), args));
  // Two Studio requests per tick (every one is a row written on the Studio's server), so: only while the window is up and visible, and not every few seconds.
  const assistantTickMs = Number(process.env.CADREL_ASSISTANT_TICK_MS) > 0 ? Number(process.env.CADREL_ASSISTANT_TICK_MS) : 2 * 60_000;
  setInterval(() => { if (TEST || (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized())) void assistantHost.tick(); }, assistantTickMs).unref();
  setTimeout(() => void assistantHost.tick(), 5_000).unref();
  manageLike('people:state', async () => peopleHost.state());
  manageLike('people:call', async (name: string, ...args: unknown[]) => peopleHost.call(String(name), ...args));
  manageLike('people:effective', async (personId: string, projectId?: string | null) => peopleHost.effective(String(personId), projectId));
  manageLike('people:visible', async (personId: string) => peopleHost.visibilityOf(String(personId), (await studio.studio.read()).tree));
  manageLike('people:explain', async (personId: string, capability: string, projectId?: string | null) => peopleHost.explain(String(personId), String(capability), projectId));
  // My Books: one published book across Market and Finance. Finance's figures are decided here, from the person's role, never by the page.
  const roleKey = () => {
    const a = studios.active();
    return a.role === 'owner' ? 'owner' : a.memberRole;
  };
  const financeSeen = () => financeAccess(roleKey());
  const asinOf = (v: unknown) => {
    if (typeof v !== 'string' || !/^[A-Z0-9]{10}$/.test(v)) throw new Error('That is not an ASIN.');
    return v;
  };
  const catalogueSources = async (): Promise<Sources> => ({
    people: peopleHost, tree: await studio.tree(), stages: await stages.views(),
    write: await write.listProjects().then((l) => summariseWrite(l).projects, () => []), market: market.service, financeVisible: financeSeen()
  });
  manageLike('mybooks:catalogue', async () => catalogueList(await catalogueSources()));
  manageLike('mybooks:catalogueBook', async (id: string) => catalogueDetail(await catalogueSources(), String(id)));
  manageLike('mybooks:call', async (name: string, ...args: unknown[]) => catalogueCall(peopleHost, await studio.tree(), String(name), args));
  manageLike('mybooks:deleteBook', async (id: string) => deleteBookEverywhere(peopleHost, market.service.status().libraryRoot ? market.service : null, String(id)));
  manageLike('mybooks:addFromMarket', async (asins: string[]) => addFromMarket(peopleHost, market.service, Array.isArray(asins) ? asins.map(String) : []));
  manageLike('mybooks:list', async () => listBooks(market.service, financeSeen()));
  manageLike('mybooks:publishFigures', async () => {
    const r = await publishToAuthors();
    return 'notSent' in r ? { sent: false as const, message: r.notSent } : { sent: !r.error, published: r.published, unchanged: r.unchanged, message: r.error ?? '' };
  });
  manageLike('mybooks:book', async (asin: string) => bookPage(market.service, asinOf(asin), financeSeen()));
  const saveWhat = (what: 'market' | 'finance' | 'all') => async (asin: string, o?: { months?: number }) => {
    let parent = picked('CADREL_TEST_BOOK_SAVE_TO');
    if (!parent) {
      const r = await dialog.showOpenDialog(win!, { title: 'Choose where to save this book’s files', properties: ['openDirectory', 'createDirectory'], defaultPath: app.getPath('documents') });
      if (r.canceled || !r.filePaths[0]) return null;
      parent = r.filePaths[0];
    }
    const months = typeof o?.months === 'number' && o.months >= 1 && o.months <= 60 ? Math.floor(o.months) : 12;
    const r = await saveBook(market.service, asinOf(asin), what, financeSeen(), { parent, months, pdf: { statements: (dir, from, to, payees, basis, asin) => finance.writeStatementPdfs(dir, from, to, payees, basis, asin), rollups: (dir, from, to, payees, asin) => finance.writeRollupPdfs(dir, from, to, payees, asin) } });
    if (!TEST) shell.showItemInFolder(r.files[0]!);
    return r;
  };
  manageLike('mybooks:saveMarket', saveWhat('market'));
  manageLike('mybooks:saveFinance', saveWhat('finance'));
  manageLike('mybooks:saveAll', saveWhat('all'));
  /** Shows a module and asks its page to show something. The page subscribes just after it loads, so the first ask can land before it is listening; asking twice is harmless (it opens the same book). */
  const showInModule = async (id: 'market' | 'finance', channel: string, payload: string) => {
    showPage(id);
    const wc = views[id]!.webContents;
    if (wc.isLoading()) await new Promise<void>((r) => wc.once('did-finish-load', () => r()));
    wc.send(channel, payload);
    setTimeout(() => !wc.isDestroyed() && wc.send(channel, payload), 400);
  };
  manageLike('mybooks:openIn', async (module: string, asin: string) => {
    const a = asinOf(asin);
    if (module === 'finance') {
      if (!financeSeen()) throw new Error('Your role does not include Finance.');
      await showInModule('finance', 'finance:navigate', `book:${a}`);
    } else if (module === 'market') await showInModule('market', 'navigate', `book:${a}`);
    else throw new Error('unknown module');
  });
  // The book's Amazon page in the browser (Market's own "Open on Amazon", so only Amazon addresses are ever opened).
  manageLike('mybooks:openOnAmazon', async (asin: string) => market.service.openBook(asinOf(asin)));
  // Backup and import. The pickers are dialogs only the shell can open; under test an environment variable stands in for the person's choice.
  const picked = (name: string) => (TEST ? process.env[name] : undefined);
  const stamp = () => new Date().toISOString().slice(0, 10);
  const schemaNow = Math.max(PROJECT_TREE_VERSION, NOTES_VERSION);
  /** Regenerable or machine-bound things stay out: model downloads, caches, logs. */
  manageLike('backup:make', async (o?: { projects?: string[] }) => {
    const st = studios.active();
    const only = Array.isArray(o?.projects) && o!.projects.length ? o!.projects.map(String) : undefined;
    let file = picked('CADREL_TEST_BACKUP_TO');
    if (!file) {
      const r = await dialog.showSaveDialog(win!, {
        title: 'Back up this Studio',
        defaultPath: path.join(app.getPath('documents'), `${st.name} ${stamp()}${BACKUP_EXTENSION}`),
        filters: [{ name: 'Cadrel backup', extensions: [BACKUP_EXTENSION.slice(1)] }]
      });
      if (r.canceled || !r.filePath) return null;
      file = r.filePath;
    }
    await studio.studio.read(); // settles any write in flight before the folder is read
    await studios.flush();
    // The records (people, tasks, books, files' versions...) are in a SQLite file the app has open: it is copied as a consistent snapshot, never as the live file and its write-ahead log.
    const stage = await fsp.mkdtemp(path.join(os.tmpdir(), 'cadrel-backup-'));
    try {
      const hasRecords = await peopleHost.snapshot(path.join(stage, 'records.db'));
      const made = await createBackup({
        file, studio: { id: st.id, name: st.name }, appVersion: app.getVersion(), schema: schemaNow, ...(hasRecords ? { recordsSchema: STUDIO_SCHEMA_VERSION } : {}),
        sources: studioBackupSources({ studioDir, stage: hasRecords ? stage : null, vaultDir: path.join(studioFolder(), 'Vault'), projectsDir: projectsFolder(), only })
      });
      return { file, files: made.files, bytes: made.bytes };
    } finally {
      await fsp.rm(stage, { recursive: true, force: true });
    }
  });
  manageLike('backup:inspect', async () => {
    let file = picked('CADREL_TEST_BACKUP_FROM');
    if (!file) {
      const r = await dialog.showOpenDialog(win!, { title: 'Choose a Cadrel backup', properties: ['openFile'], filters: [{ name: 'Cadrel backup', extensions: [BACKUP_EXTENSION.slice(1)] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      file = r.filePaths[0];
    }
    const d = await describeBackup(file);
    return { file, studioName: d.studio.name, created: d.created, app: d.app, projects: d.projects, files: d.entries.length };
  });
  manageLike('backup:restoreProject', async (file: string, project: string, parentId?: string | null) => {
    const r = await restoreProject({ file: String(file), project: String(project), projectsDir: projectsFolder() });
    return { id: await manager.adopt(r.name, parentId ?? null), name: r.name };
  });
  manageLike('backup:restoreAsStudio', async (file: string, name: string) => {
    adminOnly();
    const d = await describeBackup(String(file));
    if (d.schema > schemaNow || (d.records ?? 0) > STUDIO_SCHEMA_VERSION) throw new Error('That backup is from a newer Cadrel than this one. Update Cadrel to restore it.');
    const before = new Set(studios.view().studios.map((x) => x.id));
    const view = studios.create(String(name));
    const added = view.studios.find((x) => !before.has(x.id))!;
    await studios.flush();
    try {
      await restoreBackup({
        file: String(file), maxSchema: schemaNow,
        targets: studioRestoreTargets(d.sources, { studioDir: path.join(userData, 'studios', added.id), studioFolder: path.join(cadrelFolder(), added.folderName) })
      });
    } catch (e) {
      // Nothing half-restored is left behind: the folders were empty or missing before, so they are removed whole.
      await Promise.all([path.join(userData, 'studios', added.id), path.join(cadrelFolder(), added.folderName)].map((d) => fsp.rm(d, { recursive: true, force: true })));
      studios.remove(added.id);
      throw e;
    }
    return studiosChanged(studios.view());
  });
  manageLike('backup:findMdedit', async () => {
    let dir = picked('CADREL_TEST_MDEDIT');
    if (!dir) {
      const r = await dialog.showOpenDialog(win!, { title: 'Choose an MDEdit project folder, or the Root Folder that holds your projects', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      dir = r.filePaths[0];
    }
    const found = await findMdeditProjects(dir);
    if (!found.length) throw new Error('No MDEdit projects were found there. An MDEdit project is a folder with a .mdedit folder inside it.');
    const out = [];
    for (const f of found) {
      const { source, name, asName, files, bytes, chapterFiles, hasGoal, reviewFiles, editedMarks, alreadyImportedAs, notCarried } = await previewMdeditImport(f, projectsFolder());
      out.push({ source, name, asName, files, bytes, chapterFiles, hasGoal, reviewFiles, editedMarks, alreadyImportedAs, notCarried });
    }
    return out;
  });
  manageLike('backup:importMdedit', async (source: string, o?: { asNewCopy?: boolean; parentId?: string | null }) => {
    const r = await importMdeditProject({ source: String(source), projectsDir: projectsFolder(), asNewCopy: o?.asNewCopy === true });
    return { id: await manager.adopt(r.name, o?.parentId ?? null), name: r.name };
  });
  // My Books follows the project tree: a new Book has its catalogue entry, and archiving the Book archives it. A role that may not is not stopped
  // from making the project.
  const ensureEntry = async (id: string | undefined): Promise<void> => {
    if (!id || !(await studio.tree()).projects.some((p) => p.id === id && p.parentId && p.kind === 'Book')) return;
    await saveBookRecord(await recordDeps(), id, {}).catch((e) => market?.log.warn('book entry not made', String((e as Error).message)));
  };
  const archiveEntry = async (id: string, archived: boolean): Promise<void> => {
    const svc = peopleHost.service?.as(peopleHost.me);
    const link = await svc?.catalogue.projectLinks().then((l) => l.find((x) => x.projectId === id), () => undefined);
    if (link) await svc!.catalogue.archive('book', link.bookId, archived).catch(() => undefined);
  };
  manageOp('templates', async () => admin.templates().map((t) => ({ id: t.id, name: t.name, description: t.description })));
  manageOp('create', async (o: Parameters<ProjectManager['create']>[0]) => {
    const made = await manager.create(o);
    await ensureEntry(made.id);
    return made;
  });
  manageOp('addManuscript', (id: string, template: string) => manager.addManuscript(id, template));
  manageOp('giveSeriesFolder', (id: string) => manager.giveSeriesFolder(String(id)));
  manageOp('addFirstBook', async (id: string, name?: string) => {
    const made = await manager.addFirstBook(String(id), typeof name === 'string' ? name : undefined);
    await ensureEntry((made as { id?: string }).id);
    return made;
  });
  manageOp('rename', (id: string, name: string) => manager.rename(id, name));
  manageOp('archive', async (id: string, archived: boolean) => {
    const done = await manager.archive(id, archived === true);
    await archiveEntry(String(id), archived === true);
    return done;
  });
  manageOp('remove', (id: string) => manager.remove(id));
  manageOp('duplicate', (id: string) => manager.duplicate(id));
  manageOp('manuscript', (id: string) => manager.manuscript(id));
  manageOp('setManuscript', (id: string, patch: { status?: string; notes?: string }) => manager.setManuscript(id, patch ?? {}));
  manageOp('addMissingParts', (id: string) => manager.addMissingParts(id));
  manageOp('open', async (id: string, file?: string) => {
    // Write shows only the Project and Book Cadrel is showing, so opening a manuscript from elsewhere first makes it the scope (and shows
    // closed Books when that is what was asked for), or Write would send it straight back to the list.
    const want = viewScopeOf(await studio.tree(), id);
    if (want) await scope.set({ ...want, ...(want.book && (await stages.closedBooks()).has(want.book) ? { showClosed: true } : {}) });
    await manager.open(id, typeof file === 'string' ? file : undefined);
    showPage('write');
  });
  manageOp('reveal', async (id: string) => {
    const m = await manager.manuscript(id);
    if (!m) throw new Error('That project has no manuscript folder.');
    if (!TEST) shell.showItemInFolder(m.folder);
  });
  manageOp('unfiled', () => manager.unfiled());
  manageOp('adopt', (name: string, parentId?: string | null) => manager.adopt(name, parentId));
  // The scope: the shell's pages ask and change it; the module views (Write, Market, Finance) can only ask, and are told when it changes.
  ipcMain.handle('shell:scope:get', async (e) => {
    if (!fromShell(e)) throw new Error('not allowed');
    return scope.get();
  });
  ipcMain.handle('shell:scope:set', async (e, change: unknown) => {
    if (!fromShell(e)) throw new Error('not allowed');
    const c = (change && typeof change === 'object' ? change : {}) as Record<string, unknown>;
    const id = (v: unknown): string | null | undefined => (v === null ? null : typeof v === 'string' && v.length <= 80 ? v : undefined);
    return scope.set({ ...(id(c.project) !== undefined ? { project: id(c.project) } : {}), ...(id(c.book) !== undefined ? { book: id(c.book) } : {}), ...(typeof c.showClosed === 'boolean' ? { showClosed: c.showClosed } : {}) } as Partial<ViewScope>);
  });
  ipcMain.handle('shell:scope:menu', async (e, at: unknown) => {
    if (!fromShell(e) || !win || win.isDestroyed()) throw new Error('not allowed');
    const pos = (at && typeof at === 'object' ? at : {}) as { x?: unknown; y?: unknown };
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined);
    const items = scopeMenu(await studio.tree(), await scope.get());
    const menu = Menu.buildFromTemplate(items.map((i) => (i.type === 'separator' ? { type: 'separator' as const } : { label: i.label, enabled: !i.disabled, ...(i.set ? { type: (i.checkbox ? 'checkbox' : 'radio') as 'checkbox' | 'radio', checked: i.checked === true, click: () => void scope.set(i.set!).catch(() => undefined) } : {}) })));
    menu.popup({ window: win, x: num(pos.x), y: num(pos.y) });
  });
  ipcMain.handle('scope:get', async (e) => {
    if (!(['write', 'market', 'finance'] as const).some((id) => views[id] && e.sender === views[id]!.webContents)) throw new Error('not allowed');
    return scope.get();
  });
  // Market keeps research for the Series Cadrel is showing (docs/OVERHAUL-PLAN.md step 5): a category, or a comparable title by its ASIN.
  // Only Market's own page may ask, only for those two kinds of link, and only for the Series in scope; the shell picks the project.
  ipcMain.handle('scope:save', async (e, module: unknown, ref: unknown) => {
    if (!views.market || e.sender !== views.market.webContents) throw new Error('not allowed');
    if ((module !== 'market' && module !== 'comp') || typeof ref !== 'string' || !ref.trim() || ref.length > 200) return { ok: false, error: 'That cannot be saved to a series.' };
    const s = await scope.get();
    if (!s.project) return { ok: false, error: 'Open a series in Cadrel first.' };
    try {
      await studio.link(s.project, module, ref);
      rescope();
      return { ok: true, project: s.projectName ?? null };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
  ipcMain.handle('scope:openMatter', (e) => {
    if (!views.write || e.sender !== views.write.webContents) throw new Error('not allowed');
    showPage('matter');
  });
  // Format's "Create cover" and "Open cover" (step 22): the manuscript and edition are remembered for the Art page to pick up
  const coverWanted = async (file: unknown, editionId: unknown) => {
    const rel = path.relative(write.projectsRoot(), path.resolve(String(file))).split(path.sep);
    const link = (await studio.tree()).links.find((l) => l.module === 'write' && l.ref === rel[0]);
    if (rel[0] === '..' || !link) return null;
    return { projectId: link.projectId, bookKey: rel.join('/'), editionId: String(editionId) };
  };
  ipcMain.handle('scope:coverFor', async (e, file: unknown, editionId: unknown) => {
    if (!views.write || e.sender !== views.write.webContents) throw new Error('not allowed');
    const want = await coverWanted(file, editionId);
    return !!want && !!(await cover().designFor(want.projectId, want.bookKey, want.editionId).catch(() => null));
  });
  let pendingCover: { bookKey: string; editionId: string; path: string | null } | null = null;
  ipcMain.handle('scope:openCover', async (e, file: unknown, editionId: unknown) => {
    if (!views.write || e.sender !== views.write.webContents) throw new Error('not allowed');
    const want = await coverWanted(file, editionId);
    if (!want) throw new Error('This manuscript is not part of a Book here.');
    pendingCover = { bookKey: want.bookKey, editionId: want.editionId, path: await cover().designFor(want.projectId, want.bookKey, want.editionId).catch(() => null) };
    const view = viewScopeOf(await studio.tree(), want.projectId);
    if (view) await scope.set(view);
    showPage('art');
  });
  manageLike('cover:pending', async () => {
    const p = pendingCover;
    pendingCover = null;
    return p;
  });
  // Check Reference's ways out of another Book (docs/UX-PLAN.md step 7): go to it, or bring the file here.
  ipcMain.handle('scope:openFolder', async (e, folder: unknown) => {
    if (!views.write || e.sender !== views.write.webContents) throw new Error('not allowed');
    const tree = await studio.tree();
    const link = tree.links.find((l) => l.module === 'write' && l.ref === String(folder));
    const want = link && viewScopeOf(tree, link.projectId);
    if (want) await scope.set({ ...want, ...(want.book && (await stages.closedBooks()).has(want.book) ? { showClosed: true } : {}) });
  });
  const inProjects = (file: unknown) => {
    const rel = path.relative(projectsFolder(), String(file)).split(path.sep).join('/');
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('That file is not in the Projects folder.');
    return rel;
  };
  ipcMain.handle('scope:moveHere', async (e, file: unknown, folder: unknown, keepBoth: unknown) => {
    if (!views.write || e.sender !== views.write.webContents) throw new Error('not allowed');
    await new VaultHost(peopleHost, vaultWhere()).call('move', [[inProjects(file)], path.basename(String(folder)), keepBoth === true]);
  });
  ipcMain.handle('scope:movePreview', async (e, file: unknown, folder: unknown) => {
    if (!views.write || e.sender !== views.write.webContents) throw new Error('not allowed');
    const [tree, people, vault] = await Promise.all([studio.tree(), peopleHost.state().catch(() => null), new VaultHost(peopleHost, vaultWhere()).state().catch(() => null)]);
    return movePreview({ tree, people, vault, paths: [inProjects(file)], toFolder: path.basename(String(folder)) });
  });
  ipcMain.handle('scope:openFiles', (e) => {
    if (!views.write || e.sender !== views.write.webContents) throw new Error('not allowed');
    showPage('files');
  });
  studioOp('studio:state', () => studio.state());
  studioOp('studio:createProject', async (o: Parameters<StudioService['createProject']>[0]) => ({ id: (await studio.createProject(o)).id }));
  studioOp('studio:updateProject', (id: string, c: { name?: string; kind?: string }) => studio.updateProject(id, c));
  studioOp('studio:moveProject', (id: string, parent: string | null, index?: number) => studio.moveProject(id, parent, index));
  studioOp('studio:archiveProject', (id: string, archived: boolean) => studio.archiveProject(id, archived));
  studioOp('studio:deleteProject', (id: string, cascade: boolean) => studio.deleteProject(id, cascade));
  studioOp('studio:link', (id: string, module: string, ref: string) => studio.link(id, module, ref));
  studioOp('studio:unlink', (module: string, ref: string, projectId?: string) => studio.unlink(module, ref, typeof projectId === 'string' ? projectId : undefined));
  studioOp('studio:addNote', async (o: Parameters<StudioService['addNote']>[0]) => ({ id: (await studio.addNote(o)).id }));
  studioOp('studio:setNoteStatus', (id: string, status: Parameters<StudioService['setNoteStatus']>[1]) => studio.setNoteStatus(id, status));
  studioOp('studio:replyToNote', (id: string, body: string) => studio.replyToNote(id, body));
  studioOp('studio:deleteNote', (id: string) => studio.deleteNote(id));
  // Notes on Market's records, asked for by Market's own page. The module is decided here from who is asking, never taken from the
  // page, and a page can only change notes that are on its own records.
  const fromMarket = (e: Electron.IpcMainInvokeEvent) => !!views.market && e.sender === views.market.webContents;
  const hostNotes = <A extends unknown[], R>(name: string, fn: (...a: A) => Promise<R> | R) =>
    ipcMain.handle(`host:notes:${name}`, async (e, ...a: unknown[]) => {
      if (!fromMarket(e)) throw new Error('not allowed');
      return fn(...(a as A));
    });
  const rec = (v: unknown): { kind: string; id: string } => {
    const r = v as { kind?: unknown; id?: unknown };
    if (typeof r?.kind !== 'string' || typeof r.id !== 'string' || !r.kind || !r.id) throw new Error('bad record');
    return { kind: r.kind, id: r.id };
  };
  hostNotes('available', () => true);
  hostNotes('list', (r: unknown) => studio.recordNotes('market', rec(r).kind, rec(r).id));
  hostNotes('add', async (o: { kind: string; id: string; label: string; body: string; category?: string }) => ({ id: (await studio.addRecordNote({ module: 'market', ...rec(o), label: String(o.label ?? ''), body: o.body, category: o.category })).id }));
  hostNotes('status', async (id: string, status: Parameters<StudioService['setNoteStatus']>[1]) => (await studio.ownedBy('market', id), studio.setNoteStatus(id, status)));
  hostNotes('reply', async (id: string, body: string) => (await studio.ownedBy('market', id), studio.replyToNote(id, body)));
  hostNotes('remove', async (id: string) => (await studio.ownedBy('market', id), studio.deleteNote(id)));
  ipcMain.handle('shell:theme:get', guard(() => themeState()));
  ipcMain.handle('shell:theme:set', guard((change: { source?: ThemeSource; custom?: ThemeCustom | null }) => setTheme(change ?? {})));
  // The user: profile and attached files. A rule that was broken ("that is not an email") reaches the page as a message.
  const userOp = <A extends unknown[], R>(channel: string, fn: (...a: A) => Promise<R>) =>
    ipcMain.handle(channel, async (e, ...a: unknown[]) => {
      if (!fromShell(e)) throw new Error('not allowed');
      try {
        return await fn(...(a as A));
      } catch (err) {
        if (err instanceof UserError) return { __error: err.message };
        throw err;
      }
    });
  /** After a change: tell the page (so the rail's photo and the name update everywhere) and give the view back. */
  const changed = async (): Promise<UserView> => {
    const v = await userView();
    win?.webContents.send('shell:user', v);
    return v;
  };
  userOp('shell:user:get', userView);
  userOp('shell:user:update', async (patch: Parameters<UserStore['update']>[0]) => (await users.update(patch ?? {}), changed()));
  userOp('shell:user:attach', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Attach files to your profile', properties: ['openFile', 'multiSelections'] });
    if (r.canceled || r.filePaths.length === 0) return null;
    return attachAll(r.filePaths);
  });
  userOp('shell:user:attachPaths', async (paths: unknown) => attachAll(Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string') : []));
  userOp('shell:user:editAttachment', async (id: string, patch: { note?: string; name?: string; assistant?: boolean }) => (await users.editAttachment(id, patch ?? {}), changed()));
  userOp('shell:user:chooseAvatar', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Choose your photo', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    // The picture is kept with the person's files like any other, and is also their photo.
    const a = await users.attach(r.filePaths[0], 'My photo');
    await users.setAvatar(a.id);
    return changed();
  });
  userOp('shell:user:download', async (id: string) => {
    const p = await users.pathOf(id);
    const a = (await users.read()).attachments.find((x) => x.id === id);
    if (!p || !a) throw new UserError('That file is not there any more.');
    const r = await dialog.showSaveDialog(win!, { title: 'Save a copy', defaultPath: path.join(app.getPath('downloads'), a.name) });
    if (r.canceled || !r.filePath) return false;
    await fsp.copyFile(p, r.filePath);
    return true;
  });
  userOp('shell:user:removeAttachment', async (id: string) => (await users.removeAttachment(id), changed()));
  userOp('shell:user:setAvatar', async (id: string | null) => (await users.setAvatar(id ?? null), changed()));
  userOp('shell:user:open', async (id: string) => {
    const p = await users.pathOf(id);
    if (!p) throw new UserError('That file is not there any more.');
    const name = (await users.read()).attachments.find((a) => a.id === id)!.name;
    // Opened from a copy named as the person knows it, so the program shows a sensible title and picks the right app by extension.
    const dir = path.join(app.getPath('temp'), 'cadrel-open', id);
    await fsp.mkdir(dir, { recursive: true });
    const copy = path.join(dir, name);
    await fsp.copyFile(p, copy);
    const err = await shell.openPath(copy);
    if (err) throw new UserError(`Could not open it: ${err}`);
  });
  userOp('shell:user:reveal', async (id: string) => {
    const p = await users.pathOf(id);
    if (!p) throw new UserError('That file is not there any more.');
    shell.showItemInFolder(p);
  });
  userOp('shell:user:avatar', async () => {
    const u = await users.read();
    const p = u.avatarId ? await users.pathOf(u.avatarId) : null;
    if (!p) return null;
    const img = nativeImage.createFromPath(p);
    return img.isEmpty() ? null : img.resize({ width: 128, quality: 'best' }).toDataURL();
  });
  ipcMain.handle('shell:prefs:folders', guard(() => folders()));
  /** Where another Studio on this computer keeps its Market library: the one it was pointed at, else its default place, if a library is there. */
  const libraryOfStudio = async (e: { id: string; folderName: string }): Promise<string | null> => {
    const has = (dir: string) => fsp.stat(path.join(dir, 'scout.db')).then((st) => st.isFile(), () => false);
    const chosen = await fsp.readFile(path.join(userData, 'studios', e.id, 'market', 'config.json'), 'utf8').then((t) => (JSON.parse(t) as { libraryRoot?: unknown }).libraryRoot, () => null);
    if (typeof chosen === 'string' && (await has(chosen))) return chosen;
    const dflt = path.join(cadrelFolder(), e.folderName, 'Market');
    return (await has(dflt)) ? dflt : null;
  };
  ipcMain.handle('shell:prefs:marketStudios', guard(async () => {
    const out: { id: string; name: string; library: string }[] = [];
    for (const e of studios.view().studios) {
      if (e.id === studios.active().id) continue;
      const library = await libraryOfStudio(e);
      if (library && !sameDir(library, market.service.status().libraryRoot ?? '')) out.push({ id: e.id, name: e.name, library });
    }
    return out;
  }));
  // Captures shared through the Studio's server: what this computer has is sent, what it lacks is fetched and read in.
  ipcMain.handle('shell:prefs:shareCaptures', guard(async () => {
    if (!serverLink) return null;
    const root = market.service.status().libraryRoot;
    if (!root) throw new Error('Choose a Market library first.');
    const r = await syncCaptures({ client: serverLink.client, root, importPack: (file) => market.service.importData(file) });
    return { sent: r.sent, fetched: r.fetched, added: r.imported?.added ?? 0, alreadyHad: r.imported?.alreadyHad ?? 0, skipped: r.imported?.skipped ?? 0 };
  }));
  ipcMain.handle('shell:prefs:marketFromStudio', guard(async (id: unknown) => {
    if (typeof id !== 'string' || id === studios.active().id) throw new Error('Choose another Studio.');
    const e = studios.get(id);
    const library = await libraryOfStudio(e);
    if (!library) throw new Error(`${e.name} has no Market library on this computer.`);
    return market.service.importFromLibrary(library);
  }));
  const isKey = (k: unknown): k is FolderKey => k === 'cadrel' || k === 'projects' || k === 'write' || k === 'market';
  const TITLES: Record<FolderKey, string> = { cadrel: 'Choose where the Cadrel folder goes', projects: 'Choose where your project folders go', write: 'Choose Write’s own folder', market: 'Choose where Market’s library goes' };
  const CURRENT = (k: FolderKey) => (k === 'cadrel' ? cadrelFolder() : k === 'projects' ? projectsFolder() : k === 'write' ? writeFolder() : market.service.status().libraryRoot ?? marketDefault());
  ipcMain.handle('shell:prefs:choose', guard(async (which: unknown) => {
    if (!isKey(which)) throw new Error('unknown folder');
    const r = await dialog.showOpenDialog(win!, { title: TITLES[which], properties: ['openDirectory', 'createDirectory'], defaultPath: path.dirname(CURRENT(which)) });
    if (r.canceled || !r.filePaths[0]) return null;
    const picked = path.resolve(r.filePaths[0]);
    // The Cadrel folder is the one the person points at, or a Cadrel folder inside what they picked; the others are used exactly as chosen.
    return moveFolder(which, which === 'cadrel' ? (path.basename(picked).toLowerCase() === 'cadrel' ? picked : path.join(picked, 'Cadrel')) : picked);
  }));
  ipcMain.handle('shell:mcp:get', guard(async () => accessNow()));
  ipcMain.handle('shell:mcp:set', guard(async (change: unknown) => {
    const c = (change && typeof change === 'object' ? change : {}) as Record<string, unknown>;
    const next = sanitizeAccess({ ...(await accessNow()), ...(typeof c.createFiles === 'boolean' ? { createFiles: c.createFiles } : {}), ...(typeof c.editFiles === 'boolean' ? { editFiles: c.editFiles } : {}), ...(typeof c.suggestKeywords === 'boolean' ? { suggestKeywords: c.suggestKeywords } : {}) });
    const tmp = `${aiAccessFile()}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(next, null, 2) + '\n');
    await fsp.rename(tmp, aiAccessFile());
    return next;
  }));
  ipcMain.handle('shell:prefs:restart', guard(() => restartApp()));
  ipcMain.handle('shell:prefs:reset', guard((which: unknown) => {
    if (!isKey(which)) throw new Error('unknown folder');
    return moveFolder(which, null);
  }));
  // Administration. Anyone can read the templates (making a project needs them); changing them is refused to anyone who is not an administrator.
  const roleNow = (): Role => studioRole();
  const adminView = () => ({ isAdmin: admin.isAdmin(), role: roleNow(), templates: admin.get().templates, defaultTemplateId: admin.get().defaultTemplateId });
  manageLike('admin:get', async () => adminView());
  manageLike('admin:save', async (change: { templates: unknown; defaultTemplateId: string }) => {
    await admin.save(change ?? { templates: [], defaultTemplateId: '' });
    return adminView();
  });
  manageLike('admin:fonts', async () => {
    const { listInstalledFonts } = await import('@cadrel/write/electron/fonts');
    return listInstalledFonts();
  });
  manageLike('admin:fontPreview', async (family: string) => write.fontPreview(String(family)));
  // AI assistants: one server for Write and Market, files to download, and the online door for ChatGPT.
  manageLike('assistants:get', async () => {
    const server = await write.ai.server();
    const snippets = market.service.mcpConfig();
    return { available: !!server, projectsFolder: projectsFolder(), claudeDesktop: snippets.claudeDesktop, claudeCode: snippets.claudeCode, codex: snippets.codex, remote: server ? await write.ai.remote.status() : null };
  });
  manageLike('assistants:saveKit', () => write.ai.saveKit());
  manageLike('assistants:saveExtension', async () => {
    const { file } = await market.service.buildClaudeExtension();
    const dest = path.join(app.getPath('downloads'), path.basename(file));
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.copyFile(file, dest);
    if (!TEST) shell.showItemInFolder(dest);
    return dest;
  });
  manageLike('assistants:saveChromeExtension', async () => {
    const src = path.join(resourcesDir(), 'cadrel-market-extension.zip');
    const dest = path.join(app.getPath('downloads'), path.basename(src));
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.copyFile(src, dest);
    if (!TEST) shell.showItemInFolder(dest);
    return dest;
  });
  manageLike('assistants:setRemote', (on: boolean) => write.ai.remote.setEnabled(on === true));
  manageLike('assistants:resetRemoteToken', () => write.ai.remote.resetToken());
  // Market's capture server: a retry after whatever was holding the port (another app, an earlier run) lets go of it.
  manageLike('market:reconnect', () => market.service.reconnect());
  // A deliberate stop, so the port is free right away without waiting on a reconnect retry.
  manageLike('market:forceDisconnect', () => market.service.forceDisconnect());
  // Quits whatever program is holding the port (an old build still running, say), then starts the server.
  manageLike('market:freePort', () => market.service.freePort());
  // Updating.
  manageLike('update:check', () => updater.check());
  manageLike('update:last', async () => updater.last());
  manageLike('update:install', () => updater.install());
  ipcMain.handle('shell:info', guard(() => ({ version: app.getVersion(), electron: process.versions.electron, platform: process.platform })));
}

// ---- startup ------------------------------------------------------------------------------------

if (!TEST && !smokeArg && !exportReqArg && !app.requestSingleInstanceLock()) {
  // The other program (stable or dev) is using the same data. It is brought to the front by its own second-instance handler.
  if (DEV_BUILD) dialog.showErrorBox('Cadrel is already open', 'Cadrel (or another build of it) is already running and uses the same data. Close it first to open Cadrel Dev.');
  app.quit();
} else {
  app.on('second-instance', (_e, argv, cwd) => {
    if (!write) return;
    const file = fileFromArgv(argv.slice(1), cwd);
    if (file) {
      write.queueFile(file);
      showPage('write');
    }
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    if (exportReqArg) {
      app.dock?.hide();
      setAssetsDir(path.join(here, 'assets'));
      setFontLibraryDir(path.join(writeData(), FONT_LIBRARY_DIR));
      await runFormatExport(exportReqArg, pdfResources());
      app.exit(0);
      return;
    }
    if (smokeArg) {
      app.exit(await runShellSmoke(smokeArg.slice('--smoke-test='.length), here));
      return;
    }
    Menu.setApplicationMenu(null); // the default menu has View > Reload, which would silently discard unsaved edits
    settings = new SettingsStore(path.join(app.getPath('userData'), 'shell.json'));
    await settings.load();
    nativeTheme.themeSource = settings.get().theme ?? 'system';
    studios = new StudioRegistry(path.join(userData, 'studios.json'));
    await studios.load();
    await applyPendingCadrelMove();
    // Which Studio this run belongs to is settled now, before anything is opened.
    studioDir = path.join(userData, 'studios', studios.active().id);
    await fsp.mkdir(studioDir, { recursive: true });
    studioSettings = new SettingsStore(path.join(studioDir, 'settings.json'));
    await studioSettings.load();
    await assistantDoor.start().then(() => peopleHost.setDoor(assistantDoor.url ? { url: assistantDoor.url, token: assistantDoor.token } : null)).catch(() => undefined); // without it the assistant simply has no record tools on a server Studio
    admin = new AdminStore(path.join(studioDir, 'admin.json'), studioRole);
    await admin.load();
    await ensureFolders();
    updater = new Updater({
      version: TEST && process.env.CADREL_TEST_VERSION ? process.env.CADREL_TEST_VERSION : app.getVersion(),
      platform: process.platform,
      fetchFn: TEST && process.env.CADREL_TEST_RELEASES ? fakeReleases(process.env.CADREL_TEST_RELEASES) : fetch,
      dir: path.join(os.tmpdir(), 'cadrel-update'),
      log: updateLog,
      onProgress: (p) => win?.webContents.send('shell:update:progress', p),
      // Quitting goes through the usual unsaved-changes prompt in Write; if that is cancelled the installer is dropped (see win 'close').
      runAfterQuit: (file) => {
        installerToRun = file;
        app.quit();
      }
    });
    users = new UserStore(path.join(studioDir, 'user'));
    await refreshUser();
    // The Studio's people and roles: a Studio this person owns starts with its default roles and them as Owner.
    {
      const here = studios.active();
      const client = here.recordsOnServer ? await serverClient(here) : null;
      if (client) {
        // the records are on the Studio's server: this computer asks for them there, as the person the key belongs to
        serverLink = { client, owner: here.role === 'owner', studioId: here.id };
        await peopleHost.openRemote({ client, studioId: here.id, offlineFile: editorialOfflineFile() });
      } else {
        await peopleHost.open({ file: path.join(studioDir, 'records.db'), studioId: here.id, owned: here.role === 'owner', ownerName: userCache?.displayName || os.userInfo().username });
      }
    }
    // The name used to be a setting; it belongs to the profile now.
    const legacy = settings.get().author?.trim();
    if (legacy) {
      if (!userCache?.displayName) await users.update({ displayName: legacy });
      settings.update((s) => {
        delete s.author;
      });
      await refreshUser();
    }
    studio = new StudioService({
      file: studioFile(),
      author: authorName,
      writeRoot: async () => {
        const l = await write.listProjects();
        return l.exists ? l.root : null;
      },
      fs: nodeFs,
      viewer: (tree) => peopleHost.myVisibility(tree)
    });
    peopleHost.setProjects(async () => (await studio.studio.read()).tree);
    if (serverLink) startServerSync(serverLink);
    stages = new ProjectStages(studio, () => peopleHost.workflows, () => peopleHost.work);
    manager = new ProjectManager(studio, writeFolders(), stages);
    void startProjectSync();
    scope = new ScopeHost({
      tree: () => studio.tree(),
      hidden: () => studio.hiddenLinks(),
      closed: () => stages.closedBooks(),
      remembered: () => studioSettings.get().scope,
      remember: (s) => studioSettings.update((x) => void (x.scope = s)),
      announce: (r) => {
        if (win && !win.isDestroyed()) win.webContents.send('shell:scope', r);
        for (const id of ['write', 'market', 'finance'] as const) {
          const c = views[id]?.webContents;
          if (c && !c.isDestroyed()) c.send('scope:changed', r);
        }
      }
    });

    write = await createWriteModule({
      tracked,
      series: async (file) => {
        const folder = path.relative(projectsFolder(), file).split(path.sep)[0];
        const tree = await studio.tree();
        const link = tree.links.find((l) => l.module === 'write' && l.ref === folder);
        return link ? seriesOf(tree, link.projectId) : null;
      },
      keepsIdentity: async (file) => {
        const folder = path.relative(projectsFolder(), file).split(path.sep)[0];
        const link = (await studio.tree()).links.find((l) => l.module === 'write' && l.ref === folder);
        const links = link ? await peopleHost.service?.as(peopleHost.me).catalogue.projectLinks() : undefined;
        return !!links?.some((l) => l.projectId === link!.projectId);
      },
      // a closed Book is read-only here too, whatever the page believes
      writable: async (file) => {
        const folder = path.relative(projectsFolder(), file).split(path.sep)[0];
        const link = (await studio.tree()).links.find((l) => l.module === 'write' && l.ref === folder);
        if (!link) return true;
        const closed = await stages.closedBooks().catch(() => new Set<string>());
        const tree = await studio.tree();
        for (let p = tree.projects.find((x) => x.id === link.projectId); p; p = tree.projects.find((x) => x.id === p!.parentId)) if (closed.has(p.id)) return false;
        return true;
      },
      getWindow: () => win,
      getContents: () => views.write?.webContents ?? null,
      standalone: false,
      defaultRoot: projectsDefault,
      projectsFolder,
      // format settings, editions, design sets and export follow the person's role in the Studio (everything is allowed until there is one)
      can: async (capability) => (peopleHost.service ? peopleHost.may(capability) : true),
      // files in a project are kept in the Studio's vault: read-only until checked out, and a check-in is what makes a version
      files: createFileControl({ vault: () => new VaultHost(peopleHost, vaultWhere()).localVault, dir: projectsFolder, names: async () => new Map((await peopleHost.peopleList().catch(() => [])).map((p) => [p.id, p.name])), me: () => peopleHost.me, machine: () => os.hostname(), mayForce: () => peopleHost.may('vault.force'), betaNotes: (fileId) => peopleHost.betaNotes(fileId) }),
      // fonts uploaded to the Studio are kept in its vault, so every member's computer receives them with the rest of the Studio's files
      fontVault: () => vaultFonts(new VaultHost(peopleHost, vaultWhere()).localVault, projectsFolder()),
      templates: () => admin.templates(),
      projectStages: async () => (await stageByFolder()).all(),
      // each print edition Write exports is published to the Studio (its final pages, trim, paper and ISBN) for the Cover Designer
      // Art's pictures for a book's cover, read from the vault as they stand (no export from Art needed)
      art: (() => {
        const covers = () => new ArtCovers(studio, peopleHost, () => (peopleHost.service ? new VaultHost(peopleHost, vaultWhere()) : null), projectFolders, projectsFolder, () => (peopleHost.service ? new VaultHost(peopleHost, vaultWhere()).localVault : null));
        return { covers: (file: string) => covers().covers(file), image: (file: string, id: string) => covers().image(file, id), add: (file: string, source: string) => covers().add(file, source) };
      })(),
      words: async () => dictionary.words(),
      ignoreWord: (word) => dictionary.ignore(word),
      learnWord: (word) => void dictionary.add(word).catch(() => undefined),
      onPrintEditions: (bookKey, made) => sizes.publish(bookKey, made),
      theme: { get: themeState, set: setTheme },
      dataDir: writeData(),
      assetsDir: path.join(here, 'assets'),
      // One AI server for the whole suite, started with Cadrel's own runtime; the Claude Desktop extension holds a launcher for it.
      mcp: { file: mcpFile(), kitServer: kitLauncher, brand: KIT_BRAND, extraArgs: () => (publishActiveStudio(), ['--active', activeFile()]) },
      updatesDisabledReason: 'Cadrel is updated as a whole; Cadrel Write’s own updater is switched off here.',
      betaReading: readingStudios,
      // Book Details can use the person's profile (pen names, bio, Patreon) and their published books (Also by)
      author: async () => {
        const u = userCache ?? (await refreshUser());
        const cat = peopleHost.service?.as(peopleHost.me).catalogue;
        const [books, series] = cat ? await Promise.all([cat.books().catch(() => []), cat.series().catch(() => [])]) : [[], []];
        return buildAuthorKit({
          profile: { displayName: u.displayName, penNames: u.penNames, bio: u.bio, patreonUrl: u.patreonUrl, patreonCta: u.patreonCta },
          own: market.service.status().libraryRoot ? market.service.ownBooks().map((b) => ({ asin: b.asin, title: b.title, penNames: b.penNames })) : [],
          books, series
        });
      },
      // The Also By page's cover (kept small, so the book's details stay light) and blurb, from the market library
      bookCard: async (asin) => {
        if (!market.service.status().libraryRoot) return null;
        let cover: string | null = null;
        try {
          const full = market.service.cover(asin);
          if (full) {
            const img = nativeImage.createFromDataURL(full);
            const { width } = img.getSize();
            const small = width > 360 ? img.resize({ width: 360, quality: 'best' }) : img;
            cover = `data:image/jpeg;base64,${small.toJPEG(82).toString('base64')}`;
          }
        } catch { cover = null; }
        const d = (market.service.book(asin)?.latest as { description?: unknown } | undefined)?.description;
        return { cover, blurb: typeof d === 'string' ? plainBlurb(d) : '' };
      }
    });
    // The AI server's print PDFs are laid out here, by the same code the Format page uses, while the app is open.
    if (!TEST) {
      const pdfDeps = makeExportDeps();
      pdfServer = await servePdf(socketPathFor(writeData()), { pdf: (book, say) => pdfDeps.buildPdf(book, say), preview: (book, pages) => buildPrintPreview(book, pdfResources(), pages) }).catch(() => null);
    }
    // Projects made before workflows existed are given the default for their level, once, starting in the status they had.
    await stages.adoptLegacy(async (projectId) => {
      const link = linksOf(await studio.tree(), projectId, 'write')[0];
      if (!link) return null;
      try {
        return (JSON.parse(await fsp.readFile(path.join(write.projectsRoot(), link.ref, '.cadrel', 'project.json'), 'utf8')) as { status?: unknown }).status as string | null;
      } catch {
        return null;
      }
    }).catch(() => 0);
    market = createMarketModule({
      getWindow: () => win,
      getContents: () => views.market?.webContents ?? null,
      dataDir: marketData(),
      codeDir: here,
      resourcesDir: resourcesDir(),
      iconFile: iconPath,
      version: app.getVersion(),
      willQuit: () => {
        quitting = true;
      },
      defaultLibrary: marketDefault,
      authorScope: () => peopleHost.penNameScope(),
      outlines: projectOutlines(projectsFolder),
      mcpLaunch,
      mcpBrand: CADREL_MCP,
      updatesDisabledReason: 'Cadrel is updated as a whole; Cadrel Market’s own updater is switched off here.'
    });
    await market.start();
    // From here the AI server can be told which Studio this is, and kept told: the library may be chosen or moved while the app runs.
    publishActiveStudio();
    setInterval(publishActiveStudio, 15_000).unref();
    // Finance reads and writes the money side of the same library. It is told when a capture arrives so its figures reload.
    finance = createFinanceModule({
      getWindow: () => win, getContents: () => views.finance?.webContents ?? null, service: market.service,
      author: async () => authorFigures()?.get() ?? null,
      knownNames: () => knownNames(),
      onFiguresChanged: () => publishFiguresSoon()
    });
    finance.start();
    market.service.onCapture(() => finance.notify());
    registerShellIpc();
    watchForUpdates();

    const launchFile = fileFromArgv(process.argv.slice(1), process.cwd());
    if (launchFile) {
      write.queueFile(launchFile);
      settings.update((s) => {
        s.page = 'write';
      });
    }
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  }).catch((e) => {
    // Never fail silently: a startup error would otherwise leave a running process with no window.
    console.error('Cadrel failed to start:', e);
    app.exit(1);
  });
}

/**
 * Asks the AI server processes AI apps started from this installation to leave. They run as this program (Cadrel's runtime acting as Node), so
 * while one is alive Windows will not let an update replace the files. A fresh marker next to the program is their signal (see packages/mcp/src/lifecycle.ts).
 */
function retireAssistantServers(): void {
  if (!app.isPackaged) return;
  try {
    writeFileSync(path.join(path.dirname(process.execPath), '.cadrel-retire'), '');
  } catch (e) {
    updateLog(`could not signal the assistant servers: ${(e as Error).message}`);
  }
}

let finalSyncStarted = false;
let finalVaultStarted = false;
let writesSettled = false;
let marketStopped = false;
app.on('before-quit', (e) => {
  quitting = true;
  if (installerToRun) retireAssistantServers();
  // What was just changed (the page, the colours, the folders) is written to disk in the background; the process must not go before those writes
  // have finished, or a slow disk loses the last change. Wait for them (at most 3 s), then go on.
  if (!writesSettled) {
    writesSettled = true;
    e.preventDefault();
    const pending = [write?.flush(), settings?.flush(), studioSettings?.flush(), studios?.flush()].map((p) => Promise.resolve(p).catch(() => undefined));
    void Promise.race([Promise.all(pending), new Promise((resolve) => setTimeout(resolve, 3000))]).finally(() => app.quit());
    return;
  }
  void write?.flush();
  void settings?.flush();
  // New files written in the last few seconds are saved to the Studio before this goes (at most 8 s), while the Studio is still open.
  // Settings are flushed first, so a wait here can never cost a setting. Not in tests, where nothing is syncing.
  if (!smokeArg && projectSync && !finalVaultStarted && (!TEST || process.env.CADREL_TEST_PROJECT_SYNC)) {
    finalVaultStarted = true;
    e.preventDefault();
    void Promise.race([(async () => { await write?.flush(); projectSync?.stop(); await projectSync?.sync(); })().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 8000))]).finally(() => app.quit());
    return;
  }
  void peopleHost.close();
  write?.stop();
  // Close Market's capture server first and wait for it, so port 47321 is released before this process goes and the next start never finds it taken.
  if (!marketStopped && market) {
    marketStopped = true;
    e.preventDefault();
    void Promise.race([market.stop().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 3000))]).finally(() => app.quit());
    return;
  }
  // Edits made in the last few seconds haven't synced to Google Drive yet: give them one pass (at most 10 s) before exiting.
  const sync = write?.syncService();
  if (!smokeArg && !finalSyncStarted && sync?.dirty) {
    finalSyncStarted = true;
    e.preventDefault();
    void Promise.race([sync.syncNow(), new Promise((resolve) => setTimeout(resolve, 10_000))]).finally(() => app.quit());
  }
});

// Windows are closed and nothing can cancel the quit now (a person still deciding about unsaved edits has not got here): from this point the process is
// gone within 8 s whatever is still winding down, because a Cadrel that is "closed" but still running is what stops the next install or update.
app.on('will-quit', () => {
  dictionary.forget();
  pdfServer?.close();
  void assistantDoor.stop();
  setTimeout(() => app.exit(0), 8000).unref();
});

app.on('quit', () => {
  if (!installerToRun) return;
  retireAssistantServers();
  updateLog(`starting ${installerToRun}`);
  // Started the way a double-click starts it, through the shell: started directly it has failed its own integrity check now and then.
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [installerToRun]] : [installerToRun, []];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', (e) => updateLog(`start failed: ${e.message}`)).unref();
});

app.on('window-all-closed', () => {
  if (smokeArg) return; // the smoke test's hidden PDF windows come and go; it exits the app itself
  void Promise.all([market?.stop(), write?.flush(), settings?.flush()]).finally(() => app.quit());
});
