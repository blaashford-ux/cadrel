import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { FontLibrary, FontRefused, type FontVault } from './fontLibrary';
import { faceFile, type LibraryFace } from '../src/shared/export/fontLibrary';
import { vaultFonts, FONT_FOLDER, type VaultLike } from './fontVault';
import { shippedFontBytes, withFamilyName, withFsType } from '../src/shared/export/testing/fontFixtures';
import { setLibraryFonts } from '../src/shared/export/fonts';
import { defaultBookDetails } from '../src/shared/export/model';
import { runExport, type ExportDeps } from './export/run';
import { makeNodeExportDeps } from './export/nodeDeps';
import { epubcheckAvailable, runEpubcheck } from '../src/shared/export/testing/epubcheck';

const dirs: string[] = [];
const tmp = async () => {
  const d = await fsp.mkdtemp(path.join(os.tmpdir(), 'fontlib-'));
  dirs.push(d);
  return d;
};
afterEach(async () => {
  setLibraryFonts([]);
  for (const d of dirs.splice(0)) await fsp.rm(d, { recursive: true, force: true });
});

const MARC = shippedFontBytes('marcellus');
const UPLOAD = withFamilyName(MARC, 'Marcellus', 'Marcelluz'); // a font nobody shipped: stands in for an upload
const lib = async () => new FontLibrary(path.join(await tmp(), 'font-library'));

/** A Studio vault shared by every "computer" in a test. */
function sharedVault(): FontVault & { held: Map<string, { face: LibraryFace; bytes: Uint8Array }> } {
  const held = new Map<string, { face: LibraryFace; bytes: Uint8Array }>();
  return {
    held,
    list: async () => [...held.values()].map((h) => h.face),
    get: async (f) => held.get(f.id)!.bytes,
    put: async (f, b) => void held.set(f.id, { face: f, bytes: b })
  };
}

describe('the font library', () => {
  it('stores an upload, refuses a restricted one with the reason, and keeps nothing of the refused file', async () => {
    const l = await lib();
    const r = await l.add(UPLOAD);
    expect(r.face).toMatchObject({ family: 'Marcelluz', use: 'all' });
    expect(r.already).toBe(false);
    expect((await l.add(UPLOAD)).already).toBe(true);
    await expect(l.add(withFsType(UPLOAD, 2))).rejects.toThrow(FontRefused);
    await expect(l.add(withFsType(UPLOAD, 2))).rejects.toThrow(/Restricted.*embedding is forbidden/);
    expect((await l.list()).map((f) => f.family)).toEqual(['Marcelluz']);
    expect((await l.families())[0]).toMatchObject({ family: 'Marcelluz', library: { use: 'all' } });
  });

  it('removing a font takes it off this computer and it is not fetched back', async () => {
    const l = await lib();
    const vault = sharedVault();
    const { face } = await l.add(UPLOAD);
    await l.sync(vault);
    expect(vault.held.size).toBe(1);
    await l.remove(face.id);
    expect(await l.list()).toEqual([]);
    const again = await l.sync(vault);
    expect(again.pulled).toEqual([]);
    expect(await l.list()).toEqual([]);
  });
});

describe('sharing fonts through the Studio', () => {
  it('a font uploaded on one computer reaches another', async () => {
    const vault = sharedVault();
    const a = await lib();
    const b = await lib();
    await a.add(UPLOAD);
    const up = await a.sync(vault);
    expect(up.pushed).toEqual(['Marcelluz']);
    const down = await b.sync(vault);
    expect(down.pulled).toEqual(['Marcelluz']);
    expect((await b.families())[0].family).toBe('Marcelluz');
    // and a second sync changes nothing
    expect(await b.sync(vault)).toMatchObject({ pulled: [], pushed: [], refused: [], errors: [] });
  });

  it('a font that arrives with a forbidden licence is refused on this side too, and one that does not match its id is not taken', async () => {
    const vault = sharedVault();
    const bad = withFsType(UPLOAD, 2);
    const a = await lib();
    // put one in by hand, as a damaged or hostile vault could
    const sneaky = new FontLibrary(path.join(await tmp(), 'x'));
    const id = (await sneaky.add(UPLOAD)).face.id;
    const face = { ...(await sneaky.list())[0] };
    vault.held.set('1'.repeat(64), { face: { ...face, id: '1'.repeat(64) }, bytes: bad });
    vault.held.set(id, { face, bytes: bad });
    const r = await a.sync(vault);
    expect(r.pulled).toEqual([]);
    expect(r.refused.length).toBe(2);
    expect(r.refused[0].reason).toMatch(/Restricted|does not match/);
    expect(await a.list()).toEqual([]);
  });
});

