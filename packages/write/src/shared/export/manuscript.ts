import type { Content, PhrasingContent, Root } from 'mdast';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { stripFences, type Align } from '../align';
import { segmentFences, type FenceSegment } from '../fences';
import { splitChapters } from '../chapters';
import { countWords } from '../words';
import { hasTypographicQuotes, smartenString } from './quotes';
import type { SmartQuotes } from './model';

export type Inline =
  | { t: 'text'; text: string }
  | { t: 'em'; children: Inline[] }
  | { t: 'strong'; children: Inline[] }
  | { t: 'link'; url: string; children: Inline[] }
  | { t: 'code'; text: string }
  | { t: 'br' }
  /** A footnote reference; `n` is its number in the chapter (by first mention). */
  | { t: 'fnref'; id: string; n: number };

/** How an image sits on the page. */
export type ImageMode = 'inline' | 'full-page' | 'full-bleed' | 'chapter-head' | 'small';
export const IMAGE_MODES: readonly ImageMode[] = ['full-page', 'full-bleed', 'chapter-head', 'small'];

export interface StatRow {
  /** Empty for a plain line in the sheet. */
  key: string;
  value: Inline[];
}
export interface TextMessage {
  name: string;
  /** Which side the bubble sits on. The first speaker is on the left unless a design says otherwise. */
  side: 'left' | 'right';
  inlines: Inline[];
}
export interface VerseLine {
  /** Indent steps (two leading spaces each). */
  indent: number;
  inlines: Inline[];
}
export interface Footnote {
  id: string;
  n: number;
  blocks: Block[];
}

export type Block =
  | { t: 'para'; inlines: Inline[]; align?: Align; noIndent?: boolean }
  | { t: 'sub'; level: 2 | 3 | 4 | 5 | 6; inlines: Inline[]; align?: Align }
  | { t: 'scene' }
  | { t: 'quote'; blocks: Block[]; align?: Align }
  | { t: 'list'; ordered: boolean; items: Block[][]; align?: Align }
  | { t: 'code'; text: string }
  | { t: 'stats'; title: string; sections: StatRow[][] }
  /** `title` (stats, boxes, texts, letters) is the words after the element's name; it is set in the box's top border. */
  | { t: 'box'; kind: 'system' | 'notice'; title?: string; blocks: Block[] }
  | { t: 'texts'; title?: string; messages: TextMessage[] }
  | { t: 'letter'; hand: boolean; title?: string; blocks: Block[]; align?: Align }
  | { t: 'verse'; stanzas: VerseLine[][]; align?: Align }
  /** `src` is `art:<assetId>` or a path in the Write folder; `alt` is empty when the author left it out. */
  | { t: 'image'; src: string; alt: string; mode: ImageMode; caption?: Inline[]; /** Marked as decoration (`![](src "decorative")`): needs no alt text, and a screen reader skips it. */ decorative?: boolean }
  | { t: 'pagebreak' }
  | { t: 'space'; lines: number };

export interface ManuscriptChapter {
  /** Heading text exactly as written (inline markup removed). */
  title: string;
  /** `part` for a part page (a `::: part` fence): its own page, not a chapter. */
  kind?: 'part';
  blocks: Block[];
  words: number;
  /** A line under the chapter heading (`::: subtitle`). */
  subtitle?: Inline[];
  /** A quotation under the heading (`::: epigraph`); a last line beginning with a dash is its attribution. */
  epigraph?: { blocks: Block[]; by?: Inline[] };
  /** The footnotes the chapter refers to, in the order they are first mentioned. */
  footnotes?: Footnote[];
}

export interface Manuscript {
  chapters: ManuscriptChapter[];
  warnings: string[];
}

const parser = unified().use(remarkParse);
const parseMd = (text: string): Content[] => (parser.parse(text) as Root).children;

export function inlinesToPlain(inlines: Inline[]): string {
  return inlines
    .map((i) => {
      switch (i.t) {
        case 'text':
        case 'code':
          return i.text;
        case 'br':
          return ' ';
        case 'fnref':
          return '';
        default:
          return inlinesToPlain(i.children);
      }
    })
    .join('');
}

