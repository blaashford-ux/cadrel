import { describe, expect, it } from 'vitest';
import { applyDesign, DESIGN_PATHS, designFrom, designOverrides, linkedDesign, sanitizeDesignLink, sanitizeDesignSets, upsertDesignSet } from './designSets';
import { defaultBookDetails } from './export/model';
import { MATTER_PATHS } from './matterSets';

describe('design set fields', () => {
  it('carry the look and never the page size, ISBN, language or cover', () => {
    for (const p of ['export.epub.font', 'export.pdf.headingFont', 'export.sceneBreak', 'export.chapterHeading', 'export.epub.dropCaps', 'export.pdf.chapterSink']) expect(DESIGN_PATHS).toContain(p);
    for (const p of ['export.pdf.trim', 'export.pdf.outerMargin', 'copyright.isbn', 'export.epub.language', 'export.epub.coverImage', 'export.outputs.pdf', 'title']) expect(DESIGN_PATHS).not.toContain(p);
  });
  it('do not overlap the matter sets', () => {
    const matter = new Set([...MATTER_PATHS.front, ...MATTER_PATHS.back]);
    expect(DESIGN_PATHS.filter((p) => matter.has(p))).toEqual([]);
  });
  it('keep only design fields, validated', () => {
    expect(designOverrides({ 'export.epub.fontSize': 14, 'export.pdf.trim': '6x9', nonsense: 1, 'export.pdf.fontSize': 999 })).toEqual({ 'export.epub.fontSize': 14, 'export.pdf.fontSize': 16 });
    expect(sanitizeDesignLink({ design: '../x' })).toEqual({ design: null });
  });
});

describe('applying a design set', () => {
  const base = defaultBookDetails({ title: 'T', author: 'A' });
  const look = structuredClone(base);
  look.export.sceneBreak = '* * *';
  look.export.epub.fontSize = 13;
  const sets = [{ id: 'a', name: 'Pulp', overrides: designFrom(look), updated: '' }];
  it('lays the set over the book and leaves everything else', () => {
    const out = applyDesign(base, { design: 'a' }, sets);
    expect(out.export.sceneBreak).toBe('* * *');
    expect(out.export.pdf.trim).toBe(base.export.pdf.trim);
    expect(out.title).toBe('T');
  });
  it('ignores a link to a set that is gone', () => {
    expect(linkedDesign({ design: 'gone' }, sets)).toEqual({});
    expect(applyDesign(base, { design: 'gone' }, sets)).toBe(base);
  });
});

describe('saving design sets', () => {
  let n = 0;
  const id = () => `id${++n}`;
  it('creates, renames and refuses a duplicate or blank name', () => {
    const a = upsertDesignSet([], { name: 'Classic', overrides: { 'export.sceneBreak': '#' } }, 't', id);
    expect(a.saved.overrides).toEqual({ 'export.sceneBreak': '#' });
    expect(() => upsertDesignSet(a.sets, { name: 'classic' }, 't', id)).toThrow(/already/);
    expect(() => upsertDesignSet(a.sets, { name: ' ' }, 't', id)).toThrow(/name/);
    const r = upsertDesignSet(a.sets, { id: a.saved.id, name: 'Pulp' }, 't', id);
    expect(r.sets).toHaveLength(1);
    expect(r.saved.overrides).toEqual({ 'export.sceneBreak': '#' });
  });
  it('drops duplicate ids and nameless sets on load', () => {
    expect(sanitizeDesignSets({ sets: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }, { id: 'c', name: '' }] })).toHaveLength(1);
  });
});

describe('the print layout settings and the design sets and layers', () => {
  it('hyphenation, widow and orphan lines and the footnote mode are part of a look; tweaks, overrides, bleed and colour are not', () => {
    for (const p of ['export.pdf.hyphenate', 'export.pdf.widows', 'export.pdf.orphans', 'export.pdf.footnotes']) expect(DESIGN_PATHS, p).toContain(p);
    for (const p of ['export.printTweaks', 'export.chapterOverrides', 'export.pdf.bleed', 'export.pdf.colour']) expect(DESIGN_PATHS, p).not.toContain(p);
  });
  it('a design set carries them to another book, which keeps its own tweaks and overrides', () => {
    const a = defaultBookDetails({ title: 'A', author: 'X' });
    a.export.pdf.hyphenate = true;
    a.export.pdf.widows = 3;
    a.export.pdf.footnotes = 'endnotes';
    a.export.printTweaks = [{ id: 't', kind: 'tighten', edition: '', chapter: 'One', quote: 'q', before: '', hash: 'abcd1234' }];
    const set = { id: 's', name: 'S', overrides: designFrom(a), updated: '' };
    expect(set.overrides['export.pdf.hyphenate']).toBe(true);
    expect(Object.keys(set.overrides).some((k) => k.startsWith('export.printTweaks'))).toBe(false);
    const b = defaultBookDetails({ title: 'B', author: 'Y' });
    b.export.chapterOverrides = [{ title: 'Mine', noDropCap: true }];
    const r = applyDesign(b, { design: 's' }, [set]);
    expect(r.export.pdf.hyphenate).toBe(true);
    expect(r.export.pdf.widows).toBe(3);
    expect(r.export.pdf.footnotes).toBe('endnotes');
    expect(r.export.chapterOverrides).toEqual([{ title: 'Mine', noDropCap: true }]);
    expect(r.export.printTweaks).toEqual([]);
  });
});
