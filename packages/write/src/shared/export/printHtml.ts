import { isBackMatterTitle, type BookBuild } from './assemble';
import { fontStack, headingFamily } from './fonts';
import { designCss } from './design';
import { blocksHtml, chapterLeadHtml, endnotesHtml, esc, headingElementHtml, matterPageHtml, type RenderEnv } from './html';
import { hyphenateHtml } from './hyphenate';
import type { HeadsFor, Numbering } from './printPlan';
import { resolveTweaks } from './printTweaks';
import { imageDataUrl } from './images';
import type { ParagraphStyle } from './model';
import { trimByKey } from './trim';


export interface PrintLayout {
  trimKey: string;
  /** Inside (binding-side) margin in inches. */
  gutter: number;
  outer: number;
  top: number;
  bottom: number;
  /** Inches the page runs past the trim on the top, bottom and outer edges (0.125 for an edition printed with bleed; 0 = none). */
  bleed?: number;
}

const fmt = (n: number) => String(Math.round(n * 1000) / 1000);

function paragraphCss(style: ParagraphStyle): string {
  switch (style) {
    case 'blockGap':
      return 'p { margin: 0 0 1em 0; text-indent: 0; }';
    case 'blockNoGap':
      return 'p { margin: 0; text-indent: 0; }';
    case 'indent':
      return 'p { margin: 0; text-indent: 0.25in; }\np.first { text-indent: 0; }';
  }
}

/** The @page rules: exact trim, mirrored margins, footer at the outer edge, optional running heads. */
export function pageCss(book: BookBuild, layout: PrintLayout): string {
  const s = book.settings.pdf;
  const trim = trimByKey(layout.trimKey);
  const bl = layout.bleed ?? 0;
  // a bleed page is the trim plus the bleed on the outer edge, top and foot; the text keeps its place on the trimmed page
  const { gutter: g } = layout;
  const o = layout.outer + bl, t = layout.top + bl, b = layout.bottom + bl;
  
  const rightBoxes: string[] = [];
  const leftBoxes: string[] = [];
  if (s.pageNumbers) {
    // page number at the outer edge: right on recto (odd) pages, left on verso (even) pages
    rightBoxes.push('@bottom-right { content: counter(page); text-align: right; vertical-align: middle; font-size: 9pt; }'); // replaced at layout time by labels (see POST_LAYOUT_SCRIPT)
    leftBoxes.push('@bottom-left { content: counter(page); text-align: left; vertical-align: middle; font-size: 9pt; }');
  }
  if (s.runningHead !== 'none') {
    // The text itself is set after layout (see POST_LAYOUT_SCRIPT) so chapter openers can go without.
    const box = '@top-center { content: " "; text-align: center; vertical-align: middle; font-size: 9pt; font-variant: small-caps; letter-spacing: 0.05em; }';
    rightBoxes.push(box);
    leftBoxes.push(box);
  }

  const off = '@bottom-left { content: none; } @bottom-right { content: none; } @top-center { content: none; }';

  return `@page { size: ${fmt(trim.width + bl)}in ${fmt(trim.height + 2 * bl)}in; }
@page :right { margin: ${fmt(t)}in ${fmt(o)}in ${fmt(b)}in ${fmt(g)}in; ${rightBoxes.join(' ')} }
@page :left { margin: ${fmt(t)}in ${fmt(g)}in ${fmt(b)}in ${fmt(o)}in; ${leftBoxes.join(' ')} }
@page front { ${off} }
@page part { ${off} }
@page bleed { margin: 0; ${off} }
@page :blank { ${off} }
@page { @footnote { float: bottom; margin: 0.4em 0 0; padding-top: 0.3em; border-top: 0.5pt solid #000; font-size: 0.8em; } }`;
}

const fmtEm = (v: number) => (v === 0 ? 'normal' : `${Number(v.toFixed(3))}em`);

