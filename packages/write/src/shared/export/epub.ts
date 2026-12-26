import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { BookBuild, BuiltChapter } from './assemble';
import { designCss, defaultDesign, designFontFamilies, ebookOrnamentSvg, type DesignSettings } from './design';
import { blocksHtml, chapterLeadHtml, esc, footnotesHtml, headingElementHtml, matterPageHtml, type RenderEnv } from './html';
import { imageDataUrl, parseImageDataUrl } from './images';
import type { MatterPage } from './matter';
import { bundledFont, embeddableInEbook, embeddedFileName, embeddedLicenceName, fontFaceCss, fontFiles, fontStack, headingFamily, LICENCE_FILE } from './fonts';
import type { BodyAlign, ParagraphStyle } from './model';
import { storeOfChannel, storeOfUrl, STORE_NAMES } from './stores';

/** The files of a bundled font family, to embed. Keys are the family's file names, plus its OFL.txt. */
export type EpubFamilyFiles = Record<string, Uint8Array>;
/** The families to embed, keyed by lower-case family name: the body font and, when different, the heading font. */
export type EpubFonts = Record<string, EpubFamilyFiles>;

/** The bundled families an EPUB with these settings embeds, body first, each once. */
export function epubFontFamilies(s: { font: string; headingFont?: string }, extra: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const f of [s.font, headingFamily(s), ...extra]) {
    const b = bundledFont(f);
    if (b && embeddableInEbook(b) && !out.includes(b.family)) out.push(b.family);
  }
  return out;
}

export interface EpubCover {
  bytes: Uint8Array;
  /** 'jpg' | 'png' */
  ext: 'jpg' | 'png';
}

const XHTML_NS = 'xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"';

