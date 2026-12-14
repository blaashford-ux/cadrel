import { describe, expect, it } from 'vitest';
import { checkFont, libraryFamilies, readFontInfo, type LibraryFace } from './fontLibrary';
import { fsTypeOf, shippedFontBytes, withFamilyName, withFsType } from './testing/fontFixtures';

const base = shippedFontBytes('marcellus');

describe('reading an uploaded font', () => {
  it('reads the family, weight and licence flags of a real font', () => {
    const i = readFontInfo(shippedFontBytes('eb-garamond', 'Italic.ttf'));
    expect('error' in i).toBe(false);
    if ('error' in i) return;
    expect(i.family).toBe('EB Garamond');
    expect(i.italic).toBe(true);
    expect(i.weight).toBe(400);
    expect(i.ext).toBe('ttf');
    expect(i.fsType).toBe(fsTypeOf(shippedFontBytes('eb-garamond', 'Italic.ttf')));
    const b = readFontInfo(shippedFontBytes('eb-garamond', 'Bold.ttf'));
    expect('error' in b ? 0 : b.weight).toBe(700);
  });

  it('refuses things that are not a plain TrueType or OpenType file, with the reason', () => {
    expect(checkFont(new Uint8Array(4))).toMatchObject({ ok: false });
    expect(checkFont(new TextEncoder().encode('this is just text, not a font at all'))).toMatchObject({ ok: false, reason: expect.stringMatching(/isn’t a TrueType or OpenType/) });
    expect(checkFont(new TextEncoder().encode('wOFF0000000000000000'))).toMatchObject({ ok: false, reason: expect.stringMatching(/\.woff/) });
    expect(checkFont(new TextEncoder().encode('ttcf0000000000000000'))).toMatchObject({ ok: false, reason: expect.stringMatching(/collections/) });
    // a truncated real font is damaged, not a crash
    expect(checkFont(base.slice(0, 600))).toMatchObject({ ok: false, reason: expect.stringMatching(/damaged/) });
  });
});

describe('the embedding licence (OS/2 fsType)', () => {
  const marcellus = checkFont(base);
  it('a shipped open-licence font is allowed everywhere', () => {
    expect(marcellus).toMatchObject({ ok: true, use: 'all' });
  });
  it('refuses a Restricted-licence font and says why', () => {
    const r = checkFont(withFsType(base, 0x0002));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toMatch(/Marcellus/);
    expect(r.reason).toMatch(/Restricted/);
    expect(r.reason).toMatch(/embedding is forbidden/);
    expect(r.reason).toMatch(/fsType 2/);
  });
  it('refuses a bitmap-only licence', () => {
    const r = checkFont(withFsType(base, 0x0200));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/bitmap/);
  });
  it('lets a preview-and-print font in for print only, and says so', () => {
    const r = checkFont(withFsType(base, 0x0004));
    expect(r).toMatchObject({ ok: true, use: 'print' });
    if (r.ok) expect(r.note).toMatch(/print PDF but not embedded in ebooks/);
  });
  it('allows installable and editable embedding; restricted wins when flags are mixed', () => {
    expect(checkFont(withFsType(base, 0x0008))).toMatchObject({ ok: true, use: 'all' });
    expect(checkFont(withFsType(base, 0x0000))).toMatchObject({ ok: true, use: 'all' });
    expect(checkFont(withFsType(base, 0x0002 | 0x0004))).toMatchObject({ ok: false });
    const ns = checkFont(withFsType(base, 0x0100));
    expect(ns).toMatchObject({ ok: true, use: 'all' });
    if (ns.ok) expect(ns.note).toMatch(/subset/);
  });
});

describe('library families', () => {
  const face = (id: string, family: string, weight: number, italic: boolean, use: 'all' | 'print' = 'all'): LibraryFace => ({ id: id.padEnd(64, '0'), family, subfamily: '', weight, italic, ext: 'ttf', use, fsType: 0, size: 1, addedAt: '' });
  it('groups faces by family, regular first, and carries the strictest use', () => {
    const fam = libraryFamilies([face('b', 'Zed', 700, false), face('a', 'Zed', 400, false), face('c', 'Zed', 400, true, 'print'), face('d', 'Amp', 400, false)], '/lib');
    expect(fam.map((f) => f.family)).toEqual(['Amp', 'Zed']);
    const zed = fam[1];
    expect(zed.library?.faces[0]).toMatchObject({ weight: 400, style: 'normal' });
    expect(zed.library?.faces).toHaveLength(3);
    expect(zed.library?.use).toBe('print');
    expect(zed.library?.dir).toBe('/lib');
  });
  it('a renamed copy keeps a valid font', () => {
    const r = checkFont(withFamilyName(base, 'Marcellus', 'Marcelluz'));
    expect(r.ok && r.info.family).toBe('Marcelluz');
  });
});
