import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * T0 of the typesetting plan: how good are the lines Chromium (the print engine) breaks, next to a reference Knuth-Plass breaker?
 * Runs the harness in real Electron under xvfb. The corpus is 150 synthetic fiction-like paragraphs (not real prose), so read the
 * numbers as a comparison between breakers, not as a promise about any book.
 */
const root = path.resolve(__dirname, '../..');
const electronBin = (() => {
  try {
    return createRequire(path.join(root, 'package.json'))('electron') as string;
  } catch {
    return '';
  }
})();
const haveEnv = electronBin !== '' && existsSync(electronBin) && spawnSync('xvfb-run', ['--help']).error === undefined;

interface Q {
  lines: number;
  hyphenated: number;
  hyphenLadders: number;
  loose: number;
  veryLoose: number;
  tight: number;
  meanBadness: number;
  p95Space: number;
  shortLast: number;
  loneWordLast: number;
}
interface Result {
  chromium: string;
  supportsPretty: boolean;
  configs: { name: string; measureIn: number; variants: Record<string, Q> }[];
}

let work: string;
let result: Result | null = null;

beforeAll(async () => {
  if (!haveEnv && process.env.CI) throw new Error('CI needs Electron and xvfb-run for the composition benchmark');
  if (!haveEnv) return;
  work = mkdtempSync(path.join(tmpdir(), 'cadrel-comp-'));
  const harness = path.join(work, 'bench.js');
  await build({ entryPoints: [path.join(root, 'electron/export/compositionBench.ts')], bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: harness, logLevel: 'error' });
  const out = path.join(work, 'out.json');
  const r = spawnSync('xvfb-run', ['-a', electronBin, '--no-sandbox', harness, out, root], { encoding: 'utf8', timeout: 100_000 });
  if (r.status !== 0) throw new Error(`benchmark failed: ${r.stderr.slice(-800)}`);
  result = JSON.parse(readFileSync(out, 'utf8')) as Result;
}, 120_000);
afterAll(() => work && rmSync(work, { recursive: true, force: true }));

const V = {
  none: 'chromium, no hyphenation (the app default)',
  hyph: 'chromium, hyphenation',
  prettyNone: 'chromium text-wrap: pretty, no hyphenation',
  prettyHyph: 'chromium text-wrap: pretty, hyphenation',
  ws3: 'chromium, hyphenation, word-spacing -0.03em',
  ws5: 'chromium, hyphenation, word-spacing -0.05em',
  kpNone: 'Knuth-Plass, no hyphenation, spaces never shrink',
  kpHyph: 'Knuth-Plass, hyphenation, spaces never shrink',
  kpTex: 'Knuth-Plass, hyphenation, spaces may shrink (TeX)'
};

describe.skipIf(!haveEnv)('T0 composition benchmark: Chromium against Knuth-Plass', () => {
  it('prints the comparison (the numbers recorded in FORMAT-EXIT-TEST.md)', () => {
    const rows: string[] = [`Chromium ${result!.chromium}; text-wrap: pretty supported: ${result!.supportsPretty}`];
    for (const c of result!.configs) {
      rows.push(`\n${c.name} (${c.measureIn} in)`);
      for (const [name, q] of Object.entries(c.variants)) rows.push(`  ${name.padEnd(52)} lines ${q.lines}  hyph ${q.hyphenated}%  ladders ${q.hyphenLadders}  loose ${q.loose}%  very loose ${q.veryLoose}%  tight ${q.tight}%  badness ${q.meanBadness}  last-line short ${q.shortLast}%  lone word ${q.loneWordLast}%`);
    }
    console.log(rows.join('\n'));
    expect(result!.supportsPretty).toBe(true);
    expect(result!.configs).toHaveLength(2);
  });

  it('hyphenation, not the breaking algorithm, is the big lever on loose lines', () => {
    for (const c of result!.configs) {
      const v = c.variants;
      // unhyphenated justified text has far more very loose lines than hyphenated, in the browser and in the reference breaker alike
      expect(v[V.none]!.veryLoose).toBeGreaterThan(v[V.hyph]!.veryLoose * 1.5);
      expect(v[V.kpNone]!.veryLoose).toBeGreaterThan(v[V.kpHyph]!.veryLoose * 1.5);
      // and the reference breaker is no better than the browser without hyphenation (both are stuck with the same long words)
      expect(v[V.kpNone]!.veryLoose).toBeGreaterThan(v[V.hyph]!.veryLoose);
    }
  });

  it('decision A holds: with hyphenation the browser is close to the best a no-shrink breaker can do', () => {
    // the gate the plan uses: very loose lines within 5 points and mean badness within 2x of the reference, at both measures
    for (const c of result!.configs) {
      const v = c.variants;
      expect(v[V.hyph]!.veryLoose - v[V.kpHyph]!.veryLoose, c.name).toBeLessThanOrEqual(5);
      expect(v[V.hyph]!.meanBadness / v[V.kpHyph]!.meanBadness, c.name).toBeLessThanOrEqual(2);
    }
  });

  it('the remaining gap is shrinking spaces, which justified CSS cannot do', () => {
    for (const c of result!.configs) {
      const v = c.variants;
      expect(v[V.kpTex]!.tight).toBeGreaterThan(5); // the reference reaches its score by tightening 14 to 17 per cent of lines
      expect(v[V.hyph]!.tight).toBeLessThan(1); // the browser never does
      expect(v[V.kpTex]!.meanBadness).toBeLessThan(v[V.hyph]!.meanBadness / 2);
    }
  });

  it('a small negative word-spacing (the CSS stand-in for shrinking spaces) closes over half of the gap', () => {
    for (const c of result!.configs) {
      const v = c.variants;
      expect(v[V.ws5]!.meanBadness, c.name).toBeLessThan(v[V.hyph]!.meanBadness * 0.5);
      expect(v[V.ws5]!.veryLoose, c.name).toBeLessThan(v[V.hyph]!.veryLoose);
      expect(v[V.ws3]!.meanBadness, c.name).toBeLessThan(v[V.hyph]!.meanBadness);
    }
  });

  it('text-wrap: pretty fixes lone-word last lines and costs some evenness', () => {
    const c = result!.configs[0]!.variants;
    expect(c[V.prettyNone]!.loneWordLast).toBeLessThan(c[V.none]!.loneWordLast);
    expect(c[V.prettyHyph]!.loneWordLast).toBeLessThan(c[V.hyph]!.loneWordLast);
  });
});