export function printCss(book: BookBuild, layout: PrintLayout): string {
  const s = book.settings.pdf;
  const breakBefore = s.rectoStarts ? 'right' : 'page';
  const stack = fontStack(s.font);
  const headStack = fontStack(headingFamily(s));
  const trimBox = trimByKey(layout.trimKey);
  const bl = layout.bleed ?? 0;
  const trimW = fmt(trimBox.width + bl);
  const trimH = fmt(trimBox.height + 2 * bl);
  const contentH = fmt(Math.max(1, trimBox.height - layout.top - layout.bottom - 0.3));
  return `${pageCss(book, layout)}

html { font-family: ${stack}; font-size: ${s.fontSize}pt; }
body { margin: 0; font-family: ${stack}; font-size: ${s.fontSize}pt; line-height: ${s.lineHeight}; color: #000; hyphens: ${s.hyphenate ? 'manual' : 'none'}; -webkit-hyphens: ${s.hyphenate ? 'manual' : 'none'}; }
p { ${s.balanceLastLines ? 'text-wrap: pretty; ' : ''}word-spacing: ${fmtEm(s.wordSpacing)}; text-align: ${s.bodyAlign === 'left' ? 'left' : 'justify'}; orphans: ${s.orphans}; widows: ${s.widows}; }
p.tw-tighten { letter-spacing: -0.012em; word-spacing: -0.06em; }
p.tw-loosen { letter-spacing: 0.012em; word-spacing: 0.06em; }
p.tw-keepNext { break-after: avoid; }
p.tw-breakBefore { break-before: page; }
p.tw-extraLine { line-height: 1.17; }
section.nodrop p.opener::first-letter { float: none; font-size: inherit; line-height: inherit; padding: 0; font-weight: inherit; }
sup.fnc { font-size: 0.7em; line-height: 0; }
.endnotes { margin-top: 2em; border-top: 0.5pt solid #000; padding-top: 0.6em; font-size: 0.9em; }
.endnotes ol { padding-left: 1.6em; margin: 0; }
.endnotes li { margin: 0 0 0.4em; text-align: left; }
${paragraphCss(s.paragraphStyle)}
.al-left { text-align: left; } .al-center { text-align: center; } .al-right { text-align: right; } .al-justify { text-align: justify; }
p.al-center, p.al-right { text-indent: 0; }
em { font-style: italic; } strong { font-weight: 700; }
blockquote { margin: 1em 1.5em; }
pre { white-space: pre-wrap; font-size: 0.9em; }
h2.sub, h3.sub, h4.sub, h5.sub, h6.sub { font-family: ${headStack}; text-align: center; margin: 1.5em 0 1em; font-weight: 700; break-after: avoid; }

section.front { page: front; }
section.titlepage { break-before: page; text-align: center; padding-top: 28%; }
section.copyright { break-before: page; }
section.centered-page { break-before: ${breakBefore}; padding-top: 22%; }
section.toc { break-before: ${breakBefore}; }
section.body { break-before: ${breakBefore}; }
section.backpage { break-before: ${breakBefore}; }

p.booktitle { text-align: center; font-family: ${headStack}; font-size: 2.4em; font-weight: 700; margin: 0 0 0.4em; text-indent: 0; line-height: 1.1; }
p.booksubtitle { text-align: center; font-style: italic; font-size: 1.3em; margin: 0 0 2em; text-indent: 0; }
p.bookauthor { text-align: center; font-weight: 700; font-size: 1.3em; margin: 2em 0 0; text-indent: 0; }
.copyright p { text-align: left; text-indent: 0; }
.copyright p.crline { margin: 0 0 0.6em; }
.copyright p.crpara { margin: 0 0 0.9em; font-size: 0.9em; }
p.center { text-align: center; } p.right { text-align: right; }
p.linkline { text-align: left; text-indent: 0; margin: 0 0 0.6em; overflow-wrap: anywhere; }
/* Back matter: always a blank line between paragraphs, lines and links, whatever the body paragraph style */
.backpage p { text-align: left; text-indent: 0; margin: 0 0 1.25em; }
.backpage p.linkline, .backpage p.crline { margin: 0 0 1.25em; }
/* Also By: title, cover, clickable address, blurb */
/* every book after the first starts a new page (the first stays under the page heading) */
.backpage h2.booknext { break-before: page; }
.backpage h2.bookhead { font-family: ${headStack}; font-size: 1.2em; font-weight: 700; text-align: center; margin: 1.6em 0 0.6em; break-after: avoid; }
.backpage p.bookcover { text-align: center; margin: 0 0 0.6em; break-after: avoid; }
.backpage p.bookcover img { max-height: 2.6in; max-width: 60%; width: auto; height: auto; box-shadow: none; }
.backpage p.weburl { text-align: center; font-size: 0.85em; margin: 0 0 0.8em; overflow-wrap: anywhere; break-after: avoid; }
.backpage p.weburl a { color: inherit; text-decoration: underline; }
p.scenebreak { text-align: center; margin: 1.2em 0; text-indent: 0; break-after: avoid; }


/* Book elements */
section.body { counter-reset: footnote; }
section.part-page { page: part; break-before: right; text-align: center; padding-top: 30%; }
h1.part { font-size: 2em; letter-spacing: 0.05em; margin: 0 0 0.6em; }
p.chsub { text-align: center; font-style: italic; margin: -1.4em 0 2em; text-indent: 0; }
blockquote.epigraph { margin: 0 2em 2em; font-style: italic; text-align: center; }
blockquote.epigraph p { text-indent: 0; text-align: center; }
blockquote.epigraph p.by { font-style: normal; text-align: right; margin-top: 0.4em; }
p.noindent { text-indent: 0; }
div.pagebreak { break-after: page; height: 0; }
div.space { height: 1.5em; }
${Array.from({ length: 11 }, (_, k) => `div.space.s${k + 2} { height: ${(k + 2) * 1.5}em; }`).join('\n')}
table.stats { border: 1.5pt solid #000; border-collapse: collapse; margin: 1.2em auto; min-width: 60%; break-inside: avoid; }
table.stats caption { font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; padding: 0.3em 0.6em; border: 1.5pt solid #000; border-bottom: 0; background: #e6e6e6; caption-side: top; }
table.stats th { text-align: left; font-weight: 700; padding: 0.12em 0.8em 0.12em 0.6em; }
table.stats td { text-align: right; padding: 0.12em 0.6em 0.12em 0.8em; }
table.stats td.plain { text-align: center; font-style: italic; }
table.stats tbody + tbody { border-top: 0.75pt solid #000; }
/* a sheet too tall for one page runs over onto the next (there is no "continued" mark: Paged.js does not repeat the title row) */
table.stats th.stats-title { text-align: center; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; padding: 0.3em 0.6em; background: #e6e6e6; border-bottom: 1.5pt solid #000; }
fieldset.box { border: 1pt solid #000; margin: 1.2em 1.2em; padding: 0.3em 0.9em 0.5em; min-width: 0; break-inside: avoid; }
fieldset.box.notice { border-style: double; border-width: 3pt; }
fieldset.box legend { font-family: sans-serif; font-size: 0.75em; font-weight: bold; text-transform: uppercase; letter-spacing: 0.08em; padding: 0 0.6em; text-align: left; }
fieldset.box.system, fieldset.box.notice { font-family: "Courier New", monospace; }
fieldset.box p { text-indent: 0; text-align: left; margin: 0.3em 0; }
fieldset.box.system p, fieldset.box.notice p { font-family: "Courier New", monospace; font-size: 0.92em; }
fieldset.box table.stats { border: 0; margin: 0; width: 100%; }
fieldset.box div.texts, fieldset.box div.letter { margin: 0; }
fieldset.box div.letter { border: 0; padding: 0; }
aside.box { border: 1pt solid #000; margin: 1.2em 1.2em; padding: 0.5em 0.9em; font-family: "Courier New", monospace; break-inside: avoid; }
aside.box.notice { border: 3pt double #000; }
aside.box p { text-indent: 0; text-align: left; margin: 0.3em 0; font-family: "Courier New", monospace; font-size: 0.92em; }
div.texts { margin: 1em 0.3em; }
div.texts p.msg { text-indent: 0; text-align: left; margin: 0.25em 0; padding: 0.35em 0.7em; border-radius: 0.9em; max-width: 78%; font-family: Helvetica, Arial, sans-serif; font-size: 0.9em; break-inside: avoid; }
div.texts p.msg.left { background: #e6e6e6; margin-right: auto; }
div.texts p.msg.right { background: #c4c4c4; margin-left: auto; }
div.texts span.who { font-weight: 700; display: block; font-size: 0.8em; }
div.texts p.msg.right span.who { text-align: right; }
div.letter { margin: 1.2em 1.5em; padding: 0.4em 1em; border-left: 2pt solid #777; font-style: italic; }
div.letter.hand { font-family: "Segoe Script", "Brush Script MT", cursive; border: 0.75pt dashed #777; font-style: normal; }
div.letter p { text-indent: 0; text-align: left; margin: 0 0 0.7em; }
div.verse { margin: 1.2em 1.5em; }
div.verse div.stanza { margin: 0 0 1em; break-inside: avoid; }
div.verse p.vl { text-indent: -2em; padding-left: 2em; margin: 0; text-align: left; }
${Array.from({ length: 6 }, (_, k) => `div.verse p.vl.i${k + 1} { padding-left: ${2 + (k + 1) * 1.5}em; }`).join('\n')}
div.verse.al-center p.vl, div.letter.al-center p { text-align: center; text-indent: 0; padding-left: 0; }
div.verse.al-right p.vl, div.letter.al-right p { text-align: right; text-indent: 0; padding-left: 0; }
figure.img { margin: 1.2em 0; text-align: center; break-inside: avoid; }
figure.img img { max-width: 100%; max-height: ${contentH}in; height: auto; }
figure.img-small img { max-width: 40%; }
figure.img-chapter-head { margin: 0 0 1em; }
figure.img-chapter-head img { max-height: 2.2in; }
figure.img-full-page { break-before: page; break-after: page; margin: 0; }
figure.img-full-page img { height: ${contentH}in; width: 100%; object-fit: contain; }
figure.img-full-bleed { page: bleed; break-before: page; break-after: page; margin: 0; }
figure.img-full-bleed img { width: ${trimW}in; height: ${trimH}in; max-width: none; max-height: none; object-fit: cover; display: block; }
figure.img figcaption { font-size: 0.85em; font-style: italic; margin-top: 0.4em; }
span.fn { float: footnote; footnote-display: block; text-indent: 0; text-align: left; }
::footnote-call { content: counter(footnote-call, decimal); font-size: 0.7em; vertical-align: super; line-height: 0; }
::footnote-marker { content: counter(footnote-marker, decimal) ". "; font-size: 0.8em; }

${designCss(book.settings.design, 'print', (f) => fontStack(f), s.dropCaps)}
h1 { font-family: ${headStack}; text-align: center; font-weight: 700; }
h1.chapter { font-size: 1.6em; margin: 0 0 ${fmt(2 + book.settings.design.heading.spaceAfter)}em; padding-top: ${book.settings.design.heading.spaceBefore ? `calc(${fmt(s.chapterSink)}in + ${fmt(book.settings.design.heading.spaceBefore)}em)` : `${fmt(s.chapterSink)}in`}; break-after: avoid; }
h1.matter { font-size: 1.4em; margin: 0 0 1.5em; padding-top: 0.5in; break-after: avoid; }
h1.toc-title { font-size: 1.4em; margin: 0 0 1.5em; padding-top: 0.5in; }

.toc ol { list-style: none; padding: 0; margin: 0; }
.toc li { margin: 0 0 0.6em; }
.toc li.toc-sub { margin-left: 1.5em; margin-bottom: 0.4em; }
.toc a { display: flex; align-items: baseline; color: inherit; text-decoration: none; }
.toc .toc-title { flex: none; max-width: 80%; }
.toc .toc-dots { flex: 1; overflow: hidden; margin: 0 0.4em; white-space: nowrap; }
.toc .toc-dots::after { content: '. . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . .'; }
.toc .toc-num { flex: none; min-width: 2em; text-align: right; font-variant-numeric: lining-nums tabular-nums; }

/* Page numbers are labelled after layout (they count from the first chapter); show those. */
.pagedjs_margin-bottom-left .pagedjs_margin-content::after,
.pagedjs_margin-bottom-right .pagedjs_margin-content::after { content: attr(data-pn) !important; }
.pagedjs_margin-top-center .pagedjs_margin-content::after { content: attr(data-rh) !important; }
`;
}