class Ctx {
  warnings: string[] = [];
  /** Footnote texts by id (taken out of the chapter before parsing) and the ids in the order they are first mentioned. */
  defs = new Map<string, string>();
  order: string[] = [];
  constructor(
    public chapter: string,
    /** The heading level that starts a chapter; deeper headings become sub-headings relative to it. */
    public chapterLevel = 1
  ) {}
  warn(msg: string) {
    this.warnings.push(`${this.chapter ? `“${this.chapter}”: ` : ''}${msg}`);
  }
}


const FN_REF = /\[\^([^\]\s]+)\]/g;

/** Text with `[^id]` footnote references turned into references (one with no footnote text stays as written, with a warning). */
function textInlines(text: string, ctx: Ctx, out: Inline[]): void {
  let last = 0;
  for (const m of text.matchAll(FN_REF)) {
    const id = m[1]!;
    if (!ctx.defs.has(id)) {
      ctx.warn(`the footnote [^${id}] has no text (write “[^${id}]: …” on its own line)`);
      continue;
    }
    if (m.index! > last) out.push({ t: 'text', text: text.slice(last, m.index) });
    let at = ctx.order.indexOf(id);
    if (at < 0) at = ctx.order.push(id) - 1;
    out.push({ t: 'fnref', id, n: at + 1 });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ t: 'text', text: text.slice(last) });
}

/** Takes the footnote definitions (`[^id]: text`, continued by indented lines) out of a chapter's text. */
function pullFootnotes(raw: string, defs: Map<string, string>): string {
  if (!raw.includes('[^')) return raw;
  const lines = raw.split(/(?<=\n)/);
  const out: string[] = [];
  let code: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i]!.replace(/\r?\n$/, '');
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(text);
    if (code) {
      if (f && f[1]![0] === code[0] && f[1]!.length >= code.length && text.trim() === f[1]) code = null;
      out.push(lines[i]!);
      continue;
    }
    if (f && !(f[1]![0] === '`' && text.slice(f[0].length).includes('`'))) {
      code = f[1]!;
      out.push(lines[i]!);
      continue;
    }
    const m = /^\[\^([^\]\s]+)\]:[ \t]*(.*)$/.exec(text);
    if (!m) {
      out.push(lines[i]!);
      continue;
    }
    const body = [m[2]!];
    for (;;) {
      let j = i + 1;
      while (j < lines.length && lines[j]!.trim() === '') j++;
      const next = lines[j]?.replace(/\r?\n$/, '');
      if (next !== undefined && /^(?: {2,}|\t)\S/.test(next)) {
        for (let k = i + 1; k < j; k++) body.push('');
        body.push(next.replace(/^(?: {2,4}|\t)/, ''));
        i = j;
      } else break;
    }
    if (!defs.has(m[1]!)) defs.set(m[1]!, body.join('\n').trim());
  }
  return out.join('');
}

const blocksOf = (text: string, ctx: Ctx): Block[] => toBlocks(parseMd(text), ctx);

/** The inline content of a short piece of text (one paragraph). */
function inlinesOf(text: string, ctx: Ctx): Inline[] {
  const p = parseMd(text).find((n) => n.type === 'paragraph');
  return p && p.type === 'paragraph' ? toInlines(p.children, ctx) : text.trim() ? [{ t: 'text', text: text.trim() }] : [];
}

/** The first line of a stat sheet or text-message line is `Key: value`; a name is short and has no slash (so a web address is not one). */
const KEYED = /^([^:/\n]{1,60}?):[ \t]+(.*)$/;

function imageBlock(n: Extract<Content, { type: 'image' }>, mode: ImageMode, ctx: Ctx, caption?: Inline[]): Block {
  const decorative = !n.alt?.trim() && /^decorative$/i.test((n.title ?? '').trim());
  if (!n.alt?.trim() && !decorative) ctx.warn(`the image “${n.url}” has no alt text (describe it, or mark it as decoration with a title of "decorative")`);
  return { t: 'image', src: n.url, alt: (n.alt ?? '').trim(), mode, ...(decorative ? { decorative: true } : {}), ...(caption && caption.length ? { caption } : {}) };
}

/** A paragraph that is one image and nothing else. */
function loneImage(n: Content): Extract<Content, { type: 'image' }> | null {
  if (n.type !== 'paragraph') return null;
  const kids = n.children.filter((c) => !(c.type === 'text' && c.value.trim() === ''));
  return kids.length === 1 && kids[0]!.type === 'image' ? (kids[0] as Extract<Content, { type: 'image' }>) : null;
}

