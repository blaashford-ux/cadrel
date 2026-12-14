/**
 * DAISY Ace, the EPUB accessibility checker (typesetting plan T5), run over the fixture EPUB. Ace is MIT-licensed, but it brings its own copy of Electron
 * (about 400 MB with its dependencies), so it is a development and release check, not part of the installer. It runs only when `ACE_BIN` names an
 * installed `ace` program (`npm install @daisy/ace` in a scratch folder; on Linux it also needs `xvfb-run` and, as root, no sandbox). Otherwise
 * this test is skipped and says so; nothing here passes by default.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assembleBook } from '../../src/shared/export/assemble';
import { buildEpub } from '../../src/shared/export/epub';
import { resolveImages } from '../../src/shared/export/images';
import { parseManuscript } from '../../src/shared/export/manuscript';
import { fixturePort } from '../../src/shared/export/testing/elementsFixture';
import { specFixtureDetails, specFixtureMd } from '../../src/shared/export/testing/specFixture';

const ACE = process.env.ACE_BIN && existsSync(process.env.ACE_BIN) ? process.env.ACE_BIN : null;

interface AceReport {
  'earl:result'?: { 'earl:outcome'?: string };
  assertions?: { 'dct:title'?: string; assertions?: { 'earl:test'?: { 'dct:title'?: string }; 'earl:result'?: { 'earl:outcome'?: string; 'dct:description'?: string } }[] }[];
}

function runAce(epub: Uint8Array): { outcome: string; violations: string[] } {
  const dir = mkdtempSync(path.join(tmpdir(), 'ace-'));
  const file = path.join(dir, 'book.epub');
  writeFileSync(file, epub);
  const out = path.join(dir, 'out');
  const args = ['-a', ACE!, '-o', out, '--force', file];
  const r = spawnSync('xvfb-run', args, { encoding: 'utf8', timeout: 240_000, env: { ...process.env, ELECTRON_DISABLE_SANDBOX: '1', ELECTRON_EXTRA_LAUNCH_ARGS: '--no-sandbox' } });
  const reportPath = path.join(out, 'report.json');
  if (!existsSync(reportPath)) throw new Error(`Ace made no report (exit ${r.status}): ${(r.stdout + r.stderr).slice(-600)}`);
  const report = JSON.parse(readFileSync(reportPath, 'utf8')) as AceReport;
  const violations = (report.assertions ?? []).flatMap((a) => (a.assertions ?? []).map((x) => `${x['earl:test']?.['dct:title']}: ${x['earl:result']?.['dct:description']} (${a['dct:title'] ?? 'package'})`));
  return { outcome: report['earl:result']?.['earl:outcome'] ?? 'unknown', violations };
}

describe.skipIf(!ACE)('T5: DAISY Ace accessibility check', () => {
  it('the fixture EPUB has no accessibility violations', async () => {
    const md = specFixtureMd({ longWords: 600 });
    const images = await resolveImages(parseManuscript(md).chapters, fixturePort());
    const r = assembleBook(md, specFixtureDetails(), { images, uuid: () => '123e4567-e89b-42d3-a456-426614174000', now: new Date('2031-01-01T00:00:00Z') });
    const res = runAce(buildEpub(r.build!));
    expect(res.violations).toEqual([]);
    expect(res.outcome).toBe('pass');
  }, 300_000);
});
