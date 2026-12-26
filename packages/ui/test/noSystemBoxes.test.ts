// Electron has no window.prompt: a button that calls it does nothing at all (docs/UX-PLAN.md E2). Nothing in the app may.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const packages = path.resolve(__dirname, '../..');
const sources = (dir: string): string[] =>
  fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(path.join(dir, e.name)) : /(?<!\.test)\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [])) : [];

describe('no system prompt', () => {
  it('is never called', () => {
    const calls = fs
      .readdirSync(packages)
      .flatMap((p) => sources(path.join(packages, p, 'src')))
      .filter((f) => /\bwindow\.prompt\(|(^|[^.\w])prompt\(['"`]/m.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(packages, f));
    expect(calls).toEqual([]);
  });
});
