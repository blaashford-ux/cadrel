import type { BuiltChapter } from './assemble';
import type { Block, Footnote, Inline } from './manuscript';
import type { MatterPage, PageBlock } from './matter';
import { safeUrl } from './matter';
import type { DesignSettings } from './design';

/** XML/HTML text escaping. Also drops characters that are illegal in XML 1.0. */
export function esc(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}

export type Medium = 'ebook' | 'print';

/** What a block needs besides itself: where the chapter's footnotes are, and where a picture's file is for this output. */
export interface RenderEnv {
  chapterId?: string;
  footnotes?: Footnote[];
  /** The `src` to put on an `<img>` for a picture the manuscript names, or null when it could not be found (the picture is then left out). */
  imageSrc?: (src: string) => string | null;
  /** The chapter's first block is its opening: it is marked (`opener`) so the first-paragraph options can style it. */
  opener?: boolean;
  /** Set the first N words of the opening paragraph in small capitals. */
  leadInWords?: number;
  /** The picture to show for a scene break instead of the glyph text (an ornament's key in the picture store). */
  sceneOrnament?: string;
  /** Print: extra classes and attributes for a top-level paragraph (its place in the chapter, and any print tweak on it). */
  para?: (blockIndex: number) => { classes?: string; attrs?: string };
  /** A picture for this chapter's heading instead of the book's (a chapter override). */
  headingImage?: string;
  /** Print: footnotes are gathered at the end of the chapter instead of standing at the foot of their page. */
  endnotes?: boolean;
  /** The preview: every top-level block carries `data-b` (its place in the chapter) and `data-k` (its kind), so a click can find it in the manuscript. */
  blockIds?: boolean;
  /** A Kindle build: boxes are bordered tables (Kindle's reading apps draw those the same everywhere). */
  kindle?: boolean;
}

/** The first `n` words of a paragraph's opening text and what follows, or null if it does not open with plain text. */
function splitLeadIn(inlines: Inline[], n: number): { head: string; rest: Inline[] } | null {
  const f = inlines[0];
  if (!f || f.t !== 'text' || n < 1) return null;
  const m = new RegExp(`^(\\s*(?:\\S+\\s+){0,${n - 1}}\\S+)([\\s\\S]*)$`).exec(f.text);
  return m ? { head: m[1]!, rest: [{ t: 'text', text: m[2]! }, ...inlines.slice(1)] } : null;
}

export function inlinesHtml(inlines: Inline[], medium: Medium, env: RenderEnv = {}): string {
  return inlines
    .map((i) => {
      switch (i.t) {
        case 'text':
          return esc(i.text);
        case 'em':
          return `<em>${inlinesHtml(i.children, medium, env)}</em>`;
        case 'strong':
          return `<strong>${inlinesHtml(i.children, medium, env)}</strong>`;
        case 'code':
          return `<code>${esc(i.text)}</code>`;
        case 'br':
          return '<br/>';
        case 'fnref': {
          if (medium === 'print' && env.endnotes) return `<sup class="fnc">${i.n}</sup>`;
          if (medium === 'print') {
            // the note stands at the foot of the page it is on: the layout lifts this span there
            const f = env.footnotes?.find((x) => x.n === i.n);
            return `<span class="fn">${f ? f.blocks.map((b) => (b.t === 'para' ? inlinesHtml(b.inlines, medium, env) : '')).filter(Boolean).join(' ') : ''}</span>`;
          }
          const id = `${env.chapterId ?? 'c'}-${i.n}`;
          return `<a class="noteref" epub:type="noteref" role="doc-noteref" id="fnr-${id}" href="#fn-${id}">${i.n}</a>`;
        }
        case 'link': {
          const inner = inlinesHtml(i.children, medium, env);
          const url = safeUrl(i.url);
          // Print can't be clicked: show the words only. Ebooks get a real link (web/mail only).
          return medium === 'ebook' && url ? `<a href="${esc(url)}">${inner}</a>` : inner;
        }
      }
    })
    .join('');
}

