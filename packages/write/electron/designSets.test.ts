import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignStore } from './designSets';

const dirs: string[] = [];
afterEach(async () => void (await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))));
const tmp = async () => {
  const d = await mkdtemp(path.join(os.tmpdir(), 'design-'));
  dirs.push(d);
  return d;
};

describe('DesignStore', () => {
  it('saves, renames, refuses a duplicate name, and survives a restart', async () => {
    const file = path.join(await tmp(), 'design-sets.json');
    const s = new DesignStore(file);
    const a = await s.save({ name: 'Classic', overrides: { 'export.sceneBreak': '* * *', 'export.pdf.trim': '6x9' } });
    expect(a.overrides).toEqual({ 'export.sceneBreak': '* * *' });
    await expect(s.save({ name: 'CLASSIC' })).rejects.toThrow(/already/);
    await s.save({ name: 'Pulp' });
    await s.save({ id: a.id, name: 'Main' });
    const again = await new DesignStore(file).list();
    expect(again.map((x) => x.name)).toEqual(['Main', 'Pulp']);
    await s.remove(a.id);
    expect(JSON.parse(await readFile(file, 'utf8')).sets).toHaveLength(1);
  });
  it('reads a damaged file as empty', async () => {
    const f = path.join(await tmp(), 'd.json');
    await writeFile(f, '{nope');
    expect(await new DesignStore(f).list()).toEqual([]);
  });
});
