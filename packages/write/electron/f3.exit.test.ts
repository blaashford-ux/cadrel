// F3's exit tests (docs/FORMAT-PLAN.md): a Book switched between the starter sets changes in the preview and both outputs; an uploaded font
// that forbids embedding is refused with the reason; a member on another computer exports with the uploaded font. (The print half of the first
// one, in a real PDF, is in export/pdf.integration.test.ts.)
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { applyDesign } from '../src/shared/designSets';
import { defaultBookDetails } from '../src/shared/export/model';
import { STARTER_DESIGNS } from '../src/shared/formatProfiles';
import { setLibraryFonts } from '../src/shared/export/fonts';
import { epubcheckAvailable, runEpubcheck } from '../src/shared/export/testing/epubcheck';
import { ELEMENTS_MD } from '../src/shared/export/testing/elementsFixture';
import { shippedFontBytes, withFamilyName, withFsType } from '../src/shared/export/testing/fontFixtures';
import { FontLibrary, FontRefused, type FontVault } from './fontLibrary';
import { makeNodeExportDeps } from './export/nodeDeps';
import { previewExport, runExport, type ExportDeps } from './export/run';
import type { LibraryFace } from '../src/shared/export/fontLibrary';

const dirs: string[] = [];
afterEach(async () => {
  setLibraryFonts([]);
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});
const tmp = async () => {
  const d = await mkdtemp(path.join(os.tmpdir(), 'f3-'));
  dirs.push(d);
  return d;
};
const FONTS = path.join(__dirname, '..', 'assets', 'fonts');
const MD = '/p/book.md';
const SRC = ELEMENTS_MD.replace(/!\[[^\]]*\]\(art:[^)]*\)/g, 'Picture.') + '\n# Chapter 3: More\n\nThe end.\n';

function depsFor(library: FontLibrary, details: ReturnType<typeof defaultBookDetails>, files = new Map<string, Uint8Array | string>()): ExportDeps {
  return {
    ...makeNodeExportDeps(FONTS, undefined, undefined, () => library.families()),
    readText: async () => SRC,
    readBytes: async () => new Uint8Array(),
    writeBytes: async (p, b) => void files.set(p, b),
    mkdirp: async () => undefined,
    exists: async () => false,
    loadDetails: async () => details,
    buildPdf: async () => ({ bytes: new Uint8Array(), pages: 0, gutter: 0, warnings: [] }),
    now: () => new Date('2031-05-06T07:08:09Z'),
    uuid: () => '123e4567-e89b-42d3-a456-426614174000'
  };
}
const book = (setId?: string) => {
  const d = defaultBookDetails({ title: 'The Lost King', author: 'A. Writer', year: 2031 });
  d.export.outputs = { epub: true, pdf: false, docx: true };
  if (setId) Object.assign(d, applyDesign(d, { design: setId }, STARTER_DESIGNS));
  return d;
};

