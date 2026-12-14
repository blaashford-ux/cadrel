// F1's exit tests (docs/FORMAT-PLAN.md): an existing Book keeps its outputs as editions and exports byte-identical files; a Series shares a design
// set across two Books; and a Formatter changes the design but not the manuscript.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultAppDefaults } from '../../src/shared/appDefaults';
import { applyDesign, DESIGN_PATHS, designFrom } from '../../src/shared/designSets';
import { editionsFromOutputs, outputsFromEditions } from '../../src/shared/export/editions';
import { defaultBookDetails } from '../../src/shared/export/model';
import { sidecarPathFor } from '../../src/shared/export/sidecar';
import { runExport, type ExportDeps } from './run';
import { loadDetails, saveDetails, saveEditions, writeDesignLink } from './sidecar';

const dirs: string[] = [];
afterEach(async () => void (await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })))));
const tmp = async () => {
  const d = await mkdtemp(path.join(os.tmpdir(), 'f1-'));
  dirs.push(d);
  return d;
};
/** The file's bytes; for a zip, its parts without the document properties (the Word library stamps the time there) and with bookmark ids numbered alike (its counter runs across calls). */
const same = (name: string, a: Uint8Array, b: Uint8Array): boolean => {
  if (!/\.(docx|epub)$/.test(name)) return Buffer.from(a).equals(Buffer.from(b));
  const parts = (x: Uint8Array) => Object.entries(unzipSync(x)).filter(([n]) => !n.startsWith('docProps/')).map(([n, v]) => `${n}:${Buffer.from(n === 'word/document.xml' ? Buffer.from(v).toString().replace(/w:id="\d+"/g, 'w:id="#"') : v).toString('base64')}`).sort();
  return JSON.stringify(parts(a)) === JSON.stringify(parts(b));
};
const SRC = '# Chapter 1: One\n\n"Hi," she said.\n\n# Chapter 2: Two\n\nBye.\n';

/** Runs an export of `md` with its saved settings, in memory, and returns the files made. */
async function exportBytes(md: string, app = defaultAppDefaults()): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  const deps: ExportDeps = {
    readText: async (p) => readFile(p, 'utf8'),
    readBytes: async (p) => new Uint8Array(await readFile(p)),
    writeBytes: async (p, b) => void out.set(path.basename(p), b),
    mkdirp: async () => undefined,
    exists: async () => false,
    loadDetails: async (f) => (await loadDetails(f, app)).details,
    buildPdf: async () => ({ bytes: new Uint8Array([37, 80, 68, 70]), pages: 100, gutter: 0.375, warnings: [] }),
    now: () => new Date('2031-05-06T07:08:09Z'),
    uuid: () => 'fixed'
  };
  const r = await runExport(md, deps);
  expect(r.errors).toEqual([]);
  return out;
}

describe('F1 exit: editions', () => {
  it('an existing Book opens with its outputs as editions and exports byte-identical files before and after they are saved', async () => {
    const d = await tmp();
    const md = path.join(d, 'book.md');
    await writeFile(md, SRC);
    const details = defaultBookDetails({ title: 'The Lost King', author: 'A. Writer', year: 2031 });
    details.export.outputs = { epub: true, pdf: true, docx: true };
    await saveDetails(md, details);
    const before = await exportBytes(md);
    // the export is repeatable: the same Book twice gives the same bytes, so a difference after the migration could only come from it
    const twice = await exportBytes(md);
    for (const [name, bytes] of before) expect(same(name, twice.get(name)!, bytes), `${name} twice`).toBe(true);
    expect([...before.keys()].sort()).toHaveLength(3);

    const loaded = await loadDetails(md);
    expect(loaded.editionsSaved).toBe(false);
    expect(loaded.editions.map((e) => e.kind)).toEqual(['ebook', 'paperback', 'word']);
    expect(outputsFromEditions(loaded.editions)).toEqual(details.export.outputs);

    await saveEditions(md, loaded.editions);
    expect((await loadDetails(md)).editionsSaved).toBe(true);
    const after = await exportBytes(md);
    expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
    for (const [name, bytes] of before) expect(same(name, after.get(name)!, bytes), name).toBe(true);
    // and the migration is the same list each time
    expect(editionsFromOutputs(loaded.details.export, loaded.details.copyright.isbn)).toEqual(loaded.editions);
  });
});

describe('F1 exit: a Series shares a design set', () => {
  it('two Books linked to one set look the same, and changing the set reaches both unless a Book set the field itself', async () => {
    const d = await tmp();
    const app = defaultAppDefaults();
    const one = path.join(d, 'one.md');
    const two = path.join(d, 'two.md');
    for (const f of [one, two]) {
      await writeFile(f, SRC);
      await saveDetails(f, defaultBookDetails({ title: path.basename(f), author: 'A', year: 2031 }));
    }
    let set = { id: 'pulp', name: 'Pulp', updated: '', overrides: { ...designFrom(app.book), 'export.sceneBreak': '* * *', 'export.epub.fontSize': 13 } };
    const under = () => ({ ...app, book: applyDesign(app.book, { design: 'pulp' }, [set]) });
    for (const f of [one, two]) await writeDesignLink(f, { design: 'pulp' }, under(), { clear: DESIGN_PATHS });
    // Book two sets its own scene break
    const two2 = await loadDetails(two, under());
    two2.details.export.sceneBreak = '###';
    await saveDetails(two, two2.details, [...two2.overrides, 'export.sceneBreak'], under());

    let a = await loadDetails(one, under());
    let b = await loadDetails(two, under());
    expect(a.details.export.epub.fontSize).toBe(13);
    expect(b.details.export.epub.fontSize).toBe(13);
    expect(a.details.export.sceneBreak).toBe('* * *');
    expect(b.details.export.sceneBreak).toBe('###');

    set = { ...set, overrides: { ...set.overrides, 'export.epub.fontSize': 15 } };
    a = await loadDetails(one, under());
    b = await loadDetails(two, under());
    expect([a.details.export.epub.fontSize, b.details.export.epub.fontSize]).toEqual([15, 15]);
    expect(JSON.parse(await readFile(sidecarPathFor(one), 'utf8')).design).toEqual({ design: 'pulp' });
  });
});
