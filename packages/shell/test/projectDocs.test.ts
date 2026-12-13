// A Series' or Book's documents in its Write folder (docs/OVERHAUL-PLAN.md step 5): listing, reading and saving them safely, starting an
// outline, and what the production rules read (which documents are written, which exports are there).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProjectDocs } from '../src/main/projectDocs';
import { localFacts } from '../src/main/production';
import type { ProjectTree } from '@cadrel/kernel';

let root = '';
let docs: ProjectDocs;
beforeEach(async () => {
  root = await fsp.mkdtemp(path.join(os.tmpdir(), 'cadrel-docs-'));
  await fsp.mkdir(path.join(root, 'Embers', 'Manuscript'), { recursive: true });
  await fsp.mkdir(path.join(root, 'Embers', 'Exports'), { recursive: true });
  await fsp.writeFile(path.join(root, 'Embers', 'Manuscript', 'Draft.md'), '# Draft\n\nOnce.');
  docs = new ProjectDocs(() => root);
});
afterEach(() => fsp.rm(root, { recursive: true, force: true }));

const lorem = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

describe('project documents', () => {
  it('a project with no Write folder has nothing; one with a folder lists its files and exports', async () => {
    expect(await docs.list(null)).toEqual({ folder: null, files: [], exports: [] });
    await fsp.writeFile(path.join(root, 'Embers', 'Exports', 'Embers.epub'), 'x');
    await fsp.writeFile(path.join(root, 'Embers', 'Exports', 'notes.txt'), 'x');
    const l = await docs.list('Embers');
    expect(l.files.map((f) => f.file)).toEqual(['Exports/notes.txt', 'Manuscript/Draft.md']);
    expect(l.exports.map((e) => [e.name, e.format])).toEqual([['Exports/Embers.epub', 'epub']]);
  });

  it('saves a blurb, keeps the old copy when it is replaced, and refuses to write into the manuscript', async () => {
    expect(await docs.save('Embers', 'Marketing/Blurb.md', 'First.', true)).toEqual({ file: 'Marketing/Blurb.md', created: true });
    await expect(docs.save('Embers', 'Marketing/Blurb.md', 'Again.', true)).rejects.toThrow(/already exists/);
    await docs.save('Embers', 'Marketing/Blurb.md', 'Second.');
    expect((await docs.read('Embers', 'Marketing/Blurb.md'))?.text).toBe('Second.');
    expect((await fsp.readdir(path.join(root, 'Embers', '.cadrel', 'previous'))).length).toBe(1);
    await expect(docs.save('Embers', 'Manuscript/Draft.md', 'gone')).rejects.toThrow(/manuscript or exports folder/);
    expect(await docs.read('Embers', 'Nope.md')).toBeNull();
  });

  it('starts an outline from the skeleton, under a new name when there is one', async () => {
    expect(await docs.newOutline('Embers', 'Embers')).toEqual({ file: 'Outline.md' });
    expect(await docs.newOutline('Embers', 'Embers')).toEqual({ file: 'Outline 2.md' });
    expect((await docs.read('Embers', 'Outline.md'))?.text).toMatch(/^# Embers — chapter outline[\s\S]*## Act three/);
  });

  it('a document counts once it has enough words, and the export formats are the rules’ facts', async () => {
    await docs.save('Embers', 'Marketing/Blurb.md', `# Blurb\n\n${lorem(10)}`);
    await docs.save('Embers', 'Marketing/Keywords.md', lorem(7));
    await fsp.writeFile(path.join(root, 'Embers', 'Exports', 'Embers.pdf'), 'x');
    expect(await docs.facts('Embers')).toEqual({ docs: ['keywords'], exports: ['pdf'] });
    await docs.save('Embers', 'Marketing/Blurb.md', lorem(40));
    expect((await docs.facts('Embers')).docs).toEqual(['blurb', 'keywords']);
    expect(await docs.facts(null)).toEqual({ docs: [], exports: [] });
  });

  it('reach the production rules through the Book’s Write link', async () => {
    await docs.save('Embers', 'Marketing/Blurb.md', lorem(40));
    const tree = { version: 1, projects: [{ id: 'b', name: 'Embers', parentId: null, status: 'active' as const, createdAt: 'x', kind: 'Book' }], links: [{ projectId: 'b', module: 'write', ref: 'Embers' }] } as unknown as ProjectTree;
    const f = await localFacts(tree, 'b', { write: async () => [], hasOutline: async () => false, docs: (folder) => docs.facts(folder) });
    expect([f.docs, f.exports]).toEqual([['blurb'], []]);
  });
});
