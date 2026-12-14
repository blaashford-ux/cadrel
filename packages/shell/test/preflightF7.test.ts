// F7's exit tests, on a real Studio and a real vault: Preflight lists EPUBCheck's errors for a broken EPUB; and changing the trim makes the cover
// stale, both in Cover & Art (the Cover Designer's list) and in Preflight, by the same comparison.
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assembleBook } from '@cadrel/write/src/shared/export/assemble';
import { buildEpub } from '@cadrel/write/src/shared/export/epub';
import { defaultBookDetails } from '@cadrel/write/src/shared/export/model';
import { locateEpubCheck } from '@cadrel/write/electron/export/epubcheck';
import { CoverDesign } from '../src/main/coverDesign';
import { setEpubcheckRoots } from '../src/main/epubcheck';
import { publishPrintEditions, type MadeEdition } from '../src/main/editionSpecs';
import { Preflight, PreflightError, epubcheckFindings } from '../src/main/preflight';
import { VaultHost } from '../src/main/vaultHost';
import { newDesign, serialize } from '../src/shared/cover/doc';
import { applyEditionSpec } from '../src/shared/cover/editionSize';
import { FakeVault, fixture, jpeg, type Fixture } from './artFixture';

const ASSETS = path.resolve(__dirname, '../../write/assets');
const haveEpubCheck = 'found' in locateEpubCheck([ASSETS], {});
// CI builds the bundled EPUBCheck before the tests; a missing one there is a failure, not a skip
const real = (haveEpubCheck || process.env.CI ? it : it.skip) as typeof it;

const COVER = jpeg(1600, 2560, 7);
const SRC = '# Chapter 1: Coming Back\n\nShe said so.\n\n# Chapter 2: Leaving\n\nGone.\n';
function epubBytes(): Uint8Array {
  const d = defaultBookDetails({ title: 'Dragon Rider', author: 'Ash Wilder', year: 2026 });
  d.copyright.isbn = '978-1-23456-789-7';
  const r = assembleBook(SRC, d, { now: new Date('2026-11-19T00:00:00Z'), uuid: () => '123e4567-e89b-12d3-a456-426614174000' });
  return buildEpub(r.build!, { bytes: COVER, ext: 'jpg' });
}
/** The same EPUB with a chapter taken out of the zip (the manifest still lists it) and another's XML broken. */
function brokenEpub(): Uint8Array {
  const files = unzipSync(epubBytes());
  const names = Object.keys(files);
  delete files[names.find((n) => /text\/chapter2\.xhtml$/.test(n))!];
  const c1 = names.find((n) => /text\/chapter1\.xhtml$/.test(n))!;
  files[c1] = strToU8(new TextDecoder().decode(files[c1]).replace('</body>', '<p>unclosed</body>'));
  const { mimetype, ...rest } = files;
  return zipSync({ mimetype: [mimetype!, { level: 0 }], ...rest });
}