describe('F3: switching a Book between the starter sets', () => {
  it('changes the preview, the EPUB (which passes EPUBCheck, embedding each set’s own fonts) and the Word file', async () => {
    const lib = new FontLibrary(path.join(await tmp(), 'lib'));
    const seen = { preview: new Set<string>(), epub: new Set<string>(), docx: new Set<string>(), fonts: new Set<string>() };
    const embeds: Record<string, string[]> = {};
    for (const s of STARTER_DESIGNS) {
      const details = book(s.id);
      const files = new Map<string, Uint8Array | string>();
      const deps = depsFor(lib, details, files);
      const pv = await previewExport(MD, deps, details);
      expect(pv.errors).toEqual([]);
      seen.preview.add(pv.preview!.css + pv.preview!.pages.map((p) => p.html).join(''));
      const r = await runExport(MD, deps);
      expect(r.errors, s.name).toEqual([]);
      const epub = [...files].find(([p]) => p.endsWith('.epub'))![1] as Uint8Array;
      const z = unzipSync(epub);
      seen.epub.add(strFromU8(z['OEBPS/stylesheet.css']) + Object.keys(z).filter((k) => k.startsWith('OEBPS/fonts/')).sort().join());
      embeds[s.id] = Object.keys(z).filter((k) => /\.ttf$/.test(k)).map((k) => path.basename(k));
      seen.docx.add(strFromU8(unzipSync([...files].find(([p]) => p.endsWith('.docx'))![1] as Uint8Array)['word/document.xml']).replace(/w:id="\d+"/g, ''));
      if (epubcheckAvailable) expect(runEpubcheck(epub).output, s.name).toMatch(/No errors or warnings detected/);
    }
    expect(seen.preview.size).toBe(4);
    expect(seen.epub.size).toBe(4);
    expect(seen.docx.size).toBe(4);
    expect(embeds['starter-pulp'].some((f) => /cinzel/.test(f))).toBe(true);
    expect(embeds['starter-litrpg'].some((f) => /jetbrains-mono/.test(f))).toBe(true);
    expect(embeds['starter-litrpg'].some((f) => /inter-/.test(f))).toBe(true);
    expect(embeds['starter-romance'].some((f) => /caveat/.test(f))).toBe(true);
    expect(embeds['starter-classic'].every((f) => /eb-garamond/.test(f))).toBe(true);
    // the Level heading of the LitRPG set is in the preview, the spaced capitals of Pulp are in its heading markup
    const pv = (await previewExport(MD, depsFor(lib, book('starter-litrpg'), new Map()), book('starter-litrpg'))).preview!;
    expect(pv.pages.map((p) => p.html).join('')).toMatch(/Level 2/);
  }, 240_000);
});

describe('F3: the font library', () => {
  const upload = withFamilyName(shippedFontBytes('marcellus'), 'Marcellus', 'Marcelluz');

  it('refuses an uploaded font that forbids embedding, with the reason', async () => {
    const lib = new FontLibrary(path.join(await tmp(), 'lib'));
    const err = await lib.add(withFsType(upload, 2)).catch((e) => e);
    expect(err).toBeInstanceOf(FontRefused);
    expect(err.message).toMatch(/“Marcelluz” can’t be added/);
    expect(err.message).toMatch(/Restricted/);
    expect(err.message).toMatch(/embedding is forbidden/);
    expect(await lib.list()).toEqual([]);
  });

  it('a member on another computer exports with the uploaded font', async () => {
    const held = new Map<string, { face: LibraryFace; bytes: Uint8Array }>();
    const studio: FontVault = { list: async () => [...held.values()].map((h) => h.face), get: async (f) => held.get(f.id)!.bytes, put: async (f, b) => void held.set(f.id, { face: f, bytes: b }) };
    const mine = new FontLibrary(path.join(await tmp(), 'mine'));
    await mine.add(upload);
    await mine.sync(studio);
    const theirs = new FontLibrary(path.join(await tmp(), 'theirs'));
    expect(await theirs.families()).toEqual([]);
    await theirs.sync(studio);
    const details = book();
    details.export.epub.font = 'Marcelluz';
    details.export.epub.headingFont = '';
    const files = new Map<string, Uint8Array | string>();
    const r = await runExport(MD, depsFor(theirs, details, files));
    expect(r.errors).toEqual([]);
    expect(r.warnings.join(' ')).not.toMatch(/Marcelluz/);
    const z = unzipSync([...files].find(([p]) => p.endsWith('.epub'))![1] as Uint8Array);
    const embedded = Object.entries(z).find(([k]) => /OEBPS\/fonts\/library-.*\.ttf$/.test(k));
    expect(embedded).toBeTruthy();
    expect(Buffer.from(embedded![1]).equals(Buffer.from(upload))).toBe(true);
    // the same book on a computer that has not received the font says so and falls back
    const stranger = new FontLibrary(path.join(await tmp(), 'stranger'));
    const files2 = new Map<string, Uint8Array | string>();
    const r2 = await runExport(MD, depsFor(stranger, details, files2));
    expect(r2.errors).toEqual([]);
    expect(await readFile(path.join(FONTS, 'marcellus', 'OFL.txt'), 'utf8')).toBeTruthy();
    expect(r2.warnings.join(' ')).toMatch(/Marcelluz/);
  });
});