/** One part of the printed book that starts on a new page: the unit the chunked layout works on. */
export interface PrintSection {
  /** The section's id in the HTML (front-title, contents, a chapter id, back-…). */
  id: string;
  kind: 'front' | 'toc' | 'body' | 'part' | 'back';
  html: string;
  /** Opens on a right-hand page (a left-hand start is padded with a blank page). */
  recto: boolean;
  /** Counts as the page where a chapter opens (no running head there). */
  opener: boolean;
  /** No running head on its pages (a chapter override). */
  noHead?: boolean;
  /** The chapter or back page it came from. */
  chapterId?: string;
}

/** The book as sections, each its own chunk. `printBody` is these joined, so the one-document and chunked layouts hold the same HTML. */
export function printSections(book: BookBuild): PrintSection[] {
  const sceneBreak = book.settings.sceneBreak;
  const rectoAll = book.settings.pdf.rectoStarts;
  const out: PrintSection[] = [];
  for (const p of book.front) {
    const cls = p.id === 'title' ? 'titlepage' : p.id === 'copyright' ? 'copyright' : 'centered-page';
    out.push({ id: `front-${p.id}`, kind: 'front', recto: cls === 'centered-page' ? rectoAll : false, opener: false, html: `<section class="front ${cls}" id="front-${p.id}">\n${matterPageHtml(p, 'print')}\n</section>` });
  }
  // The printed Contents lists the story only: back matter is left out, whether it is a generated page or a Heading 1 in the manuscript.
  const toc = book.toc
    .filter((t) => !t.id.startsWith('back-') && !isBackMatterTitle(t.label))
    .map((t) => `<li${t.level === 2 ? ' class="toc-sub"' : ''}><a href="#${esc(t.id)}" data-toc-target="${esc(t.id)}"><span class="toc-title">${esc(t.label)}</span><span class="toc-dots"></span><span class="toc-num">000</span></a></li>`)
    .join('\n');
  out.push({ id: 'contents', kind: 'toc', recto: rectoAll, opener: false, html: `<section class="front toc" id="contents">\n<h1 class="toc-title">CONTENTS</h1>\n<ol>\n${toc}\n</ol>\n</section>` });

  const urls = new Map<string, string>();
  const imageSrc = (src: string): string | null => {
    const i = book.images.get(src);
    if (!i) return null;
    let u = urls.get(src);
    if (!u) urls.set(src, (u = imageDataUrl(i)));
    return u;
  };
  const pdf = book.settings.pdf;
  const overrides = new Map(book.settings.chapterOverrides.map((o) => [o.title, o]));
  const tweaks = resolveTweaks(book.chapters, book.settings.printTweaks, book.edition ?? '');
  for (const c of book.chapters) {
    const part = c.kind === 'part';
    const ov = overrides.get(c.title);
    const mine = tweaks.applied.get(c.title);
    const dz = book.settings.design;
    const env: RenderEnv = {
      chapterId: c.id,
      footnotes: c.footnotes,
      blockIds: true,
      imageSrc,
      para: (bi) => ({ attrs: ` data-p="${bi}"`, ...(mine?.has(bi) ? { classes: mine.get(bi)!.map((k) => `tw-${k}`).join(' ') } : {}) }),
      ...(pdf.footnotes === 'endnotes' ? { endnotes: true } : {}),
      ...(ov?.image ? { headingImage: ov.image } : {}),
      ...(part ? {} : { opener: true, leadInWords: dz.firstParagraph.leadIn === 'words' ? dz.firstParagraph.leadInWords : 0, ...(dz.sceneOrnament ? { sceneOrnament: `ornament:${dz.sceneOrnament}` } : {}) })
    };
    const lead = chapterLeadHtml(c, 'print', sceneBreak, env);
    const text = blocksHtml(c.blocks, 'print', sceneBreak, env);
    const notes = pdf.footnotes === 'endnotes' && !part ? endnotesHtml(c, 'print', { ...env, endnotes: false }) : '';
    const body = pdf.hyphenate && !part ? hyphenateHtml(`${text}${notes ? `\n${notes}` : ''}`, book.meta.language) : `${text}${notes ? `\n${notes}` : ''}`;
    const cls = ['body', part ? 'part-page' : '', ov?.noDropCap ? 'nodrop' : ''].filter(Boolean).join(' ');
    out.push({
      id: c.id,
      kind: part ? 'part' : 'body',
      recto: part || (ov?.start === 'next' ? false : ov?.start === 'recto' ? true : rectoAll),
      opener: true,
      ...(ov?.noRunningHead ? { noHead: true } : {}),
      chapterId: c.id,
      html: `<section class="${cls}" id="${c.id}">\n${headingElementHtml(c, dz, env, false)}\n${lead ? `${lead}\n` : ''}${body}\n</section>`
    });
  }
  for (const p of book.back) {
    out.push({ id: `back-${p.id}`, kind: 'back', recto: rectoAll, opener: true, html: `<section class="backpage" id="back-${p.id}">\n${matterPageHtml(p, 'print')}\n</section>` });
  }
  return out;
}