/** The skill's EPUB stylesheet, with the per-book options applied. */
export function epubCss(opts: { design?: DesignSettings; fontSize: number; paragraphStyle: ParagraphStyle; bodyAlign?: BodyAlign; dropCaps: boolean; font?: string; headingFont?: string; embedFont?: boolean; /** The Kindle-safe stylesheet (see `kindleCss`). */ kindle?: boolean }): string {
  const stack = fontStack(opts.font ?? 'EB Garamond');
  const headStack = fontStack(headingFamily({ font: opts.font ?? 'EB Garamond', headingFont: opts.headingFont }));
  const faces = opts.embedFont
    ? epubFontFamilies({ font: opts.font ?? 'EB Garamond', headingFont: opts.headingFont }, opts.design ? designFontFamilies(opts.design) : [])
        .map((fam) => {
          const b = bundledFont(fam)!;
          return fontFaceCss(b, (f) => `fonts/${embeddedFileName(b, f)}`);
        })
        .join('\n') + '\n'
    : '';
  const al = opts.bodyAlign === 'left' ? 'left' : 'justify';
  const para =
    opts.paragraphStyle === 'blockGap'
      ? `p { text-align: ${al}; text-indent: 0; margin: 0 0 1em 0; }`
      : opts.paragraphStyle === 'blockNoGap'
        ? `p { text-align: ${al}; text-indent: 0; margin: 0; }`
        : `p { text-align: ${al}; text-indent: 1.5em; margin: 0; }\np.first, p.al-center, p.al-right, p.center, p.right, p.scenebreak, p.booktitle, p.booksubtitle, p.bookauthor, p.crline, p.crpara, p.linkline { text-indent: 0; }`;
  return `${faces}h1 {
  font-family: ${headStack};
  font-size: 1.6em;
  margin-top: 1em;
  margin-bottom: 2em;
  text-align: center;
}
h2.sub, h3.sub, h4.sub, h5.sub, h6.sub { font-family: ${headStack}; text-align: center; margin: 1.5em 0 1em 0; }

a { color: inherit; overflow-wrap: anywhere; }
body, p { font-family: ${stack}; }
/* The size is a share of the reader's own text size (an 11 pt book is 91.7 % of a 12 pt reader default), so the reader's size setting still works. */
body { font-size: ${Math.round((opts.fontSize / 12) * 1000) / 10}%; overflow-wrap: break-word; }

${para}
p.first { margin-top: 0; }

p.scenebreak {
  text-align: center;
  margin: 1.2em 0;
  text-indent: 0;
}

blockquote { margin: 1em 2em; }
pre { white-space: pre-wrap; font-size: 0.9em; }

.titlepage { text-align: center; margin-top: 25%; }
p.booktitle { text-align: center; font-family: ${headStack}; font-size: 2.4em; font-weight: bold; margin: 0 0 0.4em 0; text-indent: 0; }
p.booksubtitle { text-align: center; font-style: italic; font-size: 1.3em; margin: 0 0 2em 0; text-indent: 0; }
p.bookauthor { text-align: center; font-weight: bold; font-size: 1.3em; margin: 2em 0 0 0; text-indent: 0; }

.copyright p.crline { text-align: left; margin: 0 0 0.6em 0; }
.copyright p.crpara { text-align: left; margin: 0 0 0.9em 0; font-size: 0.9em; }
.centered-page { margin-top: 20%; }
p.center { text-align: center; }
p.right { text-align: right; }
.al-left { text-align: left; }
.al-center { text-align: center; }
.al-right { text-align: right; }
.al-justify { text-align: justify; }
p.al-center, p.al-right { text-indent: 0; }
p.linkline { text-align: left; margin: 0 0 0.6em 0; }
.backpage h1.matter { margin-top: 1em; }
.backpage h2.booknext { page-break-before: always; break-before: page; }
p.bookcover { text-align: center; text-indent: 0; margin: 0 0 0.6em; }
p.bookcover img { max-width: 60%; height: auto; }
p.cover { text-align: center; margin: 0; }
img.cover { max-width: 100%; height: auto; }
${
  opts.dropCaps
    ? `
/* Drop cap on the opening paragraph of each chapter. ::first-letter, not a wrapping span, for accessibility: a span makes screen readers pronounce the letter apart from the word. */
`
    : ''
}

/* Book elements (stat sheets, system messages, text messages, letters, verse, pictures, footnotes) */
h1.part { font-size: 2em; margin-top: 30%; margin-bottom: 0.5em; letter-spacing: 0.05em; }
p.chsub { text-align: center; font-style: italic; margin: -1.4em 0 2em 0; text-indent: 0; }
blockquote.epigraph { margin: 0 2.5em 2em 2.5em; font-style: italic; text-align: center; }
blockquote.epigraph p { text-indent: 0; }
blockquote.epigraph p.by { font-style: normal; text-align: right; margin-top: 0.4em; }
p.noindent { text-indent: 0; }
div.pagebreak { page-break-after: always; break-after: page; height: 0; }
div.space { height: 1.5em; }
div.space.s2 { height: 3em; } div.space.s3 { height: 4.5em; } div.space.s4 { height: 6em; } div.space.s5 { height: 7.5em; } div.space.s6 { height: 9em; }
div.space.s7 { height: 10.5em; } div.space.s8 { height: 12em; } div.space.s9 { height: 13.5em; } div.space.s10 { height: 15em; } div.space.s11 { height: 16.5em; } div.space.s12 { height: 18em; }
table.stats { border: 2px solid #444; border-collapse: collapse; margin: 1.2em auto; min-width: 60%; page-break-inside: avoid; break-inside: avoid; }
table.stats caption { color: #111; font-weight: bold; text-transform: uppercase; letter-spacing: 0.08em; padding: 0.3em 0.6em; border: 2px solid #444; border-bottom: 0; background: #e8e8e8; caption-side: top; }
table.stats th { text-align: left; font-weight: bold; padding: 0.15em 0.8em 0.15em 0.6em; }
table.stats td { text-align: right; padding: 0.15em 0.6em 0.15em 0.8em; }
table.stats td.plain { text-align: center; font-style: italic; }
table.stats tbody + tbody { border-top: 1px solid #444; }
fieldset.box { border: 1.5px solid #444; margin: 1.2em 4%; padding: 0.3em 4% 0.5em; min-width: 0; break-inside: avoid; page-break-inside: avoid; }
fieldset.box.notice { border-style: double; border-width: 4px; }
fieldset.box legend { font-family: sans-serif; font-size: 0.75em; font-weight: bold; text-transform: uppercase; letter-spacing: 0.08em; padding: 0 0.6em; text-align: left; }
fieldset.box.system, fieldset.box.notice { font-family: monospace; }
fieldset.box p { text-indent: 0; text-align: left; margin: 0.3em 0; }
fieldset.box.system p, fieldset.box.notice p { font-family: monospace; }
fieldset.box table.stats { border: 0; margin: 0; width: 100%; }
fieldset.box table.stats th { padding-left: 0.2em; padding-right: 0.4em; }
fieldset.box table.stats td { padding-left: 0.4em; padding-right: 0.2em; }
fieldset.box div.texts, fieldset.box div.letter { margin: 0; }
fieldset.box div.letter { border: 0; padding: 0; }
aside.box { border: 1.5px solid #444; margin: 1.2em 1.5em; padding: 0.5em 0.9em; font-family: monospace; page-break-inside: avoid; break-inside: avoid; }
aside.box.notice { border-style: double; border-width: 4px; }
aside.box p { text-indent: 0; text-align: left; margin: 0.3em 0; font-family: monospace; }
div.texts { margin: 1em 0.5em; }
div.texts p.msg { text-indent: 0; text-align: left; margin: 0.25em 0; padding: 0.35em 0.7em; border-radius: 0.9em; max-width: 78%; font-family: sans-serif; font-size: 0.92em; }
div.texts p.msg.left { background: #e6e6e6; color: #111; margin-right: auto; }
div.texts p.msg.right { background: #cfcfcf; color: #111; margin-left: auto; text-align: left; }
div.texts span.who { font-weight: bold; display: block; font-size: 0.8em; }
div.texts p.msg.right span.who { text-align: right; }
div.letter { margin: 1.2em 1.5em; padding: 0.4em 1em; border-left: 3px solid #999; font-style: italic; }
div.letter.hand { font-family: cursive, serif; border-left: 0; border: 1px dashed #999; }
div.letter p { text-indent: 0; text-align: left; margin: 0 0 0.7em 0; }
div.verse { margin: 1.2em 1.5em; }
div.verse div.stanza { margin: 0 0 1em 0; }
div.verse p.vl { text-indent: -2em; padding-left: 2em; margin: 0; text-align: left; }
div.verse p.vl.i1 { padding-left: 3.5em; } div.verse p.vl.i2 { padding-left: 5em; } div.verse p.vl.i3 { padding-left: 6.5em; }
div.verse p.vl.i4 { padding-left: 8em; } div.verse p.vl.i5 { padding-left: 9.5em; } div.verse p.vl.i6 { padding-left: 11em; }
div.verse.al-center p.vl, div.letter.al-center p { text-align: center; text-indent: 0; padding-left: 0; }
div.verse.al-right p.vl, div.letter.al-right p { text-align: right; text-indent: 0; padding-left: 0; }
figure.img { margin: 1.2em 0; text-align: center; page-break-inside: avoid; break-inside: avoid; }
figure.img img { max-width: 100%; height: auto; }
figure.img-small img { max-width: 40%; }
figure.img-full-page, figure.img-full-bleed { page-break-before: always; page-break-after: always; break-before: page; break-after: page; margin: 0; }
${opts.kindle ? '' : 'figure.img-full-page img, figure.img-full-bleed img { max-height: 95vh; }'}
figure.img figcaption { font-size: 0.85em; font-style: italic; margin-top: 0.4em; }
a.noteref { font-size: 0.75em; vertical-align: super; line-height: 0; text-decoration: none; }
div.footnotes { margin-top: 2em; border-top: 1px solid #999; padding-top: 0.6em; font-size: 0.85em; }
aside.footnote { text-indent: 0; margin: 0 0 0.4em 0; }
aside.footnote p { display: inline; text-indent: 0; }
${designCss(opts.design ?? defaultDesign(), 'ebook', (f) => fontStack(f), opts.dropCaps)}
${opts.dropCaps ? '@media amzn-kf8 {\n  p.opener::first-letter { line-height: 1em; }\n}' : ''}
#toc ol { list-style-type: none; padding-left: 0; }
#toc li { margin-bottom: 0.75em; line-height: 1.4; }
#toc li ol { margin-top: 0.5em; padding-left: 1.5em; }
#toc li li { margin-bottom: 0.35em; }
#toc a { text-decoration: none; }
${opts.kindle ? kindleCss() : ''}`;
}

