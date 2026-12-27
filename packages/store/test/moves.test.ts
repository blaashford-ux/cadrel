// Renames, moves and deletes that stick (docs/UX-PLAN.md step 3 and A1): on one computer and on two, with the file's history intact.
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DirBlobs, LocalVault, VaultError, memoryStudioDb, type StudioDb } from '../src';

let root: string, db: StudioDb, blobs: DirBlobs;
let n = 0;
const clock = () => new Date(Date.UTC(2026, 10, 10, 10, 0, n++));
const seat = (person: string, machine: string) => {
  const dir = path.join(root, `${person}-${machine}`);
  return { dir, v: new LocalVault({ db, studioId: 's1', blobs, dir, personId: person, machine, now: clock }) };
};
const put = async (dir: string, rel: string, text: string) => {
  const f = path.join(dir, ...rel.split('/'));
  await fsp.mkdir(path.dirname(f), { recursive: true });
  await fsp.chmod(f, 0o644).catch(() => undefined);
  await fsp.writeFile(f, text);
};
const read = (dir: string, rel: string) => fsp.readFile(path.join(dir, ...rel.split('/')), 'utf8').catch(() => null);
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof VaultError ? e.code : `other:${(e as Error).message}`));
const rows = async (v: LocalVault) => (await v.list()).map((e) => [e.path, e.status]);

beforeEach(async () => {
  root = await fsp.mkdtemp(path.join(os.tmpdir(), 'cadrel-moves-'));
  db = memoryStudioDb();
  blobs = new DirBlobs(path.join(root, 'blobs'));
  n = 0;
});
afterEach(async () => {
  db.close();
  await fsp.rm(root, { recursive: true, force: true });
});

async function twoComputers() {
  const a = seat('ana', 'pc');
  const b = seat('ana', 'laptop');
  await put(a.dir, 'Saga/ch1.md', 'one');
  await a.v.add('Saga/ch1.md', 'first', 'book1');
  await b.v.getLatest(undefined, { fetchMissing: true });
  return { a, b };
}

describe('rename and move', () => {
  it('leaves one file under the new name with its history, on both computers', async () => {
    const { a, b } = await twoComputers();
    const id = (await a.v.status('Saga/ch1.md')).fileId;
    await a.v.move('Saga/ch1.md', 'Saga/chapter one.md');
    expect(await rows(a.v)).toEqual([['Saga/chapter one.md', 'latest']]);
    await b.v.getLatest(undefined, { fetchMissing: true });
    expect(await rows(b.v)).toEqual([['Saga/chapter one.md', 'latest']]);
    expect(await read(b.dir, 'Saga/ch1.md')).toBeNull();
    expect((await b.v.status('Saga/chapter one.md')).fileId).toBe(id);
    expect((await b.v.history('Saga/chapter one.md')).map((x) => x.comment)).toEqual(['first']);
  });
  it('moves a whole folder to another project at once, or nothing', async () => {
    const { a, b } = await twoComputers();
    await put(a.dir, 'Saga/ch2.md', 'two');
    await a.v.add('Saga/ch2.md', 'first', 'book1');
    await b.v.getLatest(undefined, { fetchMissing: true });
    await b.v.checkOut('Saga/ch2.md');
    expect(await code(a.v.move('Saga', 'Sequel', { projectId: 'book2' }))).toBe('locked');
    expect((await rows(a.v)).map((r) => r[0])).toEqual(['Saga/ch1.md', 'Saga/ch2.md']);
    await b.v.undoCheckOut('Saga/ch2.md');
    await a.v.move('Saga', 'Sequel', { projectId: 'book2' });
    await b.v.getLatest();
    expect((await rows(b.v)).map((r) => r[0])).toEqual(['Sequel/ch1.md', 'Sequel/ch2.md']);
    expect((await db.all<{ p: string }>('SELECT project_id AS p FROM file_card')).map((r) => r.p)).toEqual(['book2', 'book2']);
  });
  it('refuses a name that is taken', async () => {
    const { a } = await twoComputers();
    await put(a.dir, 'Saga/ch2.md', 'two');
    await a.v.add('Saga/ch2.md');
    expect(await code(a.v.move('Saga/ch1.md', 'Saga/CH2.md'))).toBe('exists');
    expect(await read(a.dir, 'Saga/ch1.md')).toBe('one');
  });
});

describe('delete and restore', () => {
  it('stays deleted after a sync, on both computers, and can be restored', async () => {
    const { a, b } = await twoComputers();
    await a.v.remove('Saga/ch1.md');
    await a.v.getLatest(undefined, { fetchMissing: true });
    await b.v.getLatest(undefined, { fetchMissing: true });
    expect(await rows(a.v)).toEqual([]);
    expect(await rows(b.v)).toEqual([]);
    const [gone] = await b.v.removed();
    expect(gone).toMatchObject({ path: 'Saga/ch1.md', version: 1, projectId: 'book1' });
    await b.v.restore([gone!.id]);
    expect(await read(b.dir, 'Saga/ch1.md')).toBe('one');
    await a.v.getLatest(undefined, { fetchMissing: true });
    expect(await read(a.dir, 'Saga/ch1.md')).toBe('one');
  });
  it('frees the name, and will not restore over a new file of that name', async () => {
    const { a } = await twoComputers();
    await a.v.remove('Saga/ch1.md');
    await put(a.dir, 'Saga/ch1.md', 'another');
    await a.v.add('Saga/ch1.md');
    expect(await code(a.v.restore([(await a.v.removed())[0]!.id]))).toBe('exists');
  });
  it('never deletes a copy with changes of its own', async () => {
    const { a, b } = await twoComputers();
    await put(b.dir, 'Saga/ch1.md', 'written on the train');
    expect(await code(b.v.remove('Saga/ch1.md'))).toBe('conflict');
    await a.v.remove('Saga/ch1.md');
    await b.v.getLatest();
    expect(await read(b.dir, 'Saga/ch1.md')).toBe('written on the train');
    expect(await rows(b.v)).toEqual([['Saga/ch1.md', 'untracked']]);
  });
  it('lists a file deleted outside Cadrel as missing, and does not quietly fetch it back', async () => {
    const { a } = await twoComputers();
    await fsp.chmod(path.join(a.dir, 'Saga/ch1.md'), 0o644);
    await fsp.rm(path.join(a.dir, 'Saga/ch1.md'));
    const r = await a.v.getLatest(undefined, { fetchMissing: true });
    expect(r.updated).toEqual([]);
    expect(await rows(a.v)).toEqual([['Saga/ch1.md', 'missing']]);
    await a.v.getLatest(['Saga/ch1.md']); // asked for by name: restored
    expect(await read(a.dir, 'Saga/ch1.md')).toBe('one');
  });
});
