// Every page, in both themes, at 1280×720: nothing an accessibility check calls serious, nothing off the side of the window, and a
// screenshot kept for looking at (docs/UX-PLAN.md step 15). Run `npm run build` first; CADREL_SHOTS keeps the pictures in a folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { _electron as electron, type ElectronApplication, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PKG = path.resolve(__dirname, '..');
const req = createRequire(path.join(PKG, 'package.json'));
const electronBin = (() => {
  try {
    return req('electron') as string;
  } catch {
    return '';
  }
})();
const have = electronBin !== '' && fs.existsSync(electronBin) && (!!process.env.DISPLAY || !fs.existsSync('/usr/bin/xvfb-run'));

let tmp: string;
let app: ElectronApplication;
let shell: Page;
let axe: string;

/** What axe calls serious or critical on this page, one line each. */
async function faults(page: Page): Promise<string[]> {
  await page.evaluate(axe);
  return page.evaluate(async () => {
    const r = await (window as any).axe.run(document, { resultTypes: ['violations'] });
    return r.violations
      .filter((v: any) => v.impact === 'serious' || v.impact === 'critical')
      .map((v: any) => `${v.id}: ${v.nodes.slice(0, 3).map((n: any) => `${n.target.join(' ')} [${(n.any[0]?.message ?? '').slice(0, 120)}]`).join(' | ')}`);
  });
}
/** How far the page runs off the side of its window. */
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function visit(theme: 'light' | 'dark', where: string, names: string[]): Promise<string[]> {
  const found: string[] = [];
  for (const name of names) {
    const button = shell.locator('nav.rail button').filter({ hasText: name }).first();
    if (!(await button.count())) {
      found.push(`${where} has no ${name} on its rail`);
      continue;
    }
    await button.click();
    await shell.waitForTimeout(700);
    const view = app.windows().find((w) => w !== shell && w.url().includes(`/modules/${name.toLowerCase()}/`));
    for (const [what, page] of [['', shell], [' view', view]] as const) {
      if (!page) continue;
      for (const f of await faults(page)) found.push(`${theme} ${where} ${name}${what}: ${f}`);
      const over = await overflow(page);
      if (over > 1) found.push(`${theme} ${where} ${name}${what}: runs ${over}px off the side`);
    }
    await shell.screenshot({ path: path.join(process.env.CADREL_SHOTS ?? tmp, `${theme}-${where}-${name.replace(/\W+/g, '')}.png`) });
  }
  return found;
}

const SERIES = ['Overview', 'Planner', 'Develop', 'Outline', 'Write', 'Edit', 'Beta', 'Cover & Art', 'Matter', 'Format', 'Publish', 'Launch', 'Files', 'Notes', 'Market', 'Inbox', 'Profile', 'Settings'];
const STUDIO = ['Series', 'My Books', 'Extensions', 'People & access', 'Templates', 'Inbox', 'Profile', 'Settings'];

describe.skipIf(!have)('the design, page by page', () => {
  beforeAll(async () => {
    axe = fs.readFileSync(req.resolve('axe-core/axe.min.js'), 'utf8');
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cadrel-design-'));
    const userData = path.join(tmp, 'userdata');
    fs.mkdirSync(path.join(tmp, 'home'));
    fs.mkdirSync(path.join(userData, 'studios', 'local', 'market'), { recursive: true });
    fs.writeFileSync(path.join(userData, 'studios', 'local', 'market', 'config.json'), JSON.stringify({ libraryRoot: path.join(tmp, 'library'), port: 48377 }));
    app = await electron.launch({ executablePath: electronBin, args: ['--no-sandbox', PKG], env: { ...process.env, CADREL_TEST: '1', CADREL_USER_DATA: userData, HOME: path.join(tmp, 'home'), USERPROFILE: path.join(tmp, 'home') } });
    shell = await app.firstWindow();
    await shell.waitForSelector('nav.rail', { timeout: 90_000 });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 720));
    await shell.evaluate(() => localStorage.setItem('cadrel.folds', 'open'));
  }, 120_000);
  afterAll(async () => {
    const child = app?.process();
    await Promise.race([app?.close(), new Promise((r) => setTimeout(r, 5000))]);
    child?.kill('SIGKILL');
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('has no serious accessibility fault and nothing off the side, in either theme', async () => {
    const found: string[] = [];
    for (const theme of ['light', 'dark'] as const) {
      await app.evaluate(({ nativeTheme }, t) => void (nativeTheme.themeSource = t), theme);
      await shell.emulateMedia({ colorScheme: theme });
      found.push(...(await visit(theme, 'studio', STUDIO)));
    }
    await shell.evaluate(async () => {
      const made = await window.cadrel.manage.create({ name: 'Oathbound', template: 'novel' });
      await window.cadrel.scope.set({ project: made.id, book: null });
    });
    // read the Studio afresh, then open the Series as a person would
    await shell.reload();
    await shell.locator('nav.rail button').filter({ hasText: 'Series' }).first().click();
    await shell.getByRole('button', { name: 'Open Oathbound' }).click();
    await shell.locator('nav.rail button').filter({ hasText: 'Overview' }).first().waitFor({ state: 'attached', timeout: 15_000 });
    for (const theme of ['light', 'dark'] as const) {
      await app.evaluate(({ nativeTheme }, t) => void (nativeTheme.themeSource = t), theme);
      await shell.emulateMedia({ colorScheme: theme });
      found.push(...(await visit(theme, 'series', SERIES)));
    }
    // twice the size: the same pages still fit across the window
    await app.evaluate(({ nativeTheme, webContents }) => {
      nativeTheme.themeSource = 'light';
      for (const w of webContents.getAllWebContents()) w.setZoomFactor(2);
    });
    await shell.emulateMedia({ colorScheme: 'light' });
    for (const name of SERIES) {
      await shell.locator('nav.rail button').filter({ hasText: name }).first().click();
      await shell.waitForTimeout(500);
      const over = await overflow(shell);
      if (over > 1) found.push(`200% series ${name}: runs ${over}px off the side`);
      // the window's own picture: a page screenshot does not know it is zoomed
      const png = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.capturePage()).toPNG().toString('base64'));
      fs.writeFileSync(path.join(process.env.CADREL_SHOTS ?? tmp, `zoom-${name.replace(/\W+/g, '')}.png`), Buffer.from(png, 'base64'));
    }
    expect(found).toEqual([]);
  }, 300_000);
});