/** One element fence as blocks. The chapter-level elements (part, subtitle, epigraph) are handled by the chapter. */
function elementBlocks(seg: Extract<FenceSegment, { kind: 'element' }>, ctx: Ctx): Block[] {
  const lines = seg.body.split(/\r?\n/);
  const titled = seg.arg ? { title: seg.arg } : {};
  switch (seg.name) {
    case 'page-break':
      return [{ t: 'pagebreak' }];
    case 'space': {
      const n = Number.parseInt(seg.arg, 10);
      return [{ t: 'space', lines: Number.isFinite(n) ? Math.min(12, Math.max(1, n)) : 1 }];
    }
    case 'stats': {
      const sections: StatRow[][] = [[]];
      for (const l of lines) {
        if (/^[ \t]*-{3,}[ \t]*$/.test(l)) {
          if (sections[sections.length - 1]!.length) sections.push([]);
          continue;
        }
        if (l.trim() === '') continue;
        const m = KEYED.exec(l.trim());
        sections[sections.length - 1]!.push(m ? { key: m[1]!.trim(), value: inlinesOf(m[2]!, ctx) } : { key: '', value: inlinesOf(l.trim(), ctx) });
      }
      return [{ t: 'stats', title: seg.arg, sections: sections.filter((x) => x.length) }];
    }
    case 'system':
    case 'notice':
      return [{ t: 'box', kind: seg.name, ...titled, blocks: blocksOf(seg.body, ctx) }];
    case 'texts': {
      const msgs: { name: string; text: string }[] = [];
      for (const l of lines) {
        if (l.trim() === '') continue;
        const m = KEYED.exec(l.trim());
        if (m) msgs.push({ name: m[1]!.trim(), text: m[2]! });
        else if (msgs.length) msgs[msgs.length - 1]!.text += ` ${l.trim()}`;
        else msgs.push({ name: '', text: l.trim() });
      }
      // “You” or “Me” is the phone’s owner and is always on the right; otherwise the first speaker is on the left
      const self = (name: string) => /^(you|me)$/i.test(name);
      const other = msgs.find((m) => !self(m.name))?.name;
      return [{ t: 'texts', ...titled, messages: msgs.map((m) => ({ name: m.name, side: !self(m.name) && m.name === other ? 'left' : 'right', inlines: inlinesOf(m.text, ctx) })) }];
    }
    case 'letter':
    case 'handwritten':
      return [{ t: 'letter', hand: seg.name === 'handwritten', ...titled, blocks: blocksOf(seg.body, ctx) }];
    case 'verse': {
      const stanzas: VerseLine[][] = [[]];
      for (const l of lines) {
        if (l.trim() === '') {
          if (stanzas[stanzas.length - 1]!.length) stanzas.push([]);
          continue;
        }
        const lead = /^[ \t]*/.exec(l)![0].replace(/\t/g, '    ').length;
        stanzas[stanzas.length - 1]!.push({ indent: Math.floor(lead / 2), inlines: inlinesOf(l.trim(), ctx) });
      }
      return [{ t: 'verse', stanzas: stanzas.filter((x) => x.length) }];
    }
    case 'image': {
      const nodes = parseMd(seg.body);
      const img = nodes.map(loneImage).find((x) => x);
      if (!img) {
        ctx.warn('an image block holds no image (write ![alt text](art:…) inside it)');
        return [];
      }
      const words = seg.arg.split(/\s+/);
      const mode = (IMAGE_MODES.find((m) => words.includes(m)) ?? 'inline') as ImageMode;
      const cap = nodes.find((n) => n.type === 'paragraph' && !loneImage(n));
      return [imageBlock(img, mode, ctx, cap && cap.type === 'paragraph' ? toInlines(cap.children, ctx) : undefined)];
    }
    case 'no-indent':
      return blocksOf(seg.body, ctx).map((b): Block => (b.t === 'para' ? { ...b, noIndent: true } : b));
    default:
      return blocksOf(seg.body, ctx);
  }
}

