import { strFromU8, unzipSync } from 'fflate';

/**
 * Converts a Word (.docx) file to Markdown: headings, bold / italic / strikethrough, lists, links, block quotes, tables, footnotes, pictures and
 * tables. Pure (bytes in, text out) so the desktop app and the tests share it.
 */

export interface XNode {
  name: string;
  attrs: Record<string, string>;
  children: XNode[];
  text: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e]
  );

/** A minimal XML reader: enough for WordprocessingML (no DTDs, no mixed content that matters). */
export function parseXml(xml: string): XNode {
  const root: XNode = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[6] !== undefined) top.text += decode(m[6]);
    else if (m[3]) {
      if (m[2]) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const attrs: Record<string, string> = {};
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decode(a[2] ?? a[3]);
      const node: XNode = { name: m[3], attrs, children: [], text: '' };
      top.children.push(node);
      if (!m[5]) stack.push(node);
    }
  }
  return root;
}

export const kids = (n: XNode | undefined, name: string) => n?.children.filter((c) => c.name === name) ?? [];
export const kid = (n: XNode | undefined, name: string) => n?.children.find((c) => c.name === name);
export const val = (n: XNode | undefined) => n?.attrs['w:val'];

interface Fmt {
  b: boolean;
  i: boolean;
  s: boolean;
}
const NO_FMT: Fmt = { b: false, i: false, s: false };

const on = (n: XNode | undefined): boolean | undefined => {
  if (!n) return undefined;
  const v = val(n);
  return !(v === '0' || v === 'false' || v === 'off' || v === 'none');
};

/** The formatting a <w:rPr> sets, layered over `base`. */
function applyRPr(rPr: XNode | undefined, base: Fmt): Fmt {
  if (!rPr) return base;
  return {
    b: on(kid(rPr, 'w:b')) ?? base.b,
    i: on(kid(rPr, 'w:i')) ?? base.i,
    s: on(kid(rPr, 'w:strike')) ?? base.s
  };
}

interface StyleInfo {
  name: string;
  basedOn?: string;
  fmt?: XNode;
  ppr?: XNode;
}

// ---- what an import found and decided (T4) ------------------------------------------------------------------------

export type ImportKind = 'chapter' | 'scene' | 'demote';
export type Confidence = 'high' | 'medium' | 'low';

/** One thing the importer detected, with the evidence for it and what it will do by default. */
export interface ImportItem {
  /** Stable for a given file (made from the paragraph's position), so a decision can be sent back later. */
  id: string;
  kind: ImportKind;
  confidence: Confidence;
  /** Why it was detected, in words. */
  evidence: string;
  /** The text itself (for a scene break: its symbols, or a description). */
  text: string;
  /** Paragraph number in the Word file (from 1). */
  para: number;
  /** The chapter it sits in (by the default decisions). */
  chapter: string;
  /** The end of the paragraph before and the start of the one after, so it can be placed. */
  before: string;
  after: string;
  /** What happens if the author doesn't decide. */
  accept: boolean;
  /** True when Word's own heading style decided it: nothing to choose. */
  byStyle: boolean;
}

export interface ImportNote {
  what: string;
  count: number;
  detail: string;
}

export interface DocxReport {
  items: ImportItem[];
  /** Chapters and scene breaks in the result (after the decisions used). */
  chapters: number;
  sceneBreaks: number;
  paragraphs: number;
  /** Words in the Word file (its own text, tracked deletions and fallbacks left out) and words in the Markdown. Equal means nothing was lost. */
  words: { source: number; imported: number; match: boolean };
  /** Things carried over in a different form. */
  carried: ImportNote[];
  /** Things the Word file has that were not imported. */
  skipped: ImportNote[];
  /** Blank paragraphs that were only spacing. */
  blank: number;
}

export interface DocxImport {
  markdown: string;
  report: DocxReport;
  /** Pictures to write beside the Markdown (only when `imageDir` was given), named as the Markdown refers to them. */
  media: { name: string; bytes: Uint8Array }[];
}

export interface ImportOptions {
  /** item id → true (use it) or false (leave the text as it is). An id not listed uses the item's default. */
  decisions?: Record<string, boolean>;
  /** Folder name (relative to the Markdown file) to refer to extracted pictures in. Without it pictures are listed, not imported. */
  imageDir?: string;
}

interface Img {
  alt: string;
  rid: string;
}

/** What one paragraph held besides its text. */
interface Extras {
  images: Img[];
  boxes: string[];
  notes: string[];
  math: number;
  pageBreak: boolean;
  hr: boolean;
  rtl: boolean;
  size: number;
  deleted: number;
}
const newExtras = (): Extras => ({ images: [], boxes: [], notes: [], math: 0, pageBreak: false, hr: false, rtl: false, size: 0, deleted: 0 });

interface Ctx {
  styles: Map<string, StyleInfo>;
  rels: Map<string, string>;
  /** relationship id → media file inside the package. */
  media: Map<string, string>;
  /** numId → ilvl → is it a numbered (not bulleted) level? */
  numbered: Map<string, Map<string, boolean>>;
  /** Footnote / endnote id (prefixed f: or e:) → its paragraphs, as Markdown. */
  noteText: Map<string, string[]>;
  noteNo: Map<string, number>;
  bodySize: number;
  imageDir?: string;
  files: Record<string, Uint8Array>;
  out: Map<string, { name: string; bytes: Uint8Array }>;
  para: number;
}