export function printBody(book: BookBuild): string {
  return printSections(book).map((s) => s.html).join('\n');
}

/** The running heads of each chunk: the author, the book's title or the chapter's title on each side, by the setting. Null when the book has none. */
export function headsFor(book: BookBuild): HeadsFor | null {
  const rh = book.settings.pdf.runningHead;
  if (rh === 'none') return null;
  const m = book.meta;
  const chapterOf = (id: string): string => book.chapters.find((c) => c.id === id)?.title ?? book.back.find((p) => `back-${p.id}` === id)?.heading ?? m.title;
  return (id) => {
    const ch = chapterOf(id);
    switch (rh) {
      case 'author': return { recto: m.author, verso: m.author };
      case 'title': return { recto: m.title, verso: m.title };
      case 'authorTitle': return { recto: m.title, verso: m.author };
      case 'chapter': return { recto: ch, verso: ch };
      case 'authorChapter': return { recto: ch, verso: m.author };
      case 'titleChapter': return { recto: ch, verso: m.title };
    }
  };
}

/** The page-number settings of a book. */
export const numberingOf = (book: BookBuild): Numbering => ({ startPage: book.settings.pdf.startPage, frontNumbers: book.settings.pdf.frontNumbers, openerFolios: book.settings.pdf.openerFolios });