export function blocksHtml(blocks: Block[], medium: Medium, sceneBreak: string, env: RenderEnv = {}): string {
  let prev: Block['t'] | null = null; // first paragraph after a heading / scene break has no indent
  const out: string[] = [];
  const { para: paraAttrs, ...rest } = env;
  const inner: RenderEnv = { ...rest, ...(env.opener ? { opener: false } : {}), blockIds: false };
  for (const [bi, b] of blocks.entries()) {
    const mark = out.length;
    const first = prev === null || prev === 'scene' || prev === 'sub' || (prev !== 'para' && prev !== 'quote' && prev !== 'list' && prev !== 'code');
    switch (b.t) {
      case 'para': {
        const opens = env.opener === true && out.length === 0;
        const extra = paraAttrs?.(bi);
        const cls = [first || b.noIndent ? 'first' : '', opens ? 'opener' : '', b.noIndent ? 'noindent' : '', b.align ? `al-${b.align}` : '', extra?.classes ?? ''].filter(Boolean).join(' ');
        const lead = opens && env.leadInWords ? splitLeadIn(b.inlines, env.leadInWords) : null;
        out.push(`<p${cls ? ` class="${cls}"` : ''}${extra?.attrs ?? ''}>${lead ? `<span class="leadin">${esc(lead.head)}</span>${inlinesHtml(lead.rest, medium, env)}` : inlinesHtml(b.inlines, medium, env)}</p>`);
        break;
      }
      case 'sub':
        out.push(`<h${b.level} class="sub${b.align ? ` al-${b.align}` : ''}">${inlinesHtml(b.inlines, medium, env)}</h${b.level}>`);
        break;
      case 'scene': {
        const pic = env.sceneOrnament ? env.imageSrc?.(env.sceneOrnament) : null;
        out.push(pic ? `<p class="scenebreak"><img class="orn" src="${esc(pic)}" alt="" role="presentation"/></p>` : `<p class="scenebreak">${esc(sceneBreak)}</p>`);
        break;
      }
      case 'quote':
        out.push(`<blockquote${b.align ? ` class="al-${b.align}"` : ''}>${blocksHtml(b.blocks.map((x) => (b.align && (x.t === 'para' || x.t === 'sub') && !x.align ? { ...x, align: b.align } : x)), medium, sceneBreak, inner)}</blockquote>`);
        break;
      case 'list': {
        const tag = b.ordered ? 'ol' : 'ul';
        out.push(`<${tag}${b.align ? ` class="al-${b.align}"` : ''}>${b.items.map((it) => `<li>${blocksHtml(it, medium, sceneBreak, inner).replace(/^<p( class="first")?>([\s\S]*?)<\/p>$/, '$2')}</li>`).join('')}</${tag}>`);
        break;
      }
      case 'code':
        out.push(`<pre>${esc(b.text)}</pre>`);
        break;
      case 'stats': {
        const table = `<table class="stats">${b.sections
          .map(
            (sec) =>
              `<tbody>${sec
                .map((r) => (r.key ? `<tr><th scope="row">${esc(r.key)}</th><td>${inlinesHtml(r.value, medium, env)}</td></tr>` : `<tr><td class="plain" colspan="2">${inlinesHtml(r.value, medium, env)}</td></tr>`))
                .join('')}</tbody>`
          )
          .join('')}</table>`;
        out.push(b.title ? titledBox('stats', b.title, table, env.kindle) : table);
        break;
      }
      case 'box': {
        const body = blocksHtml(b.blocks, medium, sceneBreak, inner);
        if (b.title) out.push(titledBox(b.kind, b.title, body, env.kindle));
        else if (env.kindle) out.push(`<table class="box ${b.kind}" role="note"><tbody><tr><td>${body}</td></tr></tbody></table>`);
        else out.push(`<aside class="box ${b.kind}" role="note">${body}</aside>`);
        break;
      }
      case 'texts': {
        const messages = `<div class="texts">${b.messages
          .map((m) => `<p class="msg ${m.side}">${m.name ? `<span class="who">${esc(m.name)}</span> ` : ''}<span class="said">${inlinesHtml(m.inlines, medium, env)}</span></p>`)
          .join('')}</div>`;
        out.push(b.title ? titledBox('texts', b.title, messages, env.kindle) : messages);
        break;
      }
      case 'letter': {
        const letter = `<div class="letter${b.hand ? ' hand' : ''}${b.align ? ` al-${b.align}` : ''}">${blocksHtml(b.blocks, medium, sceneBreak, inner)}</div>`;
        out.push(b.title ? titledBox(b.hand ? 'letter hand' : 'letter', b.title, letter, env.kindle) : letter);
        break;
      }
      case 'verse':
        out.push(
          `<div class="verse${b.align ? ` al-${b.align}` : ''}">${b.stanzas
            .map((st) => `<div class="stanza">${st.map((l) => `<p class="vl${l.indent ? ` i${Math.min(l.indent, 6)}` : ''}">${inlinesHtml(l.inlines, medium, env)}</p>`).join('')}</div>`)
            .join('')}</div>`
        );
        break;
      case 'image': {
        const src = env.imageSrc?.(b.src);
        if (!src) break; // not found: left out, and the export said so
        out.push(`<figure class="img img-${b.mode}"><img src="${esc(src)}" alt="${esc(b.alt)}"${b.decorative && !b.alt ? ' role="presentation"' : ''}/>${b.caption?.length ? `<figcaption>${inlinesHtml(b.caption, medium, env)}</figcaption>` : ''}</figure>`);
        break;
      }
      case 'pagebreak':
        out.push('<div class="pagebreak"></div>');
        break;
      case 'space':
        out.push(`<div class="space s${b.lines}"></div>`);
        break;
    }
    if (env.blockIds && out.length > mark) out[mark] = out[mark]!.replace(/^<([a-zA-Z][a-zA-Z0-9]*)/, `<$1 data-b="${bi}" data-k="${b.t}"`);
    prev = b.t;
  }
  return out.join('\n');
}

