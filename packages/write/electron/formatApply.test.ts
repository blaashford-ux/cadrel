import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultAppDefaults } from '../src/shared/appDefaults';
import { applyDesign } from '../src/shared/designSets';
import { defaultBookDetails } from '../src/shared/export/model';
import { sidecarPathFor } from '../src/shared/export/sidecar';
import { allProfiles, STARTER_DESIGNS } from '../src/shared/formatProfiles';
import { applyMatter } from '../src/shared/matterSets';
import { applyProfile, bookState, findProfile, NeedsConfirmation, undoFormat, type FormatSources } from './formatApply';
import { ProfileStore } from './formatProfiles';
import { loadDetails, readDesignLink, saveDetails } from './export/sidecar';

const dirs: string[] = [];
afterEach(async () => void (await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))));
const tmp = async () => {
  const d = await mkdtemp(path.join(os.tmpdir(), 'fa-'));
  dirs.push(d);
  return d;
};

async function setup() {
  const d = await tmp();
  const md = path.join(d, 'book.md');
  await writeFile(md, '# One\n\nText.\n');
  const store = new ProfileStore(path.join(d, 'format-profiles.json'));
  const src: FormatSources = {
    designSets: async () => [...STARTER_DESIGNS],
    matterSets: async () => [],
    profiles: () => store.list(),
    defaultProfileFor: (p) => store.defaultFor(p),
    defaultsFor: async (_f, link, dl) => {
      const app = defaultAppDefaults();
      const l = dl ?? (await readDesignLink(md));
      return { ...app, book: applyMatter(applyDesign(app.book, l, STARTER_DESIGNS), link ?? { front: null, back: null }, []) };
    }
  };
  return { d, md, src, store };
}

describe('applying a profile to a Book', () => {
  it('links the design, adds the editions it lacks, and undo puts the settings back exactly', async () => {
    const { md, src } = await setup();
    await saveDetails(md, defaultBookDetails({ title: 'Book', author: 'A', year: 2031 }));
    const before = await readFile(sidecarPathFor(md), 'utf8');
    const litrpg = await findProfile(src, 'litrpg');
    const r = await applyProfile(src, md, litrpg);
    expect(r.plan.addedEditions.map((e) => e.name)).toEqual(['Kindle eBook', 'Wide eBook', 'Paperback 6 × 9 (KDP)']); // the editions worked out from the outputs are replaced by the profile's
    expect(r.undo).toBeTruthy();
    const state = await bookState(src, md);
    expect(state.design).toEqual({ design: 'starter-litrpg' });
    expect(state.editions.map((e) => e.kind)).toEqual(['ebook', 'ebook', 'paperback']);
    const loaded = await loadDetails(md, await src.defaultsFor(md));
    expect(loaded.details.export.sceneBreak).toBe('◆'); // the design shows through
    expect(loaded.details.title).toBe('Book');

    // applying it again changes nothing and makes no snapshot
    const again = await applyProfile(src, md, litrpg);
    expect(again.undo).toBeNull();
    expect(again.plan.addedEditions).toEqual([]);

    expect(await undoFormat(md, r.undo!)).toBe(true);
    expect(await readFile(sidecarPathFor(md), 'utf8')).toBe(before);
    expect(await undoFormat(md, '00000000000000000-zzzz')).toBe(false);
    expect(await undoFormat(md, '../../x')).toBe(false);
  });

  it('refuses to replace the Book’s own design fields unless told it may, and changes nothing when it refuses', async () => {
    const { md, src } = await setup();
    const d = defaultBookDetails({ title: 'Book', author: 'A', year: 2031 });
    d.export.sceneBreak = '###';
    await saveDetails(md, d);
    const before = await readFile(sidecarPathFor(md), 'utf8');
    const pulp = await findProfile(src, 'pulp');
    await expect(applyProfile(src, md, pulp)).rejects.toBeInstanceOf(NeedsConfirmation);
    expect(await readFile(sidecarPathFor(md), 'utf8')).toBe(before);
    const ok = await applyProfile(src, md, pulp, { replaceOwn: true });
    expect(ok.plan.replacedFields).toContain('export.sceneBreak');
    expect((await loadDetails(md, await src.defaultsFor(md))).details.export.sceneBreak).toBe('*   *   *');
  });

  it('works for a Book with no settings file yet, and undo removes the file it made', async () => {
    const { md, src } = await setup();
    const r = await applyProfile(src, md, await findProfile(src, 'classic'));
    expect(r.undo).toBeTruthy();
    expect((await bookState(src, md)).editions.length).toBeGreaterThan(0);
    await undoFormat(md, r.undo!);
    await expect(readFile(sidecarPathFor(md), 'utf8')).rejects.toThrow();
  });
});

describe('ProfileStore', () => {
  it('lists shipped profiles first, saves and removes profiles, and keeps a Series’ default, dropping it when its profile goes', async () => {
    const { d } = await setup();
    const f = path.join(d, 'p.json');
    const s = new ProfileStore(f);
    expect((await s.list()).map((p) => p.name)).toEqual(['LitRPG', 'Romance', 'Pulp', 'Classic']);
    const mine = await s.save({ name: 'Mine', design: 'starter-pulp', editions: ['kindle'] });
    await s.setDefault('Saga', mine.id);
    expect(await new ProfileStore(f).defaultFor('Saga')).toBe(mine.id);
    await s.remove(mine.id);
    expect(await s.defaultFor('Saga')).toBeNull();
    expect(allProfiles([]).length).toBe((await s.list()).length);
  });
});