/** Arguments for window.__cadrelWritePostLayout: running-head text per side, and the sections that open a page group. */
export function postLayoutConfig(book: BookBuild): { heads: { recto: string; verso: string } | null; openers: string[] } {
  const f = headsFor(book);
  const heads = f ? f(book.chapters[0]?.id ?? '') : null;
  return { heads, openers: [...book.chapters.map((c) => c.id), ...book.back.map((p) => `back-${p.id}`)] };
}

/**
 * Runs after Paged.js has paginated. Numbers the body pages from the first chapter (counting blank
 * versos, like a real book), writes the labels into the footer boxes, and fills in the contents
 * page. Doing this ourselves keeps the footers and the contents list consistent by construction.
 * Also exposes the labels as window.__cadrelWriteLabels for verification.
 */
export const POST_LAYOUT_SCRIPT = `
window.__cadrelWritePostLayout = function (firstBodyId, config) {
  var area = document.querySelector('.pagedjs_pages');
  var pages = Array.prototype.slice.call(area.querySelectorAll('.pagedjs_page'));
  var first = area.querySelector('#' + firstBodyId);
  var startIdx = first ? pages.indexOf(first.closest('.pagedjs_page')) : -1;
  var labels = pages.map(function (pg, i) { return startIdx >= 0 && i >= startIdx ? String(i - startIdx + 1) : ''; });
  var shown = labels.slice();
  // a part page is counted but carries no number
  pages.forEach(function (pg, i) { if (pg.querySelector('.part-page')) shown[i] = ''; });
  pages.forEach(function (pg, i) {
    pg.querySelectorAll('.pagedjs_margin-bottom-left .pagedjs_margin-content, .pagedjs_margin-bottom-right .pagedjs_margin-content')
      .forEach(function (el) { el.setAttribute('data-pn', shown[i]); });
  });
  area.querySelectorAll('a[data-toc-target]').forEach(function (a) {
    var target = area.querySelector('#' + a.getAttribute('data-toc-target'));
    var pg = target && target.closest('.pagedjs_page');
    var idx = pg ? pages.indexOf(pg) : -1;
    var num = a.querySelector('.toc-num');
    if (num) num.textContent = idx >= 0 ? labels[idx] : '';
  });
  var openerIdx = {};
  ((config && config.openers) || []).forEach(function (id) {
    var el = area.querySelector('#' + id);
    var pg = el && el.closest('.pagedjs_page');
    if (pg) openerIdx[pages.indexOf(pg)] = true;
  });
  if (config && config.heads) {
    pages.forEach(function (pg, i) {
      var recto = (i + 1) % 2 === 1;
      var text = i < startIdx || openerIdx[i] ? '' : recto ? config.heads.recto : config.heads.verso;
      pg.querySelectorAll('.pagedjs_margin-top-center .pagedjs_margin-content').forEach(function (el) { el.setAttribute('data-rh', text); });
    });
  }
  window.__cadrelWriteLabels = labels;
  return pages.length;
};
`;

