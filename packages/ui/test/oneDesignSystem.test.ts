// Pages do not make their own dialogs or use the system box; they use @cadrel/ui (docs/UX-PLAN.md step 15).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const packages = path.resolve(__dirname, '../..');
const sources = (dir: string): string[] =>
  fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(path.join(dir, e.name)) : /(?<!\.test)\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [])) : [];

describe('one design system', () => {
  it('has no dialog frame or system box outside @cadrel/ui', () => {
    const own = fs
      .readdirSync(packages)
      .filter((p) => p !== 'ui')
      .flatMap((p) => sources(path.join(packages, p, 'src')))
      .filter((f) => /window\.(confirm|alert)\(|role="dialog"/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(packages, f).split(path.sep).join('/'))
      .sort();
    expect(own).toEqual([]);
  });

  it('writes dates one way', () => {
    const own = fs
      .readdirSync(packages)
      .filter((p) => p !== 'ui')
      .flatMap((p) => sources(path.join(packages, p, 'src')))
      .filter((f) => /toLocaleTimeString|toLocaleDateString\((?!'sv')|new Date\([^;]*\)\.toLocaleString/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(packages, f));
    expect(own).toEqual([]);
  });

  it('has one tab strip; the row of open files is its own thing and takes the same keys', () => {
    const own = fs
      .readdirSync(packages)
      .filter((p) => p !== 'ui')
      .flatMap((p) => sources(path.join(packages, p, 'src')))
      .filter((f) => /role="tablist"/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(packages, f).split(path.sep).join('/'));
    expect(own).toEqual(['write/src/renderer/Tabs.tsx']);
  });
});

describe('one set of sizes', () => {
  const sheets = (dir: string): string[] =>
    fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sheets(path.join(dir, e.name)) : e.name.endsWith('.css') && e.name !== 'tokens.css' ? [path.join(dir, e.name)] : [])) : [];
  const all = fs.readdirSync(packages).flatMap((p) => sheets(path.join(packages, p, 'src')));
  const found = (pattern: RegExp) => all.flatMap((f) => (fs.readFileSync(f, 'utf8').match(pattern) ?? []).map((m) => `${path.relative(packages, f)}: ${m}`));

  it('takes text sizes from the six (large display figures aside)', () => {
    expect(found(/font-size:\s*(?:\d|1\d|2[0-6])(?:\.\d+)?px/g)).toEqual([]);
  });
  it('takes corners from the three (hairline corners, pills and circles aside)', () => {
    expect(found(/radius:[^;}]*(?<![\w.-])(?:[3-9]|1\d|20)px/g)).toEqual([]);
  });
});