describe('Preflight runs EPUBCheck (F7)', () => {
  let f: Fixture;
  beforeEach(async () => (f = await fixture()));
  afterEach(() => f.close());
  let n = 0;
  const setup = async (bytes: Uint8Array, runner?: ConstructorParameters<typeof Preflight>[3]) => {
    const vault = new FakeVault([{ fileId: `epub${++n}`, path: `Book Four/Exports/book${n}.epub`, projectId: f.book4, versions: [bytes] }]);
    await f.register(vault);
    return Object.assign(new Preflight(f.studio, f.host, vault, runner, undefined, () => '2026-12-19T00:00:00Z'), { id: `epub${n}` });
  };

  real('lists EPUBCheck’s errors for a broken EPUB, from the bundled copy, each with its rule and the file', async () => {
    setEpubcheckRoots([ASSETS]);
    const pre = await setup(brokenEpub());
    const v = await pre.run(pre.id, null);
    if (!v.available) throw new Error(v.reason);
    expect(v.epubcheck).toBe('used');
    const found = v.results.filter((r) => r.ruleId.startsWith('epubcheck.'));
    expect(found.filter((r) => r.grade === 'error').length).toBeGreaterThanOrEqual(2);
    expect(found.map((r) => r.ruleId)).toEqual(expect.arrayContaining(['epubcheck.RSC-001']));
    expect(found.find((r) => r.ruleId === 'epubcheck.RSC-001')!.location).toMatch(/chapter2\.xhtml/);
    expect(v.run.ready).toBe(false);
    expect(v.results.map((r) => r.ruleId)).not.toContain('epubcheck.notrun');
    setEpubcheckRoots([]);
  }, 60_000);

  real('a sound EPUB from Write passes EPUBCheck with no errors', async () => {
    setEpubcheckRoots([ASSETS]);
    const pre = await setup(epubBytes());
    const v = await pre.run(pre.id, null);
    if (!v.available) throw new Error(v.reason);
    expect(v.epubcheck).toBe('used');
    expect(v.results.filter((r) => r.ruleId.startsWith('epubcheck.') && r.grade === 'error')).toEqual([]);
    setEpubcheckRoots([]);
  }, 60_000);

  it('when EPUBCheck did not run the run says so as a warning with the reason, and is never left looking like a pass', async () => {
    for (const outcome of [{ status: 'not installed' as const, why: 'EPUBCheck is not bundled with this build' }, { status: 'failed' as const, why: 'EPUBCheck could not run: it did not finish in 120 seconds' }]) {
      const pre = await setup(epubBytes(), async () => outcome);
      const v = await pre.run(pre.id, null);
      if (!v.available) throw new Error(v.reason);
      const w = v.results.find((r) => r.ruleId === 'epubcheck.notrun')!;
      expect(w).toMatchObject({ grade: 'warning', measured: outcome.why });
      expect(v.epubcheck).toBe(outcome.status);
      expect(v.run.warnings).toBeGreaterThan(0);
    }
    expect(epubcheckFindings({ status: 'used', findings: [] })).toEqual([]);
  });

  it('checks against the store’s pack when one is chosen, records which, and refuses one it does not know', async () => {
    const pre = await setup(epubBytes(), async () => ({ status: 'not installed' }));
    const s = await pre.state(f.book4);
    if (!s.available) throw new Error(s.reason);
    expect(s.packs.map((p) => p.id)).toEqual(expect.arrayContaining(['kdp-ebook', 'apple-ebook', 'kobo-ebook', 'google-ebook', 'bn-ebook']));
    expect(s.packs.find((p) => p.id === 'kobo-ebook')).toMatchObject({ verified: '', ageMonths: null });
    const v = await pre.run(pre.id, null, 'apple-ebook');
    if (!v.available) throw new Error(v.reason);
    expect(v.run).toMatchObject({ packId: 'apple-ebook', packVerified: '' });
    expect(v.pack.id).toBe('apple-ebook');
    await expect(pre.run(pre.id, null, 'nonesuch')).rejects.toBeInstanceOf(PreflightError);
  });

  it('reads the accessibility metadata and the languages of the EPUB: Write’s own passes, one stripped of its metadata does not', async () => {
    const pre = await setup(epubBytes(), async () => ({ status: 'not installed' }));
    const sound = await pre.run(pre.id, null);
    if (!sound.available) throw new Error(sound.reason);
    expect(sound.results.filter((r) => r.ruleId.startsWith('access.'))).toEqual([]);
    const files = unzipSync(epubBytes());
    const opf = Object.keys(files).find((n) => n.endsWith('.opf'))!;
    files[opf] = strToU8(new TextDecoder().decode(files[opf]).replace(/<meta property="schema:[^>]*>[^<]*<\/meta>/g, ''));
    const { mimetype, ...rest } = files;
    const bareSetup = await setup(zipSync({ mimetype: [mimetype!, { level: 0 }], ...rest }), async () => ({ status: 'not installed' }));
    const bare = await bareSetup.run(bareSetup.id, null);
    if (!bare.available) throw new Error(bare.reason);
    expect(bare.results.find((r) => r.ruleId === 'access.metadata')).toMatchObject({ grade: 'warning' });
  });
});

describe('the cover link: a changed trim makes the cover stale in Cover & Art and in Preflight (F7)', () => {
  let f: Fixture, vault: VaultHost, work: string, cover: CoverDesign, pre: Preflight;
  const BOOK = 'Dragon Rider/Book Four.md';
  const made = (o: Partial<MadeEdition['spec']> = {}, pages = 300): MadeEdition[] => [{ editionId: 'pb-6x9', name: 'Paperback 6 × 9', pages, madeAt: '2026-12-14T00:00:00Z', spec: { title: 'Dragon Rider', kind: 'paperback', channel: 'kdp', trim: '6x9', paper: 'cream', bleed: true, isbn: '', ...o } }];
  const publish = (m: MadeEdition[]) => publishPrintEditions(f.host.service, f.host.me, BOOK, m);

  beforeEach(async () => {
    f = await fixture();
    work = path.join(f.dir, 'Vault');
    vault = new VaultHost(f.host, { dir: work, blobsDir: path.join(f.dir, 'blobs'), machine: 'pc-a' });
    await fsp.mkdir(work, { recursive: true });
    cover = new CoverDesign(f.studio, f.host, vault, work, path.resolve(__dirname, '../assets'));
    pre = new Preflight(f.studio, f.host, vault, async () => ({ status: 'not installed' }), undefined, () => '2026-12-19T00:00:00Z');
  });
  afterEach(() => f.close());

  const saveWrap = async () => {
    const spec = (await f.me().editionSpecs.list())[0]!;
    const d = applyEditionSpec(newDesign('paperback'), spec)!;
    const w = Math.round(d.canvas.w / 4);
    const h = Math.round(d.canvas.h / 4);
    // the design file is the real wrap; the picture is the same shape at a quarter of the size, which the Cover Designer accepts for a test of this kind
    return cover.save({ projectId: f.book4, name: 'Wrap', design: serialize({ ...d, canvas: { w, h } }), image: await sharp({ create: { width: w, height: h, channels: 3, background: '#223344' } }).png().toBuffer(), front: await sharp({ create: { width: Math.round(w / 2.2), height: h, channels: 3, background: '#223344' } }).png().toBuffer() });
  };
  const staleInCover = async () => {
    const c = await cover.context(f.book4);
    if (!c.available) throw new Error(c.reason);
    return c.designs.find((x) => x.name === 'Wrap')?.stale ?? null;
  };
  it('a wrap sized from the published edition is current; changing the trim (or the page count) flags it in the Cover Designer’s list with the reason', async () => {
    expect(await publish(made())).toMatchObject({ published: 1 });
    const saved = await saveWrap();
    expect(saved.designPath).toMatch(/Wrap\.cadrel-cover\.json$/);
    expect(await staleInCover()).toBeNull();
    // the book is laid out again at another trim
    await publish(made({ trim: '5.5x8.5' }));
    const reasons = await staleInCover();
    expect(reasons).not.toBeNull();
    expect(reasons![0]).toMatch(/6x9.*5\.5x8\.5/);
    // and when the page count moves the spine by more than KDP's tolerance
    await publish(made({}, 300));
    expect(await staleInCover()).toBeNull();
    await publish(made({}, 360));
    expect((await staleInCover())![0]).toMatch(/spine/i);
  });

  it('Preflight flags the same cover as an error, naming the design, by the same comparison', async () => {
    await publish(made());
    await saveWrap();
    // the project's EPUB is registered in the records as a check-in would, beside the cover design the real vault holds
    const epubOnly = new FakeVault([{ fileId: 'epub', path: 'Book Four/Exports/book.epub', projectId: f.book4, versions: [epubBytes()] }]);
    await f.register(epubOnly);
    const real = new Preflight(f.studio, f.host, {
      files: async () => [...(await vault.files()), ...(await epubOnly.files())],
      bytesOf: (id: string, v: number) => (id === 'epub' ? epubOnly.bytesOf(id, v) : vault.bytesOf(id, v)),
      textOf: (id: string, v: number) => (id === 'epub' ? epubOnly.textOf(id, v) : vault.textOf(id, v))
    } as never, async () => ({ status: 'not installed' }), undefined, () => '2026-12-19T00:00:00Z');
    const stale = async () => {
      const v = await real.run('epub', null);
      if (!v.available) throw new Error(v.reason);
      return v.results.filter((r) => r.ruleId === 'cover.stale');
    };
    expect(await stale()).toEqual([]);
    await publish(made({ trim: '5.5x8.5' }));
    const found = await stale();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ grade: 'error', location: expect.stringContaining('Wrap.cadrel-cover.json') });
    expect(found[0]!.measured).toMatch(/6x9.*5\.5x8\.5/);
    // an edition that was never published (an old Studio, or a design made by hand) says nothing here
    await publish(made({ trim: '6x9' }));
    expect(await stale()).toEqual([]);
  });
});