/**
 * Chunked layout: runs after a chunk has paginated on its own, with the folios, running heads and Contents numbers worked out from every
 * chunk's page count (see printPlan.ts). `lead` is the number of padding pages at the start of a chunk that opens on a left-hand page.
 */
export const CHUNK_SCRIPT = `
window.__cadrelWriteGrey = function () {
  // Ornaments (SVG) are black already and are left as vectors: redrawn as a JPEG their clear background would print as a solid black block.
  var imgs = Array.prototype.slice.call(document.querySelectorAll('img')).filter(function (img) { return !/^data:image\\/svg/.test(img.src); });
  return Promise.all(imgs.map(function (img) {
    return (img.decode ? img.decode() : Promise.resolve()).then(function () {
      var c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      var x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      var d = x.getImageData(0, 0, c.width, c.height), p = d.data;
      for (var i = 0; i < p.length; i += 4) { var g = Math.round(0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]); p[i] = p[i + 1] = p[i + 2] = g; }
      x.putImageData(d, 0, 0);
      img.src = c.toDataURL(/^data:image\\/png/.test(img.src) ? 'image/png' : 'image/jpeg', 0.92);
      return img.decode ? img.decode() : null;
    }).catch(function () {});
  })).then(function () { return imgs.length; });
};
window.__cadrelWriteCount = function () { return document.querySelectorAll('.pagedjs_pages .pagedjs_page').length; };
window.__cadrelWriteApplyChunk = function (cfg) {
  var area = document.querySelector('.pagedjs_pages');
  var pages = Array.prototype.slice.call(area.querySelectorAll('.pagedjs_page')).slice(cfg.lead || 0);
  pages.forEach(function (pg, i) {
    pg.querySelectorAll('.pagedjs_margin-bottom-left .pagedjs_margin-content, .pagedjs_margin-bottom-right .pagedjs_margin-content')
      .forEach(function (el) { el.setAttribute('data-pn', cfg.labels[i] || ''); });
    pg.querySelectorAll('.pagedjs_margin-top-center .pagedjs_margin-content').forEach(function (el) { el.setAttribute('data-rh', cfg.heads[i] || ''); });
  });
  area.querySelectorAll('a[data-toc-target]').forEach(function (a) {
    var num = a.querySelector('.toc-num');
    if (num) num.textContent = (cfg.toc && cfg.toc[a.getAttribute('data-toc-target')]) || '';
  });
  return pages.length;
};
// Paged.js makes footnote ids from the clock and Math.random. Seeded for the layout pass, those ids (and so the PDF's bytes) repeat from run to run.
window.__cadrelSeedPaged = function (seed) {
  var keep = window.__cadrelClock || (window.__cadrelClock = { r: Math.random, g: Date.prototype.getTime, n: performance.now.bind(performance) });
  var a = seed >>> 0;
  Math.random = function () { a = (a + 0x6d2b79f5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  Date.prototype.getTime = function () { return 0; };
  performance.now = function () { return 0; };
  return keep && true;
};
window.__cadrelUnseedPaged = function () {
  var k = window.__cadrelClock;
  if (!k) return;
  Math.random = k.r; Date.prototype.getTime = k.g; performance.now = k.n;
};
// Where each block of page i sits on it, as fractions of the page (for a click in the print preview to find its block). A heading is block -1.
window.__cadrelWriteBlocks = function (i) {
  var pg = document.querySelectorAll('.pagedjs_page')[i];
  if (!pg) return [];
  var box = pg.getBoundingClientRect();
  if (!box.width || !box.height) return [];
  var out = [];
  pg.querySelectorAll('.pagedjs_page_content [data-b], .pagedjs_page_content h1.chapter').forEach(function (el) {
    if (el.closest('.pagedjs_footnote_area')) return;
    if (el.tagName !== 'H1' && el.parentElement && el.parentElement.closest('[data-b]')) return;
    var r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    out.push({ b: el.hasAttribute('data-b') ? Number(el.getAttribute('data-b')) : -1, k: el.getAttribute('data-k') || 'heading', x: (r.left - box.left) / box.width, y: (r.top - box.top) / box.height, w: r.width / box.width, h: r.height / box.height });
  });
  return out;
};
// Looks over each page of the chunk for what a person would fix by hand. \`cfg.lead\` pages are padding; \`cfg.last\` says the last page is a chapter's end.
window.__cadrelWriteProblems = function (cfg) {
  var out = [];
  var pages = Array.prototype.slice.call(document.querySelectorAll('.pagedjs_pages .pagedjs_page')).slice(cfg.lead || 0);
  var minLines = cfg.minLines || 2;
  var snip = function (el) { return (el.textContent || '').replace(/\u00AD/g, '').replace(/\\s+/g, ' ').trim().slice(0, 60); };
  var paraOf = function (el) { var v = el.getAttribute('data-p'); return v === null ? -1 : Number(v); };
  pages.forEach(function (pg, i) {
    var content = pg.querySelector('.pagedjs_page_content');
    if (!content) return;
    var cr = (pg.querySelector('.pagedjs_area') || content).getBoundingClientRect();
    var used = 0;
    content.querySelectorAll('p, figure, table, aside, li, blockquote, h1, h2').forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (r.height === 0 || r.width === 0) return;
      if (el.closest('.pagedjs_footnote_area')) return;
      used = Math.max(used, r.bottom - cr.top);
      if (r.bottom > cr.bottom + 2 || r.right > cr.right + 2) out.push({ page: i, kind: 'overflow', para: paraOf(el), snippet: snip(el) });
    });
    content.querySelectorAll('p[data-p]').forEach(function (p) {
      var cs = getComputedStyle(p);
      var lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.25;
      var r = p.getBoundingClientRect();
      var lines = Math.round(r.height / lh);
      if (p.hasAttribute('data-split-from') && lines < minLines) out.push({ page: i, kind: 'widow', para: paraOf(p), snippet: snip(p) });
      if (p.hasAttribute('data-split-to') && lines < minLines) out.push({ page: i, kind: 'orphan', para: paraOf(p), snippet: snip(p) });
      // a very short last line: a paragraph of three or more whole lines whose last line is shorter than its indent (or two and a half ems)
      if (lines >= 3 && !p.hasAttribute('data-split-from') && !p.hasAttribute('data-split-to') && cs.textAlign !== 'center' && cs.textAlign !== 'right') {
        var rg0 = document.createRange(); rg0.selectNodeContents(p);
        var rs = Array.prototype.slice.call(rg0.getClientRects()).filter(function (x) { return x.width > 0.5 && x.height > 0; });
        if (rs.length) {
          var bot = Math.max.apply(null, rs.map(function (x) { return x.bottom; }));
          var lastW = rs.filter(function (x) { return x.bottom > bot - lh * 0.5; }).reduce(function (a, x) { return a + x.width; }, 0);
          var fs0 = parseFloat(cs.fontSize) || 14;
          if (lastW < Math.max(parseFloat(cs.textIndent) || 0, fs0 * 2.5)) out.push({ page: i, kind: 'shortLastLine', para: paraOf(p), snippet: snip(p) });
        }
      }
      if (cfg.dropLines && p.classList.contains('opener') && !p.closest('.nodrop') && !p.hasAttribute('data-split-to') && lines < cfg.dropLines) out.push({ page: i, kind: 'dropCapShort', para: paraOf(p), snippet: snip(p) });
      if ((p.textContent || '').indexOf('\u00AD') < 0) return;
      // a soft hyphen that has been used to break a line has a width; three such lines in a row stack
      var tops = [];
      var walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      var n;
      while ((n = walker.nextNode())) {
        var t = n.nodeValue, k = -1;
        while ((k = t.indexOf('\u00AD', k + 1)) >= 0) {
          var rg = document.createRange();
          rg.setStart(n, k); rg.setEnd(n, k + 1);
          var rc = rg.getClientRects()[0];
          if (rc && rc.width > 0.5) tops.push(Math.round(rc.top));
        }
      }
      tops.sort(function (a, b) { return a - b; });
      var run = 1, worst = tops.length ? 1 : 0;
      for (var q = 1; q < tops.length; q++) {
        run = tops[q] - tops[q - 1] <= lh * 1.6 && tops[q] !== tops[q - 1] ? run + 1 : 1;
        worst = Math.max(worst, run);
      }
      if (worst >= 3) out.push({ page: i, kind: 'stackedHyphens', para: paraOf(p), snippet: snip(p) });
    });
    content.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach(function (h) {
      if (h.closest('.pagedjs_footnote_area')) return;
      var hr = h.getBoundingClientRect();
      if (!hr.height || !(h.textContent || '').trim()) return;
      var after = false;
      content.querySelectorAll('p, figure, table, aside, li, blockquote, pre').forEach(function (el) {
        if (el.closest('.pagedjs_footnote_area')) return;
        var er = el.getBoundingClientRect();
        if (er.height > 0 && er.top >= hr.bottom - 1) after = true;
      });
      var line = (parseFloat(getComputedStyle(h).fontSize) || 14) * 1.25;
      if (!after && hr.bottom > cr.bottom - line * 2.5) out.push({ page: i, kind: 'strandedHeading', para: -1, snippet: snip(h) });
    });
    if (used === 0 && !content.querySelector('img, svg, figure, table, h1, h2, h3, aside')) out.push({ page: i, kind: 'blankPage', para: -1, snippet: '' });
    if (cfg.coverage) {
      var seen = {};
      var tw = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
      var tn;
      while ((tn = tw.nextNode())) {
        if (tn.parentNode && tn.parentNode.closest && tn.parentNode.closest('.pagedjs_footnote_area')) { /* notes are looked at too */ }
        var txt = tn.nodeValue;
        for (var ci = 0; ci < txt.length; ci++) {
          var cp = txt.codePointAt(ci);
          if (cp > 0xffff) ci++;
          if (cp < 0x80 || seen[cp]) continue;
          if (cfg.noGlyph.some(function (r) { return cp >= r[0] && cp <= r[1]; })) continue;
          var lo = 0, hi = cfg.coverage.length - 1, hit = false;
          while (lo <= hi) { var mid = (lo + hi) >> 1; var rg1 = cfg.coverage[mid]; if (cp < rg1[0]) hi = mid - 1; else if (cp > rg1[1]) lo = mid + 1; else { hit = true; break; } }
          if (hit) continue;
          seen[cp] = true;
          var host = tn.parentNode && tn.parentNode.closest ? tn.parentNode.closest('p[data-p]') : null;
          out.push({ page: i, kind: 'missingGlyph', para: host ? paraOf(host) : -1, snippet: String.fromCodePoint(cp) + ' (U+' + cp.toString(16).toUpperCase().padStart(4, '0') + ') in “' + (tn.nodeValue || '').trim().slice(0, 40) + '”' });
        }
      }
    }
    content.querySelectorAll('figure.img img, p.bookcover img').forEach(function (img) {
      var w = img.getBoundingClientRect().width;
      if (!w || !img.naturalWidth) return;
      var dpi = img.naturalWidth / (w / 96);
      if (dpi < (cfg.minDpi || 200)) out.push({ page: i, kind: 'lowResolution', para: -1, snippet: (img.getAttribute('alt') || '') + ' (' + Math.round(dpi) + ' dpi)' });
    });
    var fa = pg.querySelector('.pagedjs_footnote_area');
    if (fa) {
      var fr = fa.getBoundingClientRect();
      // a note longer than the room there is runs past the page, and what runs past is lost from the print
      if (fr.height > cr.height + 2 || fr.top < cr.top - 2 || fa.scrollHeight > fa.clientHeight + 2) out.push({ page: i, kind: 'footnoteOverflow', para: -1, snippet: snip(fa) });
    }
    if (cfg.last && i === pages.length - 1 && pages.length > 1 && used > 0 && used < cr.height * 0.12) {
      var ps = content.querySelectorAll('p[data-p]');
      var lp = ps.length ? ps[ps.length - 1] : null;
      out.push({ page: i, kind: 'nearEmptyLastPage', para: lp ? paraOf(lp) : -1, snippet: lp ? snip(lp) : '' });
    }
  });
  return out;
};
`;

