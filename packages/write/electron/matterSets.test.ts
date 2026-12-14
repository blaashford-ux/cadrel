import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultAppDefaults } from '../src/shared/appDefaults';
import { applyOverrides } from '../src/shared/export/layers';
import { defaultBookDetails } from '../src/shared/export/model';
import { applyMatter, linkedOverrides, MATTER_PATHS, matterFrom, matterKindOf, matterOverrides, sanitizeLink, sanitizeMatterSets } from '../src/shared/matterSets';
import { loadDetails, readMatterLink, saveDetails, writeMatterLink } from './export/sidecar';
import { MatterStore } from './matterSets';

const dirs: string[] = [];
afterEach(async () => void (await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))));
const tmp = async () => {
  const d = await mkdtemp(path.join(os.tmpdir(), 'matter-'));
  dirs.push(d);
  return d;
};

describe('matter set fields', () => {
  it('front matter carries the copyright wording, dedication and epigraph, but never the year, edition, ISBN, title or author', () => {
    expect(MATTER_PATHS.front).toContain('copyright.fictionText');
    expect(MATTER_PATHS.front).toContain('dedication.text');
    expect(MATTER_PATHS.front).toContain('epigraph.attribution');
    for (const p of ['copyright.year', 'copyright.edition', 'copyright.isbn', 'title', 'author', 'back.about.text', 'export.pdf.trim']) expect(MATTER_PATHS.front).not.toContain(p);
    expect(MATTER_PATHS.back.every((p) => p.startsWith('back.'))).toBe(true);
    expect(matterKindOf('back.about.text')).toBe('back');
    expect(matterKindOf('export.smartQuotes')).toBeNull();
  });

  it('keeps only its own kind of field, validated', () => {
    expect(matterOverrides('back', { 'back.about.text': 'Bio', 'dedication.text': 'x', 'export.pdf.trim': '6x9', nonsense: 1 })).toEqual({ 'back.about.text': 'Bio' });
    expect(sanitizeLink({ front: 'abc', back: '../etc' })).toEqual({ front: 'abc', back: null });
    expect(sanitizeMatterSets({ sets: [{ id: 'a', kind: 'front', name: 'Std', overrides: {} }, { id: 'a', kind: 'back', name: 'Dup' }, { id: 'b', kind: 'side', name: 'x' }] })).toHaveLength(1);
  });

  it('lays the linked sets over a book, ignoring a link to a set that is gone', () => {
    const base = defaultBookDetails({ title: 'T', author: 'A' });
    const d = structuredClone(base);
    d.back.about = { enabled: true, heading: 'About', text: 'Bio' };
    d.dedication = { enabled: true, text: 'For Jo' };
    const sets = [
      { id: 'f', kind: 'front' as const, name: 'F', overrides: matterFrom('front', d), updated: '' },
      { id: 'b', kind: 'back' as const, name: 'B', overrides: matterFrom('back', d), updated: '' }
    ];
    const out = applyMatter(base, { front: 'f', back: 'gone' }, sets);
    expect(out.dedication.text).toBe('For Jo');
    expect(out.back.about.text).toBe(base.back.about.text);
    expect(Object.keys(linkedOverrides({ front: null, back: 'b' }, sets))).toEqual([...MATTER_PATHS.back]);
  });
});

describe('MatterStore', () => {
  it('saves, renames, refuses a duplicate name, and survives a restart', async () => {
    const d = await tmp();
    const file = path.join(d, 'matter-sets.json');
    const s = new MatterStore(file);
    const a = await s.save({ kind: 'back', name: 'Standard back', overrides: { 'back.about.text': 'Bio' } });
    await expect(s.save({ kind: 'back', name: 'standard BACK' })).rejects.toThrow(/already/);
    await s.save({ kind: 'front', name: 'Standard back' }); // another kind may share the name
    await s.save({ id: a.id, name: 'Main back' });
    const again = await new MatterStore(file).list();
    expect(again.map((x) => [x.kind, x.name])).toEqual([['back', 'Main back'], ['front', 'Standard back']]);
    expect(again[0].overrides).toEqual({ 'back.about.text': 'Bio' });
    await s.remove(a.id);
    expect(JSON.parse(await readFile(file, 'utf8')).sets).toHaveLength(1);
  });
  it('reads a damaged file as empty', async () => {
    const d = await tmp();
    await writeFile(path.join(d, 'm.json'), '{nope');
    expect(await new MatterStore(path.join(d, 'm.json')).list()).toEqual([]);
  });
});

describe('a book linked to a set', () => {
  it('keeps the link through saves, lets the set show through, and can take a copy back as its own', async () => {
    const d = await tmp();
    const md = path.join(d, 'book.md');
    await writeFile(md, '# One\n');
    const app = defaultAppDefaults();
    // the book has its own bio first
    const own = defaultBookDetails({ title: 'Book', author: 'A' });
    own.back.about = { enabled: true, heading: 'About', text: 'Old bio' };
    await saveDetails(md, own, undefined, app);
    expect((await loadDetails(md, app)).overrides).toContain('back.about.text');

    const setO = { ...matterFrom('back', app.book), 'back.about.text': 'Set bio', 'back.about.enabled': true };
    const withSet = { ...app, book: applyOverrides(app.book, setO) };
    await writeMatterLink(md, { front: null, back: 's1' }, withSet, { clear: MATTER_PATHS.back });
    expect(await readMatterLink(md)).toEqual({ front: null, back: 's1' });
    let loaded = await loadDetails(md, withSet, { project: [], set: Object.keys(setO) });
    expect(loaded.details.back.about.text).toBe('Set bio');
    expect(loaded.overrides).not.toContain('back.about.text');
    expect(loaded.origins['back.about.text']).toBe('set');
    expect(loaded.matter).toEqual({ front: null, back: 's1' });

    // editing other details keeps the link
    await saveDetails(md, { ...loaded.details, subtitle: 'Sub' }, loaded.overrides, withSet);
    expect(await readMatterLink(md)).toEqual({ front: null, back: 's1' });

    // detaching with a copy keeps the set's pages as the book's own
    await writeMatterLink(md, { front: null, back: null }, app, { clear: MATTER_PATHS.back, keep: setO });
    loaded = await loadDetails(md, app);
    expect(loaded.details.back.about.text).toBe('Set bio');
    expect(loaded.details.subtitle).toBe('Sub');
    expect(loaded.matter).toEqual({ front: null, back: null });
    expect(JSON.parse(await readFile(path.join(d, 'book.export.json'), 'utf8')).matter).toBeUndefined();
  });
});