function toInlines(nodes: PhrasingContent[], ctx: Ctx): Inline[] {
  const out: Inline[] = [];
  for (const n of nodes) {
    switch (n.type) {
      case 'text':
        textInlines(n.value.replace(/\s*\n\s*/g, ' '), ctx, out);
        break;
      case 'emphasis':
        out.push({ t: 'em', children: toInlines(n.children, ctx) });
        break;
      case 'strong':
        out.push({ t: 'strong', children: toInlines(n.children, ctx) });
        break;
      case 'link':
        out.push({ t: 'link', url: n.url, children: toInlines(n.children, ctx) });
        break;
      case 'inlineCode':
        out.push({ t: 'code', text: n.value });
        break;
      case 'break':
        out.push({ t: 'br' });
        break;
      case 'image':
        ctx.warn('an image in the middle of a line was left out (put an image on a line of its own)');
        if (n.alt) out.push({ t: 'text', text: n.alt });
        break;
      case 'html':
        ctx.warn('inline HTML was left out');
        break;
      default:
        break; // footnotes, references: ignored
    }
  }
  return out;
}

function toBlocks(nodes: Content[], ctx: Ctx): Block[] {
  const out: Block[] = [];
  for (const n of nodes) {
    switch (n.type) {
      case 'paragraph': {
        const img = loneImage(n);
        if (img) {
          out.push(imageBlock(img, 'inline', ctx));
          break;
        }
        const inlines = toInlines(n.children, ctx);
        if (inlinesToPlain(inlines).trim() !== '' || inlines.length > 0) out.push({ t: 'para', inlines });
        break;
      }
      case 'heading':
        out.push({ t: 'sub', level: Math.min(6, Math.max(2, n.depth - ctx.chapterLevel + 1)) as 2 | 3 | 4 | 5 | 6, inlines: toInlines(n.children, ctx) });
        break;
      case 'thematicBreak':
        out.push({ t: 'scene' });
        break;
      case 'blockquote':
        out.push({ t: 'quote', blocks: toBlocks(n.children, ctx) });
        break;
      case 'list':
        out.push({
          t: 'list',
          ordered: !!n.ordered,
          items: n.children.map((li) => toBlocks(li.children, ctx))
        });
        break;
      case 'code':
        out.push({ t: 'code', text: n.value });
        break;
      case 'html':
        ctx.warn('HTML was left out');
        break;
      default:
        break; // definitions, footnotes
    }
  }
  return out;
}

/** Marks the top-level blocks of an alignment fence (scene breaks and code are always as they are). */
function withAlign(blocks: Block[], align: Align | null): Block[] {
  if (!align) return blocks;
  return blocks.map((b): Block => (b.t === 'para' || b.t === 'sub' || b.t === 'quote' || b.t === 'list' || b.t === 'verse' || b.t === 'letter' ? { ...b, align } : b));
}

/** Drops leading/trailing scene breaks and collapses repeated ones. */
function tidyScenes(blocks: Block[], ctx: Ctx): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    if (b.t === 'scene' && (out.length === 0 || out[out.length - 1].t === 'scene')) continue;
    out.push(b);
  }
  if (out.length && out[out.length - 1].t === 'scene') {
    out.pop();
    ctx.warn('ended with a scene break, which was removed');
  }
  return out;
}

const YAML_FRONT = /^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;


