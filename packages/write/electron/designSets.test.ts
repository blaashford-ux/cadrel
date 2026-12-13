import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultAppDefaults } from '../src/shared/appDefaults';
import { applyDesign, DESIGN_PATHS, designFrom } from '../src/shared/designSets';
import { defaultBookDetails } from '../src/shared/export/model';
import { sidecarPathFor } from '../src/shared/export/sidecar';
import { DesignStore } from './designSets';
import { loadDetails, readDesignLink, saveDetails, saveEditions, writeDesignLink } from './export/sidecar';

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

describe('a book linked to a design set, with editions', () => {
  const setup = async () => {
    const d = await tmp();
    const md = path.join(d, 'book.md');
    await writeFile(md, '# One\n');
    return md;
  };
  const withDesign = (sets: { id: string; name: string; overrides: Record<string, unknown>; updated: string }[], link: { design: string | null }) =>
    ({ ...defaultAppDefaults(), book: applyDesign(defaultAppDefaults().book, link, sets) });

  it('lets the set show through, keeps the link through saves, and can take a copy back as its own', async () => {
    const md = await setup();
    const app = defaultAppDefaults();
    const own = defaultBookDetails({ title: 'Book', author: 'A' });
    own.export.sceneBreak = '###';
    await saveDetails(md, own, undefined, app);
    expect((await loadDetails(md, app)).overrides).toContain('export.sceneBreak');

    const sets = [{ id: 's1', name: 'Pulp', overrides: { ...designFrom(app.book), 'export.sceneBreak': '* * *', 'export.epub.fontSize': 13 }, updated: '' }];
    const link = { design: 's1' };
    const defaults = withDesign(sets, link);
    await writeDesignLink(md, link, defaults, { clear: DESIGN_PATHS });
    expect(await readDesignLink(md)).toEqual(link);
    const loaded = await loadDetails(md, defaults, { project: [], set: [], design: Object.keys(sets[0].overrides) });
    expect(loaded.details.export.sceneBreak).toBe('* * *');
    expect(loaded.details.export.epub.fontSize).toBe(13);
    expect(loaded.overrides).not.toContain('export.sceneBreak');
    expect(loaded.origins['export.sceneBreak']).toBe('design');
    expect(loaded.design).toEqual(link);

    // saving other details keeps the link
    const edited = { ...loaded.details, title: 'Renamed' };
    await saveDetails(md, edited, loaded.overrides, defaults);
    expect(await readDesignLink(md)).toEqual(link);

    // detached with a copy: the book keeps the set's look as its own
    await writeDesignLink(md, { design: null }, app, { clear: DESIGN_PATHS, keep: sets[0].overrides });
    const detached = await loadDetails(md, app);
    expect(detached.design).toEqual({ design: null });
    expect(detached.details.export.sceneBreak).toBe('* * *');
    expect(detached.overrides).toContain('export.sceneBreak');
  });

  it('gives an existing book one edition per output, unchanged on disk until editions are saved', async () => {
    const md = await setup();
    const app = defaultAppDefaults();
    const d = defaultBookDetails({ title: 'Book', author: 'A' });
    d.export.outputs = { epub: true, pdf: true, docx: true };
    await saveDetails(md, d, undefined, app);
    const before = await readFile(sidecarPathFor(md), 'utf8');
    const loaded = await loadDetails(md, app);
    expect(loaded.editionsSaved).toBe(false);
    expect(loaded.editions.map((e) => e.kind)).toEqual(['ebook', 'paperback', 'word']);
    expect(await readFile(sidecarPathFor(md), 'utf8')).toBe(before);
    expect(JSON.parse(before).editions).toBeUndefined();
  });

  it('saves editions without touching the book, and keeps them (and the design link) through other saves', async () => {
    const md = await setup();
    const app = defaultAppDefaults();
    await saveDetails(md, defaultBookDetails({ title: 'Book', author: 'A' }), undefined, app);
    await writeDesignLink(md, { design: 's1' }, app);
    const kept = await saveEditions(md, [
      { id: 'k', name: 'Kindle', kind: 'ebook', channel: 'kdp', isbn: '978', trim: '', paper: 'white', bleed: false, overrides: {} },
      { id: 'k', name: 'Dup', kind: 'ebook', channel: 'kdp', isbn: '', trim: '', paper: 'white', bleed: false, overrides: {} }
    ], app);
    expect(kept).toHaveLength(1);
    const loaded = await loadDetails(md, app);
    expect(loaded.editionsSaved).toBe(true);
    expect(loaded.editions.map((e) => e.name)).toEqual(['Kindle']);
    expect(loaded.details.title).toBe('Book');
    await saveDetails(md, { ...loaded.details, subtitle: 'Sub' }, loaded.overrides, app);
    const again = await loadDetails(md, app);
    expect(again.editions.map((e) => e.id)).toEqual(['k']);
    expect(again.design).toEqual({ design: 's1' });
  });
});