/**
 * What a Kindle build changes. Kindle's readers (KF8 and the older Mobi 7 renderer) ignore or mangle flex and grid layouts, background pictures, viewport units,
 * `max-width` in percentages on inline blocks and rounded boxes, so the book's own look gives way to plain borders: a text message is an indented, labelled
 * paragraph with a rule at its left; a box is a bordered table (the HTML makes it one). Nothing here uses `display: flex`, `display: grid` or `url()`.
 */
export function kindleCss(): string {
  return `
/* Kindle-safe overrides */
div.texts { margin: 1em 0; }
div.texts p.msg { border-radius: 0; max-width: none; background: none; border: 0; border-left: 3px solid #999; margin: 0.4em 0; padding: 0.2em 0 0.2em 0.7em; font-family: inherit; font-size: 1em; text-indent: 0; }
div.texts p.msg.right { margin-left: 2em; text-align: right; border-left: 0; border-right: 3px solid #444; padding: 0.2em 0.7em 0.2em 0; }
div.texts span.who { display: inline; font-size: 1em; font-weight: bold; }
div.texts span.who:after { content: ": "; }
table.box { border: 1.5px solid #444; border-collapse: collapse; margin: 1.2em auto; width: 90%; font-family: monospace; }
table.box.notice { border-style: double; border-width: 4px; }
table.box td { padding: 0.5em 0.9em; }
table.box th.box-title { font-size: 0.8em; font-weight: bold; text-transform: uppercase; letter-spacing: 0.08em; text-align: left; padding: 0.3em 0.9em; border-bottom: 1px solid #444; }
table.box.stats, table.box.texts, table.box.letter { font-family: inherit; }
table.box table.stats { border: 0; margin: 0; width: 100%; }
table.box p { text-indent: 0; text-align: left; margin: 0.3em 0; font-family: monospace; }
figure.img-full-page img, figure.img-full-bleed img { max-height: 100%; }
@media amzn-kf8 {
  table.box { width: 90%; }
  div.texts p.msg { margin-top: 0.5em; }
}
`;
}