describe('the Studio vault as the font store', () => {
  /** The store package's LocalVault, reduced to what the library uses: files added to it are kept, and listed. */
  function fakeVault(dir: string, shared: Map<string, Uint8Array>): VaultLike {
    return {
      list: async () => [...shared.keys()].map((p) => ({ path: p, fileId: 'f-' + p })),
      read: async (rel) => shared.get(rel)!,
      add: async (rel) => {
        if (shared.has(rel)) throw new Error('A file with that name is already in the vault.');
        shared.set(rel, new Uint8Array(await fsp.readFile(path.join(dir, ...rel.split('/')))));
      }
    };
  }
  it('puts a font and its name card in the vault folder, and another computer reads them back', async () => {
    const shared = new Map<string, Uint8Array>();
    const dirA = await tmp();
    const dirB = await tmp();
    const a = await lib();
    const b = await lib();
    await a.add(UPLOAD);
    const ra = await a.sync(vaultFonts(fakeVault(dirA, shared), dirA)!);
    expect(ra.errors).toEqual([]);
    expect([...shared.keys()].every((k) => k.startsWith(`${FONT_FOLDER}/`))).toBe(true);
    expect([...shared.keys()].some((k) => k.endsWith('.json'))).toBe(true);
    const rb = await b.sync(vaultFonts(fakeVault(dirB, shared), dirB)!);
    expect(rb).toMatchObject({ pulled: ['Marcelluz'], errors: [], refused: [] });
    const f = (await b.list())[0];
    expect(new Uint8Array(await b.read(f))).toEqual(UPLOAD);
    expect(faceFile(f)).toMatch(/\.ttf$/);
    // a retried put of a font already there is fine
    await vaultFonts(fakeVault(dirA, shared), dirA)!.put(f, UPLOAD);
  });
  it('there is no font store without a vault', () => {
    expect(vaultFonts(null, '/x')).toBeNull();
  });
});

describe('exporting with an uploaded font', () => {
  const MD = '/p/book.md';
  const SRC = '# Chapter 1: One\n\n"Hi," she said, and the door opened.\n\n# Chapter 2: Two\n\nBye.\n';
  async function exportWith(bytes: Uint8Array, set: (d: ReturnType<typeof defaultBookDetails>) => void) {
    const l = await lib();
    await l.add(bytes);
    const fontsDir = path.join(__dirname, '..', 'assets', 'fonts');
    const node = makeNodeExportDeps(fontsDir, undefined, undefined, () => l.families());
    const files = new Map<string, Uint8Array | string>([[MD, SRC]]);
    const details = defaultBookDetails({ title: 'The Lost King', author: 'A. Writer', year: 2031 });
    details.export.outputs = { epub: true, pdf: false, docx: true };
    set(details);
    const deps: ExportDeps = {
      ...node,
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
    const result = await runExport(MD, deps);
    return { result, files };
  }
  const epubOf = (files: Map<string, Uint8Array | string>) => unzipSync([...files].find(([p]) => p.endsWith('.epub'))![1] as Uint8Array);

  it('embeds it in the EPUB (no OFL file, the owner’s licence is theirs), passes EPUBCheck, and names it in the DOCX', async () => {
    const { result, files } = await exportWith(UPLOAD, (d) => {
      d.export.epub.font = 'Marcelluz';
      d.export.epub.headingFont = '';
      d.export.pdf.font = 'Marcelluz';
    });
    expect(result.errors).toEqual([]);
    const z = epubOf(files);
    const fonts = Object.keys(z).filter((k) => k.startsWith('OEBPS/fonts/'));
    expect(fonts).toHaveLength(1);
    expect(fonts[0]).toMatch(/library-.*\.ttf$/);
    expect(strFromU8(z['OEBPS/stylesheet.css'])).toMatch(/font-family: "Marcelluz"[^}]*src: url\("fonts\/library-/);
    expect(strFromU8(z['OEBPS/content.opf'])).toMatch(/media-type="font\/ttf"/);
    if (epubcheckAvailable) {
      const r = runEpubcheck([...files].find(([p]) => p.endsWith('.epub'))![1] as Uint8Array);
      expect(r.output, r.output).toMatch(/No errors or warnings detected/);
    }
    const docx = unzipSync([...files].find(([p]) => p.endsWith('.docx'))![1] as Uint8Array);
    expect(strFromU8(docx['word/document.xml'])).toContain('w:ascii="Marcelluz"');
  });

  it('a preview-and-print font is not embedded in the EPUB, and the export says so', async () => {
    const { result, files } = await exportWith(withFsType(UPLOAD, 4), (d) => {
      d.export.epub.font = 'Marcelluz';
      d.export.epub.headingFont = '';
    });
    expect(result.errors).toEqual([]);
    expect(result.warnings.join('\n')).toMatch(/Marcelluz.*preview and print only.*EPUB doesn’t embed it/);
    const z = epubOf(files);
    expect(Object.keys(z).filter((k) => k.startsWith('OEBPS/fonts/'))).toEqual([]);
  });

  it('a design that names an uploaded font for letters embeds it alongside the book fonts', async () => {
    const { files } = await exportWith(UPLOAD, (d) => {
      d.export.design.elements.letterFont = 'Marcelluz';
    });
    const z = epubOf(files);
    const names = Object.keys(z).filter((k) => k.startsWith('OEBPS/fonts/'));
    expect(names.some((n) => /library-/.test(n))).toBe(true);
    expect(names.some((n) => /eb-garamond/.test(n))).toBe(true);
    expect(strFromU8(z['OEBPS/stylesheet.css'])).toMatch(/div\.letter, div\.letter p \{ font-family: "Marcelluz"/);
  });
});
