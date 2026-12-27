import { contextBridge, ipcRenderer } from 'electron';
import type { UpdateProgress } from '../src/shared/update';
import type { ThemeCustom } from '../src/shared/theme';
import { DESKTOP_CAPABILITIES, READER_CAPABILITIES, type ExportProgress, type WriteApi, type WriteMode, type MenuAction, type SyncStatus, type WindowInfo } from '../src/shared/api';

const api: WriteApi = {
  // Cadrel Reader's window is opened with this argument (see packages/reader); everything else is the full app.
  capabilities: process.argv.includes('--cadrel-reader') ? READER_CAPABILITIES : DESKTOP_CAPABILITIES,
  // Cadrel's Read tab: only the Cadrel shell answers these (it starts this window with --cadrel-shell); Reader and a standalone Write never ask
  ...(process.argv.includes('--cadrel-shell')
    ? {
        getMode: () => ipcRenderer.invoke('shell:writeMode'),
        onMode: (cb: (mode: WriteMode) => void) => {
          const listener = (_e: unknown, mode: WriteMode) => cb(mode);
          ipcRenderer.on('shell:writeMode', listener);
          return () => ipcRenderer.removeListener('shell:writeMode', listener);
        },
        goToFormat: () => ipcRenderer.invoke('shell:writeGoToFormat'),
        goToWrite: () => ipcRenderer.invoke('shell:writeGoToWrite')
      }
    : {}),
  takeInviteLink: () => ipcRenderer.invoke('review:takeInviteLink'),
  onInviteLink: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('review:inviteLink', listener);
    return () => ipcRenderer.removeListener('review:inviteLink', listener);
  },
  exchangeReviews: (project) => ipcRenderer.invoke('review:exchange', project),
  listShared: () => ipcRenderer.invoke('review:listShared'),
  joinReview: (link, name) => ipcRenderer.invoke('review:join', link, name),
  getSyncStatus: () => ipcRenderer.invoke('sync:status'),
  connectSync: () => ipcRenderer.invoke('sync:connect'),
  syncNow: () => ipcRenderer.invoke('sync:now'),
  confirmDeletes: () => ipcRenderer.invoke('sync:confirm'),
  disconnectSync: () => ipcRenderer.invoke('sync:disconnect'),
  onSyncStatus: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, status: SyncStatus) => cb(status);
    ipcRenderer.on('sync:status', listener);
    return () => ipcRenderer.removeListener('sync:status', listener);
  },
  getAppVersion: () => ipcRenderer.invoke('update:version'),
  checkForUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: (info) => ipcRenderer.invoke('update:install', info),
  onUpdateProgress: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, p: UpdateProgress) => cb(p);
    ipcRenderer.on('update:progress', listener);
    return () => ipcRenderer.removeListener('update:progress', listener);
  },
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  getLastFolder: () => ipcRenderer.invoke('settings:getLastFolder'),
  scanFolder: (root) => ipcRenderer.invoke('fs:scanFolder', root),
  readFile: (p) => ipcRenderer.invoke('fs:readFile', p),
  listReviews: (project) => ipcRenderer.invoke('review:list', project),
  saveReview: (project, id, text) => ipcRenderer.invoke('review:save', project, id, text),
  deleteReview: (project, id) => ipcRenderer.invoke('review:delete', project, id),
  fileLock: {
    state: (p) => ipcRenderer.invoke('files:state', p),
    checkOut: (p, o) => ipcRenderer.invoke('files:checkOut', p, o),
    checkIn: (p, comment) => ipcRenderer.invoke('files:checkIn', p, comment),
    undoCheckOut: (p) => ipcRenderer.invoke('files:undo', p),
    release: (p, reason) => ipcRenderer.invoke('files:release', p, reason),
    betaRead: (p) => ipcRenderer.invoke('files:betaRead', p),
    setBetaRead: (p, level, chapters) => ipcRenderer.invoke('files:setBetaRead', p, level, chapters)
  },
  getAiServer: () => ipcRenderer.invoke('ai:server'),
  exportAiKit: () => ipcRenderer.invoke('ai:exportKit'),
  getAiRemote: () => ipcRenderer.invoke('ai:remote:get'),
  setAiRemote: (enabled) => ipcRenderer.invoke('ai:remote:set', enabled),
  resetAiRemoteToken: () => ipcRenderer.invoke('ai:remote:reset'),
  statFile: (p) => ipcRenderer.invoke('fs:statFile', p),
  writeFile: (p, content) => ipcRenderer.invoke('fs:writeFile', p, content),
  createFile: (dir, name, content) => ipcRenderer.invoke('fs:createFile', dir, name, content),
  createFolder: (dir, name) => ipcRenderer.invoke('fs:createFolder', dir, name),
  renameNode: (p, name) => ipcRenderer.invoke('fs:renameNode', p, name),
  trashNode: (p) => ipcRenderer.invoke('fs:trashNode', p),
  reveal: (p) => ipcRenderer.send('shell:reveal', p),
  importDocx: (dir) => ipcRenderer.invoke('fs:importDocx', dir),
  importDocxReview: (dir) => ipcRenderer.invoke('fs:importDocxReview', dir),
  importDocxApply: (dir, decisions) => ipcRenderer.invoke('fs:importDocxApply', dir, decisions),
  onImportProgress: (cb) => {
    const handler = (_e: unknown, p: Parameters<typeof cb>[0]) => cb(p);
    ipcRenderer.on('import:progress', handler);
    return () => ipcRenderer.removeListener('import:progress', handler);
  },
  listTextBlocks: () => ipcRenderer.invoke('blocks:list'),
  saveTextBlock: (input) => ipcRenderer.invoke('blocks:save', input),
  deleteTextBlock: (id) => ipcRenderer.invoke('blocks:delete', id),
  listMatterSets: () => ipcRenderer.invoke('matter:list'),
  saveMatterSet: (input) => ipcRenderer.invoke('matter:save', input),
  deleteMatterSet: (id) => ipcRenderer.invoke('matter:delete', id),
  listDesignSets: () => ipcRenderer.invoke('design:list'),
  saveDesignSet: (input) => ipcRenderer.invoke('design:save', input),
  deleteDesignSet: (id) => ipcRenderer.invoke('design:delete', id),
  linkDesign: (file, id, copy) => ipcRenderer.invoke('design:link', file, id, copy === true),
  listFormatProfiles: () => ipcRenderer.invoke('format:profiles'),
  saveFormatProfile: (input) => ipcRenderer.invoke('format:saveProfile', input),
  deleteFormatProfile: (id) => ipcRenderer.invoke('format:deleteProfile', id),
  defaultFormatProfile: (file) => ipcRenderer.invoke('format:defaultProfile', file),
  setDefaultFormatProfile: (file, id) => ipcRenderer.invoke('format:setDefault', file, id),
  planFormatProfile: (file, id) => ipcRenderer.invoke('format:plan', file, id),
  firstFormatVisit: (p) => ipcRenderer.invoke('format:firstVisit', p),
  applyFormatProfile: (file, id, replaceOwn) => ipcRenderer.invoke('format:apply', file, id, replaceOwn === true),
  undoFormat: (file, undo) => ipcRenderer.invoke('format:undo', file, undo),
  formatCaps: () => ipcRenderer.invoke('format:caps'),
  saveEditions: (file, editions) => ipcRenderer.invoke('editions:save', file, editions),
  matterBooks: (project) => ipcRenderer.invoke('matter:books', project),
  matterDraft: (project) => ipcRenderer.invoke('matter:draft', project),
  linkMatter: (file, kind, id, copy) => ipcRenderer.invoke('matter:link', file, kind, id, copy === true),
  moveToReports: (file) => ipcRenderer.invoke('fs:toReports', file),
  addArtCover: (file, source) => ipcRenderer.invoke('art:addCover', file, source),
  listCommunities: () => ipcRenderer.invoke('community:list'),
  saveCommunities: (links) => ipcRenderer.invoke('community:save', links),
  authorKit: () => ipcRenderer.invoke('author:kit'),
  bookCard: (asin: string) => ipcRenderer.invoke('author:bookCard', asin),
  getBookDetails: (file) => ipcRenderer.invoke('export:getDetails', file),
  readBookText: (file) => ipcRenderer.invoke('export:readBook', file),
  previewExport: (file, details, edition) => ipcRenderer.invoke('export:preview', file, details, edition),
  printPreview: (file, details, pages, edition, onImage, mode) => {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const handler = (_e: unknown, m: { requestId: string; page: number; png: string; blocks?: never[] }) => {
      if (m.requestId === requestId) onImage(m.page, `data:image/png;base64,${m.png}`, m.blocks ?? []);
    };
    ipcRenderer.on('export:printPreviewImage', handler);
    return ipcRenderer.invoke('export:printPreview', file, details, pages, edition, requestId, mode).finally(() => ipcRenderer.removeListener('export:printPreviewImage', handler));
  },
  saveBookDetails: (file, details, overrides) => ipcRenderer.invoke('export:saveDetails', file, details, overrides),
  setMarked: (file, marked) => ipcRenderer.invoke('export:setMarked', file, marked),
  relinkSidecar: (sidecar, md) => ipcRenderer.invoke('export:relink', sidecar, md),
  listInstalledFonts: () => ipcRenderer.invoke('fonts:installed'),
  bundledFontPreview: (family) => ipcRenderer.invoke('fonts:preview', family),
  fontLibrary: () => ipcRenderer.invoke('fonts:library'),
  addFonts: (items) => ipcRenderer.invoke('fonts:add', items),
  removeFont: (id) => ipcRenderer.invoke('fonts:remove', id),
  syncFonts: () => ipcRenderer.invoke('fonts:sync'),
  pickCoverImage: () => ipcRenderer.invoke('export:pickCover'),
  planExport: (file, unsaved, editions) => ipcRenderer.invoke('export:plan', file, unsaved, editions),
  runExport: (file) => ipcRenderer.invoke('export:run', file),
  artCovers: (file) => ipcRenderer.invoke('art:covers', file),
  artCoverPicture: (file, id) => ipcRenderer.invoke('art:coverPicture', file, id),
  runLorem: (file, words) => ipcRenderer.invoke('export:lorem', file, words),
  omnibusBooks: (project, files) => ipcRenderer.invoke('omnibus:books', project, files),
  planOmnibus: (project, recipe) => ipcRenderer.invoke('omnibus:plan', project, recipe),
  runOmnibus: (project, recipe) => ipcRenderer.invoke('omnibus:run', project, recipe),
  cancelExport: () => ipcRenderer.send('export:cancel'),
  onExportProgress: (cb) => {
    const handler = (_e: unknown, p: ExportProgress) => cb(p);
    ipcRenderer.on('export:progress', handler);
    return () => ipcRenderer.removeListener('export:progress', handler);
  },
  revealOutput: (p) => ipcRenderer.send('export:reveal', p),
  openOutput: (p) => ipcRenderer.invoke('export:open', p),
  saveReport: (kind, name, html) => ipcRenderer.invoke('report:save', kind, name, html),
  takeLaunchFiles: () => ipcRenderer.invoke('app:takeLaunchFiles'),
  takeOpenProject: () => ipcRenderer.invoke('app:takeOpenProject'),
  takeOpenFile: () => ipcRenderer.invoke('app:takeOpenFile'),
  onOpenProject: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('app:openProject', handler);
    return () => ipcRenderer.removeListener('app:openProject', handler);
  },
  onThemeCustom: (cb) => {
    const h = (_e: unknown, custom: ThemeCustom | undefined) => cb(custom);
    ipcRenderer.on('theme:custom', h);
    return () => ipcRenderer.removeListener('theme:custom', h);
  },
  onLaunchFiles: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('app:launchFiles', handler);
    return () => ipcRenderer.removeListener('app:launchFiles', handler);
  },
  getAppDefaults: () => ipcRenderer.invoke('app:getDefaults'),
  setAppDefaults: (d) => ipcRenderer.invoke('app:setDefaults', d),
  getProjectsConfig: () => ipcRenderer.invoke('projects:config'),
  setProjectsConfig: (patch) => ipcRenderer.invoke('projects:setConfig', patch),
  listProjects: () => ipcRenderer.invoke('projects:list'),
  createProject: (name, templateId) => ipcRenderer.invoke('projects:create', name, templateId),
  getProjectMeta: (p) => ipcRenderer.invoke('projects:meta', p),
  updateProject: (p, patch) => ipcRenderer.invoke('projects:update', p, patch),
  renameProject: (p, name) => ipcRenderer.invoke('projects:rename', p, name),
  duplicateProject: (p, name) => ipcRenderer.invoke('projects:duplicate', p, name),
  deleteProject: (p) => ipcRenderer.invoke('projects:delete', p),
  convertFolder: (p) => ipcRenderer.invoke('projects:convert', p),
  addMissingTemplateParts: (p, id) => ipcRenderer.invoke('projects:addMissing', p, id),
  recordProgress: (p) => ipcRenderer.invoke('projects:progress', p),
  moveProjects: (root) => ipcRenderer.invoke('projects:move', root),
  setLastProject: (p) => ipcRenderer.send('projects:setLast', p),
  getPrefs: () => ipcRenderer.invoke('prefs:get'),
  setPrefs: (patch) => ipcRenderer.send('prefs:set', patch),
  getSession: (folder) => ipcRenderer.invoke('session:get', folder),
  saveSession: (folder, session) => ipcRenderer.send('session:save', folder, session),
  saveDraft: (d) => ipcRenderer.invoke('drafts:save', d),
  clearDraft: (file) => ipcRenderer.invoke('drafts:clear', file),
  listDrafts: () => ipcRenderer.invoke('drafts:list'),
  confirmUnsaved: (name) => ipcRenderer.invoke('dialog:confirmUnsaved', name),
  confirmOverwrite: (name) => ipcRenderer.invoke('dialog:confirmOverwrite', name),
  confirmDelete: (name, kind, unsaved) => ipcRenderer.invoke('dialog:confirmDelete', name, kind, unsaved),
  confirmRecover: (name) => ipcRenderer.invoke('dialog:confirmRecover', name),
  confirmMarkEdited: (title) => ipcRenderer.invoke('dialog:confirmMarkEdited', title),
  setDirtyFiles: (names) => ipcRenderer.send('app:setDirtyFiles', names),
  onCloseRequested: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('app:closeRequested', handler);
    return () => ipcRenderer.removeListener('app:closeRequested', handler);
  },
  reportCloseDecision: (ok) => ipcRenderer.send('app:closeDecision', ok),
  getMenu: () => ipcRenderer.invoke('menu:describe'),
  clickMenu: (id) => ipcRenderer.send('menu:click', id),
  windowInfo: () => ipcRenderer.invoke('window:info'),
  onSpelling: (cb: (s: { word: string; suggestions: string[] }) => void) => {
    const handler = (_e: unknown, s: { word: string; suggestions: string[] }) => cb(s);
    ipcRenderer.on('text:spelling', handler);
    return () => ipcRenderer.removeListener('text:spelling', handler);
  },
  replaceMisspelling: (word: string) => ipcRenderer.invoke('text:replace', word),
  addToDictionary: (word: string) => ipcRenderer.invoke('text:learn', word),
  ignoreWord: (word: string) => ipcRenderer.invoke('text:ignore', word),
  dictionaryWords: () => ipcRenderer.invoke('text:words'),
  setSpellLanguage: (language: string) => ipcRenderer.invoke('text:language', language),
  spellingSource: (language: string) => ipcRenderer.invoke('text:bundled', language),
  checkSpelling: (language: string, words: string[]) => ipcRenderer.invoke('text:check', language, words),
  onWindowState: (cb) => {
    const handler = (_e: unknown, info: WindowInfo) => cb(info);
    ipcRenderer.on('window:state', handler);
    return () => ipcRenderer.removeListener('window:state', handler);
  },
  windowControl: (action) => ipcRenderer.send('window:control', action),
  onMenuAction: (cb) => {
    const handler = (_e: unknown, action: MenuAction) => cb(action);
    ipcRenderer.on('menu:action', handler);
    return () => ipcRenderer.removeListener('menu:action', handler);
  }
};

contextBridge.exposeInMainWorld('cadrelWrite', api);
