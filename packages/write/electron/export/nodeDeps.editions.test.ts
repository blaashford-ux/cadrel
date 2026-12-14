import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { editionFromTemplate, EDITION_TEMPLATES } from '../../src/shared/export/editions';
import { makeNodeExportDeps } from './nodeDeps';
import { runExport } from './run';
import { saveDetails, saveEditions } from './sidecar';
import { defaultBookDetails } from '../../src/shared/export/model';

let dir: string;
let md: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'cadrel-ed-'));
  md = path.join(dir, 'book.md');
  await writeFile(md, '# Chapter 1: One\n\nHello there.\n\n# Chapter 2: Two\n\nBye.\n');
  await saveDetails(md, { ...defaultBookDetails({ title: 'The Lost King', author: 'A. Writer', year: 2031 }), marked: true } as never, ['title', 'author']);
});
afterEach(async () => void (await rm(dir, { recursive: true, force: true })));

describe('the Book’s own editions drive an export', () => {
  it('a Book that never saved editions makes one file per output, as before; saved editions make one file each', async () => {
    const deps = { ...makeNodeExportDeps(path.resolve(__dirname, '../../assets/fonts')), buildPdf: async () => ({ bytes: new Uint8Array([37]), pages: 100, gutter: 0.5, warnings: [] }) };
    expect(await deps.loadEditions!(md)).toEqual([]);
    await saveEditions(md, ['kindle', 'wide'].map((id) => editionFromTemplate(EDITION_TEMPLATES.find((t) => t.id === id)!, [])));
    expect((await deps.loadEditions!(md)).map((e) => e.name)).toEqual(['Kindle eBook', 'Wide eBook']);
    const r = await runExport(md, deps);
    expect(r.errors).toEqual([]);
    expect(r.outputs.map((o) => path.basename(o.path))).toEqual(['The Lost King - Kindle eBook.epub', 'The Lost King - Wide eBook.epub']);
    expect((await readdir(path.join(dir, 'Exports'))).sort()).toEqual(['The Lost King - Kindle eBook.epub', 'The Lost King - Wide eBook.epub']);
  });
});