/**
 * An element with a title: the title sits in the box's top border and breaks it, as a fieldset's legend does. Kindle does not draw
 * fieldsets reliably, so there the title is a bar across the top of a bordered table.
 */
function titledBox(kind: string, title: string, inner: string, kindle?: boolean): string {
  if (kindle) return `<table class="box titled ${kind}"><tbody><tr><th class="box-title">${esc(title)}</th></tr><tr><td>${inner}</td></tr></tbody></table>`;
  return `<fieldset class="box titled ${kind}"><legend>${esc(title)}</legend>${inner}</fieldset>`;
}

const bare = (h: string) => h.replace(/^<p( class="[^"]*")?>([\s\S]*?)<\/p>$/, '$2');

/** What sits between a chapter's heading and its text: the subtitle and the epigraph. */
export function chapterLeadHtml(c: BuiltChapter, medium: Medium, sceneBreak: string, envIn: RenderEnv): string {
  const env: RenderEnv = { ...envIn, opener: false, blockIds: false };
  const out: string[] = [];
  if (c.subtitle?.length) out.push(`<p class="chsub">${inlinesHtml(c.subtitle, medium, env)}</p>`);
  if (c.epigraph) {
    out.push(
      `<blockquote class="epigraph">${blocksHtml(c.epigraph.blocks, medium, sceneBreak, env)}${c.epigraph.by?.length ? `<p class="by">— ${inlinesHtml(c.epigraph.by, medium, env)}</p>` : ''}</blockquote>`
    );
  }
  return out.join('\n');
}

/** Print: a chapter's notes gathered after its text, each under its number. */
export function endnotesHtml(c: BuiltChapter, medium: Medium, env: RenderEnv): string {
  if (!c.footnotes?.length) return '';
  const items = c.footnotes
    .map((f) => `<li value="${f.n}">${f.blocks.map((b) => (b.t === 'para' ? inlinesHtml(b.inlines, medium, env) : '')).filter(Boolean).join(' ')}</li>`)
    .join('\n');
  return `<div class="endnotes">\n<h2 class="sub">Notes</h2>\n<ol>\n${items}\n</ol>\n</div>`;
}

/** An ebook's footnotes for a chapter: EPUB 3 notes a reader can show as a pop-up, and that read as end notes where it cannot. */
export function footnotesHtml(c: BuiltChapter, sceneBreak: string, env: RenderEnv): string {
  if (!c.footnotes?.length) return '';
  const items = c.footnotes
    .map((f) => {
      const id = `${env.chapterId ?? c.id}-${f.n}`;
      const body = blocksHtml(f.blocks, 'ebook', sceneBreak, { ...env, blockIds: false }).replace(/<\/p>\s*$/, ` <a class="backref" role="doc-backlink" href="#fnr-${id}">↩</a></p>`);
      return `<aside class="footnote" epub:type="footnote" role="doc-footnote" id="fn-${id}"><span class="fnn">${f.n}.</span> ${bare(body)}</aside>`;
    })
    .join('\n');
  return `<div class="footnotes">\n${items}\n</div>`;
}

/** The chapter heading with its italic subtitle part, as inner HTML (the classic look). */
export function chapterHeadingHtml(c: BuiltChapter): string {
  const h = c.heading;
  return h.rest ? `${esc(h.prefix)}: <em>${esc(h.rest)}</em>` : esc(h.prefix);
}

/** The whole heading element for a chapter or part, in the book's heading design. */
export function headingElementHtml(c: BuiltChapter, d: DesignSettings, env: RenderEnv, idAttr = true): string {
  const id = idAttr ? ` id="${c.id}"` : '';
  if (c.kind === 'part') return `<h1 class="part"${id}>${chapterHeadingHtml(c)}</h1>`;
  const h = d.heading;
  const orn = h.ornament ? env.imageSrc?.(`ornament:${h.ornament}`) : null;
  const image = env.headingImage || h.image;
  const pic = image ? env.imageSrc?.(image) : null;
  if (h.design === 'classic' && !orn && !pic) return `<h1 class="chapter"${id}>${chapterHeadingHtml(c)}</h1>`;
  const hd = c.heading;
  const ornHtml = (pos: string) => (orn ? `<span class="hd-orn hd-orn-${pos}"><img src="${esc(orn)}" alt="" role="presentation"/></span>` : '');
  const num = hd.rest ? `<span class="hd-num">${esc(hd.prefix)}</span>` : '';
  const title = hd.rest ? esc(hd.rest) : esc(hd.prefix);
  return [
    `<h1 class="chapter hd hd-${h.design}"${id}>`,
    pic ? `<span class="hd-img"><img src="${esc(pic)}" alt="" role="presentation"/></span>` : '',
    ornHtml('top'),
    '<span class="hd-rule r-top"></span>',
    num,
    '<span class="hd-rule r-mid"></span>',
    `<span class="hd-title">${title}</span>`,
    '<span class="hd-rule r-end"></span>',
    ornHtml('bottom'),
    '</h1>'
  ].join('');
}

function pageBlockHtml(b: PageBlock, medium: Medium, headingClass: string): string {
  switch (b.t) {
    case 'title':
      return `<p class="booktitle">${esc(b.text)}</p>`;
    case 'subtitle':
      return `<p class="booksubtitle">${esc(b.text)}</p>`;
    case 'author':
      return `<p class="bookauthor">${esc(b.text)}</p>`;
    case 'heading':
      return `<h1 class="${headingClass}">${esc(b.text)}</h1>`;
    case 'line':
      return `<p class="crline">${b.bold ? `<strong>${esc(b.text)}</strong>` : esc(b.text)}</p>`;
    case 'para': {
      const cls = ['crpara', b.align === 'center' ? 'center' : b.align === 'right' ? 'right' : ''].filter(Boolean).join(' ');
      let inner = esc(b.text).replace(/\n/g, '<br/>');
      if (b.bold) inner = `<strong>${inner}</strong>`;
      if (b.italic) inner = `<em>${inner}</em>`;
      return `<p class="${cls}">${inner}</p>`;
    }
    case 'subheading':
      return `<h2 class="bookhead">${esc(b.text)}</h2>`;
    case 'image':
      return /^(data:image\/(jpeg|png);base64,|\.\.\/images\/)/.test(b.src) ? `<p class="bookcover"><img src="${esc(b.src)}" alt="${esc(b.alt)}"/></p>` : '';
    case 'weblink':
      return `<p class="weburl"><a href="${esc(b.url)}">${esc(b.url)}</a></p>`;
    case 'address':
      // the name, then the address spelled out; in an ebook the address is the hyperlink
      return medium === 'ebook'
        ? `<p class="linkline">${esc(b.name)}: <a href="${esc(b.url)}">${esc(b.url)}</a></p>`
        : `<p class="linkline">${esc(b.name)}: ${esc(b.url)}</p>`;
    case 'link':
      // ebook: a real hyperlink; print: the address spelled out so it can be typed
      return medium === 'ebook'
        ? `<p class="linkline"><a href="${esc(b.url)}">${esc(b.label)}</a></p>`
        : `<p class="linkline">${esc(b.label)}: ${esc(b.url)}</p>`;
  }
}

export function matterPageHtml(page: MatterPage, medium: Medium): string {
  const cls = page.id === 'title' ? 'titlepage' : page.id === 'copyright' ? 'copyright' : page.id === 'dedication' || page.id === 'epigraph' ? 'centered-page' : 'backpage';
  let books = 0; // every book after the first is marked, so that each starts a new page
  return `<div class="${cls}">\n${page.blocks
    .map((b) => {
      const html = pageBlockHtml(b, medium, 'matter');
      return b.t === 'subheading' && books++ > 0 ? html.replace('class="bookhead"', 'class="bookhead booknext"') : html;
    })
    .filter(Boolean)
    .join('\n')}\n</div>`;
}