/** One chapter's text as blocks: the heading, then each plain run and element fence in order. */
function parseChapterRaw(raw: string, fallbackTitle: string, level: number): { chapter: ManuscriptChapter; warnings: string[] } {
  const defs = new Map<string, string>();
  const text = pullFootnotes(raw, defs);
  const segs = segmentFences(text);
  const parsed = segs.map((seg) => ({ seg, nodes: seg.kind === 'text' ? parseMd(seg.text) : null }));
  const head = parsed.flatMap((p) => p.nodes ?? []).find((n) => n.type === 'heading' && n.depth === level);
  const partSeg = segs.find((s): s is Extract<FenceSegment, { kind: 'element' }> => s.kind === 'element' && s.name === 'part');
  let title = head && head.type === 'heading' ? inlinesToPlain(toInlines(head.children, new Ctx(''))) : fallbackTitle;
  let partNodes: Content[] | null = null;
  let partHead: Content | undefined;
  if (partSeg) {
    partNodes = parseMd(partSeg.body);
    partHead = partNodes.find((n) => n.type === 'heading');
    title = partHead && partHead.type === 'heading' ? inlinesToPlain(toInlines(partHead.children, new Ctx(''))) : partSeg.arg || fallbackTitle;
  }
  const ctx = new Ctx(title || '(untitled)', level);
  ctx.defs = defs;
  const blocks: Block[] = [];
  let subtitle: Inline[] | undefined;
  let epigraph: ManuscriptChapter['epigraph'];
  for (const { seg, nodes } of parsed) {
    if (seg.kind === 'text') {
      blocks.push(...withAlign(toBlocks(nodes!.filter((n) => n !== head), ctx), seg.align));
      continue;
    }
    if (seg.name === 'part') {
      blocks.push(...toBlocks(partNodes!.filter((n) => n !== partHead), ctx));
    } else if (seg.name === 'subtitle' && blocks.length === 0 && !subtitle) {
      subtitle = inlinesOf(seg.body.trim().replace(/\s*\\n\s*/g, ' '), ctx);
    } else if (seg.name === 'epigraph' && blocks.length === 0 && !epigraph) {
      const bs = blocksOf(seg.body, ctx);
      const last = bs[bs.length - 1];
      const lead = last?.t === 'para' ? /^\s*(?:—|–|--)\s*/.exec(inlinesToPlain(last.inlines)) : null;
      if (last?.t === 'para' && lead) {
        const by = last.inlines.slice();
        const f = by[0];
        if (f?.t === 'text') by[0] = { t: 'text', text: f.text.replace(/^\s*(?:—|–|--)\s*/, '') };
        epigraph = { blocks: bs.slice(0, -1), by };
      } else epigraph = { blocks: bs };
    } else if (seg.name === 'subtitle' || seg.name === 'epigraph') {
      ctx.warn(`a ${seg.name} belongs directly under the chapter heading; it was set as ${seg.name === 'subtitle' ? 'a paragraph' : 'a quotation'} here`);
      const bs = blocksOf(seg.body, ctx);
      blocks.push(...(seg.name === 'epigraph' ? [{ t: 'quote', blocks: bs } as Block] : bs));
    } else blocks.push(...withAlign(elementBlocks(seg, ctx), seg.align));
  }
  const out = tidyScenes(blocks, ctx);
  if (out.length === 0 && !partSeg && !subtitle && !epigraph) ctx.warn('this chapter is empty');
  const footnotes = ctx.order.map((id, i): Footnote => ({ id, n: i + 1, blocks: blocksOf(defs.get(id) ?? '', ctx) }));
  for (const id of defs.keys()) if (!ctx.order.includes(id)) ctx.warn(`the footnote [^${id}] is never mentioned in the text`);
  const chapter: ManuscriptChapter = { title: title.trim(), blocks: out, words: countWords(stripFences(raw)) };
  if (partSeg) chapter.kind = 'part';
  if (subtitle?.length) chapter.subtitle = subtitle;
  if (epigraph) chapter.epigraph = epigraph;
  if (footnotes.length) chapter.footnotes = footnotes;
  return { chapter, warnings: ctx.warnings };
}

/** Chapters already parsed, by their text, so a change to one chapter does not re-parse the rest. */
export type ParseCache = Map<string, { chapter: ManuscriptChapter; warnings: string[] }>;

/**
 * Parses a manuscript file into chapters (one per heading of `chapterLevel`, default Heading 1), ready for any output format.
 * With a `cache`, a chapter whose text is unchanged since the last call is not parsed again (its parsed chapter is returned as the same
 * object, which also lets smart quotes reuse their work), and chapters no longer in the book are dropped from the cache.
 */
