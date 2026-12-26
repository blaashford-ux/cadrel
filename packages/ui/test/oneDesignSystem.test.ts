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
