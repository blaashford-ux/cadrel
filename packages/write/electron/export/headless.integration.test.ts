import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assembleBook } from '../../src/shared/export/assemble';
import { defaultBookDetails } from '../../src/shared/export/model';
import { defaultTemplates } from '../../src/shared/projects';
import { FormatTools } from '../formatTools';
import { createProject, updateMeta } from '../projects';
import { appLayout } from './pdfBridge';
import { mkdir } from 'node:fs/promises';

/**
 * The AI server's print path, for real: a request file, the app started with `--format-export`, and the result it writes. Run in CI on all
 * three platforms (Linux under xvfb). Skipped where Electron isn't installed, a failure in CI.
 */
const root = path.resolve(__dirname, '../..');
const electronBin = (() => {
  try {
    return createRequire(path.join(root, 'package.json'))('electron') as string;
  } catch {
    return '';
  }
})();
const linuxNeedsXvfb = process.platform === 'linux' && !process.env.DISPLAY;
const xvfb = linuxNeedsXvfb ? spawnSync('xvfb-run', ['--help']) : null;
const haveEnv = electronBin !== '' && existsSync(electronBin) && (!linuxNeedsXvfb || (xvfb !== null && xvfb.error === undefined));

let work: string;
let harness: string;
beforeAll(async () => {
  if (!haveEnv && process.env.CI) throw new Error('CI needs Electron (and xvfb-run on Linux) for the headless export test');
  if (!haveEnv) return;
  work = mkdtempSync(path.join(tmpdir(), 'cadrel-headless-'));
  harness = path.join(work, 'headlessSmoke.js');
  await build({ entryPoints: [path.join(root, 'electron/export/headlessSmoke.ts')], bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: harness, logLevel: 'error' });
}, 60_000);
afterAll(() => work && rmSync(work, { recursive: true, force: true }));

const book = () => {
  const d = defaultBookDetails({ title: 'The Lost King', author: 'A. Writer', year: 2031 });
  d.export.pdf.trim = '5x8';
  const md = ['# Chapter 1: One\n', ...Array.from({ length: 30 }, (_, i) => `Paragraph ${i} of the first chapter, with enough words in it to fill a few lines of a small page.\n`), '# Chapter 2: Two\n', 'Short.\n'].join('\n');
  return assembleBook(md, d).build!;
};
const run = (request: string) => {
  const args = [harness, '--format-export', request, root];
  // On Linux the sandbox needs a setuid helper CI runners don't have, with or without a display already running (xvfb-run sets one).
  const cmd = linuxNeedsXvfb ? 'xvfb-run' : electronBin;
  const full = linuxNeedsXvfb ? ['-a', electronBin, '--no-sandbox', ...args] : process.platform === 'linux' ? ['--no-sandbox', ...args] : [...args];
  return spawnSync(cmd, full, { encoding: 'utf8', timeout: 120_000 });
};

describe.skipIf(!haveEnv)('--format-export', () => {
  it('lays out a print PDF from a request file and writes it next to the request', () => {
    const req = path.join(work, 'pdf.json');
    writeFileSync(req, JSON.stringify({ op: 'pdf', book: book() }));
    run(req);
    const result = JSON.parse(readFileSync(`${req}.result.json`, 'utf8'));
    expect(result.ok).toBe(true);
    expect(Buffer.from(result.bytes, 'base64').subarray(0, 5).toString()).toBe('%PDF-');
    expect(result.pages).toBeGreaterThan(1);
  }, 120_000);
  it('returns PNG images of chosen pages', () => {
    const req = path.join(work, 'preview.json');
    writeFileSync(req, JSON.stringify({ op: 'preview', book: book(), pages: [1, 2] }));
    run(req);
    const result = JSON.parse(readFileSync(`${req}.result.json`, 'utf8'));
    expect(result.ok, result.error).toBe(true);
    expect(result.images).toHaveLength(2);
    for (const i of result.images) expect(Buffer.from(i, 'base64').subarray(1, 4).toString()).toBe('PNG');
  }, 120_000);

  it('one format_export call on a fresh Book makes the EPUB and the paperback PDF with the app closed', async () => {
    process.env.CADREL_HARNESS_ROOT = root;
    const projects = path.join(work, 'projects');
    const data = path.join(work, 'data');
    await mkdir(projects, { recursive: true });
    await mkdir(data, { recursive: true });
    const p = await createProject(projects, 'Saga Book 1', defaultTemplates().find((t) => t.id === 'blank')!, {});
    const file = path.join(p.path, 'The Lost King.md');
    writeFileSync(file, '# Chapter 1: One\n\n"Hi," she said.\n\n# Chapter 2: Two\n\nBye.\n');
    await updateMeta(p.path, { manuscripts: ['The Lost King.md'] });
    const launch = linuxNeedsXvfb ? { command: 'xvfb-run', args: ['-a', electronBin, '--no-sandbox', harness] } : { command: electronBin, args: process.platform === 'linux' ? ['--no-sandbox', harness] : [harness] };
    const app = appLayout({ socketPath: path.join(work, 'nobody-listens.sock'), launch });
    const tools = new FormatTools({ root: projects, dataDir: data, fontsDir: path.join(root, 'assets', 'fonts'), buildPdf: (b, say) => app.pdf(b, say), previewPages: app.preview });
    await tools.set('The Lost King', { title: 'The Lost King', author: 'A. Writer' });
    const r = await tools.export('The Lost King', { profile: 'LitRPG', editions: ['kindle', 'pb-6x9'] });
    const by = Object.fromEntries(r.results.map((x) => [x.kind, x]));
    expect(by.ebook?.status).toMatch(/^made/);
    expect(by.paperback?.status, JSON.stringify(by.paperback)).toMatch(/^made/);
    expect(readFileSync(by.paperback!.file!).subarray(0, 5).toString()).toBe('%PDF-');
    expect(readFileSync(by.ebook!.file!).subarray(0, 2).toString()).toBe('PK');
    const pv = await tools.preview('The Lost King', { pages: [1] });
    expect(Buffer.from(pv.images[0]!).subarray(1, 4).toString()).toBe('PNG');
  }, 180_000);
});
