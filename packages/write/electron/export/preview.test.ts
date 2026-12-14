import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { assembleBook } from '../../src/shared/export/assemble';
import { buildEpub } from '../../src/shared/export/epub';
import { defaultBookDetails } from '../../src/shared/export/model';
import { buildEpubPreview, previewPageId } from '../../src/shared/export/preview';
import { previewExport } from './run';

const SOURCE = '# Chapter One\n\nIt began.\n\n* * *\n\nIt went on.\n\n# Chapter Two\n\nIt ended.\n';
const book = () => {
  const d = defaultBookDetails({ title: 'The Lost King', author: 'A. Writer' });
  d.dedication = { enabled: true, text: 'For Jo' };
  d.back.about = { enabled: true, heading: 'About the Author', text: 'Ann writes.' };
  return d;
};
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

describe('the EPUB preview', () => {
  it('has every document in reading order, with the bodies the EPUB itself has', () => {
    const b = assembleBook(SOURCE, book(), { uuid: () => 'x', now: new Date('2026-01-01') }).build!;
    const p = buildEpubPreview(b, 'data:image/png;base64,AA==');
    expect(p.pages.map((x) => [x.kind, x.label])).toEqual([
      ['cover', 'Cover'],
      ['front', 'Title Page'],
      ['front', 'Copyright'],
      ['front', 'Dedication'],
      ['contents', 'Contents'],
      ['chapter', 'Chapter One'],
      ['chapter', 'Chapter Two'],
      ['back', 'About the Author']
    ]);
    // the Contents page links into the preview, and lists what the EPUB's lists
    const contents = p.pages.find((x) => x.kind === 'contents')!.html;
    expect(contents).toContain(`href="#${previewPageId('chapter1')}"`);
    expect(p.toc.map((t) => t.label)).toEqual(['Chapter One', 'Chapter Two', 'About the Author']);
    // a chapter's body is exactly the EPUB's
    const files = unzipSync(buildEpub(b));
    const xhtml = strFromU8(files['OEBPS/text/chapter1.xhtml']!);
    // (the preview only adds data-b/data-k marks so a click can find its block)
    const unmark = (h: string) => h.replace(/ data-b="-?\d+" data-k="\w+"/g, '');
    expect(xhtml).toContain(unmark(p.pages.find((x) => x.id === 'chapter1')!.html));
    expect(p.pages.find((x) => x.id === 'chapter1')!.html).toContain('scenebreak');
    // the stylesheet applies inside the preview
    expect(p.css).toContain('.epub-body, .epub-body p {');
    expect(p.css).not.toMatch(/^body, p/m);
    expect(p.chapters).toBe(2);
  });

  it('is made from unsaved settings, shows a missing title as a problem rather than nothing, and includes the cover', async () => {
    const d = book();
    d.title = '';
    d.export.epub.coverImage = '/art/cover.png';
    d.export.excludedChapters = ['Chapter Two'];
    const r = await previewExport('/b/book.md', { readText: async () => SOURCE, readBytes: async () => PNG }, d);
    expect(r.errors).toEqual(['The book needs a title.']);
    expect(r.preview!.pages.filter((x) => x.kind === 'chapter').map((x) => x.label)).toEqual(['Chapter One']);
    expect(r.preview!.pages[0].html).toContain('data:image/png;base64,');
    expect(r.warnings).toContain('1 chapter was excluded from this export.');
  });

  it('says when the cover cannot be used, and when there is nothing to show', async () => {
    const d = book();
    d.export.epub.coverImage = '/art/cover.gif';
    const r = await previewExport('/b/book.md', { readText: async () => SOURCE, readBytes: async () => new Uint8Array([1, 2, 3, 4]) }, d);
    expect(r.warnings.some((w) => /isn’t a JPEG or PNG/.test(w))).toBe(true);
    expect(r.preview!.pages[0].kind).toBe('front');
    const none = await previewExport('/b/book.md', { readText: async () => 'no headings here' }  as never, book());
    expect(none.preview).toBeNull();
    expect(none.errors[0]).toMatch(/no chapters/);
  });
});