/** One chunk of the book as a complete document: the same styles as the whole book, just this section. `verso` pads the start so it opens on a left-hand page. */
export function buildChunkHtml(book: BookBuild, layout: PrintLayout, assets: { fontCss: string; scripts?: string }, section: PrintSection, verso: boolean): string {
  return `<!DOCTYPE html>
<html lang="${esc(book.meta.language)}">
<head>
<meta charset="utf-8"/>
<title>${esc(book.meta.title)}</title>
<style>
${assets.fontCss}
${printCss(book, layout)}
body > .pad-page { break-after: page; height: 1px; }
body > .pad-page + section { break-before: page !important; }
</style>
${assets.scripts ?? ''}
<script>${CHUNK_SCRIPT}</script>
</head>
<body>
${verso ? '<div class="pad-page"></div>\n' : ''}${section.html}
</body>
</html>
`;
}

/** A complete, self-contained HTML document for Paged.js to paginate. */
export function buildPrintHtml(book: BookBuild, layout: PrintLayout, assets: { fontCss: string; scripts?: string }): string {
  return `<!DOCTYPE html>
<html lang="${esc(book.meta.language)}">
<head>
<meta charset="utf-8"/>
<title>${esc(book.meta.title)}</title>
<style>
${assets.fontCss}
${printCss(book, layout)}
</style>
${assets.scripts ?? ''}
<script>${POST_LAYOUT_SCRIPT}</script>
</head>
<body>
${printBody(book)}
</body>
</html>
`;
}