function xhtml(title: string, bodyHtml: string, css: string, lang: string, bodyClass = ''): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html ${XHTML_NS} lang="${esc(lang)}" xml:lang="${esc(lang)}">
<head>
<meta charset="utf-8"/>
<title>${esc(title)}</title>
<link rel="stylesheet" type="text/css" href="${css}"/>
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ''}>
${bodyHtml}
</body>
</html>
`;
}

const textHref = (file: string) => `text/${file}.xhtml`;

// ---- the body of each document, shared by the EPUB and its preview so the two cannot drift apart ----------------------------
/** The cover document's body. */
export const coverBodyHtml = (src: string): string => `<p class="cover"><img class="cover" src="${esc(src)}" alt="Cover"/></p>`;
/** The name a front-matter page has in the reader's own lists. */
export const frontPageTitle = (p: MatterPage): string =>
  p.id === 'title' ? 'Title Page' : p.id === 'copyright' ? 'Copyright' : p.id === 'dedication' ? 'Dedication' : 'Epigraph';
/** A chapter's body: its heading, then its text. */
export function chapterBodyHtml(c: BuiltChapter, sceneBreak: string, imageSrc?: RenderEnv['imageSrc'], design: DesignSettings = defaultDesign(), kindle = false, blockIds = false): string {
  const part = c.kind === 'part';
  const env: RenderEnv = {
    chapterId: c.id,
    footnotes: c.footnotes,
    ...(kindle ? { kindle: true } : {}),
    ...(blockIds ? { blockIds: true } : {}),
    ...(imageSrc ? { imageSrc } : {}),
    ...(part ? {} : { opener: true, leadInWords: design.firstParagraph.leadIn === 'words' ? design.firstParagraph.leadInWords : 0, ...(design.sceneOrnament ? { sceneOrnament: `ornament:${design.sceneOrnament}` } : {}) })
  };
  const lead = chapterLeadHtml(c, 'ebook', sceneBreak, env);
  const notes = footnotesHtml(c, sceneBreak, env);
  return [headingElementHtml(c, design, env), lead, blocksHtml(c.blocks, 'ebook', sceneBreak, env), notes].filter(Boolean).join('\n');
}
/** Where a picture is, for a document in `text/`. */
export const epubImageSrc = (book: BookBuild) => (src: string): string | null => {
  const i = book.images.get(src);
  return i ? `../${i.path}` : null;
};
/** A picture as the ebook carries it: ornaments are greyed (see `ebookOrnamentSvg`), everything else is as it is. */
const ebookPicture = <T extends { path: string; bytes: Uint8Array }>(i: T): T =>
  i.path.startsWith('images/orn-') ? { ...i, bytes: strToU8(ebookOrnamentSvg(strFromU8(i.bytes))) } : i;
/** Where a picture is for the live preview, which has no files: the picture itself. */
export const previewImageSrc = (book: BookBuild) => (src: string): string | null => {
  const i = book.images.get(src);
  return i ? imageDataUrl(ebookPicture(i)) : null;
};
/** The Contents page's list (`href` makes each entry's link). */
export const tocListHtml = (book: BookBuild, href: (id: string) => string): string => {
  // Each level-1 entry is one <li>; the level-2 entries after it go in a nested <ol> inside it. A flat Contents is one <li> per line, as it always was.
  const items: { link: string; sub: string[] }[] = [];
  for (const t of book.toc) {
    const link = `<a href="${esc(href(t.id))}">${esc(t.label)}</a>`;
    if (t.level === 2 && items.length) items[items.length - 1]!.sub.push(`<li>${link}</li>`);
    else items.push({ link, sub: [] });
  }
  return items.map((it) => (it.sub.length ? `<li>${it.link}\n<ol>\n${it.sub.join('\n')}\n</ol></li>` : `<li>${it.link}</li>`)).join('\n');
};

interface Item {
  id: string;
  href: string;
  type: string;
  properties?: string;
}

/** Builds the EPUB 3 package (with an NCX for older Kindle firmware). Pure: bytes in, bytes out. */
export function buildEpub(book: BookBuild, cover?: EpubCover, fonts?: EpubFonts, onWarn: (message: string) => void = () => undefined): Uint8Array {
  const s = book.settings;
  const m = book.meta;
  const kindle = book.target?.channel === 'kdp' && book.target.kind === 'ebook';
  // Embed only when every bundled family the book uses came with all its files and its licence.
  const families = epubFontFamilies(s.epub, designFontFamilies(s.design)).map((fam) => bundledFont(fam)!);
  const embedded = fonts
    ? families.filter((b) => {
        const have = fonts[b.family.toLowerCase()];
        return !!have && (b.library || have[LICENCE_FILE]) && fontFiles(b).every((f) => have[f.file]);
      })
    : [];
  const embed = embedded.length > 0 && embedded.length === families.length;
  const css = epubCss({ design: s.design, fontSize: s.epub.fontSize, paragraphStyle: s.epub.paragraphStyle, bodyAlign: s.epub.bodyAlign, dropCaps: s.epub.dropCaps, font: s.epub.font, headingFont: s.epub.headingFont, embedFont: embed, kindle });
  const lang = m.language;
  const files: Record<string, string> = {};
  const items: Item[] = [];
  const spine: string[] = [];
  const add = (id: string, href: string, content: string, inSpine = true, type = 'application/xhtml+xml', properties?: string) => {
    files[`OEBPS/${href}`] = content;
    items.push({ id, href, type, ...(properties ? { properties } : {}) });
    if (inSpine) spine.push(id);
  };
  const page = (title: string, body: string, bodyClass = '') => xhtml(title, body, '../stylesheet.css', lang, bodyClass);

  // --- optional cover ---
  if (cover) {
    const img = `images/cover.${cover.ext}`;
    items.push({ id: 'cover-image', href: img, type: cover.ext === 'png' ? 'image/png' : 'image/jpeg', properties: 'cover-image' });
    add('cover', textHref('cover'), page('Cover', coverBodyHtml(`../${img}`)), true, 'application/xhtml+xml');
  }

  // --- front matter ---
  const front = (p: MatterPage) => matterPageHtml(p, 'ebook');
  for (const p of book.front) {
    add(p.id, textHref(p.id), page(frontPageTitle(p), front(p)));
    // the Contents page sits after the copyright page / dedication / epigraph (see below)
  }

  // --- nav (EPUB 3 table of contents), after the front matter ---
  const hrefOf = (id: string) => textHref(id);
  const tocLis = tocListHtml(book, hrefOf);
  const firstChapter = book.chapters[0];
  const nav = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html ${XHTML_NS} lang="${esc(lang)}" xml:lang="${esc(lang)}">
<head>
<meta charset="utf-8"/>
<title>Contents</title>
<link rel="stylesheet" type="text/css" href="stylesheet.css"/>
</head>
<body>
<nav epub:type="toc" role="doc-toc" id="toc">
<h1>CONTENTS</h1>
<ol>
${tocLis}
</ol>
</nav>
<nav epub:type="landmarks" id="landmarks" hidden="hidden">
<h2>Guide</h2>
<ol>
${cover ? `<li><a epub:type="cover" href="${textHref('cover')}">Cover</a></li>\n` : ''}<li><a epub:type="bodymatter" href="${hrefOf(firstChapter.id)}">Start of Content</a></li>
</ol>
</nav>
</body>
</html>
`;
  files['OEBPS/nav.xhtml'] = nav;
  items.push({ id: 'nav', href: 'nav.xhtml', type: 'application/xhtml+xml', properties: 'nav' });
  spine.push('nav');

  // --- chapters ---
  const sceneBreak = s.sceneBreak;
  const chapterPage = (c: BuiltChapter) =>
    page(c.heading.plain || c.title || 'Chapter', chapterBodyHtml(c, sceneBreak, epubImageSrc(book), s.design, kindle));
  for (const c of book.chapters) add(c.id, textHref(c.id), chapterPage(c));

  // --- back matter ---
  // Also By covers are held in Book Details as data URLs; an ebook needs each as a file of its own
  const covers: { path: string; mime: string; bytes: Uint8Array }[] = [];
  const withCoverFiles = (p: MatterPage): MatterPage => ({
    ...p,
    blocks: p.blocks.flatMap((b): MatterPage['blocks'] => {
      if (b.t !== 'image') return [b];
      const img = parseImageDataUrl(b.src);
      if (!img) return [];
      const path = `images/alsoby${covers.length + 1}.${img.mime === 'image/png' ? 'png' : 'jpg'}`;
      covers.push({ path, mime: img.mime, bytes: img.bytes });
      return [{ ...b, src: `../${path}` }];
    })
  });
  for (const p of book.back) add(`back-${p.id}`, textHref(`back-${p.id}`), page(p.heading || 'Notes', matterPageHtml(withCoverFiles(p), 'ebook')));

  // --- an edition for one store carries no other store's links: they are taken out of the text, and said ---
  const ownStore = book.target ? storeOfChannel(book.target.channel) : null;
  if (ownStore) {
    const stripped = new Set<string>();
    for (const [name, text] of Object.entries(files)) {
      if (!name.endsWith('.xhtml')) continue;
      files[name] = text.replace(/<a\b([^>]*?)href="(https?:[^"]+)"([^>]*)>([\s\S]*?)<\/a>/g, (all, _a: string, url: string, _b: string, inner: string) => {
        const owner = storeOfUrl(url.replace(/&amp;/g, '&'));
        if (!owner || owner === ownStore) return all;
        stripped.add(`${STORE_NAMES[owner]} (${url.replace(/&amp;/g, '&').slice(0, 60)})`);
        return inner.replace(/<[^>]+>/g, '').trim() === url.replace(/&amp;/g, '&') ? '' : inner;
      });
    }
    for (const x of stripped) onWarn(`The text links to ${x}, which a ${STORE_NAMES[ownStore]} edition can't carry, so the link was taken out.`);
  }

  // --- stylesheet, NCX, OPF, container ---
  files['OEBPS/stylesheet.css'] = css;
  items.push({ id: 'css', href: 'stylesheet.css', type: 'text/css' });

  const ncxPoints = (() => {
    const out: string[] = [];
    let open = false;
    book.toc.forEach((t, i) => {
      const head = `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(t.label)}</text></navLabel><content src="${hrefOf(t.id)}"/>`;
      if (t.level === 2 && open) out.push(`${head}</navPoint>`);
      else {
        if (open) out.push('</navPoint>');
        out.push(head);
        open = true;
      }
    });
    if (open) out.push('</navPoint>');
    return out.join('\n');
  })();
  files['OEBPS/toc.ncx'] = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${esc(lang)}">
