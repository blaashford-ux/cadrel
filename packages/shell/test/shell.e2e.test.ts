// Not type-checked with the shell (it imports the Worker, which needs Cloudflare's types, not the DOM ones): vitest checks it by running it.
// Run `npm run build` in packages/shell first: this drives the BUILT app (dist), so a change to the source is not seen until it is rebuilt.
// Drives the real built shell in Electron: the Series home and the shell's pages, Write and Market in their own views, and the shell-level
// behaviour (navigation, layout, isolation, persistence, the unsaved-edits close guard).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, type ElectronApplication, type Page } from 'playwright-core';
import { strFromU8, unzipSync } from 'fflate';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Library } from '@cadrel/market-library';
import { ACCOUNT, TOKEN, serveFakeCloudflare } from './fakeCloudflare';
import { PAGES, type Page as ShellPage } from '../src/shared/api';

const PKG = path.resolve(__dirname, '..');
const electronBin = (() => {
  try {
    return createRequire(path.join(PKG, 'package.json'))('electron') as string;
  } catch {
    return '';
  }
})();
// Set to the packaged app's executable (see `npm run pack`) to run this whole suite against the installed layout.
const PACKAGED = process.env.CADREL_PACKAGED_BIN;
const have = (PACKAGED ? fs.existsSync(PACKAGED) : electronBin !== '' && fs.existsSync(electronBin)) && (!!process.env.DISPLAY || !fs.existsSync('/usr/bin/xvfb-run'));
const PORT = 48321;

let tmp: string;
let home: string;
let userData: string;
const running: ElectronApplication[] = [];

async function launch(over: { userData?: string; home?: string; env?: Record<string, string> } = {}): Promise<{ app: ElectronApplication; shell: Page }> {
  const app = await electron.launch({
    executablePath: PACKAGED ?? electronBin,
    args: PACKAGED ? ['--no-sandbox'] : ['--no-sandbox', PKG],
    env: { ...process.env, CADREL_TEST: '1', CADREL_USER_DATA: over.userData ?? userData, HOME: over.home ?? home, USERPROFILE: over.home ?? home, ...over.env }
  });
  running.push(app);
  const shell = await app.firstWindow();
  await shell.waitForSelector('nav.rail', { timeout: 90_000 });
  // the Overview's folded parts are opened, so the tests can reach what is in them
  await shell.evaluate(() => localStorage.setItem('cadrel.folds', 'open'));
  return { app, shell };
}

const moduleView = (app: ElectronApplication, id: 'write' | 'market') => app.windows().find((w) => w.url().includes(`/modules/${id}/`));
const views = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.contentView.children.map((v) => ({ visible: (v as any).getVisible() as boolean, ...(v as any).getBounds() })));
async function waitFor<T>(fn: () => Promise<T | undefined | null | false> | T | undefined | null | false, what: string, ms = 20_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}
/**
 * Write once it has stopped changing what it shows. In a Studio an earlier test left on a book, it shows its Projects page for a moment and then
 * opens that book's manuscript, so waiting for the page itself is a matter of luck.
 */
async function writeSettled(write: Page): Promise<void> {
  let last = '';
  let since = Date.now();
  await waitFor(async () => {
    const now = await write.evaluate(() => (document.querySelector('.frame > .app') ? 'manuscript' : document.querySelector('main.home') ? 'projects' : ''));
    if (now !== last) [last, since] = [now, Date.now()];
    return now !== '' && Date.now() - since > 1000;
  }, 'Write to settle on a page');
}
const get = (port: number) =>
  new Promise<number>((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/' }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
  });

