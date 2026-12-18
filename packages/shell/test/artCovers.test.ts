// The Format page's cover picker over Art: the pictures a book may use as its cover, read from the vault as they stand (no export from Art needed).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import path from 'node:path';
import { ArtCovers } from '../src/main/artCovers';
import { FakeVault, fixture, jpeg, psd, type Fixture } from './artFixture';

let f: Fixture, vault: FakeVault, covers: ArtCovers;
const DIR = '/projects';
const book4 = () => path.join(DIR, 'Book Four', 'book.md');
const make = async (projectId: string, fileId: string, kind: string, name: string) => ((await f.me().assets.create({ projectId, fileId, kind: kind as 'cover', name })) as { id: string }).id;

beforeEach(async () => {
  f = await fixture();
  vault = new FakeVault([
    { fileId: 'cov', path: 'Book Four/Art/cover.jpg', projectId: f.book4, versions: [jpeg(1600, 2560, 1), jpeg(1600, 2560, 2), jpeg(1600, 2560, 3)] },
    { fileId: 'psd', path: 'Book Four/Art/cover.psd', projectId: f.book4, versions: [psd(8, 4)] },
    { fileId: 'ser', path: 'Dragon Rider/Art/banner.png', projectId: f.series, versions: [jpeg(100, 50, 9)] },
    { fileId: 'other', path: 'Book One/Art/cover.jpg', projectId: f.book1, versions: [jpeg(1600, 2560, 5)] }
  ]);
  await f.register(vault);
  const folders = async () => new Map<string, string | null>([['Book Four', f.book4], ['Book One', f.book1], ['Loose', null]]);
  covers = new ArtCovers(f.studio, f.host, () => vault, folders, () => DIR);
});
afterEach(() => f.close());

describe('the cover picker over Art', () => {
  it('offers the book’s own pictures and the series’ above it, never a sibling book’s, nor a Photoshop file, with the version that would be used', async () => {
    const cov = await make(f.book4, 'cov', 'cover', 'Front cover');
    await make(f.book4, 'psd', 'cover', 'Layered');
    await make(f.series, 'ser', 'banner', 'Series banner');
    await make(f.book1, 'other', 'cover', 'Book One cover');
    await f.me().assets.approve(cov, 2, 'ok');
    const list = await covers.covers(book4());
    expect(list.map((c) => c.name)).toEqual(['Front cover', 'Series banner']);
    expect(list[0]).toMatchObject({ version: 2, approved: true, format: 'jpeg', width: 1600, height: 2560, kind: 'cover' });
    expect(list[1]).toMatchObject({ version: 1, approved: false });
  });

  it('gives the approved version’s bytes, or the newest with approved false, without anything being exported', async () => {
    const cov = await make(f.book4, 'cov', 'cover', 'Front cover');
    const before = await covers.image(book4(), cov);
    expect(before).toMatchObject({ version: 3, approved: false, name: 'Front cover' });
    expect(before!.bytes).toEqual(vault.list[0]!.versions[2]);
    await f.me().assets.approve(cov, 2, 'ok');
    const after = await covers.image(book4(), cov);
    expect(after).toMatchObject({ version: 2, approved: true });
    expect(after!.bytes).toEqual(vault.list[0]!.versions[1]);
  });

  it('refuses a picture outside the book’s reach, a retired one, and a book with no project', async () => {
    const mine = await make(f.book4, 'cov', 'cover', 'Front cover');
    const sibling = await make(f.book1, 'other', 'cover', 'Book One cover');
    expect(await covers.image(book4(), sibling)).toBeNull();
    expect(await covers.image(book4(), 'nope')).toBeNull();
    expect(await covers.covers(path.join(DIR, 'Loose', 'x.md'))).toEqual([]);
    expect(await covers.covers('/elsewhere/x.md')).toEqual([]);
    await f.me().assets.retire(mine, 'old');
    expect(await covers.covers(book4())).toEqual([]);
  });
});