export function parseManuscript(source: string, chapterLevel = 1, cache?: ParseCache): Manuscript {
  const doc = splitChapters(source, chapterLevel);
  const level = doc.level;
  const chapters: ManuscriptChapter[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();

  for (const c of doc.chapters) {
    if (c.isPreamble) {
      const text = c.raw.replace(YAML_FRONT, '').trim();
      if (text) warnings.push(`Text before the first Heading ${level} was left out (${countWords(text).toLocaleString()} words).`);
      continue;
    }
    const key = `${level}\u0000${c.raw}`;
    seen.add(key);
    let hit = cache?.get(key);
    if (!hit) {
      hit = parseChapterRaw(c.raw, c.title, level);
      cache?.set(key, hit);
    }
    warnings.push(...hit.warnings);
    chapters.push(hit.chapter);
  }
  if (cache) for (const k of [...cache.keys()]) if (!seen.has(k)) cache.delete(k);
  return { chapters, warnings };
}

// ---- smart quotes ------------------------------------------------------------------------

/** Applies smartenString across the text runs of one paragraph so quotes stay correct across <em>, links… */
function smartenInlines(inlines: Inline[]): Inline[] {
  // 1. flatten to one string; non-text inlines become a stand-in character so context is right
  let flat = '';
  const walk = (list: Inline[]) => {
    for (const i of list) {
      if (i.t === 'text') flat += i.text;
      else if (i.t === 'code') flat += 'x';
      else if (i.t === 'br') flat += '\n';
      else if (i.t === 'fnref') flat += 'x';
      else walk(i.children);
    }
  };
  walk(inlines);
  const smart = smartenString(flat);

  // 2. hand the converted characters back, run by run
  let pos = 0;
  const rebuild = (list: Inline[]): Inline[] =>
    list.map((i): Inline => {
      switch (i.t) {
        case 'text': {
          const text = smart.slice(pos, pos + i.text.length);
          pos += i.text.length;
          return { t: 'text', text };
        }
        case 'code':
          pos += 1;
          return i;
        case 'br':
        case 'fnref':
          pos += 1;
          return i;
        default:
          return { ...i, children: rebuild(i.children) };
      }
    });
  return rebuild(inlines);
}

function smartenBlocks(blocks: Block[]): Block[] {
  return blocks.map((b): Block => {
    switch (b.t) {
      case 'para':
        return { ...b, inlines: smartenInlines(b.inlines) };
      case 'sub':
        return { ...b, inlines: smartenInlines(b.inlines) };
      case 'quote':
        return { ...b, blocks: smartenBlocks(b.blocks) };
      case 'list':
        return { ...b, items: b.items.map(smartenBlocks) };
      case 'stats':
        return { ...b, title: smartenString(b.title), sections: b.sections.map((sec) => sec.map((r) => ({ ...r, value: smartenInlines(r.value) }))) };
      case 'box':
      case 'letter':
        return { ...b, ...(b.title ? { title: smartenString(b.title) } : {}), blocks: smartenBlocks(b.blocks) };
      case 'texts':
        return { ...b, ...(b.title ? { title: smartenString(b.title) } : {}), messages: b.messages.map((m) => ({ ...m, inlines: smartenInlines(m.inlines) })) };
      case 'verse':
        return { ...b, stanzas: b.stanzas.map((st) => st.map((l) => ({ ...l, inlines: smartenInlines(l.inlines) }))) };
      default:
        return b;
    }
  });
}

function smartenChapter(c: ManuscriptChapter): ManuscriptChapter {
  const out: ManuscriptChapter = { ...c, title: smartenString(c.title), blocks: smartenBlocks(c.blocks) };
  if (c.subtitle) out.subtitle = smartenInlines(c.subtitle);
  if (c.epigraph) out.epigraph = { blocks: smartenBlocks(c.epigraph.blocks), ...(c.epigraph.by ? { by: smartenInlines(c.epigraph.by) } : {}) };
  if (c.footnotes) out.footnotes = c.footnotes.map((f) => ({ ...f, blocks: smartenBlocks(f.blocks) }));
  return out;
}

// per parsed chapter (the cache returns the same object while its text is unchanged)
const hasQuotes = new WeakMap<ManuscriptChapter, boolean>();
const smartened = new WeakMap<ManuscriptChapter, ManuscriptChapter>();

/** Returns the manuscript with typographic quotes, unless it already uses them (mode 'auto'). Work is remembered per chapter. */
export function applySmartQuotes(m: Manuscript, mode: SmartQuotes): { manuscript: Manuscript; applied: boolean } {
  if (mode === 'never') return { manuscript: m, applied: false };
  if (mode === 'auto') {
    const typographic = m.chapters.some((c) => {
      let v = hasQuotes.get(c);
      if (v === undefined) hasQuotes.set(c, (v = hasTypographicQuotes(JSON.stringify(c.blocks) + c.title)));
      return v;
    });
    if (typographic) return { manuscript: m, applied: false };
  }
  return {
    manuscript: {
      ...m,
      chapters: m.chapters.map((c) => {
        let out = smartened.get(c);
        if (!out) smartened.set(c, (out = smartenChapter(c)));
        return out;
      })
    },
    applied: true
  };
}
