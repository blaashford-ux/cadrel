import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assembleBook } from '../../src/shared/export/assemble';
import { defaultBookDetails } from '../../src/shared/export/model';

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
  const cmd = linuxNeedsXvfb ? 'xvfb-run' : electronBin;
  const full = linuxNeedsXvfb ? ['-a', electronBin, '--no-sandbox', ...args] : [...args];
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
});