<head>
<meta name="dtb:uid" content="${esc(m.id)}"/>
<meta name="dtb:depth" content="1"/>
<meta name="dtb:totalPageCount" content="0"/>
<meta name="dtb:maxPageNumber" content="0"/>
</head>
<docTitle><text>${esc(m.title)}</text></docTitle>
<navMap>
${ncxPoints}
</navMap>
</ncx>
`;
  items.push({ id: 'ncx', href: 'toc.ncx', type: 'application/x-dtbncx+xml' });

  const meta: string[] = [
    `<dc:identifier id="bookid">${esc(m.id)}</dc:identifier>`,
    `<dc:title id="dc-title">${esc(m.title)}</dc:title>`
  ];
  if (m.subtitle.trim()) {
    meta.push(`<dc:title id="dc-subtitle">${esc(m.subtitle)}</dc:title>`);
    meta.push('<meta refines="#dc-title" property="title-type">main</meta>');
    meta.push('<meta refines="#dc-subtitle" property="title-type">subtitle</meta>');
    meta.push('<meta refines="#dc-subtitle" property="display-seq">2</meta>');
  }
  if (m.series?.name.trim()) {
    meta.push(`<meta property="belongs-to-collection" id="dc-series">${esc(m.series.name)}</meta>`);
    meta.push('<meta refines="#dc-series" property="collection-type">series</meta>');
    if (m.series.number !== null) meta.push(`<meta refines="#dc-series" property="group-position">${m.series.number}</meta>`);
  }
  meta.push(`<dc:creator id="dc-creator">${esc(m.author)}</dc:creator>`);
  meta.push('<meta refines="#dc-creator" property="role" scheme="marc:relators">aut</meta>');
  meta.push(`<dc:language>${esc(m.language)}</dc:language>`);
  if (m.publisher.trim()) meta.push(`<dc:publisher>${esc(m.publisher)}</dc:publisher>`);
  if (m.isbn.trim()) meta.push(`<dc:identifier id="dc-isbn">urn:isbn:${esc(m.isbn.replace(/[^0-9Xx]/g, ''))}</dc:identifier>`);
  if (m.description.trim()) meta.push(`<dc:description>${esc(m.description)}</dc:description>`);
  meta.push(`<dc:rights>${esc(m.rights)}</dc:rights>`);
  meta.push(`<meta property="dcterms:modified">${esc(m.modified)}</meta>`);
  meta.push(...accessibilityMeta(book));
  if (cover) meta.push('<meta name="cover" content="cover-image"/>');

  for (const img of [...book.images.values(), ...covers]) items.push({ id: `img-${img.path.replace(/\W+/g, '-')}`, href: img.path, type: img.mime });

  if (embed) {
    let n = 0;
    for (const b of embedded) {
      for (const f of fontFiles(b)) items.push({ id: `font-${++n}`, href: `fonts/${embeddedFileName(b, f)}`, type: f.format === 'opentype' ? 'font/otf' : 'font/ttf' });
      if (!b.library) items.push({ id: `font-${++n}`, href: `fonts/${embeddedLicenceName(b)}`, type: 'text/plain' });
    }
  }
  const manifest = items
    .map((i) => `<item id="${i.id}" href="${i.href}" media-type="${i.type}"${i.properties ? ` properties="${i.properties}"` : ''}/>`)
    .join('\n');
  files['OEBPS/content.opf'] = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${esc(lang)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
${meta.join('\n')}
</metadata>
<manifest>
${manifest}
</manifest>
<spine toc="ncx">
${spine.map((id) => `<itemref idref="${id}"/>`).join('\n')}
</spine>
</package>
`;
  files['META-INF/container.xml'] = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
