/**
 * What the EPUB will look like, for Cadrel's Format page: every document of the book in reading order (cover, front matter,
 * Contents, chapters, back matter) with the EPUB's own stylesheet. The bodies come from the same functions `buildEpub` uses,
 * so the preview cannot say something the file does not.
 */
import { outline, type OutlineChapter } from './structure';
import type { BookBuild, TocEntry } from './assemble';
import { designFontFamilies } from './design';
import { chapterBodyHtml, previewImageSrc, coverBodyHtml, epubCss, epubFontFamilies, frontPageTitle, tocListHtml } from './epub';
import { matterPageHtml } from './html';

export type PreviewKind = 'cover' | 'front' | 'contents' | 'chapter' | 'back';

export interface PreviewPage {
  /** Unique in the book; links in the Contents page point at `#page-<id>`. */
  id: string;
  kind: PreviewKind;
  /** What the reader's own lists call it. */
  label: string;
  /** The document's body, as the EPUB has it. */
  html: string;
}

export interface EpubPreview {
  /** The EPUB's stylesheet, made to apply inside the preview (no `body`; no embedded font files). */
  css: string;
  pages: PreviewPage[];
  toc: TocEntry[];
  /** The bundled font families the EPUB would embed: the preview loads them so the text looks as it will. */
  fonts: string[];
  words: number;
  chapters: number;
  /** The chapters and their blocks, for the structure view. */
  outline: OutlineChapter[];
}

/** The id of the preview page a Contents entry points at. */
export const previewPageId = (tocId: string): string => `page-${tocId}`;

/** `coverSrc` is the cover as something an <img> can show (a data: URL), or nothing for a book without one. */
export function buildEpubPreview(book: BookBuild, coverSrc?: string | null): EpubPreview {
  const s = book.settings;
  const kindle = book.target?.channel === 'kdp' && book.target.kind === 'ebook';
  const pages: PreviewPage[] = [];
  if (coverSrc) pages.push({ id: 'cover', kind: 'cover', label: 'Cover', html: coverBodyHtml(coverSrc) });
  for (const p of book.front) pages.push({ id: p.id, kind: 'front', label: frontPageTitle(p), html: matterPageHtml(p, 'ebook') });
  pages.push({
    id: 'nav',
    kind: 'contents',
    label: 'Contents',
    html: `<nav id="toc"><h1>CONTENTS</h1>\n<ol>\n${tocListHtml(book, (id) => `#${previewPageId(id)}`)}\n</ol>\n</nav>`
  });
  for (const c of book.chapters) pages.push({ id: c.id, kind: 'chapter', label: c.heading.plain || c.title || '(untitled)', html: chapterBodyHtml(c, s.sceneBreak, previewImageSrc(book), s.design, kindle, true) });
  for (const p of book.back) pages.push({ id: `back-${p.id}`, kind: 'back', label: p.heading || 'Notes', html: matterPageHtml(p, 'ebook') });

  const css = epubCss({ design: s.design, fontSize: s.epub.fontSize, paragraphStyle: s.epub.paragraphStyle, bodyAlign: s.epub.bodyAlign, dropCaps: s.epub.dropCaps, font: s.epub.font, headingFont: s.epub.headingFont, embedFont: false, kindle })
    // inside the preview there is no <body>: each page is a .epub-body
    .replace(/^body, p \{/m, '.epub-body, .epub-body p {')
    .replace(/^body \{/m, '.epub-body {')
    // Kindle-only rules mean nothing here
    .replace(/@media amzn-kf8 \{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '');
  return { css, pages, toc: book.toc, fonts: epubFontFamilies(s.epub, designFontFamilies(s.design)), words: book.totalWords, chapters: book.chapters.length, outline: outline(book.chapters) };
}