function styleChain(ctx: Ctx, id: string | undefined): StyleInfo[] {
  const chain: StyleInfo[] = [];
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const st = ctx.styles.get(id);
    if (!st) break;
    chain.unshift(st);
    id = st.basedOn;
  }
  return chain;
}

function styleFmt(ctx: Ctx, id: string | undefined, base: Fmt): Fmt {
  return styleChain(ctx, id).reduce((f, st) => applyRPr(st.fmt, f), base);
}

/** A <w:pPr> child as the paragraph's own setting, else its style's. */
function pprKid(ctx: Ctx, pPr: XNode | undefined, styleId: string | undefined, name: string): XNode | undefined {
  const own = kid(pPr, name);
  if (own) return own;
  for (const st of styleChain(ctx, styleId).reverse()) {
    const k = kid(st.ppr, name);
    if (k) return k;
  }
  return undefined;
}

/** The size (half-points) a run is set in: its own, its character style's, its paragraph style's, else the body's. */
function runSize(ctx: Ctx, rPr: XNode | undefined, paraStyle: string | undefined): number {
  const own = val(kid(rPr, 'w:sz'));
  if (own && +own > 0) return +own;
  for (const id of [val(kid(rPr, 'w:rStyle')), paraStyle]) {
    for (const st of styleChain(ctx, id).reverse()) {
      const z = val(kid(st.fmt, 'w:sz'));
      if (z && +z > 0) return +z;
    }
  }
  return ctx.bodySize;
}

/** 1–6 for a heading paragraph (Title counts as 1), else 0. */
function headingLevel(ctx: Ctx, pPr: XNode | undefined): number {
  for (const st of styleChain(ctx, val(kid(pPr, 'w:pStyle'))).reverse()) {
    const m = /^heading\s*([1-9])$/i.exec(st.name);
    if (m) return Math.min(6, +m[1]);
    if (/^title$/i.test(st.name)) return 1;
  }
  const outline = val(kid(pPr, 'w:outlineLvl'));
  if (outline !== undefined && +outline < 6) return +outline + 1;
  return 0;
}

interface Piece {
  text: string;
  fmt: Fmt;
  /** The words the piece carries, for pieces that are already Markdown. */
  plain?: string;
}

const MARKS: Array<[keyof Fmt, string]> = [
  ['s', '~~'],
  ['b', '**'],
  ['i', '*']
];

/** Joins runs into Markdown, merging neighbours with identical formatting and keeping the markers off the spaces. */
function render(pieces: Piece[], plain = false): string {
  const merged: Piece[] = [];
  for (const p of pieces) {
    if (!p.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.fmt.b === p.fmt.b && prev.fmt.i === p.fmt.i && prev.fmt.s === p.fmt.s) prev.text += p.text;
    else merged.push({ text: p.text, fmt: p.fmt });
  }
  return merged
    .map(({ text, fmt }) => {
      const esc = escapeMd(text);
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(esc)!;
      if (!m[2] || plain) return esc;
      let core = m[2];
      for (const [k, mark] of MARKS) if (fmt[k]) core = mark + core + mark;
      return m[1] + core + m[3];
    })
    .join('');
}