describe.skipIf(!have)('Cadrel shell in Electron', () => {
  beforeAll(async () => {
    // In CI a missing Electron or display is a failure, not a reason to skip the only test of the whole shell.
    if (process.env.CI && !have) throw new Error('CI needs Electron and a display for the shell e2e tests');
    if (!PACKAGED && !fs.existsSync(path.join(PKG, 'dist', 'main.mjs'))) execFileSync('node', ['scripts/build.mjs'], { cwd: PKG, stdio: 'ignore' });
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cadrel-e2e-'));
    home = path.join(tmp, 'home');
    userData = path.join(tmp, 'userdata');
    fs.mkdirSync(home);
    fs.mkdirSync(path.join(userData, 'studios', 'local', 'market'), { recursive: true });
    // A library is needed for Cadrel Market's capture server to start (as in the standalone app).
    fs.mkdirSync(path.join(tmp, 'library'));
    fs.writeFileSync(path.join(userData, 'studios', 'local', 'market', 'config.json'), JSON.stringify({ libraryRoot: path.join(tmp, 'library'), port: PORT }));
  }, 180_000);

  afterAll(async () => {
    await Promise.all(running.map((a) => a.close().catch(() => undefined)));
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('opens on Home with the rail, real data from both modules, and the capture server already listening', async () => {
    const { app, shell } = await launch();
    expect(await shell.title()).toBe('Cadrel');
    expect(await shell.locator('.rail-btn').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Series', 'My Books', 'Market', 'Finance', 'Extensions', 'People & access', 'Templates', 'Inbox', 'Profile', 'Settings']);
    await shell.getByRole('heading', { level: 2 }).waitFor();
    // No series yet; Market's server is up even though its page was never opened.
    await shell.getByText('Start your first series').waitFor();
    await shell.getByText('Ready to capture from your browser').waitFor();
    expect(await get(PORT)).toBeGreaterThan(0);
    // Neither module's view exists until it is first opened.
    expect(await views(app)).toEqual([]);
    await app.close();
  }, 60_000);

  it('a module view cannot drive the shell', async () => {
    const { app, shell } = await launch();
    await shell.evaluate(() => (window as any).cadrel.navigate('market'));
    const market = await waitFor(() => moduleView(app, 'market'), 'the Market view');
    // The view has no cadrel bridge, so even a hand-rolled IPC call is the only route; it must be refused.
    const refused = await app.evaluate(async ({ ipcMain, BrowserWindow }) => {
      const view = BrowserWindow.getAllWindows()[0]!.contentView.children[0] as any;
      const handler = (ipcMain as any)._invokeHandlers.get('shell:navigate');
      try {
        await handler({ sender: view.webContents }, 'finance');
        return false;
      } catch {
        return true;
      }
    });
    expect(refused).toBe(true);
    expect(await shell.locator('.rail-btn[aria-current="page"]').getAttribute('aria-label')).toBe('Market');
    void market;
    await app.close();
  }, 60_000);

  it('Scope: a Series opens with its header and Book tabs, every module view is told, only the shell can change it, there is no way to another Series from inside one, and it survives a restart', async () => {
    // Its own Studio: the projects made here must not be in the one the other tests share.
    const h = fs.mkdtempSync(path.join(tmp, 'scope-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'scope-data-'));
    const first = await launch({ home: h, userData: ud });
    const { app, shell } = first;
    const studio = (fn: string, ...args: unknown[]) => shell.evaluate(([f, a]) => (window as any).cadrel.studio[f as string](...(a as unknown[])), [fn, args] as const);
    const scopeNow = () => shell.evaluate(() => (window as any).cadrel.scope.get());
    const tabs = () => shell.locator('.series-tabs [role="tab"]').allInnerTexts();
    // No series: a Series' page cannot be shown and goes back to the Studio.
    await shell.evaluate(() => (window as any).cadrel.navigate('overview'));
    await waitFor(async () => (await shell.locator('.rail-btn[aria-current="page"]').getAttribute('aria-label')) === 'Series', 'the Studio page');
    expect(await shell.locator('.series-bar').count()).toBe(0);

    const series = (await studio('createProject', { name: 'Dragon Rider', kind: 'Series' })) as { id: string };
    const b1 = (await studio('createProject', { name: 'Book 1', parentId: series.id, kind: 'Book' })) as { id: string };
    const b2 = (await studio('createProject', { name: 'Book 2', parentId: series.id, kind: 'Book' })) as { id: string };
    await shell.getByRole('button', { name: 'Market', exact: true }).click(); // come back to the Series list, which reads the Studio again
    await shell.getByRole('button', { name: 'Series', exact: true }).click();
    // Opened from the Studio's Series list: the header shows the Series and its Books, and the rail shows the Series' tools.
    await shell.locator('.project-list li', { hasText: 'Dragon Rider' }).getByRole('button', { name: 'Dragon Rider' }).click();
    await shell.locator('.series-bar').waitFor();
    expect(await shell.locator('.series-name').innerText()).toBe('Dragon Rider');
    await waitFor(async () => (await tabs()).join('|') === 'Series|Book 1|Book 2', 'the Book tabs');
    expect(await scopeNow()).toMatchObject({ projectName: 'Dragon Rider', book: null, bookName: null, books: [b1.id, b2.id], bookImplied: false });
    expect(await shell.locator('.rail-btn').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Overview', 'Planner', 'Develop', 'Outline', 'Write', 'Edit', 'Beta', 'Cover & Art', 'Matter', 'Format', 'Publish', 'Launch', 'Files', 'Notes', 'Market', 'Inbox', 'Profile', 'Settings']);

    // Every module view has the scope bridge (it reads the scope; only Market may save research to the Series) and hears about a change. Write and Market sit below the Series header, which stays as the way back; Finance is a Studio page.
    const seen: Record<string, Page> = {};
    for (const [label, id] of [['Write', 'write'], ['Market', 'market'], ['Finance', 'finance']] as const) {
      if (id === 'finance') await shell.locator('.series-back').click(); // the Studio's pages are reached from the Studio
      await shell.getByRole('button', { name: label, exact: true }).click();
      seen[id] = await waitFor(() => app.windows().find((w) => w.url().includes(`/modules/${id}/`)), `the ${label} view`);
      expect(await seen[id]!.evaluate(() => Object.keys((window as any).cadrelScope).sort())).toEqual(['coverFor', 'get', 'moveHere', 'movePreview', 'onChange', 'openCover', 'openFiles', 'openFolder', 'openMatter', 'save']);
      // only Market may keep research with the Series; the shell refuses anyone else
      if (id !== 'market') expect(await seen[id]!.evaluate(() => (window as any).cadrelScope.save('market', 'x').then(() => 'saved', (e: Error) => e.message))).toMatch(/not allowed/);
      expect(await seen[id]!.evaluate(async () => (await (window as any).cadrelScope.get()).projectName)).toBe('Dragon Rider');
      await seen[id]!.evaluate(() => {
        (window as any).heard = [];
        (window as any).cadrelScope.onChange((s: { bookName: string | null }) => (window as any).heard.push(s.bookName));
      });
      const top = await waitFor(async () => (await views(app)).find((v) => v.visible && v.x > 0), `the ${label} view to show`);
      expect(top.y).toBe(id === 'finance' ? 0 : 44);
    }
    // Back into the Series from the Studio, and a Book tab changes the Book for every view.
    await shell.getByRole('button', { name: 'Series', exact: true }).click();
    await shell.locator('.project-list li', { hasText: 'Dragon Rider' }).getByRole('button', { name: 'Dragon Rider' }).click();
    await shell.locator('.series-tabs').getByRole('tab', { name: 'Book 2' }).click();
    await waitFor(async () => (await scopeNow()).bookName === 'Book 2', 'the Book tab to choose Book 2');
    for (const id of ['write', 'market', 'finance']) await waitFor(async () => (await seen[id]!.evaluate(() => (window as any).heard)).includes('Book 2'), `the ${id} view to hear the change`);
    expect(await shell.locator('.series-tabs [aria-selected="true"]').innerText()).toBe('Book 2');
    // Nothing inside a Series leads to another one: no scope menu, and the header's only way out is to the Studio.
    expect(await shell.locator('.scope-btn').count()).toBe(0);
    await shell.locator('.series-back').click();
    await waitFor(async () => (await shell.locator('.series-bar').count()) === 0, 'the Studio page');

    // A module view can ask but not change, even by calling the channel itself.
    const refused = await app.evaluate(async ({ ipcMain, BrowserWindow }) => {
      const view = BrowserWindow.getAllWindows()[0]!.contentView.children[0] as any;
      const set = (ipcMain as any)._invokeHandlers.get('shell:scope:set');
      try {
        await set({ sender: view.webContents }, { book: null });
        return false;
      } catch {
        return true;
      }
    });
    expect(refused).toBe(true);
    expect((await scopeNow()).bookName).toBe('Book 2');

    // A Book that is not the Project's is dropped, and archiving the Book in scope moves the scope on and tells everyone.
    const other = (await studio('createProject', { name: 'The Lost King' })) as { id: string };
    const lostBook = (await studio('createProject', { name: 'The Lost King', parentId: other.id, kind: 'Book' })) as { id: string };
    expect(await shell.evaluate((id) => (window as any).cadrel.scope.set({ book: id }), lostBook.id)).toMatchObject({ projectName: 'Dragon Rider', bookName: null });
    await shell.evaluate((id) => (window as any).cadrel.scope.set({ book: id }), b2.id);
    await studio('archiveProject', b2.id, true);
    await waitFor(async () => (await scopeNow()).bookImplied === true, 'the scope to move off the archived Book');
    expect(await scopeNow()).toMatchObject({ projectName: 'Dragon Rider', book: b1.id });
    // Opening the other Series from the Studio's list is how the Series changes.
    await shell.getByRole('button', { name: 'Market', exact: true }).click();
    await shell.getByRole('button', { name: 'Series', exact: true }).click();
    await shell.locator('.project-list li', { hasText: 'The Lost King' }).getByRole('button', { name: 'The Lost King' }).click();
    await waitFor(async () => (await shell.locator('.series-name').count()) === 1 && (await shell.locator('.series-name').innerText()) === 'The Lost King', 'The Lost King to open');
    expect(await scopeNow()).toMatchObject({ projectName: 'The Lost King', book: lostBook.id, bookImplied: true });
    expect(await tabs()).toEqual([]); // a standalone book: no tabs
    await app.close();

    // Remembered for the Studio across a restart, page and all.
    const second = await launch({ home: h, userData: ud });
    await second.shell.locator('.series-bar').waitFor();
    expect(await second.shell.evaluate(() => (window as any).cadrel.scope.get().then((s: any) => s.projectName))).toBe('The Lost King');
    await second.app.close();
  }, 150_000);

  it('Books: only a Book has a stage; a Book can be closed (hidden from the scope), shown again and reopened; a standalone gets its Book; a Project can be given its first Book', async () => {
    const h = fs.mkdtempSync(path.join(tmp, 'books-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'books-data-'));
    const { app, shell } = await launch({ home: h, userData: ud });
    const call = <T,>(fn: string, ...args: unknown[]) => shell.evaluate(([f, a]) => { const [ns, name] = (f as string).split('.'); return (window as any).cadrel[ns!][name!](...(a as unknown[])); }, [fn, args] as const) as Promise<T>;
    const scopeNow = () => call<any>('scope.get');
    const stageOf = async (id: string) => (await call<Record<string, any>>('stages.views'))[id]?.stage?.name ?? null;

    const series = await call<{ id: string }>('manage.create', { name: 'Dragon Rider', kind: 'Series', template: null });
    const b1 = await call<{ id: string }>('manage.create', { name: 'Book 1', parentId: series.id, kind: 'Book', template: null });
    const b2 = await call<{ id: string }>('manage.create', { name: 'Book 2', parentId: series.id, kind: 'Book', template: null });
    expect(await stageOf(series.id)).toBeNull(); // a Project has no stage
    expect(await stageOf(b1.id)).toBe('Planning');
    expect(await stageOf(b2.id)).toBe('Planning');

    // The Project page: Books, not a stage, for the Project; a stage for the Book.
    await shell.evaluate(() => (window as any).cadrel.navigate('projects'));
    await shell.locator('#pd-books').waitFor();
    expect(await shell.getByRole('heading', { level: 3, name: 'Stage of this book' }).count()).toBe(0);
    expect(await shell.locator('.book-list li').allInnerTexts()).toEqual([expect.stringContaining('Book 1'), expect.stringContaining('Book 2')]);

    // Closing a Book hides it from the scope; the Project page still lists it only when closed Books are shown.
    await shell.locator('.book-list li', { hasText: 'Book 1' }).getByRole('button', { name: 'Close book' }).click();
    await waitFor(async () => (await scopeNow()).closed.includes(b1.id), 'Book 1 to close');
    expect(await scopeNow()).toMatchObject({ books: [b2.id], closed: [b1.id], book: b2.id, bookImplied: true, showClosed: false });
    expect(await stageOf(b1.id)).toBe('Published');
    await waitFor(async () => (await shell.locator('.book-list li').count()) === 1, 'the closed Book to leave the list');
    await shell.getByLabel('Show closed books').click(); // it follows the scope, which answers after a round trip, so not .check()
    await waitFor(async () => (await scopeNow()).showClosed === true, 'closed Books to be shown');
    expect(await scopeNow()).toMatchObject({ books: [b1.id, b2.id], book: null });
    expect(await shell.locator('.book-list li', { hasText: 'Book 1' }).innerText()).toContain('closed');

    // Reopen it into a stage that is not a closing one.
    await shell.locator('.book-list li', { hasText: 'Book 1' }).getByRole('button', { name: 'Reopen…' }).click();
    await shell.getByRole('group', { name: 'Reopen into' }).getByRole('button').first().click();
    await waitFor(async () => (await scopeNow()).closed.length === 0, 'Book 1 to reopen');
    expect(await stageOf(b1.id)).not.toBe('Published');

    // A standalone novel is a Project holding one Book, which has the stage.
    const solo = await call<{ id: string }>('manage.create', { name: 'The Lost King', kind: 'Standalone', template: null });
    const tree = (await call<any>('studio.state')).tree;
    const kids = tree.projects.filter((p: any) => p.parentId === solo.id);
    expect(kids.map((k: any) => [k.name, k.kind])).toEqual([['The Lost King', 'Book']]);
    expect(await stageOf(solo.id)).toBeNull();
    expect(await stageOf(kids[0].id)).toBe('Planning');

    // A Project from before, with a manuscript folder and a stage, is given its first Book: the folder moves to it, with the stage.
    const old = await call<{ id: string }>('manage.create', { name: 'Old Project', kind: 'Series', template: 'novel' });
    await app.evaluate(async () => undefined);
    const before = (await call<any>('studio.state')).tree.links.find((l: any) => l.module === 'write' && l.projectId === old.id);
    expect(before).toBeTruthy();
    await shell.evaluate((id) => (window as any).cadrel.scope.set({ project: id }), old.id);
    await shell.evaluate(() => (window as any).cadrel.navigate('projects'));
    // the project was made behind the page's back (an API call, not the page): the page asks again when its window gets focus, as it does for a change made elsewhere
    await shell.evaluate(() => window.dispatchEvent(new Event('focus')));
    await shell.locator('.tree-row', { hasText: 'Old Project' }).click();
    await shell.getByRole('heading', { level: 2, name: 'Old Project' }).waitFor();
    await shell.getByRole('button', { name: 'Add first book' }).click();
    await waitFor(async () => (await call<any>('studio.state')).tree.projects.some((p: any) => p.parentId === old.id), 'the first Book');
    const firstId = ((await call<any>('studio.state')).tree.projects.find((p: any) => p.parentId === old.id)).id as string;
    // Giving the first Book is three steps (the Book is made, then the folder is linked to it, then the stage moves), so wait for the folder to arrive
    // rather than reading the tree the moment the Book appears; the packaged app, being slower, showed the gap.
    await waitFor(async () => (await call<any>('studio.state')).tree.links.find((l: any) => l.module === 'write' && l.ref === before.ref)?.projectId === firstId, 'the folder to move to the first Book');
    const after = (await call<any>('studio.state')).tree;
    const first = after.projects.find((p: any) => p.id === firstId);
    expect(first).toMatchObject({ name: 'Old Project', kind: 'Book' });
    expect(after.links.find((l: any) => l.module === 'write' && l.ref === before.ref).projectId).toBe(first.id); // the folder moved to the Book
    await waitFor(async () => (await stageOf(first.id)) === 'Planning', 'the first Book to take the stage');
    expect(await stageOf(first.id)).toBe('Planning');
    await app.close();
  }, 150_000);

  it('Write shows only the manuscripts of the Project and Book in scope; a closed Book is read-only; leaving the scope closes what is open', async () => {
    const h = fs.mkdtempSync(path.join(tmp, 'wscope-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'wscope-data-'));
    const { app, shell } = await launch({ home: h, userData: ud });
    const call = <T,>(fn: string, ...args: unknown[]) => shell.evaluate(([f, a]) => { const [ns, name] = (f as string).split('.'); return (window as any).cadrel[ns!][name!](...(a as unknown[])); }, [fn, args] as const) as Promise<T>;
    await shell.evaluate(() => (window as any).cadrel.navigate('write'));
    const write = await waitFor(() => moduleView(app, 'write'), 'the Write view');
    await write.getByRole('main', { name: 'Projects' }).waitFor();
    const folder = (name: string) => write.evaluate(async (n) => { const api = (window as any).cadrelWrite; const cfg = await api.getProjectsConfig(); await api.createProject(n, cfg.templates[0].id); }, name);
    for (const n of ['Dragon Bible', 'Ember', 'Ash', 'Lost King']) await folder(n);
    // A chapter in Ember, to try editing once Book 1 is closed.
    const root = await write.evaluate(async () => (await (window as any).cadrelWrite.getProjectsConfig()).root as string);
    fs.writeFileSync(path.join(root, 'Ember', 'Manuscript', 'Draft.md'), '# One\n\nThe king had been lost.\n');

    const series = await call<{ id: string }>('manage.create', { name: 'Dragon Rider', kind: 'Series', template: null });
    const b1 = await call<{ id: string }>('manage.create', { name: 'Book 1', parentId: series.id, kind: 'Book', template: null });
    const b2 = await call<{ id: string }>('manage.create', { name: 'Book 2', parentId: series.id, kind: 'Book', template: null });
    const lost = await call<{ id: string }>('manage.create', { name: 'The Lost King', kind: 'Series', template: null });
    for (const [id, ref] of [[series.id, 'Dragon Bible'], [b1.id, 'Ember'], [b2.id, 'Ash'], [lost.id, 'Lost King']] as const) await call('studio.link', id, 'write', ref);
    await call('scope.set', { project: series.id, book: null });

    // A tab opens its own manuscript: the Series' own on the Series tab, the Book's on a Book's, another Project's when that is in view.
    const open = (name: string) => waitFor(async () => (await write.locator('.switcher-name').allInnerTexts())[0] === name, `Write to open ${name}`);
    await open('Dragon Bible');
    await call('scope.set', { book: b2.id });
    await open('Ash');
    await call('scope.set', { project: lost.id });
    await open('Lost King');

    // A closed Book is hidden; shown and chosen, it is read-only.
    await call('scope.set', { project: series.id, book: null });
    await open('Dragon Bible');
    await call('stages.close', b1.id);
    await call('scope.set', { showClosed: true, book: b1.id });
    await open('Ember');
    await write.getByText(/This book is closed/).waitFor();
    await write.locator('[role=treeitem]', { hasText: 'Manuscript' }).first().click();
    await write.locator('[role=treeitem]', { hasText: 'Draft.md' }).first().click();
    await write.locator('.ProseMirror').first().waitFor();
    expect(await write.locator('.ProseMirror').first().getAttribute('contenteditable')).toBe('false'); // a closed Book can be read, not changed
    expect(await write.getByRole('button', { name: 'New file' }).count()).toBe(0);

    // Leaving the scope closes it and opens what the new tab is about.
    await call('scope.set', { project: lost.id });
    await open('Lost King');
    expect(await write.getByText(/This book is closed/).count()).toBe(0);
    await app.close();
  }, 150_000);

  it('Market is global: whatever Series is open, it shows every category and offers no switch to narrow it', async () => {
    const h = fs.mkdtempSync(path.join(tmp, 'mscope-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'mscope-data-'));
    const lib = path.join(tmp, 'mscope-library');
    fs.mkdirSync(lib);
    fs.mkdirSync(path.join(ud, 'studios', 'local', 'market'), { recursive: true });
    fs.writeFileSync(path.join(ud, 'studios', 'local', 'market', 'config.json'), JSON.stringify({ libraryRoot: lib, port: PORT + 3 }));
    const fx = path.resolve(PKG, '../../fixtures/amazon-com');
    const library = Library.open(lib);
    library.ingest({ kind: 'list', url: 'https://www.amazon.com/zgbs/digital-text/11650864011', html: zlib.gunzipSync(fs.readFileSync(path.join(fx, 'bestsellers-kindle-humorous-fantasy.html.gz'))).toString('utf8'), capturedAt: '2026-10-17T00:00:00Z' } as never);
    library.ingest({ kind: 'list', url: 'https://www.amazon.com/zgbs/digital-text/6190484011', html: fs.readFileSync(path.join(fx, 'bestsellers-kindle-cozy-fantasy.excerpt.html'), 'utf8'), capturedAt: '2026-10-18T00:00:00Z' } as never);
    library.close();

    const { app, shell } = await launch({ home: h, userData: ud });
    const call = <T,>(fn: string, ...args: unknown[]) => shell.evaluate(([f, a]) => { const [ns, name] = (f as string).split('.'); return (window as any).cadrel[ns!][name!](...(a as unknown[])); }, [fn, args] as const) as Promise<T>;
    const series = await call<{ id: string }>('manage.create', { name: 'Dragon Rider', kind: 'Series', template: null });
    const lost = await call<{ id: string }>('manage.create', { name: 'The Lost King', kind: 'Series', template: null });
    await call('studio.link', series.id, 'market', 'amazon.com:kindle:214873986011'); // Cozy
    await call('scope.set', { project: series.id });

    await shell.evaluate(() => (window as any).cadrel.navigate('market'));
    const market = await waitFor(() => moduleView(app, 'market'), 'the Market view');
    await market.getByRole('tab', { name: 'Queue' }).waitFor();
    const options = () => market.getByLabel('Category').locator('option').allInnerTexts();
    await waitFor(async () => (await options()).includes('Cozy') && (await options()).some((o) => /Humorous/.test(o)), 'Market to offer every category');
    expect(await market.getByRole('group', { name: 'Which categories' }).count()).toBe(0);
    await market.getByRole('tab', { name: 'Library' }).click();
    await waitFor(async () => (await market.locator('.grid3 .card').allInnerTexts()).join(' ').includes('Humorous'), 'every category in the Library');
    // Another Series, or one with nothing assigned, changes nothing.
    await call('scope.set', { project: lost.id });
    expect(await market.getByRole('heading', { name: /No categories are assigned/ }).count()).toBe(0);
    expect((await market.locator('.grid3 .card').allInnerTexts()).join(' ')).toContain('Cozy');
    await app.close();
  }, 150_000);

  it('Notes and the Planner show only the open Series and Book, with no switch to everything; the Studio’s pages show the whole Studio', async () => {
    const h = fs.mkdtempSync(path.join(tmp, 'pages-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'pages-data-'));
    const { app, shell } = await launch({ home: h, userData: ud });
    const call = <T,>(fn: string, ...args: unknown[]) => shell.evaluate(([f, a]) => { const [ns, name] = (f as string).split('.'); return (window as any).cadrel[ns!][name!](...(a as unknown[])); }, [fn, args] as const) as Promise<T>;
    const mk = (o: Record<string, unknown>) => call<{ id: string }>('manage.create', { template: null, ...o });
    const dragon = await mk({ name: 'Dragon Rider', kind: 'Series' });
    const ash = await mk({ name: 'Book 2: Ash', parentId: dragon.id, kind: 'Book' });
    const ember = await mk({ name: 'Book 1: Ember', parentId: dragon.id, kind: 'Book' });
    const lost = await mk({ name: 'The Lost King', kind: 'Series' });
    const lostBook = await mk({ name: 'Lost Book', parentId: lost.id, kind: 'Book' });
    await call('studio.addNote', { projectId: ash.id, body: 'Chapter 4 drags.' });
    await call('studio.addNote', { projectId: dragon.id, body: 'Dragons never speak.' });
    await call('studio.addNote', { projectId: ember.id, body: 'Ember note.' });
    await call('studio.addNote', { projectId: lostBook.id, body: 'Check the crown timeline.' });
    const today = new Date();
    const due = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`; // the calendar opens on this month
    await call('work.createTask', { projectId: ash.id, title: 'Revise chapter 4', due });
    await call('work.createTask', { projectId: lostBook.id, title: 'Crown timeline', due });
    await call('scope.set', { project: dragon.id, book: ash.id });

    // Notes: the Book's only; not the series' own (those are on the Series tab), the other Book's, nor another Series'. Inside a Series there is no way to everything.
    await shell.evaluate(() => (window as any).cadrel.navigate('notes'));
    const notes = () => shell.locator('.cn-note').allInnerTexts().then((t) => t.join(' | '));
    await waitFor(async () => (await notes()).includes('Chapter 4 drags'), 'Notes to load');
    let text = await notes();
    expect(text).not.toContain('Dragons never speak');
    expect(text).not.toContain('Ember note');
    expect(text).not.toContain('crown timeline');
    expect(await shell.getByRole('group', { name: 'What to show' }).count()).toBe(0);

    // Planner: only the Project's Books and tasks.
    await shell.evaluate(() => (window as any).cadrel.navigate('planner'));
    await shell.getByRole('region', { name: 'Board' }).waitFor();
    expect(await shell.getByRole('region', { name: 'Board' }).innerText()).not.toContain('Crown timeline');
    await shell.getByRole('tab', { name: 'Stages' }).click();
    const pipeline = () => shell.getByRole('region', { name: 'Stages' }).innerText();
    await waitFor(async () => (await pipeline()).includes('Book 2: Ash'), 'the stages');
    expect(await pipeline()).not.toContain('Lost Book');
    await shell.getByRole('tab', { name: 'Calendar' }).click();
    await shell.getByText('Revise chapter 4').first().waitFor();
    expect(await shell.locator('.planner').innerText()).not.toContain('Crown timeline');

    // The Series list puts the one last open first.
    await call('scope.set', { project: lost.id });
    await shell.evaluate(() => (window as any).cadrel.navigate('home'));
    // The Series list is the Studio's: every Series, whatever is open (it took over from the Dashboard).
    await waitFor(async () => (await shell.locator('.project-list li').count()) === 2, 'the Series list');
    expect(await shell.locator('.project-list').innerText()).toContain('Dragon Rider');
    expect((await shell.locator('.project-list li').first().innerText())).toContain('The Lost King');
    expect((await shell.locator('.project-list li').first().innerText())).toContain('last open');
    await app.close();
  }, 150_000);

  it('Planner: a task on the Board opens in a panel; a status, a checklist item and a comment are saved; a subtask hangs under it; one’s own changes never land in one’s Inbox; it all survives a restart', async () => {
    const h = fs.mkdtempSync(path.join(tmp, 'planner-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'planner-data-'));
    const { app, shell } = await launch({ home: h, userData: ud });
    const call = <T,>(fn: string, ...args: unknown[]) => shell.evaluate(([f, a]) => { const [ns, name] = (f as string).split('.'); return (window as any).cadrel[ns!][name!](...(a as unknown[])); }, [fn, args] as const) as Promise<T>;
    const mk = (o: Record<string, unknown>) => call<{ id: string }>('manage.create', { template: null, ...o });
    const dragon = await mk({ name: 'Dragon Rider', kind: 'Series' });
    const ash = await mk({ name: 'Book 2: Ash', parentId: dragon.id, kind: 'Book' });
    await call('scope.set', { project: dragon.id, book: ash.id });
    await shell.evaluate(() => (window as any).cadrel.navigate('planner'));
    await shell.getByLabel('New task').fill('Write the blurb');
    await shell.getByRole('button', { name: 'Add task' }).click();
    const panel = shell.locator('.task-panel');
    await panel.waitFor();
    expect(await panel.getAttribute('aria-label')).toBe('Task: Write the blurb');
    await panel.getByLabel('Status').selectOption('in_progress');
    await shell.locator('.board-col[aria-label^="In progress, 1"]').waitFor();
    await panel.getByLabel('Add a checklist item').fill('Hook in the first line');
    await panel.getByRole('button', { name: 'Add' }).nth(1).click();
    await panel.getByText('Hook in the first line').waitFor();
    await panel.getByLabel('Add a subtask').fill('Ask two readers');
    await panel.getByRole('button', { name: 'Add' }).first().click();
    await panel.getByRole('button', { name: 'Ask two readers' }).waitFor();
    await panel.getByLabel('Comment', { exact: true }).fill('First draft is in the notes.');
    await panel.getByRole('button', { name: 'Comment', exact: true }).click();
    await panel.locator('.tk-comment', { hasText: 'First draft is in the notes.' }).waitFor();
    await waitFor(async () => (await shell.locator('.board-card', { hasText: 'Write the blurb' }).innerText()).includes('☑ 0/1'), 'the card to show its checklist');
    expect(await shell.locator('.board-card', { hasText: 'Write the blurb' }).innerText()).toContain('⊟ 0/1');

    // What one does oneself is never a notification: the Inbox is empty and the rail shows no count.
    expect(await call<number>('work.unreadCount')).toBe(0);
    await shell.evaluate(() => (window as any).cadrel.navigate('inbox'));
    await shell.getByText(/Nothing here\. When someone assigns you a task/).waitFor();
    expect(await shell.locator('.rail-badge').count()).toBe(0);
    await app.close();

    // The list of what the panel saved survives a restart.
    const again = await launch({ home: h, userData: ud });
    await again.shell.evaluate(() => (window as any).cadrel.navigate('planner'));
    await again.shell.getByRole('tab', { name: 'List' }).click();
    await again.shell.locator('.task-table', { hasText: 'Write the blurb' }).waitFor();
    await again.app.close();
  }, 150_000);

  it('Production: a Book added with a release date gets its tasks and dates; an outline written in its folder ticks its task by itself; the Timeline draws it', async () => {
    const h = fs.mkdtempSync(path.join(tmp, 'prod-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'prod-data-'));
    const { app, shell } = await launch({ home: h, userData: ud });
    const call = <T,>(fn: string, ...args: unknown[]) => shell.evaluate(([f, a]) => { const [ns, name] = (f as string).split('.'); return (window as any).cadrel[ns!][name!](...(a as unknown[])); }, [fn, args] as const) as Promise<T>;
    const dragon = await call<{ id: string }>('manage.create', { template: null, name: 'Dragon Rider', kind: 'Series' });
    await call('scope.set', { project: dragon.id });
    await shell.evaluate(() => (window as any).cadrel.navigate('overview'));
    // Add book, as a person does it: a name, the release date, and the plan made with it.
    await shell.getByRole('button', { name: 'Add book' }).click();
    const dialog = shell.getByRole('dialog');
    await dialog.getByLabel('Name').fill('Embers');
    await dialog.getByLabel('Target release date').fill('2027-09-01');
    await dialog.getByRole('button', { name: 'Create' }).click();
    const card = shell.locator('section.production');
    await card.locator('.next-action', { hasText: 'Book premise' }).waitFor({ timeout: 20_000 });
    expect(await card.locator('.phase-step.current').innerText()).toContain('Book details');
    const plan = await call<{ available: true; tasks: { title: string; projectId: string; due: string | null; templateKey: string | null; state: string }[] }>('work.plan');
    const mine = plan.tasks.filter((t) => t.templateKey?.startsWith('b.'));
    expect(mine.length).toBe(28);
    expect(mine.find((t) => t.templateKey === 'b.release')!.due).toBe('2027-09-01');

    // Writing the outline is the work: the task closes itself, with the reason, and the Book moves on.
    const book = mine[0]!.projectId;
    const m = await call<{ folder: string }>('manage.manuscript', book);
    fs.writeFileSync(path.join(m.folder, 'Outline.md'), `# Outline\n\n${'Chapter one: the ember wakes and the rider answers. '.repeat(12)}\n`);
    const closed = await call<{ title: string; reason: string }[]>('work.syncProduction', book);
    expect(closed.map((c) => c.title)).toEqual(['Chapter outline']);
    const after = await call<{ tasks: { templateKey: string | null; state: string; doneReason: string | null }[] }>('work.plan');
    expect(after.tasks.find((t) => t.templateKey === 'b.outline')).toMatchObject({ state: 'done', doneReason: 'The chapter outline is saved.' });

    await shell.evaluate(() => (window as any).cadrel.navigate('planner'));
    await shell.getByRole('tab', { name: 'Timeline' }).click();
    await shell.locator('.tl-bar[aria-label="Release day, due 2027-09-01"]').waitFor();
    expect(await shell.locator('.tl-bar').count()).toBe(28);
    await app.close();
  }, 150_000);

  it('Step 5 exit: each phase is finished in its own tool (outline, sign-off asked, blurb and keywords, a beta round) and the plan sees it', async () => {
    const h = fs.mkdtempSync(path.join(tmp, 'tools-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'tools-data-'));
    const { app, shell } = await launch({ home: h, userData: ud });
    const call = <T,>(fn: string, ...args: unknown[]) => shell.evaluate(([f, a]) => { const [ns, name] = (f as string).split('.'); return (window as any).cadrel[ns!][name!](...(a as unknown[])); }, [fn, args] as const) as Promise<T>;
    const series = await call<{ id: string }>('manage.create', { template: null, name: 'Ashfall', kind: 'Series' });
    await call('scope.set', { project: series.id });
    await shell.evaluate(() => (window as any).cadrel.navigate('overview'));
    await shell.getByRole('button', { name: 'Add book' }).click();
    const dialog = shell.getByRole('dialog');
    await dialog.getByLabel('Name').fill('Embers');
    await dialog.getByLabel('Target release date').fill('2027-09-01');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await shell.locator('section.production .next-action').waitFor({ timeout: 20_000 });
    const book = (await call<{ tasks: { projectId: string; templateKey: string | null }[] }>('work.plan')).tasks.find((t) => t.templateKey === 'b.outline')!.projectId;
    await call('scope.set', { project: series.id, book });
    const row = (title: string) => shell.locator('.phase-checklist .checklist-rows li', { hasText: title });
    const words = (n: number, w: string) => Array.from({ length: n }, (_, i) => `${w}${i}`).join(' ');

    // Outline: start one from the skeleton, write it, save; the task closes itself. Ask for the sign-off from the same page.
    await shell.evaluate(() => (window as any).cadrel.navigate('outline'));
    await shell.getByRole('button', { name: 'New outline' }).click();
    await shell.locator('.doc-editor .md-view').waitFor(); // a document with something in it opens formatted
    await shell.locator('.doc-editor').getByRole('button', { name: 'Edit', exact: true }).click();
    const outline = shell.locator('.doc-editor textarea');
    await outline.waitFor();
    expect(await outline.inputValue()).toContain('## Act one');
    await outline.fill(`# Embers\n\n${words(80, 'beat')}`);
    await shell.locator('.doc-editor').getByRole('button', { name: 'Save' }).click();
    await waitFor(async () => (await row('Chapter outline').locator('input').isChecked()), 'the outline task to close');
    await shell.getByLabel('Who approves').selectOption({ index: 1 });
    await shell.getByRole('button', { name: 'Ask for sign-off' }).click();
    await shell.getByText('Waiting on an answer').waitFor();

    // Publish: the blurb and keywords are written here, and close their tasks.
    await shell.evaluate(() => (window as any).cadrel.navigate('preflight'));
    await shell.getByRole('textbox', { name: 'Blurb', exact: true }).fill(words(40, 'hook'));
    await shell.locator('.doc-editor', { hasText: 'Blurb' }).getByRole('button', { name: 'Save' }).click();
    await shell.getByRole('textbox', { name: 'Keywords', exact: true }).fill(['ember magic', 'dragon riders', 'epic fantasy', 'found family', 'slow burn', 'war mages', 'lost heir'].join('\n'));
    await shell.locator('.doc-editor', { hasText: 'Keywords' }).getByRole('button', { name: 'Save' }).click();
    await waitFor(async () => (await row('Blurb').locator('input').isChecked()) && (await row('Keywords').locator('input').isChecked()), 'the blurb and keyword tasks to close');
    await shell.getByText('7 of 7 boxes · each within 50 characters').waitFor();

    // Beta: a round, any time after the draft has started, tracked on the Book's beta track.
    await shell.evaluate(() => (window as any).cadrel.navigate('beta'));
    await shell.getByRole('button', { name: 'Start the round' }).click();
    await shell.getByRole('heading', { name: 'Beta round 1' }).waitFor();

    // What the tools did is in the plan: the reasons are the work's own.
    const plan = await call<{ tasks: { templateKey: string | null; track: string | null; title: string; state: string; doneReason: string | null }[] }>('work.plan');
    const by = (k: string) => plan.tasks.find((t) => t.templateKey === k)!;
    expect([by('b.outline').doneReason, by('b.blurb').doneReason, by('b.keywords').doneReason]).toEqual(['The chapter outline is saved.', 'The blurb is written.', 'The keyword set is written.']);
    expect(plan.tasks.filter((t) => t.track === 'beta').map((t) => t.title)).toEqual(['Beta round 1']);

    // Develop, Edit, Cover & Art and Launch each show their own part of the plan.
    for (const [page, heading] of [['canon', 'Book details checklist'], ['art', 'Cover checklist'], ['launch', 'Launch checklist']] as const) {
      await shell.evaluate((p) => (window as any).cadrel.navigate(p), page);
      await shell.getByRole('heading', { name: heading }).waitFor();
    }
    await app.close();
  }, 180_000);

  it('Step 6 exit: a Book planned with the assistant on gets its first edit pass, blurb and keywords back as review tasks, nobody asking in chat', async () => {
    const h = fs.mkdtempSync(path.join(tmp, 'assistant-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'assistant-data-'));
    // the stand-in runner (no model, no key) and a fast pass; everything else is the real app
    const { app, shell } = await launch({ home: h, userData: ud, env: { CADREL_FAKE_ASSISTANT: '1', CADREL_ASSISTANT_TICK_MS: '700' } });
    const call = <T,>(fn: string, ...args: unknown[]) => shell.evaluate(([f, a]) => { const [ns, name] = (f as string).split('.'); return (window as any).cadrel[ns!][name!](...(a as unknown[])); }, [fn, args] as const) as Promise<T>;
    type Task = { id: string; title: string; projectId: string; templateKey: string | null; state: string; status: string; dependsOn: string[]; assistant: { status: string; runner: string | null } | null };
    const tasks = async () => (await call<{ tasks: Task[] }>('work.plan')).tasks;
    const byKey = async (k: string) => (await tasks()).find((t) => t.templateKey === k)!;
    // the one preference: a job nobody else picks up runs on this computer straight away
    await call('assistant.setSettings', { autoRun: true, unclaimedMinutes: 0 });

    const series = await call<{ id: string }>('manage.create', { template: null, name: 'Tidewater', kind: 'Series' });
    await call('scope.set', { project: series.id });
    await shell.evaluate(() => (window as any).cadrel.navigate('overview'));
    await shell.getByRole('button', { name: 'Add book' }).click();
    const dialog = shell.getByRole('dialog');
    await dialog.getByLabel('Name').fill('Salt');
    await dialog.getByLabel('Target release date').fill('2027-10-01');
    expect(await dialog.getByLabel('Give the assistant the tasks it can do').isChecked()).toBe(true);
    await dialog.getByRole('button', { name: 'Create' }).click();
    await shell.locator('section.production .next-action').waitFor({ timeout: 20_000 });

    // The three tasks are the assistant's from the start, each waiting on what comes before it.
    const book = (await byKey('b.dev')).projectId;
    for (const k of ['b.dev', 'b.blurb', 'b.keywords']) expect((await byKey(k)).assistant?.status).toBe('queued');
    const m = await call<{ folder: string }>('manage.manuscript', book);
    fs.writeFileSync(path.join(m.folder, 'Outline.md'), '# Outline\n\nA salt marsh, a missing sister, a tide that keeps secrets.\n');
    // the draft: two chapters in the Book's manuscript (the template's own file, when it made one)
    const msDir = path.join(m.folder, 'Manuscript');
    fs.mkdirSync(msDir, { recursive: true });
    const msName = fs.readdirSync(msDir).find((f) => f.endsWith('.md')) ?? 'Salt.md';
    fs.writeFileSync(path.join(msDir, msName), '# The Marsh\n\nMara waded out at low tide to find her sister.\n\n# The Tide\n\nWater rose over the causeway before dawn.\n');

    // The draft is finished: the first edit pass starts by itself and comes back for review.
    const close = async (id: string): Promise<void> => {
      const all = await tasks();
      const t = all.find((x) => x.id === id)!;
      if (t.state === 'done') return;
      for (const d of t.dependsOn) await close(d);
      await call('work.setStatus', id, 'done');
    };
    await close((await byKey('b.draft')).id);
    await waitFor(async () => (await byKey('b.dev')).status === 'in_review', 'the developmental pass to come back', 30_000);
    expect((await byKey('b.dev')).assistant).toMatchObject({ status: 'submitted', runner: 'here' });
    // the edit is notes on the manuscript, in Write's notes panel (signed by the assistant, a developmental pass), not a document
    const reviewFile = path.join(m.folder, '.cadrel', 'review', 'ai-assistant-developmental.json');
    await waitFor(() => fs.existsSync(reviewFile), 'the edit’s notes to reach Write');
    const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'));
    expect(review.reviewer.name).toBe('Assistant · Developmental edit');
    expect(review.items.map((i: { file: string; anchor: { quote: string }; editType: string; status: string }) => [i.file, i.anchor.quote, i.editType, i.status])).toEqual([
      [`Manuscript/${msName}`, 'The Marsh', 'developmental', 'open'],
      [`Manuscript/${msName}`, 'The Tide', 'developmental', 'open']
    ]);
    expect(fs.existsSync(path.join(m.folder, 'Assistant'))).toBe(false);
    // reviewed from the task: how many notes and where, then accepted
    await call('scope.set', { project: series.id, book });
    await shell.evaluate(() => (window as any).cadrel.navigate('planner'));
    const devCard = shell.locator('.board-card', { hasText: 'Developmental' }).first();
    await waitFor(async () => (await devCard.innerText()).includes('Assistant · to review'), 'the edit card to say so');
    await devCard.locator('.board-open').click();
    const devPanel = shell.locator('.task-panel');
    await devPanel.locator('.assistant-notes').getByText('2 notes in Write').waitFor({ timeout: 60_000 });
    expect(await devPanel.locator('.assistant-notes').innerText()).toContain(`on Manuscript/${msName}`);
    await devPanel.getByRole('button', { name: 'Accept the edit' }).click();
    await waitFor(async () => (await byKey('b.dev')).state === 'done', 'the edit task to close');
    await devPanel.getByRole('button', { name: 'Close the task' }).click();

    // The pass accepted, the blurb starts; it is reviewed in the Planner and accepted there, which writes it into the Book's folder.
    await waitFor(async () => (await byKey('b.blurb')).status === 'in_review', 'the blurb to come back', 30_000);
    await shell.evaluate(() => (window as any).cadrel.navigate('overview'));
    await shell.evaluate(() => (window as any).cadrel.navigate('planner'));
    const card = shell.locator('.board-card', { hasText: 'Blurb' }).first();
    await waitFor(async () => (await card.innerText()).includes('Assistant · to review'), 'the blurb card to say so');
    await card.locator('.board-open').click();
    const panel = shell.locator('.task-panel');
    await panel.locator('.assistant-box').getByText('Done: Blurb.').waitFor();
    await panel.getByRole('button', { name: 'Accept and save the file' }).click();
    await waitFor(async () => (await byKey('b.blurb')).state === 'done', 'the blurb task to close');
    expect(fs.readFileSync(path.join(m.folder, 'Marketing', 'Blurb.md'), 'utf8')).toContain('Proposed by the test assistant from Outline.md');

    // ...and the keywords follow by themselves, with the proposal in the Inbox.
    await waitFor(async () => (await byKey('b.keywords')).status === 'in_review', 'the keywords to come back', 30_000);
    const inbox = await call<{ kind: string; actor: string; text: string }[]>('work.notifications', { limit: 50 });
    expect(inbox.filter((n) => n.kind === 'proposal' && n.actor === 'assistant').length).toBeGreaterThanOrEqual(3);
    await app.close();
  }, 180_000);

  it('Matter and Format: front and back matter are saved sets any Book uses; Format previews the EPUB as it will be and makes it; both are Write’s view in another mode', async () => {
    const h = fs.mkdtempSync(path.join(tmp, 'matter-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'matter-data-'));
    const { app, shell } = await launch({ home: h, userData: ud });
    const call = <T,>(fn: string, ...args: unknown[]) => shell.evaluate(([f, a]) => { const [ns, name] = (f as string).split('.'); return (window as any).cadrel[ns!][name!](...(a as unknown[])); }, [fn, args] as const) as Promise<T>;
    await shell.evaluate(() => (window as any).cadrel.navigate('write'));
    const write = await waitFor(() => moduleView(app, 'write'), 'the Write view');
    await write.getByRole('main', { name: 'Projects' }).waitFor();
    const root = await write.evaluate(async () => {
      const api = (window as any).cadrelWrite;
      const cfg = await api.getProjectsConfig();
      for (const n of ['Ember', 'Ash']) await api.createProject(n, cfg.templates[0].id);
      return cfg.root as string;
    });
    for (const [n, f] of [['Ember', 'Ember.md'], ['Ash', 'Ash.md']]) {
      fs.writeFileSync(path.join(root, n, f), `# One\n\nThe ${n} chapter.\n`);
      await write.evaluate(([dir, file]) => (window as any).cadrelWrite.updateProject(dir, { manuscripts: [file] }), [path.join(root, n), f]);
    }
    const series = await call<{ id: string }>('manage.create', { name: 'Dragon Rider', kind: 'Series', template: null });
    const b1 = await call<{ id: string }>('manage.create', { name: 'Book 1', parentId: series.id, kind: 'Book', template: null });
    const b2 = await call<{ id: string }>('manage.create', { name: 'Book 2', parentId: series.id, kind: 'Book', template: null });
    for (const [id, ref] of [[b1.id, 'Ember'], [b2.id, 'Ash']] as const) await call('studio.link', id, 'write', ref);
    await call('scope.set', { project: series.id, book: null });
    await shell.evaluate(() => (window as any).cadrel.navigate('overview'));

    // Matter is Write's view in its matter mode. On the Series tab the Books are chosen by the tabs, not from a table.
    await shell.getByRole('button', { name: 'Matter', exact: true }).click();
    await write.getByRole('heading', { name: 'Front & back matter' }).waitFor();
    expect(await write.evaluate(() => (window as any).cadrelWrite.getMode())).toBe('matter');
    expect(await write.locator('.matter-table').count()).toBe(0);
    // Book 1's back matter becomes a set, and Book 2 takes it.
    await call('scope.set', { book: b1.id });
    await write.getByRole('tab', { name: 'Back matter' }).click();
    await write.locator('.matter-forms section', { has: write.getByRole('heading', { name: 'About the author' }) }).getByLabel('Include this page').check();
    await write.getByRole('textbox', { name: 'Bio' }).fill('Ann writes dragons.');
    await write.getByRole('button', { name: 'Save as a set…' }).click();
    await write.getByLabel('Set name').fill('Standard back');
    await write.getByRole('button', { name: 'Save set' }).click();
    await write.getByText('Starts from the set “Standard back” · used by 1 book here', { exact: false }).waitFor();
    await call('scope.set', { book: b2.id });
    await write.getByRole('tab', { name: 'Back matter' }).click();
    await write.getByLabel('Back matter for Ash.md').first().selectOption({ label: 'Standard back' });
    await write.getByRole('button', { name: 'Use the set' }).click();
    const bio = (file: string) => write.evaluate(async (f) => (await (window as any).cadrelWrite.getBookDetails(f)).details.back.about.text, file);
    await waitFor(async () => (await bio(path.join(root, 'Ash', 'Ash.md'))) === 'Ann writes dragons.', 'the set to reach Book 2');
    expect(await bio(path.join(root, 'Ember', 'Ember.md'))).toBe('Ann writes dragons.');
    await call('scope.set', { book: b1.id });
    expect(JSON.parse(fs.readFileSync(path.join(root, 'Ash', 'Ash.export.json'), 'utf8')).matter.back).toBeTruthy();

    // Format is Write's view in its format mode: the steps on the left, the EPUB as it will be on the right, Contents and all.
    await shell.getByRole('button', { name: 'Format', exact: true }).click();
    await write.getByRole('heading', { name: 'Format', exact: true }).waitFor();
    expect(await write.evaluate(() => (window as any).cadrelWrite.getMode())).toBe('format');
    const pageLabels = () => write.locator('.preview-pages').evaluate((el) => [...el.shadowRoot!.querySelectorAll('section.epub-page')].map((p) => p.getAttribute('aria-label')));
    await waitFor(async () => (await pageLabels()).includes('Contents'), 'the EPUB preview');
    expect(await pageLabels()).toEqual(['Title Page', 'Copyright', 'Contents', 'One', 'ABOUT THE AUTHOR']);
    expect(await write.locator('.preview-pages').evaluate((el) => el.shadowRoot!.textContent)).toContain('Ann writes dragons.');
    // The author is one of the Book's details: Format shows it and does not change it; saved on the Book, the title page follows.
    await write.getByRole('tab', { name: /Front matter/ }).click();
    expect(await write.getByLabel('Author / pen name').getAttribute('readonly')).not.toBeNull();
    await call('bookRecord.save', b1.id, { author: 'Ann Rider' });
    await shell.getByRole('button', { name: 'Matter', exact: true }).click();
    await shell.getByRole('button', { name: 'Format', exact: true }).click();
    await write.getByRole('tab', { name: /Front matter/ }).click();
    await waitFor(async () => (await write.locator('.preview-pages').evaluate((el) => el.shadowRoot!.querySelector('#page-title')!.textContent)).includes('Ann Rider'), 'the title page to follow');
    // Only the EPUB, then make it from the last step.
    await write.getByRole('tab', { name: /Editions/ }).click();
    // The Editions step lists what will be made; take away every edition that is not the ebook.
    for (let guard = 0; guard < 10; guard++) {
      const other = write.locator('.output-block.edition').filter({ hasNotText: /ebook|epub|kindle/i }).first();
      if (!(await other.count())) break;
      await other.getByRole('button', { name: 'Remove' }).click();
    }
    await write.getByRole('tab', { name: /^6/ }).click();
    await write.getByLabel('Title, subtitle and author are exactly as they should appear').check();
    await write.getByRole('button', { name: /^Export / }).click();
    await write.getByText('Ember - Ebook.epub').first().waitFor({ timeout: 60_000 });
    expect(fs.existsSync(path.join(root, 'Ember', 'Exports', 'Ember - Ebook.epub'))).toBe(true);
    // Back to Write: the editor, with no page over it.
    await shell.getByRole('button', { name: 'Write', exact: true }).click();
    await waitFor(async () => (await write.locator('.book-pages').count()) === 0, 'the page to give way to the editor');
    await app.close();
  }, 150_000);

  it('Step 7 exit: no page left that is not reachable from the new frame (the two rails, the Series list, Manage series and the profile)', async () => {
    const h = fs.mkdtempSync(path.join(tmp, 'frame-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'frame-data-'));
    const { app, shell } = await launch({ home: h, userData: ud });
    const call = <T,>(fn: string, ...args: unknown[]) => shell.evaluate(([f, a]) => { const [ns, name] = (f as string).split('.'); return (window as any).cadrel[ns!][name!](...(a as unknown[])); }, [fn, args] as const) as Promise<T>;
    const current = () => shell.evaluate(() => (window as any).cadrel.current()) as Promise<ShellPage>;
    const reached = new Set<ShellPage>();
    const railLabels = () => shell.locator('.rail-btn').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
    /** Clicks each rail button in turn and notes the page it leads to; stays in the same mode (a Series page or a Studio page) throughout. */
    const walkRail = async () => {
      for (const label of await railLabels()) {
        await shell.locator(`.rail-btn[aria-label="${label}"]`).click();
        await waitFor(async () => (await shell.locator('.rail-btn[aria-current="page"]').getAttribute('aria-label')) === label, `${label} shown`);
        reached.add(await current());
      }
    };
    const series = await call<{ id: string }>('manage.create', { name: 'Dragon Rider', kind: 'Series', template: null });
    await call('manage.create', { name: 'Book 1', parentId: series.id, kind: 'Book', template: null });

    // Outside a Series: the Studio's rail, then Manage series from the Series list.
    await shell.evaluate(() => (window as any).cadrel.navigate('home'));
    await walkRail();
    await shell.getByRole('button', { name: 'Series', exact: true }).click();
    await shell.getByRole('button', { name: 'Manage series' }).click();
    await waitFor(async () => (await current()) === 'projects', 'Manage series');
    reached.add('projects');
    expect(reached.has('profile')).toBe(true); // the avatar at the rail's foot

    // Inside one: opened from the Series list (its only Book is chosen for it in the header), the Series' own rail.
    await shell.getByRole('button', { name: 'Series', exact: true }).click();
    await shell.locator('.project-list li', { hasText: 'Dragon Rider' }).getByRole('button', { name: 'Dragon Rider' }).click();
    await shell.locator('.series-bar').waitFor();
    await shell.locator('.series-tabs').getByRole('tab', { name: 'Book 1', selected: true }).waitFor();
    await walkRail();
    // the foot (Inbox, Profile, Settings) leaves the Series; back in it, the way out is the header's Studio button
    await shell.evaluate(() => (window as any).cadrel.navigate('overview'));
    await shell.locator('.series-bar').getByRole('button', { name: /Studio/ }).click();
    await waitFor(async () => (await current()) === 'home', 'back at the Studio');
    // the main process reports the page before the window has drawn it: wait for the Series header to go rather than counting it at once
    await shell.locator('.series-bar').waitFor({ state: 'detached' });
    expect(await shell.locator('.series-bar').count()).toBe(0);

    // Read is on the rail only for a member of someone else's Studio (an owner has nobody to read): for an owner it is not a page at all.
    await shell.evaluate(() => (window as any).cadrel.navigate('read'));
    await waitFor(async () => (await current()) === 'write', 'Read refused for an owner');
    const missing = PAGES.filter((p) => p !== 'read' && !reached.has(p));
    expect(missing).toEqual([]);
    expect((PAGES as readonly string[]).includes('dashboard')).toBe(false);
    await app.close();
  }, 180_000);

  it('remembers the page it was on', async () => {
    const first = await launch();
    await first.shell.evaluate(() => (window as any).cadrel.navigate('finance'));
    await waitFor(async () => (await first.shell.locator('.rail-btn[aria-current="page"]').getAttribute('aria-label')) === 'Finance', 'Finance to open');
    await first.app.close();
    const second = await launch();
    await waitFor(async () => (await second.shell.locator('.rail-btn[aria-current="page"]').getAttribute('aria-label')) === 'Finance', 'Finance to be restored');
    await second.app.close();
  }, 90_000);

  it('Write\'s AI Kit and Market\'s Claude connection are the same single server', async () => {
    const { app, shell } = await launch();
    await shell.evaluate(() => (window as any).cadrel.navigate('write'));
    const write = await waitFor(() => moduleView(app, 'write'), 'the Write view');
    await write.getByRole('main', { name: 'Projects' }).waitFor();

    // Write: the AI server settings and the kit it saves for Claude Desktop.
    const server = await write.evaluate(() => (window as any).cadrelWrite.getAiServer());
    expect(server.args[0]).toMatch(/mcp\.mjs$/);
    const dest: string = await write.evaluate(() => (window as any).cadrelWrite.exportAiKit());
    expect(path.basename(dest)).toBe('Cadrel AI Kit');
    const files = fs.readdirSync(dest);
    expect(files).toEqual(expect.arrayContaining(['README.txt', 'cadrel.mcpb', 'connect-settings.txt', 'skills']));
    expect(files).not.toContain('cadrel-write.mcpb');
    const ext = unzipSync(fs.readFileSync(path.join(dest, 'cadrel.mcpb')));
    expect(JSON.parse(strFromU8(ext['manifest.json']!))).toMatchObject({ name: 'cadrel', display_name: 'Cadrel' });
    const launcher = strFromU8(ext['server/index.js']!);
    expect(launcher).toContain("label");
    expect(launcher).toMatch(/"name":"cadrel"/); // it answers Claude's handshake as the one server
    expect(launcher).toMatch(/mcp\.mjs/);
    expect(fs.readdirSync(path.join(dest, 'skills'))).toContain('cadrel-line-edit.zip');
    expect(fs.readFileSync(path.join(dest, 'connect-settings.txt'), 'utf8')).toContain('claude mcp add cadrel --');

    // Market: its own "connect to Claude" gives the same server under the same name.
    const market = await (async () => {
      await shell.evaluate(() => (window as any).cadrel.navigate('market'));
      return waitFor(() => moduleView(app, 'market'), 'the Market view');
    })();
    await market.getByRole('tab', { name: 'Queue' }).waitFor();
    const cfg = await market.evaluate(() => (window as any).cadrelMarket.mcpConfig());
    expect(JSON.parse(cfg.claudeDesktop).mcpServers).toHaveProperty('cadrel');
    expect(cfg.args[0]).toBe(server.args[0]);
    // like the kit, it names no Studio: the active-Studio file supplies the library (and the rest)
    expect(cfg.args).toContain('--active');
    expect(cfg.args).not.toContain('--library');
    expect(cfg.args).not.toContain('--root');
    const built = await market.evaluate(() => (window as any).cadrelMarket.installClaudeExtension());
    expect(path.basename(built.file)).toBe('Cadrel.mcpb');
    expect(JSON.parse(strFromU8(unzipSync(fs.readFileSync(built.file))['manifest.json']!))).toMatchObject({ name: 'cadrel' });
    await app.close();
  }, 120_000);

  it('Projects: a series with a book under it, a manuscript linked, a note on it; all of it survives a restart', async () => {
    const first = await launch();
    const { app, shell } = first;
    // A manuscript made in Write, to link.
    await shell.evaluate(() => (window as any).cadrel.navigate('write'));
    const write = await waitFor(() => moduleView(app, 'write'), 'the Write view');
    await write.getByRole('main', { name: 'Projects' }).waitFor();
    await write.evaluate(async () => {
      const api = (window as any).cadrelWrite;
      const cfg = await api.getProjectsConfig();
      await api.createProject('Dragon Rider 1', cfg.templates[0].id);
    });

    await shell.evaluate(() => (window as any).cadrel.navigate('projects'));
    await shell.getByText('Start with a series').waitFor();
    await shell.getByRole('button', { name: 'New series' }).click();
    await shell.getByRole('dialog').getByLabel('Name').fill('Dragon Rider');
    await shell.getByRole('dialog').getByPlaceholder(/Series, Book/).fill('Series');
    await shell.getByRole('button', { name: 'Create' }).click();
    await shell.getByRole('heading', { level: 2, name: 'Dragon Rider' }).waitFor();

    await shell.getByRole('button', { name: 'Add book' }).click();
    await shell.getByRole('dialog').getByLabel('Name').fill('Book 1');
    await shell.getByRole('dialog').getByPlaceholder(/Series, Book/).fill('Book');
    await shell.getByRole('button', { name: 'Create' }).click();
    await shell.getByRole('heading', { level: 2, name: 'Book 1' }).waitFor();
    expect(await shell.locator('.tree-row').allInnerTexts()).toEqual(['Dragon Rider', 'Book 1']);
    expect(await shell.locator('.crumbs').innerText()).toContain('Dragon Rider');

    // A duplicate name is refused with a message, not a crash.
    await shell.locator('.tree-row', { hasText: 'Dragon Rider' }).first().click();
    await shell.getByRole('button', { name: 'Add book' }).click();
    await shell.getByRole('dialog').getByLabel('Name').fill('book 1');
    await shell.getByRole('button', { name: 'Create' }).click();
    await shell.getByRole('alert').getByText(/already exists/).waitFor();
    await shell.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

    // Link the manuscript to the book, and the book's words roll up (the template manuscript is short, so just check the link and the picker).
    await shell.locator('.tree-row', { hasText: 'Book 1' }).click();
    await shell.getByLabel('Manuscript to attach').selectOption('Dragon Rider 1');
    await shell.getByRole('button', { name: 'Attach', exact: true }).click();
    await shell.locator('.links li', { hasText: 'Dragon Rider 1' }).waitFor();

    // Comparable titles and people are associated with the book too: a comp by its ASIN, and a role on this book only (which is how access is given).
    await shell.getByLabel('ASIN of the comparable title').fill('B0ABC12345');
    await shell.getByRole('button', { name: 'Add comp' }).click();
    await shell.locator('.links li', { hasText: 'B0ABC12345' }).waitFor();
    await shell.getByLabel('ASIN of the comparable title').fill('nope');
    await shell.getByRole('button', { name: 'Add comp' }).click();
    await shell.getByRole('alert').getByText(/not an ASIN/).waitFor();
    await shell.getByLabel('Person or team').selectOption({ index: 1 });
    await shell.getByLabel('Role on this project').selectOption({ label: 'Editor' });
    await shell.getByRole('button', { name: 'Give role' }).click();
    await shell.locator('.links li', { hasText: 'Editor' }).waitFor();

    // Projects are for the people assigned to them; the Owner sees every one, and the People page says so.
    await shell.evaluate(() => (window as any).cadrel.navigate('people'));
    await shell.getByText('Everything: the Owner and an Admin see all of them.').waitFor();
    await shell.evaluate(() => (window as any).cadrel.navigate('projects'));
    await shell.locator('.tree-row', { hasText: 'Book 1' }).click();

    // A note on the book appears on the series (its subprojects count) and on the Notes page.
    await shell.getByLabel('New note').fill('Check the dragon\'s age against book 2.');
    await shell.getByRole('button', { name: 'Add note' }).click();
    await shell.locator('.cn-note', { hasText: "dragon's age" }).waitFor();
    await shell.locator('.tree-row', { hasText: 'Dragon Rider' }).first().locator('.count').waitFor();
    await shell.evaluate(() => (window as any).cadrel.navigate('notes'));
    await shell.locator('.cn-note', { hasText: "dragon's age" }).waitFor();
    await app.close();

    const second = await launch();
    await second.shell.evaluate(() => (window as any).cadrel.navigate('projects'));
    await second.shell.locator('.tree-row', { hasText: 'Book 1' }).waitFor();
    await second.shell.locator('.tree-row', { hasText: 'Book 1' }).click();
    await second.shell.locator('.links li', { hasText: 'Dragon Rider 1' }).waitFor();
    await second.shell.locator('.cn-note', { hasText: "dragon's age" }).waitFor();
    await second.app.close();
  }, 150_000);

  it('Settings: one appearance setting recolours Home, Write and Market together', async () => {
    const { app, shell } = await launch();
    await shell.evaluate(() => (window as any).cadrel.navigate('write'));
    const write = await waitFor(() => moduleView(app, 'write'), 'the Write view');
    await writeSettled(write);
    await shell.evaluate(() => (window as any).cadrel.navigate('market'));
    const market = await waitFor(() => moduleView(app, 'market'), 'the Market view');
    await market.getByRole('tab', { name: 'Queue' }).waitFor();
    const css = (page: Page, v: string) => page.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim().toLowerCase(), v);
    const dark = (page: Page) => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches);

    // Playwright pins pages to a light colour scheme; let the app's own setting decide.
    for (const p of [shell, write, market]) await p.emulateMedia({ colorScheme: null });
    await shell.evaluate(() => (window as any).cadrel.navigate('settings'));
    await shell.getByRole('radio', { name: 'Light' }).click();
    await waitFor(async () => !(await dark(shell)) && !(await dark(write)) && !(await dark(market)), 'every page to be light');
    // Cadrel's own light palette reaches all three: paper for the page (Write's --bg) and the window tone behind it (Market's --bg).
    expect(await css(shell, '--bg')).toBe('#faf8f3');
    expect(await css(write, '--bg')).toBe('#faf8f3');
    expect(await css(market, '--bg')).toBe('#e8e4da');

    await shell.getByRole('radio', { name: 'Dark' }).click();
    await waitFor(async () => (await dark(shell)) && (await dark(write)) && (await dark(market)), `every page to be dark (${[await dark(shell), await dark(write), await dark(market)]})`);
    expect(await css(shell, '--bg')).toBe('#142531');
    expect(await css(market, '--accent')).toBe('#d1c7b8');

    // A changed accent colour reaches all of them.
    // (the form opened on the light theme, since the page was light when it was drawn)
    await shell.getByRole('tab', { name: /Dark theme/ }).click();
    const accent = shell.getByLabel('Accent hex value');
    await accent.fill('#2a7f62');
    await waitFor(async () => (await css(write, '--accent')) === '#2a7f62' && (await css(market, '--accent')) === '#2a7f62' && (await css(shell, '--accent')) === '#2a7f62', `the accent to reach every page (${[await css(shell, '--accent'), await css(write, '--accent'), await css(market, '--accent')]})`);
    // Write's own Settings says where the colours are set, instead of offering a second place.
    await app.close();

    // And it is still dark with that accent after a restart.
    const again = await launch();
    await again.shell.emulateMedia({ colorScheme: null });
    await waitFor(async () => (await dark(again.shell)) && (await css(again.shell, '--accent')) === '#2a7f62', 'the choice to be remembered');
    await again.app.close();
  }, 150_000);

  it('Market: a Notes button beside a category uses the same Notes as everywhere, and the note shows up in the shell', async () => {
    // A captured bestseller list, so Market has a category to write on.
    const fixture = path.resolve(PKG, '../../fixtures/amazon-com/bestsellers-kindle-humorous-fantasy.html.gz');
    const lib = Library.open(path.join(tmp, 'library'));
    lib.ingest({ kind: 'list', url: 'https://www.amazon.com/zgbs/digital-text/11650864011', html: zlib.gunzipSync(fs.readFileSync(fixture)).toString('utf8'), capturedAt: '2026-10-17T00:00:00Z' } as never);
    lib.close();

    const { app, shell } = await launch();
    await shell.evaluate(() => (window as any).cadrel.navigate('market'));
    const market = await waitFor(() => moduleView(app, 'market'), 'the Market view');
    // Market is global: every category shows, whatever Series is open.
    await market.getByRole('tab', { name: 'Queue' }).waitFor();
    await market.getByRole('tab', { name: 'Analysis' }).click();
    await market.getByRole('button', { name: /^Notes/ }).click();
    const box = market.getByRole('dialog', { name: /Notes on/ });
    await box.getByLabel('New note').fill('Prices in this category look thin.');
    await box.getByLabel('Topic').fill('pricing');
    await box.getByRole('button', { name: 'Add note' }).click();
    await box.locator('.cn-note', { hasText: 'look thin' }).waitFor();
    await market.keyboard.press('Escape');
    await market.getByRole('button', { name: /^Notes/ }).locator('.cn-count').waitFor();

    // A note on a category that is saved to no Series is the Studio's: it is in the shared Notes store (with its topic), and no Series' Notes page shows it.
    await waitFor(async () => (await shell.evaluate(() => (window as any).cadrel.studio.state())).notes.some((n: any) => /look thin/.test(n.body) && /pricing/.test(JSON.stringify(n))), 'the note in the shared store');

    // Link the category to a project: the note now belongs to it.
    const key = await market.evaluate(async () => (await (window as any).cadrelMarket.categories())[0].key);
    await shell.evaluate(async (k) => {
      const s = (window as any).cadrel.studio;
      const p = await s.createProject({ name: 'Humorous fantasy line' });
      await s.link(p.id, 'market', k);
    }, key);
    // (a note already written stays where it was written; a new one on a linked record goes to its project)
    await market.getByRole('button', { name: /^Notes/ }).click();
    await market.getByRole('dialog').getByLabel('New note').fill('Second note, now linked.');
    await market.getByRole('dialog').getByRole('button', { name: 'Add note' }).click();
    await market.getByRole('dialog').locator('.cn-note', { hasText: 'Second note' }).waitFor();
    await shell.evaluate(() => (window as any).cadrel.navigate('projects'));
    await shell.locator('.tree-row', { hasText: 'Humorous fantasy line' }).click();
    await shell.locator('.cn-note', { hasText: 'Second note' }).waitFor();

    // A page can only change notes on its own records: Write's view may not use Market's channels.
    const refused = await app.evaluate(async ({ ipcMain, BrowserWindow }) => {
      const h = (ipcMain as any)._invokeHandlers.get('host:notes:list');
      try {
        await h({ sender: BrowserWindow.getAllWindows()[0]!.webContents }, { kind: 'category', id: 'x' });
        return false;
      } catch {
        return true;
      }
    });
    expect(refused).toBe(true);
    await app.close();
  }, 120_000);

  it('Profile: the user object holds the name, pen names and attached files, and its name goes on notes everywhere', async () => {
    const doc = path.join(tmp, 'Author bio.txt');
    fs.writeFileSync(doc, 'Blake writes fantasy.');
    const first = await launch();
    const { app, shell } = first;
    await shell.evaluate(() => (window as any).cadrel.navigate('profile'));
    await shell.getByLabel('Name', { exact: true }).fill('Blake Ashford');
    await shell.getByLabel('Pen names').fill('Ashe Wilder, Loric Thorne');
    await shell.getByLabel('Email').fill('not an email');
    await shell.getByRole('button', { name: 'Save' }).click();
    await shell.getByRole('alert').getByText(/email/).waitFor();
    await shell.getByLabel('Email').fill('blake@example.com');
    await shell.getByRole('button', { name: 'Save' }).click();
    await shell.getByRole('status').getByText('Saved').waitFor();

    // Attach files as the page would after a drop (the native picker cannot be driven): a document and a picture.
    const attach = (p: string) =>
      app.evaluate(async ({ ipcMain, BrowserWindow }, file) => {
        const h = (ipcMain as any)._invokeHandlers.get('shell:user:attachPaths');
        return h({ sender: BrowserWindow.getAllWindows()[0]!.webContents }, [file]);
      }, p);
    await attach(doc);
    await attach(path.join(PKG, 'build', 'icon.png'));
    await shell.locator('.attachments li', { hasText: 'Author bio.txt' }).waitFor();
    const pic = shell.locator('.attachments li', { hasText: 'icon.png' });
    await pic.waitFor();
    expect(await shell.locator('.attachments li', { hasText: 'Author bio.txt' }).getByRole('button', { name: 'Use as photo' }).count()).toBe(0); // only pictures can be the photo
    await shell.getByLabel('Note on Author bio.txt').fill('Short bio for covers');
    await shell.getByLabel('Note on Author bio.txt').blur();
    await pic.getByRole('button', { name: 'Use as photo' }).click();
    await shell.locator('.rail .avatar img').waitFor(); // the photo is in the rail, with no restart

    // Clicking the picture chooses a photo; the chosen picture is kept with the person's files. (The native picker cannot be driven,
    // so the main process answers it with a file.)
    const photo = path.join(tmp, 'My face.png');
    fs.copyFileSync(path.join(PKG, 'build', 'icon.png'), photo);
    await app.evaluate(({ dialog }, f) => {
      (dialog as any).showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
    }, photo);
    await shell.getByRole('button', { name: 'Choose your photo' }).first().click();
    const mine = shell.locator('.attachments li', { hasText: 'My face.png' });
    await mine.waitFor();
    await mine.getByText('your photo').waitFor();
    expect(await mine.getByLabel('Note on My face.png').inputValue()).toBe('My photo');

    // A file can be downloaded: a copy is saved where the person says, and the stored one stays.
    const saved = path.join(tmp, 'downloaded bio.txt');
    await app.evaluate(({ dialog }, f) => {
      (dialog as any).showSaveDialog = async () => ({ canceled: false, filePath: f });
    }, saved);
    await shell.locator('.attachments li', { hasText: 'Author bio.txt' }).getByRole('button', { name: 'Download' }).click();
    await waitFor(() => fs.existsSync(saved), 'the downloaded copy');
    expect(fs.readFileSync(saved, 'utf8')).toBe('Blake writes fantasy.');

    // The assistant opt-out is per file: on by default, and only that file is hidden. There is no global switch.
    expect(await shell.getByLabel('Let the AI assistant see and read my attached files').count()).toBe(0);
    const fileSwitch = shell.locator('.attachments li', { hasText: 'Author bio.txt' }).getByLabel('AI can read');
    expect(await fileSwitch.isChecked()).toBe(true);
    expect(await pic.getByLabel('AI can read').isChecked()).toBe(true);
    await fileSwitch.click();
    await waitFor(async () => !(await fileSwitch.isChecked()), 'the file to be hidden from the assistant');
    expect(await pic.getByLabel('AI can read').isChecked()).toBe(true); // the other file is untouched

    // The name is what notes are written under, in the shell and in Market.
    await shell.evaluate(() => (window as any).cadrel.navigate('notes'));
    await shell.getByLabel('New note').fill('Written as me.');
    await shell.getByRole('button', { name: 'Add note' }).click();
    await shell.locator('.cn-note', { hasText: 'Written as me.' }).locator('.cn-meta strong', { hasText: 'Blake Ashford' }).waitFor();
    await app.close();

    // Everything is still there after a restart; the attached file's content is a copy under Cadrel's folder, the original untouched.
    const second = await launch();
    await second.shell.evaluate(() => (window as any).cadrel.navigate('profile'));
    await second.shell.getByLabel('Name', { exact: true }).waitFor();
    expect(await second.shell.getByLabel('Name', { exact: true }).inputValue()).toBe('Blake Ashford');
    expect(await second.shell.getByLabel('Pen names').inputValue()).toBe('Ashe Wilder, Loric Thorne');
    expect(await second.shell.getByLabel('Note on Author bio.txt').inputValue()).toBe('Short bio for covers');
    expect(await second.shell.locator('.attachments li', { hasText: 'Author bio.txt' }).getByLabel('AI can read').isChecked()).toBe(false);
    await second.shell.locator('.rail .avatar img').waitFor();
    expect(fs.readFileSync(doc, 'utf8')).toBe('Blake writes fantasy.');
    const stored = fs.readdirSync(path.join(userData, 'studios', 'local', 'user', 'attachments'));
    expect(stored).toHaveLength(3);
    // Only the shell's own page may use the user bridge.
    const refused = await second.app.evaluate(async ({ ipcMain, BrowserWindow }) => {
      const h = (ipcMain as any)._invokeHandlers.get('shell:user:get');
      const other = BrowserWindow.getAllWindows()[0]!.contentView.children[0] as any;
      try {
        await h({ sender: other?.webContents ?? {} });
        return false;
      } catch {
        return true;
      }
    });
    expect(refused).toBe(true);
    await second.app.close();
  }, 120_000);

  it('Write: inside Cadrel, Export and Book Details lead to the Format page; with nothing open, Ctrl+E says why rather than picking a file', async () => {
    const { app, shell } = await launch();
    // Projects are made on the Projects page; Write only opens them.
    await shell.evaluate(() => (window as any).cadrel.navigate('projects'));
    await shell.getByRole('button', { name: 'New series' }).click();
    await shell.getByRole('dialog').getByLabel('Name').fill('Export Test');
    await shell.getByRole('dialog').getByLabel('Manuscript folder').selectOption('novel');
    await shell.getByRole('button', { name: 'Create' }).click();
    await shell.getByRole('button', { name: 'Open in Write' }).click();
    const write = await waitFor(() => moduleView(app, 'write'), 'the Write view');
    expect(await write.getByRole('button', { name: /New Project/ }).count()).toBe(0);
    await write.getByRole('treeitem', { name: /Manuscript/ }).click();
    const draft = write.getByRole('treeitem', { name: /Draft\.md/ });
    await draft.waitFor();
    await write.locator('.toolbar, header').first().waitFor();
    const page = () => shell.evaluate(() => (window as any).cadrel.current()) as Promise<string>;
    const mode = () => write.evaluate(() => (window as any).cadrelWrite.getMode()) as Promise<string>;

    // Nothing is open: the toolbar's Export is off, and Ctrl+E says why rather than picking a file.
    expect(await write.getByRole('button', { name: 'Export…' }).isDisabled()).toBe(true);
    await write.keyboard.press('Control+e');
    await write.getByText(/Open the file you want to export/).waitFor();

    // Right-click a file: Export… and Book Details… are there, there is no "Mark for Export", and each goes to Format, not a dialog of Write's own.
    for (const item of ['Export…', 'Book Details…']) {
      await draft.click({ button: 'right' });
      const menu = write.getByRole('menu');
      await menu.getByRole('menuitem', { name: item }).waitFor();
      expect(await menu.getByRole('menuitem', { name: /Mark for Export|Unmark/ }).count()).toBe(0);
      await menu.getByRole('menuitem', { name: item }).click();
      await waitFor(async () => (await page()) === 'format' && (await mode()) === 'format', `${item} going to Format`);
      expect(await write.getByRole('dialog', { name: /Export|Book Details/ }).count()).toBe(0);
      await shell.evaluate(() => (window as any).cadrel.navigate('write'));
      await waitFor(async () => (await mode()) === 'write', 'Write again');
    }

    // From the open file: Ctrl+E goes to Format too.
    await draft.click();
    await write.getByRole('button', { name: 'Export…' }).waitFor();
    await write.keyboard.press('Control+e');
    await waitFor(async () => (await page()) === 'format', 'Ctrl+E going to Format');
    await app.close();
  }, 120_000);

  it('The Cadrel folder: each Studio has Projects, Write and Market inside a folder of its name; they can be placed separately, and the Cadrel folder moves at the next start', async () => {
    const h = path.join(tmp, 'fresh-home');
    const ud = path.join(tmp, 'fresh-userdata');
    fs.mkdirSync(h, { recursive: true });
    const first = await launch({ home: h, userData: ud });
    let { app, shell } = first;

    // Nothing was set up, yet the Studio has its places under <home>/Cadrel/<Studio>.
    await shell.evaluate(() => (window as any).cadrel.navigate('settings'));
    await shell.locator('.kv dd', { hasText: path.join(h, 'Cadrel') }).first().waitFor();
    for (const d of ['Projects', 'Write', 'Market']) expect(fs.existsSync(path.join(h, 'Cadrel', 'My Studio', d))).toBe(true);
    expect(await shell.getByText('chosen separately').count()).toBe(0);

    // Write shows its projects straight away (no welcome dialog), and Market is already working on its library.
    await shell.evaluate(() => (window as any).cadrel.navigate('write'));
    const write = await waitFor(() => moduleView(app, 'write'), 'the Write view');
    await write.getByRole('main', { name: 'Projects' }).waitFor();
    expect(await write.getByText('Welcome to Cadrel Write').count()).toBe(0);
    await shell.evaluate(() => (window as any).cadrel.navigate('market'));
    const market = await waitFor(() => moduleView(app, 'market'), 'the Market view');
    await market.getByRole('tab', { name: 'Queue' }).waitFor();
    expect(JSON.parse(fs.readFileSync(path.join(ud, 'studios', 'local', 'market', 'config.json'), 'utf8')).libraryRoot).toBe(path.join(h, 'Cadrel', 'My Studio', 'Market'));

    // Projects can be put somewhere of its own, with its contents.
    fs.mkdirSync(path.join(h, 'Cadrel', 'My Studio', 'Projects', 'Moving Book', '.cadrel'), { recursive: true });
    fs.writeFileSync(path.join(h, 'Cadrel', 'My Studio', 'Projects', 'Moving Book', '.cadrel', 'project.json'), JSON.stringify({ version: 1, id: 'p1', name: 'Moving Book' }));
    fs.writeFileSync(path.join(h, 'Cadrel', 'My Studio', 'Projects', 'Moving Book', 'Draft.md'), '# One\n');
    const mine = path.join(tmp, 'my-projects');
    await app.evaluate(({ dialog }, d) => {
      (dialog as any).showOpenDialog = async () => ({ canceled: false, filePaths: [d] });
    }, mine);
    await shell.evaluate(() => (window as any).cadrel.navigate('settings'));
    await shell.getByRole('button', { name: 'Change Projects' }).click();
    await shell.locator('.kv dd', { hasText: mine }).first().waitFor();
    await shell.getByText('chosen separately').first().waitFor();
    expect(fs.readFileSync(path.join(mine, 'Moving Book', 'Draft.md'), 'utf8')).toBe('# One\n');
    // the settings file is written a moment after the screen updates
    await expect.poll(() => { try { return JSON.parse(fs.readFileSync(path.join(ud, 'studios', 'local', 'settings.json'), 'utf8')).projectsFolder; } catch { return undefined; } }, { timeout: 10_000 }).toBe(mine);

    // The AI server is pinned to this Studio: it looks only where the app says, never at another Studio's folders.
    const { rootCandidates } = await import('@cadrel/write/mcp/root');
    const { nodeFs } = await import('@cadrel/write/electron/nodeFs');
    await shell.evaluate(() => (window as any).cadrel.navigate('assistants'));
    await shell.getByRole('tab', { name: 'Claude Code' }).click();
    const snippet = await shell.locator('pre.snippet:not(.cowork-prompt)').innerText();
    // The configuration names no Studio, only the file the app keeps for the active one; that file is what pins the server to this Studio.
    const activeFile = path.join(ud, 'mcp-active.json');
    expect(snippet).toContain(`--active ${activeFile}`);
    expect(snippet).not.toContain('--root');
    const active = JSON.parse(fs.readFileSync(activeFile, 'utf8')) as { studio: string; args: string[] };
    expect(active.studio).toBe('My Studio');
    const arg = (n: string) => active.args[active.args.indexOf(n) + 1];
    expect(arg('--root')).toBe(mine);
    expect(arg('--studio')).toBe(path.join(ud, 'studios', 'local', 'studio.json'));
    expect(arg('--library')).toBe(path.join(h, 'Cadrel', 'My Studio', 'Market'));
    void rootCandidates; void nodeFs;

    // The Cadrel folder moves at the next start: it is only requested now, and nothing has moved yet.
    const other = path.join(tmp, 'other-drive');
    fs.mkdirSync(other);
    await app.evaluate(({ dialog }, d) => {
      (dialog as any).showOpenDialog = async () => ({ canceled: false, filePaths: [d] });
    }, other);
    await shell.evaluate(() => (window as any).cadrel.navigate('settings'));
    await shell.getByRole('button', { name: 'Change Cadrel folder' }).click();
    await shell.getByText(/will move to/).waitFor();
    expect(fs.existsSync(path.join(h, 'Cadrel', 'My Studio', 'Market'))).toBe(true);
    await shell.getByRole('button', { name: 'Restart now' }).click();
    await app.waitForEvent('close').catch(() => undefined);

    ({ app, shell } = await launch({ home: h, userData: ud }));
    await shell.evaluate(() => (window as any).cadrel.navigate('settings'));
    await shell.locator('.kv dd', { hasText: path.join(other, 'Cadrel') }).first().waitFor();
    expect(fs.existsSync(path.join(h, 'Cadrel'))).toBe(false);
    expect(fs.existsSync(path.join(other, 'Cadrel', 'My Studio', 'Market', 'scout.db'))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(ud, 'studios', 'local', 'market', 'config.json'), 'utf8')).libraryRoot).toBe(path.join(other, 'Cadrel', 'My Studio', 'Market'));
    expect(JSON.parse(fs.readFileSync(path.join(ud, 'shell.json'), 'utf8')).cadrelFolder).toBe(path.join(other, 'Cadrel'));
    // Projects was placed separately, so the move left it where it was.
    expect(fs.existsSync(path.join(mine, 'Moving Book', 'Draft.md'))).toBe(true);
    await shell.getByRole('button', { name: 'Use the default for Projects' }).click();
    await shell.locator('.kv dd', { hasText: path.join(other, 'Cadrel', 'My Studio', 'Projects') }).first().waitFor();
    expect(fs.existsSync(path.join(other, 'Cadrel', 'My Studio', 'Projects', 'Moving Book', 'Draft.md'))).toBe(true);
    await app.close();
  }, 120_000);

  it('Projects manages the project folders: create from a template, rename, archive, delete; Write only opens them', async () => {
    const { app, shell } = await launch({ userData: path.join(tmp, 'manage-userdata'), home: path.join(tmp, 'manage-home') });
    await shell.evaluate(() => (window as any).cadrel.navigate('projects'));
    await shell.getByRole('button', { name: 'New series' }).click();
    await shell.getByRole('dialog').getByLabel('Name').fill('Managed Book');
    await shell.getByRole('dialog').getByLabel('Manuscript folder').selectOption('novel');
    await shell.getByRole('button', { name: 'Create' }).click();
    await shell.getByRole('heading', { level: 2, name: 'Managed Book' }).waitFor();
    await shell.getByText(/made from/).waitFor();

    await shell.getByRole('button', { name: 'Rename', exact: true }).click();
    await shell.getByRole('dialog').getByLabel('Name').fill('Renamed Book');
    await shell.getByRole('button', { name: 'Rename', exact: true }).last().click();
    await shell.getByRole('heading', { level: 2, name: 'Renamed Book' }).waitFor();

    await shell.getByRole('button', { name: 'Archive', exact: true }).click();
    await shell.getByRole('button', { name: 'Restore', exact: true }).waitFor();
    await shell.getByRole('button', { name: 'Restore', exact: true }).click();

    // Write lists it, offers no way to create, rename or delete it, and opens it.
    await shell.evaluate(() => (window as any).cadrel.navigate('write'));
    const write = await waitFor(() => moduleView(app, 'write'), 'the Write view');
    await waitFor(async () => (await write.locator('.switcher-name').allInnerTexts())[0] === 'Renamed Book', 'Write to open it');
    expect(await write.getByRole('button', { name: /New Project/ }).count()).toBe(0);
    await write.locator('.switcher-btn').click();
    const menu = write.getByRole('menu');
    await menu.waitFor();
    for (const gone of ['All projects…', 'New project…', 'Open folder…']) expect(await menu.getByRole('menuitem', { name: gone }).count()).toBe(0);
    await write.keyboard.press('Escape');

    await shell.evaluate(() => (window as any).cadrel.navigate('projects'));
    await shell.getByRole('button', { name: 'Delete…' }).click();
    await shell.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await shell.locator('.tree-row', { hasText: 'Renamed Book' }).waitFor({ state: 'detached' });
    await app.close();
  }, 120_000);

  it('Admin: templates are central. Edited on the Admin page, used by Projects, not editable in Write', async () => {
    const { app, shell } = await launch();
    await shell.evaluate(() => (window as any).cadrel.navigate('admin'));
    await shell.locator('#a-templates').waitFor();
    // Make a new template with a name of its own and save it.
    await shell.getByRole('button', { name: 'New', exact: true }).click();
    await shell.getByLabel('Template name').fill('Serial Fiction');
    await shell.getByRole('button', { name: 'Save templates' }).click();
    await shell.getByText(/Saved\. New projects use these templates/).waitFor();

    // Projects offers it, and the folder it makes is in the Projects folder.
    await shell.evaluate(() => (window as any).cadrel.navigate('projects'));
    await shell.getByRole('button', { name: 'New series' }).click();
    await shell.getByRole('dialog').getByLabel('Name').fill('Serial One');
    await shell.getByRole('dialog').getByLabel('Manuscript folder').selectOption({ label: /Serial Fiction/ as never }).catch(async () => {
      const value = await shell.getByRole('dialog').getByLabel('Manuscript folder').locator('option', { hasText: 'Serial Fiction' }).getAttribute('value');
      await shell.getByRole('dialog').getByLabel('Manuscript folder').selectOption(value!);
    });
    await shell.getByRole('button', { name: 'Create' }).click();
    await shell.getByText(/made from Serial Fiction/).waitFor();
    expect(fs.existsSync(path.join(home, 'Cadrel', 'My Studio', 'Projects', 'Serial One', '.cadrel', 'project.json'))).toBe(true);

    // Write has no templates of its own: no Projects/Templates tab in its settings.
    await shell.evaluate(() => (window as any).cadrel.navigate('write'));
    const write = await waitFor(() => moduleView(app, 'write'), 'the Write view');
    await write.locator('.switcher-name').first().waitFor();
    expect(await write.evaluate(() => (window as any).cadrelWrite.getProjectsConfig().then((c: any) => c.templates.some((t: any) => t.name === 'Serial Fiction')))).toBe(true);
    await write.keyboard.press('Control+,');
    await write.getByRole('dialog', { name: /Settings/ }).waitFor().catch(() => undefined);
    expect(await write.getByRole('tab', { name: /^(Projects|Templates)$/ }).count()).toBe(0);

    // A member (not an owner or admin) neither sees Admin nor can change templates.
    await app.close();
    const ud = path.join(tmp, 'member-userdata');
    fs.mkdirSync(ud, { recursive: true });
    fs.writeFileSync(path.join(ud, 'shell.json'), JSON.stringify({ page: 'admin' }));
    fs.writeFileSync(path.join(ud, 'studios.json'), JSON.stringify({ activeId: 'sinvited', studios: [{ id: 'sinvited', name: 'Their Studio', role: 'member', status: 'ready', memberRole: 'author', url: 'http://127.0.0.1:1/w/x', fingerprint: '0123-4567-89AB-CDEF' }] }));
    const m = await launch({ userData: ud });
    expect(await m.shell.locator('.rail-btn').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).not.toContain('Templates');
    expect(await m.shell.evaluate(() => (window as any).cadrel.admin.save({ templates: [], defaultTemplateId: '' }).then(() => 'saved', (e: Error) => e.message))).toMatch(/Only an administrator/);
    await m.app.close();
  }, 120_000);

  it('Admin: the production template gives each Book phase its stage, and the Workflow Builder is under it as an advanced option', async () => {
    const h = fs.mkdtempSync(path.join(tmp, 'phase-stage-home-'));
    const ud = fs.mkdtempSync(path.join(tmp, 'phase-stage-data-'));
    const { app, shell } = await launch({ home: h, userData: ud });
    await shell.evaluate(() => (window as any).cadrel.navigate('admin'));
    const editor = shell.locator('section.prod-template');
    await editor.getByRole('heading', { name: 'Production template' }).waitFor();
    // the Book level (the default) lists a stage for each phase and for a finished Book, the shipped workflow's
    expect(await editor.getByLabel('Stage during Write').inputValue()).toBe('drafting');
    expect(await editor.getByLabel('Stage during Edit').inputValue()).toBe('revising');
    expect(await editor.getByLabel('Stage when every phase is done').inputValue()).toBe('published');
    // the builder is no longer a card of its own on Admin: it is folded under the template
    expect(await shell.locator('.admin > section.workflow-builder').count()).toBe(0);
    await editor.getByText('Advanced: stages and workflows').click();
    await editor.locator('.prod-advanced').getByRole('heading', { name: 'Workflows' }).waitFor();
    // a change is saved as a new version and comes back
    await editor.getByLabel('Stage during Edit').selectOption('editing');
    await editor.getByRole('button', { name: 'Save as a new version' }).click();
    await editor.getByText(/Saved as a new version/).waitFor();
    const t = await shell.evaluate(() => (window as any).cadrel.work.productionTemplate()) as { version: number; bookPhases: { key: string; stage?: string }[]; doneStage?: string };
    expect(t.version).toBe(1);
    expect(t.bookPhases.find((p) => p.key === 'edit')?.stage).toBe('editing');
    expect(t.doneStage).toBe('published');
    await app.close();
  }, 120_000);

  it('Extensions: the kit and the Claude extension download from one page, and the settings can be copied', async () => {
    const { app, shell } = await launch();
    await shell.evaluate(() => (window as any).cadrel.navigate('assistants'));
    await shell.getByRole('heading', { name: 'Download' }).waitFor();
    await shell.getByRole('button', { name: 'Download the AI Kit' }).click();
    const saved = shell.getByRole('status').filter({ hasText: /Saved to .*Cadrel AI Kit/ });
    await saved.waitFor();
    const kit = (await saved.innerText()).match(/Saved to (.*Cadrel AI Kit)\./)![1]!;
    expect(fs.readdirSync(kit)).toEqual(expect.arrayContaining(['README.txt', 'cadrel.mcpb', 'skills']));
    await shell.getByRole('button', { name: 'Download the Claude Desktop extension' }).click();
    const ext = shell.getByRole('status').filter({ hasText: /Saved .*Cadrel\.mcpb/ });
    await ext.waitFor();
    expect(fs.existsSync((await ext.innerText()).match(/Saved (.*Cadrel\.mcpb)\./)![1]!)).toBe(true);
    // The hand setup names the one server; the assistant reads the Projects folder.
    await shell.getByRole('tab', { name: 'Claude Code' }).click();
    expect(await shell.locator('pre.snippet:not(.cowork-prompt)').innerText()).toMatch(/claude mcp add cadrel/);
    await shell.getByText(path.join(home, 'Cadrel', 'My Studio', 'Projects')).first().waitFor();
    // Online access stays off until turned on.
    await shell.getByRole('heading', { name: /Online apps/ }).waitFor();
    expect(await shell.getByText('Access token', { exact: true }).count()).toBe(0);
    // The old places are gone: Market's own settings point here instead.
    await shell.evaluate(() => (window as any).cadrel.navigate('market'));
    const market = await waitFor(() => moduleView(app, 'market'), 'the Market view');
    await market.getByRole('tab', { name: 'Settings' }).click();
    await market.getByLabel('AI assistants').waitFor();
    expect(await market.getByRole('button', { name: 'Install in Claude Desktop' }).count()).toBe(0);
    await app.close();
  }, 120_000);

  it('Updates: a development build is offered development releases only, with a note and an Update button', async () => {
    const rel = (tag: string, pre: boolean) => ({ tag_name: tag, prerelease: pre, draft: false, html_url: `https://github.com/blaashford-ux/cadrel/releases/tag/${tag}`, body: `Notes for ${tag}`, assets: [{ name: `Cadrel-Setup-${tag}.exe`, browser_download_url: `https://github.com/blaashford-ux/cadrel/releases/download/${tag}/Cadrel-Setup-${tag}.exe`, size: 10 }] });
    const file = path.join(tmp, 'releases.json');
    fs.writeFileSync(file, JSON.stringify([rel('v0.9.0', false), rel('v0.2.0-dev.20', true), rel('v0.2.0-dev.7', true)]));
    const { app, shell } = await launch({ env: { CADREL_TEST_RELEASES: file, CADREL_TEST_VERSION: '0.2.0-dev.7' } });
    // It looks by itself shortly after starting, and the rail says so.
    await shell.locator('.rail-dot').waitFor();
    await shell.evaluate(() => (window as any).cadrel.navigate('settings'));
    await shell.getByText(/development build: updates come from development releases only/).waitFor();
    await shell.getByRole('button', { name: 'Check for updates' }).click();
    await shell.getByText('Version 0.2.0-dev.20 is available.').waitFor(); // not 0.9.0
    await shell.getByText('What changed').click();
    await shell.getByText('Notes for v0.2.0-dev.20').waitFor();
    // Windows installs; elsewhere there is no installer button, only the release page.
    const canInstall = process.platform === 'win32';
    expect(await shell.getByRole('button', { name: 'Update to 0.2.0-dev.20' }).count()).toBe(canInstall ? 1 : 0);
    await app.close();

    // Up to date: no note, no dot.
    fs.writeFileSync(file, JSON.stringify([rel('v0.2.0-dev.7', true)]));
    const again = await launch({ env: { CADREL_TEST_RELEASES: file, CADREL_TEST_VERSION: '0.2.0-dev.7' } });
    await again.shell.evaluate(() => (window as any).cadrel.navigate('settings'));
    await again.shell.getByRole('button', { name: 'Check for updates' }).click();
    await again.shell.getByText(/Cadrel is up to date/).waitFor();
    expect(await again.shell.locator('.rail-dot').count()).toBe(0);
    await again.app.close();
  }, 120_000);

  it('Studios: the Studio Manager is off until enabled; it checks Cloudflare details; a Studio that is not built is not connected, on every page', async () => {
    const ud = path.join(tmp, 'studios-userdata');
    const h = path.join(tmp, 'studios-home');
    let { app, shell } = await launch({ userData: ud, home: h });

    // Everyone gets a Studio menu on Home; with one Studio it names it.
    const switcher = () => shell.getByLabel('Studio', { exact: true });
    await switcher().waitFor();
    expect(await switcher().locator('option').allInnerTexts()).toEqual(['My Studio']);

    // Settings → Server: the Studio Manager starts switched off, and one press turns it on.
    await shell.evaluate(() => (window as any).cadrel.navigate('settings'));
    await shell.getByRole('heading', { name: 'Studio Manager' }).waitFor();
    expect(await shell.getByLabel('New Studio name').count()).toBe(0);
    await shell.getByRole('button', { name: 'Enable Studio Manager' }).click();
    await shell.getByLabel('New Studio name').fill('Acme Books');
    await shell.getByRole('button', { name: 'Create Studio' }).click();
    const detail = shell.getByRole('region', { name: 'Acme Books settings' });
    await detail.waitFor();
    await detail.getByText('Acme Books', { exact: true }).first().waitFor(); // its folder

    // Provision: bad details are refused in words, before anything is sent.
    await detail.getByLabel('Account ID').fill('not-an-id');
    await detail.getByLabel('API token').fill('cf-token-0123456789abcdefghijklmnopqrstuv');
    await detail.getByRole('button', { name: 'Provision', exact: true }).click();
    await shell.getByRole('alert').filter({ hasText: /account ID is 32/ }).waitFor();
    expect(await detail.getByRole('button', { name: 'Create invitation' }).count()).toBe(0); // people come once it is built
    expect(fs.readFileSync(path.join(ud, 'studios.json'), 'utf8')).not.toContain('cf-token');

    // Switching restarts Cadrel into the other Studio's folders, and an unbuilt Studio explains itself on every page.
    await shell.evaluate(() => (window as any).cadrel.navigate('home'));
    await switcher().selectOption({ label: 'Acme Books' });
    await app.waitForEvent('close');
    ({ app, shell } = await launch({ userData: ud, home: h }));
    await shell.getByRole('heading', { name: 'Acme Books is not connected yet' }).waitFor();
    expect(await shell.getByText('Your series').count()).toBe(0);
    for (const p of ['projects', 'notes', 'write', 'market']) {
      await shell.evaluate((to) => (window as any).cadrel.navigate(to), p);
      await shell.getByRole('heading', { name: 'Acme Books is not connected yet' }).waitFor();
    }
    expect((await views(app)).every((v) => !v.visible)).toBe(true);

    // Remove it from this computer: back to My Studio at the next start.
    await shell.evaluate(() => (window as any).cadrel.navigate('settings'));
    await shell.getByRole('button', { name: 'Acme Books' }).click();
    await shell.getByRole('button', { name: 'Remove from this computer…' }).click();
    await shell.getByRole('button', { name: 'Remove', exact: true }).click();
    await shell.evaluate(() => (window as any).cadrel.navigate('home'));
    await shell.getByText('Your series').waitFor();
    await app.close();
  }, 120_000);

  it('Studios: build one in Cloudflare, keep the token, invite someone who joins from another computer, and keep every Studio’s data apart', async () => {
    const cf = await serveFakeCloudflare();
    try {
      const udA = path.join(tmp, 'owner-userdata');
      const hA = path.join(tmp, 'owner-home');
      const env = { CADREL_TEST_CF: cf.url };
      let { app, shell } = await launch({ userData: udA, home: hA, env });

      // Something in My Studio, to show it does not appear in the other one.
      await shell.evaluate(() => (window as any).cadrel.studio.createProject({ name: 'Secret Series', kind: 'Series' }));

      await shell.evaluate(() => (window as any).cadrel.navigate('settings'));
      await shell.getByRole('button', { name: 'Enable Studio Manager' }).click();
      await shell.getByLabel('New Studio name').fill('Acme Books');
      await shell.getByRole('button', { name: 'Create Studio' }).click();
      const detail = shell.getByRole('region', { name: 'Acme Books settings' });
      await detail.getByLabel('Account ID').fill(ACCOUNT);
      await detail.getByLabel('API token').fill(TOKEN);
      await detail.getByLabel(/Keep this token on this computer/).check();
      await detail.getByRole('button', { name: 'Provision', exact: true }).click();

      // Built: it has an address, the Worker holds the owner's key, and the token is kept for upgrades (and can be forgotten).
      await detail.getByText('Ready', { exact: true }).waitFor();
      await detail.getByText(/\/w\/cadrel-studio-/).waitFor();
      expect(cf.workers.size).toBe(1);
      expect(cf.db.size).toBe(1);
      const id = fs.readdirSync(path.join(udA, 'studios')).find((d) => d !== 'local')!;
      expect(fs.existsSync(path.join(udA, 'studios', id, 'secrets', 'cf-token.bin'))).toBe(true);
      expect(fs.existsSync(path.join(udA, 'studios', id, 'secrets', 'studio-key.bin'))).toBe(true);
      await detail.getByRole('button', { name: 'Forget it' }).click();
      await detail.getByRole('button', { name: 'Forget it' }).waitFor({ state: 'detached' });
      expect(fs.existsSync(path.join(udA, 'studios', id, 'secrets', 'cf-token.bin'))).toBe(false);

      // Invite: the link is shown once, and the invitation is listed until someone uses it.
      // (The app no longer offers a role on an invitation, but the server and the app's call still take one: this is the older path.)
      const peopleOf = () => shell.evaluate((sid) => (window as any).cadrel.studios.people(sid), id) as Promise<{ members: { id: string; name: string; revokedAt: string | null }[]; invites: { label: string }[] }>;
      const { link } = (await shell.evaluate((sid) => (window as any).cadrel.studios.createInvite(sid, { role: 'author', label: 'Alice' }), id)) as { link: string };
      expect(link).toMatch(/^cadrel:\/\/join\?/);
      expect((await peopleOf()).invites.map((i) => i.label)).toEqual(['Alice']);

      // Another computer (its own profile, home and data) joins from the link, and is a member, not an owner.
      const udB = path.join(tmp, 'member-userdata-2');
      const hB = path.join(tmp, 'member-home-2');
      let b = await launch({ userData: udB, home: hB, env });
      await b.shell.getByRole('button', { name: 'Join a Studio…' }).click();
      const dlg = b.shell.getByRole('dialog', { name: 'Join a Studio' });
      await dlg.getByLabel('Invitation link').fill(link);
      await dlg.getByLabel('Your name in this Studio').fill('Alice Author');
      await dlg.getByRole('button', { name: 'Join', exact: true }).click();
      await dlg.getByText(/You are in/).waitFor();
      await dlg.getByRole('button', { name: 'Done' }).click();
      expect(await b.shell.getByLabel('Studio', { exact: true }).locator('option').allInnerTexts()).toEqual(['My Studio', 'Acme Books (invited)']);
      // Joining the same Studio twice is refused here, before anything is sent.
      await b.shell.getByRole('button', { name: 'Join a Studio…' }).click();
      await dlg.getByLabel('Invitation link').fill(link);
      await dlg.getByLabel('Your name in this Studio').fill('Someone Else');
      await dlg.getByLabel(/What to call the Studio/).fill('Second copy');
      await dlg.getByRole('button', { name: 'Join', exact: true }).click();
      await dlg.getByRole('alert').filter({ hasText: /already in that Studio/ }).waitFor();
      await dlg.getByRole('button', { name: 'Cancel' }).click();

      // The owner sees them join, and can remove them.
      await detail.getByText('Ready', { exact: true }).waitFor(); // still on the same screen
      await shell.evaluate(() => (window as any).cadrel.navigate('home'));
      await shell.evaluate(() => (window as any).cadrel.navigate('settings'));
      await shell.getByRole('button', { name: 'Acme Books' }).click();
      const now = await peopleOf();
      expect(now.members.filter((m) => !m.revokedAt).map((m) => m.name)).toEqual(['Alice Author']);
      expect(now.invites).toEqual([]);

      // B switches into the Studio: it restarts into its own folders, as a Member with no Admin page.
      await b.shell.getByLabel('Studio', { exact: true }).selectOption({ label: 'Acme Books (invited)' });
      await b.app.waitForEvent('close');
      b = await launch({ userData: udB, home: hB, env });
      await b.shell.getByLabel('Studio', { exact: true }).waitFor();
      expect(await b.shell.getByLabel('Studio', { exact: true }).inputValue()).toBe(fs.readdirSync(path.join(udB, 'studios')).find((d) => d !== 'local'));
      await b.shell.getByText('Member', { exact: true }).waitFor();
      expect(await b.shell.locator('.rail-btn').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).not.toContain('Templates');
      for (const d of ['Projects', 'Write', 'Market']) expect(fs.existsSync(path.join(hB, 'Cadrel', 'Acme Books', d))).toBe(true);
      await b.app.close();

      const alice = (await peopleOf()).members.find((m) => m.name === 'Alice Author')!;
      await shell.evaluate(([sid, mid]) => (window as any).cadrel.studios.removeMember(sid, mid), [id, alice.id]);
      expect((await peopleOf()).members.filter((m) => !m.revokedAt)).toEqual([]);

      // A removed member is shut out for good.
      const gone = await fetch(`${cf.url}/w/${[...cf.workers.keys()][0]}/v1/me`);
      expect(gone.status).toBe(401); // unsigned; and a signed request from Alice's key is refused by the server (see the server tests)

      // The owner opens the Studio: its own folders, and none of My Studio's projects.
      await shell.evaluate(() => (window as any).cadrel.navigate('home'));
      await shell.getByLabel('Studio', { exact: true }).selectOption({ label: 'Acme Books' });
      await app.waitForEvent('close');
      ({ app, shell } = await launch({ userData: udA, home: hA, env }));
      await shell.evaluate(() => (window as any).cadrel.navigate('projects'));
      await shell.getByText('Start with a series').waitFor();
      expect(await shell.getByText('Secret Series').count()).toBe(0);
      expect(fs.existsSync(path.join(hA, 'Cadrel', 'Acme Books', 'Projects'))).toBe(true);
      expect(JSON.parse(fs.readFileSync(path.join(udA, 'studios', 'local', 'studio.json'), 'utf8')).tree.projects.map((p: any) => p.name)).toEqual(['Secret Series']);
      expect(fs.existsSync(path.join(udA, 'studios', id, 'studio.json'))).toBe(false); // nothing was written there
      await app.close();
    } finally {
      await cf.close();
    }
  }, 240_000);

  it('closing with unsaved edits in Write brings Write forward, asks it, and only then closes', async () => {
    const { app, shell } = await launch();
    await shell.evaluate(() => (window as any).cadrel.navigate('write'));
    const write = await waitFor(() => moduleView(app, 'write'), 'the Write view');
    await writeSettled(write);
    // Write's own page answers the question (it really has nothing unsaved, so it says yes). To observe the moment
    // between the question and the close, the test holds the final close from the main process.
    await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0]!;
      (globalThis as any).__hold = true;
      w.on('close', (e) => (globalThis as any).__hold && e.preventDefault());
    });
    await write.evaluate(() => {
      (window as any).__asked = 0;
      (window as any).cadrelWrite.onCloseRequested(() => (window as any).__asked++);
      (window as any).cadrelWrite.setDirtyFiles(['chapter-1.md']); // the shell only asks when Write reports unsaved files
    });
    await shell.evaluate(() => (window as any).cadrel.navigate('home'));
    await waitFor(async () => (await views(app)).every((x) => !x.visible), 'Write to be hidden');

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
    await waitFor(() => write.evaluate(() => (window as any).__asked > 0), 'Write to be asked about its unsaved edits');
    await waitFor(async () => (await shell.locator('.rail-btn[aria-current="page"]').getAttribute('aria-label')) === 'Write', 'Write to be brought forward');
    expect((await views(app)).some((x) => x.visible)).toBe(true);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);

    // With nothing holding it, the window now closes.
    const closed = app.waitForEvent('close');
    await app.evaluate(() => ((globalThis as any).__hold = false));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
    await closed;
  }, 90_000);
  it('the frame: Ctrl+K goes anywhere, F1 lists the shortcuts, and at 1280×720 Settings is in reach inside a Series', async () => {
    const { app, shell } = await launch();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 720));
    const series = (await shell.evaluate(() => (window as any).cadrel.manage.create({ name: 'Frame Saga', kind: 'Series', template: null }))) as { id: string };
    expect(series.id).toBeTruthy();
    // the keys are taken by the main process (a module's view may have the keyboard), so they are sent the way the window receives them
    const press = (keyCode: string, modifiers: ('control')[] = []) => app.evaluate(({ BrowserWindow }, k) => BrowserWindow.getAllWindows()[0]!.webContents.sendInputEvent({ type: 'keyDown', keyCode: k.keyCode, modifiers: k.modifiers }), { keyCode, modifiers });
    await press('k', ['control']);
    await shell.getByRole('combobox', { name: 'Go to' }).fill('frame');
    await shell.getByRole('option', { name: /Frame Saga/ }).waitFor();
    await shell.keyboard.press('Enter');
    await shell.locator('.series-bar').waitFor();
    for (const name of ['Inbox', 'Profile', 'Settings']) {
      const box = (await shell.getByRole('button', { name, exact: true }).boundingBox())!;
      expect(box.y + box.height, name).toBeLessThanOrEqual(720);
    }
    await press('F1');
    await shell.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor();
    await shell.keyboard.press('Escape');
    await app.close();
  }, 120_000);


  it('Write: one right-click menu makes an element from the words selected and turns it back', async () => {
    // a Studio of its own, so it starts on an empty Projects page whatever ran before
    const { app, shell } = await launch({ userData: path.join(tmp, 'menu-data'), home: fs.mkdtempSync(path.join(tmp, 'menu-home-')) });
    await shell.evaluate(() => (window as any).cadrel.navigate('write'));
    const write = await waitFor(() => moduleView(app, 'write'), 'the Write view');
    write.setDefaultTimeout(20_000);
    await write.getByRole('main', { name: 'Projects' }).waitFor();
    await write.evaluate(async () => {
      const api = (window as any).cadrelWrite;
      const cfg = await api.getProjectsConfig();
      await api.createProject('Menu test', cfg.templates[0].id);
    });
    await write.reload();
    await write.getByText('Menu test').first().click();
    await write.locator('[role=treeitem]', { hasText: 'Manuscript' }).first().click();
    await write.locator('[role=treeitem] >> text=.md').first().click();
    const editor = write.locator('.ProseMirror').first();
    await editor.waitFor();
    await editor.click();
    await write.keyboard.press('Control+End');
    await write.keyboard.press('Enter');
    await write.keyboard.type('Mara: are you there');
    await editor.getByText('Mara: are you there').click({ button: 'right' });
    await write.getByRole('menuitem', { name: 'Make this' }).click();
    await write.getByRole('menuitem', { name: 'Text messages' }).click();
    const box = editor.locator('[data-fence=texts]');
    await box.waitFor();
    expect(await box.innerText()).toContain('Mara: are you there');
    await box.click({ button: 'right' });
    await write.getByRole('menuitem', { name: 'Turn back into ordinary text' }).click();
    await box.waitFor({ state: 'detached' });
    await editor.getByText('Mara: are you there').waitFor();
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => undefined); // closing would ask about the unsaved words
  }, 150_000);
});