</rootfiles>
</container>
`;

  // `mimetype` first, STORED, exactly 20 bytes, no trailing newline (skill rule; epubcheck PKG-006/007).
  const mtime = new Date('1980-01-01T00:00:00');
  const zip: Zippable = { mimetype: [strToU8('application/epub+zip'), { level: 0, mtime }] };
  for (const [name, text] of Object.entries(files)) zip[name] = [strToU8(text), { level: 6, mtime }];
  for (const img of [...book.images.values(), ...covers]) zip[`OEBPS/${img.path}`] = [ebookPicture(img).bytes, { level: 0, mtime }];
  if (cover) zip[`OEBPS/images/cover.${cover.ext}`] = [cover.bytes, { level: 0, mtime }];
  if (embed && fonts) {
    for (const b of embedded) {
      const have = fonts[b.family.toLowerCase()];
      for (const f of fontFiles(b)) zip[`OEBPS/fonts/${embeddedFileName(b, f)}`] = [have[f.file], { level: 6, mtime }];
      // The font's original copyright notice and OFL text travel with it (SIL OFL 1.1, condition 2).
      if (!b.library) zip[`OEBPS/fonts/${embeddedLicenceName(b)}`] = [have[LICENCE_FILE], { level: 6, mtime }];
    }
  }
  return zipSync(zip);
}

/**
 * EPUB Accessibility 1.1 discovery metadata, saying only what is true of what was built: reflowable text with a contents list, landmarks and reading order,
 * and pictures only when there are some (with their descriptions only when every one has one). It does not claim conformance: that takes a person's review.
 */
export function accessibilityMeta(book: BookBuild): string[] {
  const pictures = [...book.images.values()].filter((i) => !i.path.includes('/orn-')).length;
  const missing = book.imageProblems.filter((p) => p.kind === 'noAlt').length;
  const described = pictures > 0 && missing === 0;
  const out = ['<meta property="schema:accessMode">textual</meta>'];
  if (pictures > 0) out.push('<meta property="schema:accessMode">visual</meta>');
  out.push('<meta property="schema:accessModeSufficient">textual</meta>');
  for (const f of ['displayTransformability', 'readingOrder', 'structuralNavigation', 'tableOfContents', ...(described ? ['alternativeText'] : [])]) out.push(`<meta property="schema:accessibilityFeature">${f}</meta>`);
  out.push('<meta property="schema:accessibilityHazard">none</meta>');
  const pic = pictures === 0 ? 'It has no pictures.' : described ? `Its ${pictures} picture${pictures === 1 ? ' has' : 's have'} a text description.` : `${missing} of its ${pictures} picture${pictures === 1 ? ' has' : 's have'} no text description.`;
  out.push(`<meta property="schema:accessibilitySummary">${esc(`This book is reflowable text: readers can change the type size, font and colours. It has a linked table of contents and landmarks, and its reading order follows the order of the pages. ${pic} It has no audio, video, flashing or motion.`)}</meta>`);
  return out;
}

/**
 * Structural self-check of the invariants the skill calls out. Returns a list of problems
 * (empty = fine). This is not a replacement for epubcheck, which CI runs on generated books.
 */
export function verifyEpub(bytes: Uint8Array): string[] {
  const problems: string[] = [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // First local file header must be an uncompressed, extra-field-free `mimetype` entry.
  if (bytes.length < 60 || dv.getUint32(0, true) !== 0x04034b50) return ['not a zip file'];
  const method = dv.getUint16(8, true);
  const nameLen = dv.getUint16(26, true);
  const extraLen = dv.getUint16(28, true);
  const name = new TextDecoder().decode(bytes.subarray(30, 30 + nameLen));
  if (name !== 'mimetype') problems.push('the first zip entry must be "mimetype"');
  if (method !== 0) problems.push('"mimetype" must be stored, not compressed');
  if (extraLen !== 0) problems.push('"mimetype" must not have an extra field');
  const size = dv.getUint32(22, true);
  if (size !== 20) problems.push(`"mimetype" must be exactly 20 bytes (it is ${size})`);

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch (e) {
    return [...problems, `the zip could not be read: ${e}`];
  }
  const text = (n: string) => (files[n] ? new TextDecoder().decode(files[n]) : undefined);
  if (text('mimetype') !== 'application/epub+zip') problems.push('"mimetype" content is wrong');

  const container = text('META-INF/container.xml');
  const opfPath = container && /full-path="([^"]+)"/.exec(container)?.[1];
  if (!opfPath) return [...problems, 'META-INF/container.xml does not point to a package file'];
  const opf = text(opfPath);
  if (!opf) return [...problems, `the package file ${opfPath} is missing`];
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';

  const manifest = [...opf.matchAll(/<item\s+([^>]*?)\/>/g)].map((m) => ({
    id: /\bid="([^"]+)"/.exec(m[1])?.[1] ?? '',
    href: /\bhref="([^"]+)"/.exec(m[1])?.[1] ?? '',
    props: /\bproperties="([^"]+)"/.exec(m[1])?.[1] ?? ''
  }));
  const ids = new Set<string>();
  for (const it of manifest) {
    if (ids.has(it.id)) problems.push(`duplicate manifest id "${it.id}"`);
    ids.add(it.id);
    if (!files[base + it.href]) problems.push(`manifest item "${it.href}" is missing from the zip`);
  }
  for (const m of opf.matchAll(/<itemref\s+idref="([^"]+)"/g)) {
    if (!ids.has(m[1])) problems.push(`spine item "${m[1]}" is not in the manifest`);
  }
  const navItem = manifest.find((i) => i.props.split(/\s+/).includes('nav'));
  if (!navItem) problems.push('no navigation document (nav) in the manifest');
  else {
    if (navItem.href !== 'nav.xhtml') problems.push('nav.xhtml must live at the package root');
    const nav = text(base + navItem.href) ?? '';
    if (!/<nav[^>]*epub:type="toc"/.test(nav)) problems.push('the navigation document has no <nav epub:type="toc">');
    const targets = [...nav.matchAll(/<nav[^>]*epub:type="toc"[\s\S]*?<\/nav>/g)][0]?.[0].match(/href="([^"#]+)/g) ?? [];
    for (const t of targets) {
      const href = t.slice(6);
      if (!files[base + href]) problems.push(`the contents list links to a missing file: ${href}`);
      if (/title\.xhtml|copyright\.xhtml/.test(href)) problems.push(`the contents list must not include ${href}`);
    }
  }
  if (!manifest.some((i) => i.href === 'toc.ncx')) problems.push('no toc.ncx (needed by older Kindle firmware)');
  if (!/<meta property="dcterms:modified"/.test(opf)) problems.push('missing dcterms:modified');
  for (const need of ['schema:accessMode', 'schema:accessModeSufficient', 'schema:accessibilityFeature', 'schema:accessibilityHazard', 'schema:accessibilitySummary']) {
    if (!opf.includes(`property="${need}"`)) problems.push(`missing accessibility metadata (${need})`);
  }
  // reading order: the contents list must visit the pages in the order the spine reads them
  const spineIds = [...opf.matchAll(/<itemref\s+idref="([^"]+)"/g)].map((m) => m[1]);
  const hrefToSpine = new Map(manifest.map((i) => [i.href, spineIds.indexOf(i.id)]));
  if (navItem) {
    const navDoc = text(base + navItem.href) ?? '';
    let last = -1;
    for (const t of ([...navDoc.matchAll(/<nav[^>]*epub:type="toc"[\s\S]*?<\/nav>/g)][0]?.[0].match(/href="([^"#]+)/g) ?? [])) {
      const at = hrefToSpine.get(t.slice(6)) ?? -1;
      if (at >= 0 && at < last) problems.push(`the contents list is out of reading order at ${t.slice(6)}`);
      if (at >= 0) last = at;
    }
  }

  for (const it of manifest) {
    if (!it.href.endsWith('.xhtml')) continue;
    const doc = text(base + it.href) ?? '';
    const expected = it.href.startsWith('text/') ? '../stylesheet.css' : 'stylesheet.css';
    if (!doc.includes(`href="${expected}"`)) problems.push(`${it.href} must link the stylesheet as ${expected}`);
    if (!/<html[^>]*\slang="[^"]+"/.test(doc)) problems.push(`${it.href} has no lang attribute`);
  }
  return problems;
}