function escapeMd(s: string): string {
  return s.replace(/([\\`*_[\]~])/g, '\\$1').replace(/^(\s*)([#>])/, '$1\\$2');
}

/** Every descendant with this name, without going into Word's “fallback” copy of a drawing (it repeats the same content). */
function findAll(n: XNode, test: (x: XNode) => boolean, out: XNode[] = []): XNode[] {
  for (const c of n.children) {
    if (c.name === 'mc:Fallback') continue;
    if (test(c)) out.push(c);
    findAll(c, test, out);
  }
  return out;
}

const plainOf = (n: XNode): string => findAll(n, (x) => x.name === 'w:t').map((t) => t.text).join('');

/** A drawing, picture or text box inside a run: its pictures, and the text of any text box. */
function scanObject(obj: XNode, ex: Extras): void {
  const alt = findAll(obj, (x) => x.name === 'wp:docPr' || x.name === 'pic:cNvPr').map((d) => d.attrs['descr'] || d.attrs['title'] || '').find((a) => a.trim()) ?? '';
  for (const b of findAll(obj, (x) => x.name === 'a:blip' || x.name === 'v:imagedata')) {
    const rid = b.attrs['r:embed'] ?? b.attrs['r:id'];
    if (rid) ex.images.push({ rid, alt: alt.replace(/\s+/g, ' ').trim() });
  }
  if (findAll(obj, (x) => x.attrs['o:hr'] === 't' || x.attrs['o:hr'] === 'true').length) ex.hr = true;
  for (const box of findAll(obj, (x) => x.name === 'w:txbxContent')) {
    for (const p of findAll(box, (x) => x.name === 'w:p')) {
      const t = plainOf(p).trim();
      if (t) ex.boxes.push(t);
    }
  }
}

const TRANSPARENT = new Set(['w:ins', 'w:moveTo', 'w:smartTag', 'w:sdt', 'w:sdtContent', 'w:fldSimple', 'w:customXml', 'w:dir', 'w:bdo']);

function noteRef(ctx: Ctx, kind: 'f' | 'e', id: string, ex: Extras): string {
  const key = `${kind}:${id}`;
  if (!ctx.noteText.has(key)) return '';
  let n = ctx.noteNo.get(key);
  if (!n) {
    n = ctx.noteNo.size + 1;
    ctx.noteNo.set(key, n);
  }
  ex.notes.push(key);
  return `[^n${n}]`;
}

function mediaName(ctx: Ctx, rid: string): string | null {
  const target = ctx.media.get(rid);
  if (!target || !ctx.imageDir) return null;
  const hit = ctx.out.get(target);
  if (hit) return hit.name;
  const bytes = ctx.files[target];
  if (!bytes) return null;
  const ext = (/\.([A-Za-z0-9]+)$/.exec(target)?.[1] ?? 'png').toLowerCase();
  const name = `image${ctx.out.size + 1}.${ext}`;
  ctx.out.set(target, { name, bytes });
  return name;
}

function collectRuns(ctx: Ctx, node: XNode, base: Fmt, out: Piece[], ex: Extras, paraStyle: string | undefined, link?: string): void {
  for (const c of node.children) {
    if (c.name === 'w:r') {
      const rPr = kid(c, 'w:rPr');
      let fmt = styleFmt(ctx, val(kid(rPr, 'w:rStyle')), base);
      fmt = applyRPr(rPr, fmt);
      if (kid(rPr, 'w:rtl')) ex.rtl = true;
      let text = '';
      const inlineMd: string[] = [];
      for (const t of c.children) {
        if (t.name === 'w:t') text += t.text;
        else if (t.name === 'w:tab' || t.name === 'w:ptab') text += ' ';
        else if (t.name === 'w:br' || t.name === 'w:cr') {
          if (t.attrs['w:type'] === 'page') ex.pageBreak = true;
          else text += '  \n';
        } else if (t.name === 'w:noBreakHyphen') text += '-';
        else if (t.name === 'w:footnoteReference' || t.name === 'w:endnoteReference') {
          const ref = noteRef(ctx, t.name === 'w:footnoteReference' ? 'f' : 'e', t.attrs['w:id'] ?? '', ex);
          if (ref) inlineMd.push(ref);
        } else if (t.name === 'w:drawing' || t.name === 'w:pict' || t.name === 'w:object' || t.name === 'mc:AlternateContent') {
          const before = ex.images.length;
          scanObject(t, ex);
          for (const im of ex.images.slice(before)) {
            const name = mediaName(ctx, im.rid);
            if (name) inlineMd.push(`![${im.alt.replace(/[[\]]/g, '')}](${ctx.imageDir}/${name})`);
          }
        }
      }
      if (text.trim() || text) ex.size = Math.max(ex.size, text.trim() ? runSize(ctx, rPr, paraStyle) : 0);
      if (link && text.trim()) {
        const inner = render([{ text, fmt }]);
        const lead = /^\s*/.exec(inner)![0];
        const trail = /\s*$/.exec(inner)![0];
        out.push({ text: `\u0000${lead}[${inner.trim()}](${link})${trail}\u0000`, fmt: NO_FMT, plain: text });
      } else out.push({ text, fmt });
      for (const md of inlineMd) out.push({ text: `\u0000${md}\u0000`, fmt: NO_FMT, plain: '' });
    } else if (c.name === 'w:hyperlink') {
      const target = c.attrs['r:id'] ? ctx.rels.get(c.attrs['r:id']) : c.attrs['w:anchor'] ? '#' + c.attrs['w:anchor'] : undefined;
      collectRuns(ctx, c, base, out, ex, paraStyle, target);
    } else if (TRANSPARENT.has(c.name)) {
      collectRuns(ctx, c, base, out, ex, paraStyle, link);
    } else if (c.name === 'm:oMath' || c.name === 'm:oMathPara') {
      const t = findAll(c, (x) => x.name === 'm:t').map((x) => x.text).join('');
      if (t) {
        ex.math++;
        out.push({ text: t, fmt: NO_FMT });
      }
    } else if (c.name === 'w:del' || c.name === 'w:moveFrom') ex.deleted++;
  }
}

/** The paragraph's text as Markdown, and as plain words. Link and note pieces are already Markdown; they pass through `render` untouched. */
function inline(ctx: Ctx, p: XNode, base: Fmt, ex: Extras, paraStyle: string | undefined): { md: string; plain: string; bold: boolean } {
  const pieces: Piece[] = [];
  collectRuns(ctx, p, base, pieces, ex, paraStyle);
  const parts: string[] = [];
  let buf: Piece[] = [];
  let plain = '';
  let bold = true;
  let any = false;
  for (const piece of pieces) {
    if (piece.text.includes('\u0000')) {
      parts.push(render(buf));
      buf = [];
      parts.push(piece.text.replaceAll('\u0000', ''));
      plain += piece.plain ?? '';
    } else {
      buf.push(piece);
      plain += piece.text.replace(/ {2}\n/g, ' ');
      if (piece.text.trim()) {
        any = true;
        if (!piece.fmt.b) bold = false;
      }
    }
  }
  parts.push(render(buf));
  return { md: parts.join(''), plain, bold: bold && any };
}

interface Unit {
  /** Position in the Word file (paragraph or table number, from 1). */
  para: number;
  kind: 'heading' | 'list' | 'quote' | 'text' | 'table';
  level: number;
  numbered: boolean;
  md: string;
  plain: string;
  centered: boolean;
  bold: boolean;
  size: number;
  /** A page break came just before this paragraph. */
  pb: boolean;
  /** A horizontal rule (a border line or a drawn line). */
  hr: boolean;
  /** Blank paragraphs just before it. */
  empties: number;
  /** Footnote definitions to write after it, as Markdown lines. */
  defs: string[];
  /** Text boxes it held, to place after it. */
  boxes: string[];
  style: string;
  hadTab: boolean;
}

/** A footnote's text as one line of Markdown (its paragraphs joined). */
function noteDefs(ctx: Ctx, keys: string[]): string[] {
  const out: string[] = [];
  for (const key of keys) {
    const n = ctx.noteNo.get(key)!;
    const paras = ctx.noteText.get(key) ?? [];
    out.push(`[^n${n}]: ${paras.join(' ') || ' '}`.trimEnd());
  }
  return out;
}

function paragraph(ctx: Ctx, p: XNode, ex: Extras): Omit<Unit, 'para' | 'pb' | 'empties' | 'defs' | 'boxes'> {
  const pPr = kid(p, 'w:pPr');
  const styleId = val(kid(pPr, 'w:pStyle'));
  const level = headingLevel(ctx, pPr);
  const styleName = styleChain(ctx, styleId).map((s) => s.name).join(' ');
  // a heading style is bold already: that is the style's look, not the author's emphasis
  const styled = styleFmt(ctx, styleId, NO_FMT);
  const base = level ? { ...styled, b: false } : styled;
  const r = inline(ctx, p, base, ex, styleId);
  const text = r.md.replace(/[ \t]+$/g, '').replace(/^\s+(?=\S)/, '');
  const plain = r.plain.replace(/\s+/g, ' ').trim();
  const centered = val(pprKid(ctx, pPr, styleId, 'w:jc')) === 'center';
  const common = { plain, centered, bold: r.bold, size: ex.size, hr: ex.hr, style: styleName, hadTab: p.children.some((c) => c.name === 'w:r' && c.children.some((t) => t.name === 'w:tab')) };
  if (kid(kid(pPr, 'w:pBdr'), 'w:bottom') || kid(kid(pPr, 'w:pBdr'), 'w:top')) if (!plain) common.hr = true;
  if (level) return { ...common, md: text.replace(/\s*\n\s*/g, ' '), kind: 'heading', level, numbered: false };
  const numPr = kid(pPr, 'w:numPr');
  const numId = val(kid(numPr, 'w:numId'));
  if (numPr && numId && numId !== '0') {
    const ilvl = val(kid(numPr, 'w:ilvl')) ?? '0';
    return { ...common, md: text, kind: 'list', level: +ilvl, numbered: ctx.numbered.get(numId)?.get(ilvl) ?? false };
  }
  if (/list (bullet|number)/i.test(styleName)) return { ...common, md: text, kind: 'list', level: 0, numbered: /number/i.test(styleName) };
  if (/quote/i.test(styleName)) return { ...common, md: text, kind: 'quote', level: 0, numbered: false };
  return { ...common, md: text, kind: 'text', level: 0, numbered: false };
}

function table(ctx: Ctx, tbl: XNode, ex: Extras): string {
  const rows = kids(tbl, 'w:tr').map((tr) =>
    kids(tr, 'w:tc').map((tc) =>
      kids(tc, 'w:p')
        .map((p) => {
          const u = paragraph(ctx, p, ex);
          return u.md + (ex.boxes.length ? ' ' + ex.boxes.splice(0).join(' ') : '');
        })
        .filter(Boolean)
        .join('<br>')
        .replaceAll('|', '\\|')
    )
  );
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const line = (r: string[]) => '| ' + Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ') + ' |';
  return [line(rows[0]), '| ' + Array.from({ length: width }, () => '---').join(' | ') + ' |', ...rows.slice(1).map(line)].join('\n');
}

interface Totals {
  blank: number;
  images: Img[];
  math: number;
  rtl: number;
  deleted: number;
  boxes: number;
  boxWords: number;
  pageBreaks: number;
}

/** Walks the body once, making a unit for each paragraph or table that holds anything. */
function* units(ctx: Ctx, body: XNode, out: Unit[], t: Totals, carry: { pb: boolean; empties: number }, progress?: { done: number; total: number }): Generator<number, void> {
  for (const node of body.children) {
    if (progress && ++progress.done % 400 === 0) yield 0.2 + 0.6 * (progress.done / progress.total);
    if (node.name === 'w:p') {
      ctx.para++;
      const ex = newExtras();
      const u = paragraph(ctx, node, ex);
      const pPr = kid(node, 'w:pPr');
      const pbBefore = !!kid(pPr, 'w:pageBreakBefore') && on(kid(pPr, 'w:pageBreakBefore')) !== false;
      t.images.push(...ex.images);
      t.math += ex.math;
      t.deleted += ex.deleted;
      if (ex.rtl) t.rtl++;
      if (ex.pageBreak) t.pageBreaks++;
      const hasText = u.md.trim() !== '' || ex.images.length > 0 || u.hr;
      if (!hasText && !ex.boxes.length) {
        if (ex.pageBreak || kid(pPr, 'w:sectPr')) carry.pb = true;
        else {
          t.blank++;
          carry.empties++;
        }
        continue;
      }
      out.push({
        ...u,
        para: ctx.para,
        pb: carry.pb || pbBefore || (ex.pageBreak && !u.plain),
        empties: carry.empties,
        defs: noteDefs(ctx, ex.notes),
        boxes: ex.boxes
      });
      t.boxes += ex.boxes.length;
      t.boxWords += ex.boxes.reduce((n, b) => n + words(b), 0);
      carry.pb = ex.pageBreak && !!u.plain; // a break after the text starts the next page
      carry.empties = 0;
    } else if (node.name === 'w:tbl') {
      ctx.para++;
      const ex = newExtras();
      const md = table(ctx, node, ex);
      t.images.push(...ex.images);
      if (md)
        out.push({
          para: ctx.para, kind: 'table', level: 0, numbered: false, md, plain: '', centered: false, bold: false, size: 0, pb: carry.pb, hr: false, empties: carry.empties,
          defs: noteDefs(ctx, ex.notes), boxes: ex.boxes, style: '', hadTab: false
        });
      carry.pb = false;
      carry.empties = 0;
    } else if (node.name === 'w:sdt') {
      const content = kid(node, 'w:sdtContent');
      if (content) yield* units(ctx, content, out, t, carry);
    }
  }
}

// ---- detection -------------------------------------------------------------------------------------------------------

const NUMBER_WORDS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth';
const CHAPTER_WORD = new RegExp(`^(chapter|part|book|act|section)\\s+([0-9]{1,4}|[ivxlcdm]{1,8}|${NUMBER_WORDS})\\b[\\s:.\\-–—]*(.*)$`, 'i');
const NAMED_SECTION = /^(prologue|epilogue|interlude|preface|foreword|afterword|introduction|acknowledg(e)?ments|dedication|author'?s note|about the author)\s*$/i;
const BARE_NUMBER = /^(\d{1,3}|[IVXLC]{1,6})[.)]?$/;

export const words = (s: string): number => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const tail = (s: string, n: number) => (s.length > n ? '…' + s.slice(-n) : s);
const head = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);

function symbolsOnly(plain: string): string | null {
  const s = plain.replace(/\s+/g, '');
  if (!s || s.length > 12 || /[\p{L}\p{N}]/u.test(s)) return null;
  return s;
}

function chapterCandidate(u: Unit, bodySize: number): { confidence: Confidence; evidence: string } | null {
  if (u.kind !== 'text' || !u.plain || u.plain.length > 70 || /^toc\b/i.test(u.style)) return null;
  if (u.hadTab && /\d\s*$/.test(u.plain)) return null; // a contents line: "Chapter 3 … 41"
  const signals: string[] = [];
  if (u.pb) signals.push('after a page break');
  if (u.centered) signals.push('centered');
  if (u.bold) signals.push('bold');
  if (u.size >= bodySize + 4 && u.size >= 26) signals.push(`larger type (${u.size / 2} pt)`);
  const list = signals.join(', ');
  if (CHAPTER_WORD.test(u.plain) || NAMED_SECTION.test(u.plain)) {
    const what = CHAPTER_WORD.test(u.plain) ? `Starts with “${/^\S+/.exec(u.plain)![0]}” and a number` : 'A standard section name';
    return signals.length ? { confidence: 'high', evidence: `${what}; ${list}` } : { confidence: 'medium', evidence: `${what}, but set like body text (no page break, centering, bold or larger type)` };
  }
  if (BARE_NUMBER.test(u.plain)) {
    return signals.length ? { confidence: 'medium', evidence: `A bare number on its own line; ${list}` } : { confidence: 'low', evidence: 'A bare number on its own line (it could be a page number)' };
  }
  const wordsN = words(u.plain);
  if (u.pb && (u.centered || u.bold || signals.some((x) => x.startsWith('larger'))) && wordsN <= 8 && !/[.!?,;]$/.test(u.plain)) {
    return { confidence: 'low', evidence: `A short line that looks like a title: ${list}` };
  }
  return null;
}

function sceneCandidate(u: Unit): { confidence: Confidence; evidence: string; text: string } | null {
  if (u.kind !== 'text') return null;
  if (u.hr && !u.plain) return { confidence: 'high', evidence: 'A horizontal rule', text: '(horizontal rule)' };
  const s = symbolsOnly(u.plain);
  if (!s) return null;
  if (s.length >= 3 || u.centered || /^[*#⁂◆◇❖✦✧~§]$/.test(s)) return { confidence: 'high', evidence: `A line of only symbols (${s})${u.centered ? ', centered' : ''}`, text: s };
  if (s.length === 2) return { confidence: 'medium', evidence: `Two symbols alone on a line (${s})`, text: s };
  return { confidence: 'low', evidence: `One mark alone on a line (${s}), which could be a stray character`, text: s };
}

/** What each item is called in the report and what decides it by default: sure and probable cases are used, doubtful ones are left as text. */
const DEFAULT_ACCEPT: Record<Confidence, boolean> = { high: true, medium: true, low: false };

interface Detected {
  item: ImportItem;
  unit: number;
}

function detect(list: Unit[], bodySize: number): Detected[] {
  const found: Detected[] = [];
  const mk = (i: number, kind: ImportKind, confidence: Confidence, evidence: string, text: string, byStyle = false, accept?: boolean): void => {
    const u = list[i]!;
    found.push({
      unit: i,
      item: {
        id: `${kind[0]}${u.para}`,
        kind,
        confidence,
        evidence,
        text: head(text, 80),
        para: u.para,
        chapter: '',
        before: tail(list[i - 1]?.plain ?? '', 50),
        after: head(list[i + 1]?.plain ?? '', 50),
        accept: accept ?? DEFAULT_ACCEPT[confidence],
        byStyle
      }
    });
  };
  list.forEach((u, i) => {
    if (u.kind === 'heading') {
      if (u.level === 1) {
        const long = words(u.plain) > 20 || u.plain.length > 140;
        if (long) mk(i, 'demote', 'medium', `Heading 1 style on a long paragraph (${words(u.plain)} words): probably a misused style`, u.plain, false);
        else mk(i, 'chapter', 'high', 'Heading 1 style', u.plain, true);
      }
      return;
    }
    const sc = sceneCandidate(u);
    if (sc) return mk(i, 'scene', sc.confidence, sc.evidence, sc.text === u.plain.replace(/\s+/g, '') ? u.plain : sc.text);
    const ch = chapterCandidate(u, bodySize);
    if (ch) return mk(i, 'chapter', ch.confidence, ch.evidence, u.plain);
    if (u.kind === 'text' && u.empties >= 3 && i > 0) {
      mk(i, 'scene', 'low', `${u.empties} blank paragraphs before this paragraph, which may stand for a scene break`, `(${u.empties} blank paragraphs)`);
      found[found.length - 1]!.item.id = `g${u.para}`;
    }
  });
  // which chapter each sits in, by the default decisions
  let chapter = 'Before the first chapter';
  const byUnit = new Map<number, Detected[]>();
  for (const d of found) byUnit.set(d.unit, [...(byUnit.get(d.unit) ?? []), d]);
  list.forEach((u, i) => {
    for (const d of byUnit.get(i) ?? []) {
      if (d.item.kind === 'chapter' && d.item.accept) chapter = head(d.item.text, 50);
      d.item.chapter = chapter;
    }
  });
  return found;
}

const SCENE_BREAK = '* * *';

/** Turns an all-bold line into a plain heading (a heading is already bold). */
const unbold = (md: string) => (/^\*\*[^*]+\*\*$/.test(md.trim()) ? md.trim().slice(2, -2) : md);

function compose(list: Unit[], found: Detected[], decisions: Record<string, boolean> | undefined): { blocks: string[]; chapters: number; scenes: number } {
  const act = new Map<number, ImportItem & { use: boolean }>();
  for (const d of found) act.set(d.unit, { ...d.item, use: decisions?.[d.item.id] ?? d.item.accept });
  const out: string[] = [];
  const counters: number[] = [];
  let lastKind = '';
  let chapters = 0;
  let scenes = 0;
  const flushList = () => (counters.length = 0);
  list.forEach((u, i) => {
    const a = act.get(i);
    let kind: Unit['kind'] | 'scene' = u.kind;
    let md = u.md;
    let level = u.level;
    if (a?.use) {
      if (a.kind === 'scene') {
        if (a.id[0] === 'g') {
          // the blank paragraphs mean a break, and the paragraph itself is kept
          flushList();
          out.push(SCENE_BREAK);
          scenes++;
          lastKind = '';
        } else kind = 'scene';
      } else if (a.kind === 'chapter') {
        if (!a.byStyle) {
          kind = 'heading';
          level = 1;
          md = unbold(u.md);
        }
      } else if (a.kind === 'demote') kind = 'text';
    }
    if (kind === 'scene') {
      flushList();
      out.push(SCENE_BREAK);
      scenes++;
      lastKind = 'scene';
    } else if (kind === 'heading') {
      flushList();
      out.push('#'.repeat(level) + ' ' + md);
      if (level === 1) chapters++;
      lastKind = 'heading';
    } else if (kind === 'list') {
      counters.length = u.level + 1;
      const n = (counters[u.level] ?? 0) + 1;
      counters[u.level] = n;
      const item = '  '.repeat(u.level) + (u.numbered ? `${n}. ` : '- ') + md;
      // consecutive items form one block (tight list)
      if (lastKind === 'list') out[out.length - 1] += '\n' + item;
      else out.push(item);
      lastKind = 'list';
    } else if (kind === 'quote') {
      flushList();
      const q = '> ' + md;
      if (lastKind === 'quote') out[out.length - 1] += '\n>\n' + q;
      else out.push(q);
      lastKind = 'quote';
    } else if (kind === 'table') {
      flushList();
      out.push(md);
      lastKind = 'table';
    } else {
      flushList();
      out.push(md);
      lastKind = 'text';
    }
    for (const d of u.defs) {
      out.push(d);
      lastKind = 'text';
    }
    for (const b of u.boxes) {
      out.push(escapeMd(b));
      lastKind = 'text';
    }
  });
  return { blocks: out, chapters, scenes };
}

// ---- reading the package ---------------------------------------------------------------------------------------------

const WANTED = new Set(['word/document.xml', 'word/styles.xml', 'word/numbering.xml', 'word/_rels/document.xml.rels', 'word/footnotes.xml', 'word/endnotes.xml', 'word/comments.xml']);

/** Words in a Markdown text, as the importer counts them: what a reader would count, not the syntax. */
export function markdownWords(md: string): number {
  const t = md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\]\([^)]*\)/g, ']')
    .replace(/\[\^n\d+\]:?/g, ' ')
    .replace(/<br>/g, ' ')
    .replace(/^\s*\|?\s*(-{3}\s*\|?\s*)+$/gm, ' ')
    .replace(/\\([\\`*_[\]~#>|])/g, '$1')
    .replace(/[*~|]/g, ' ')
    .replace(/^\s*(#{1,6}|>|-|\d+\.)\s+/gm, ' ');
  return words(t);
}

/** The words in the Word file itself, counted straight from its XML without going through the importer: the check that nothing was lost. */
function sourceWords(xml: string): number {
  const keep = xml
    .replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '')
    .replace(/<w:del\b[^>]*>[\s\S]*?<\/w:del>/g, '')
    .replace(/<w:moveFrom\b[^>]*>[\s\S]*?<\/w:moveFrom>/g, '')
    .replace(/<w:(tab|ptab|br|cr)\b[^>]*\/>/g, '<w:t> </w:t>');
  let text = '';
  for (const m of keep.matchAll(/<\/w:p>|<w:p[\s>]|<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<m:t(?:\s[^>]*)?>([^<]*)<\/m:t>/g)) {
    if (m[0] === '</w:p>' || m[0].startsWith('<w:p')) text += '\n';
    else text += decode(m[1] ?? m[2] ?? '');
  }
  return words(text);
}

function noteTexts(ctx: Ctx, xml: XNode | undefined, root: string, item: string, kind: 'f' | 'e'): void {
  for (const n of kids(kid(xml, root), item)) {
    const type = n.attrs['w:type'];
    if (type === 'separator' || type === 'continuationSeparator' || type === 'continuationNotice') continue;
    const paras = kids(n, 'w:p')
      .map((p) => {
        const ex = newExtras();
        return inline(ctx, p, NO_FMT, ex, val(kid(kid(p, 'w:pPr'), 'w:pStyle'))).md.trim();
      })
      .filter(Boolean);
    ctx.noteText.set(`${kind}:${n.attrs['w:id']}`, paras);
  }
}

/** Steps of reading a Word file: its structure, every chapter and scene break it can find (with the evidence), and the Markdown that results. */
function* importSteps(bytes: Uint8Array, opts: ImportOptions): Generator<number, DocxImport> {
  yield 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => WANTED.has(f.name) || /^word\/(header|footer)\d*\.xml$/.test(f.name) || (!!opts.imageDir && f.name.startsWith('word/media/')) });
  } catch {
    throw new Error('That file is not a valid .docx document.');
  }
  yield 0.08;
  const read = (name: string) => (files[name] ? parseXml(strFromU8(files[name])) : undefined);
  const doc = read('word/document.xml');
  yield 0.2;
  const body = kid(kid(doc, 'w:document'), 'w:body') ?? kid(doc, 'w:document');
  if (!body) throw new Error('That file is not a valid .docx document.');

  const styles = new Map<string, StyleInfo>();
  const stylesRoot = kid(read('word/styles.xml'), 'w:styles');
  for (const st of kids(stylesRoot, 'w:style')) {
    const id = st.attrs['w:styleId'];
    if (id) styles.set(id, { name: val(kid(st, 'w:name')) ?? id, basedOn: val(kid(st, 'w:basedOn')), fmt: kid(st, 'w:rPr'), ppr: kid(st, 'w:pPr') });
  }
  const rels = new Map<string, string>();
  const media = new Map<string, string>();
  for (const r of kids(read('word/_rels/document.xml.rels'), 'Relationships').flatMap((x) => kids(x, 'Relationship'))) {
    if (r.attrs['TargetMode'] === 'External') rels.set(r.attrs['Id'], r.attrs['Target']);
    else if (/\/image$/.test(r.attrs['Type'] ?? '')) media.set(r.attrs['Id'], 'word/' + (r.attrs['Target'] ?? '').replace(/^\/?(word\/)?/, ''));
  }
  const numbered = new Map<string, Map<string, boolean>>();
  const numbering = kid(read('word/numbering.xml'), 'w:numbering');
  const abstracts = new Map<string, Map<string, boolean>>();
  for (const a of kids(numbering, 'w:abstractNum')) {
    const levels = new Map<string, boolean>();
    for (const l of kids(a, 'w:lvl')) levels.set(l.attrs['w:ilvl'], val(kid(l, 'w:numFmt')) !== 'bullet');
    abstracts.set(a.attrs['w:abstractNumId'], levels);
  }
  for (const n of kids(numbering, 'w:num')) {
    const levels = abstracts.get(val(kid(n, 'w:abstractNumId')) ?? '');
    if (levels) numbered.set(n.attrs['w:numId'], levels);
  }
  const defaultSz = val(kid(kid(kid(kid(stylesRoot, 'w:docDefaults'), 'w:rPrDefault'), 'w:rPr'), 'w:sz'));
  const normalSz = val(kid(styles.get('Normal')?.fmt, 'w:sz'));
  const bodySize = +(normalSz ?? defaultSz ?? 22) || 22;

  const ctx: Ctx = { styles, rels, media, numbered, noteText: new Map(), noteNo: new Map(), bodySize, imageDir: opts.imageDir, files, out: new Map(), para: 0 };
  noteTexts(ctx, read('word/footnotes.xml'), 'w:footnotes', 'w:footnote', 'f');
  noteTexts(ctx, read('word/endnotes.xml'), 'w:endnotes', 'w:endnote', 'e');

  const list: Unit[] = [];
  const totals: Totals = { blank: 0, images: [], math: 0, rtl: 0, deleted: 0, boxes: 0, boxWords: 0, pageBreaks: 0 };
  yield* units(ctx, body, list, totals, { pb: false, empties: 0 }, { done: 0, total: body.children.length });
  yield 0.82;
  const found = detect(list, bodySize);
  const { blocks, chapters, scenes } = compose(list, found, opts.decisions);
  const markdown = blocks.length ? blocks.join('\n\n') + '\n' : '';

  yield 0.9;
  // the check that nothing was lost
  let source = sourceWords(strFromU8(files['word/document.xml']!));
  for (const f of ['word/footnotes.xml', 'word/endnotes.xml']) if (files[f]) source += sourceWords(strFromU8(files[f]!));
  const imported = markdownWords(markdown);

  const carried: ImportNote[] = [];
  const skipped: ImportNote[] = [];
  if (ctx.noteNo.size) carried.push({ what: 'Footnotes and endnotes', count: ctx.noteNo.size, detail: 'Written as footnotes at the end of the paragraph that mentions them.' });
  if (totals.boxes) carried.push({ what: 'Text boxes', count: totals.boxes, detail: `${totals.boxWords} words, placed as ordinary paragraphs after the paragraph that held the box. Check where they belong.` });
  if (totals.math) carried.push({ what: 'Equations', count: totals.math, detail: 'Imported as plain text; the layout of the equation is not kept.' });
  if (totals.images.length) {
    const named = totals.images.filter((i) => i.alt).length;
    if (opts.imageDir) carried.push({ what: 'Pictures', count: totals.images.length, detail: `Saved beside the file and linked in place. ${named} of them had alt text${named < totals.images.length ? '; the others need it (Write asks for it)' : ''}.` });
    else skipped.push({ what: 'Pictures', count: totals.images.length, detail: `Not imported (${named} had alt text). Add them again in Write.` });
  }
  const headers = Object.keys(files).filter((f) => /^word\/(header|footer)\d*\.xml$/.test(f)).filter((f) => sourceWords(strFromU8(files[f]!)) > 0);
  if (headers.length) skipped.push({ what: 'Headers and footers', count: headers.length, detail: 'Running heads and page numbers are made by Format, not imported.' });
  if (files['word/comments.xml']) {
    const n = kids(kid(read('word/comments.xml'), 'w:comments'), 'w:comment').length;
    if (n) skipped.push({ what: 'Comments', count: n, detail: 'Not imported as part of the text. The Review tools read them from the Word file.' });
  }
  if (totals.deleted) skipped.push({ what: 'Tracked deletions', count: totals.deleted, detail: 'The text is imported as if every change were accepted; deleted passages are left out.' });
  if (totals.rtl) skipped.push({ what: 'Right-to-left text', count: totals.rtl, detail: 'Imported as written, but Format does not lay out right-to-left or complex scripts.' });
  if (totals.pageBreaks) carried.push({ what: 'Page breaks', count: totals.pageBreaks, detail: 'Used as evidence for chapter starts; Format decides its own page breaks.' });

  const report: DocxReport = {
    items: found.map((d) => d.item),
    chapters,
    sceneBreaks: scenes,
    paragraphs: ctx.para,
    words: { source, imported, match: source === imported },
    carried,
    skipped,
    blank: totals.blank
  };
  return { markdown, report, media: [...ctx.out.values()] };
}

/** Reads a Word file (see `importSteps`). Pure and synchronous: bytes in, Markdown and a report out. */
export function importDocx(bytes: Uint8Array, opts: ImportOptions = {}): DocxImport {
  const g = importSteps(bytes, opts);
  for (;;) {
    const n = g.next();
    if (n.done) return n.value;
  }
}

/** The same, but gives the program back to its event loop between steps and reports how far it has got (0 to 1), so a large book can show a progress bar. */
export async function importDocxAsync(bytes: Uint8Array, opts: ImportOptions = {}, onProgress?: (fraction: number) => void): Promise<DocxImport> {
  const g = importSteps(bytes, opts);
  for (;;) {
    const n = g.next();
    if (n.done) {
      onProgress?.(1);
      return n.value;
    }
    onProgress?.(n.value);
    await new Promise<void>((r) => setImmediate(r));
  }
}

export function docxToMarkdown(bytes: Uint8Array, opts?: ImportOptions): string {
  return importDocx(bytes, opts).markdown;
}
