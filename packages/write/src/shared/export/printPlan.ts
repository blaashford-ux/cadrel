/**
 * Where each chunk of a chunked print layout falls in the finished book (FORMAT-PLAN.md, F4): page positions, the blank page a recto start
 * needs, which chunks start on a left-hand page, and the folio and running head of every page. Pure, so the same arithmetic serves the PDF and the preview.
 */

export interface ChunkCount {
  id: string;
  kind: 'front' | 'toc' | 'body' | 'part' | 'back';
  /** Opens on a right-hand page. */
  recto: boolean;
  /** Its first page is where a chapter opens (no running head). */
  opener: boolean;
  /** A chapter override: no running head on this chunk's pages. */
  noHead?: boolean;
  /** Pages in the chunk, not counting a padding page. */
  pages: number;
}

export interface PlacedChunk extends ChunkCount {
  /** Index (from 0) of the chunk's first page in the whole book. */
  start: number;
  /** A blank page goes in before it, so it opens on a right-hand page. */
  blankBefore: boolean;
  /** It opens on a left-hand page (its layout needs a padding page first, dropped from the output). */
  verso: boolean;
}

export interface Placement {
  chunks: PlacedChunk[];
  total: number;
  /** Index of the first page of the first chapter (folio 1), or -1. */
  firstBody: number;
}

/** Places a chunk after `pos` pages: where it starts and what it needs for its parity. */
export function placeNext(c: ChunkCount, pos: number): PlacedChunk {
  if (c.recto && pos % 2 === 1) return { ...c, start: pos + 1, blankBefore: true, verso: false };
  return { ...c, start: pos, blankBefore: false, verso: pos % 2 === 1 };
}

export function placeChunks(counts: readonly ChunkCount[], firstBodyId: string): Placement {
  const chunks: PlacedChunk[] = [];
  let pos = 0;
  for (const c of counts) {
    const p = placeNext(c, pos);
    chunks.push(p);
    pos = p.start + c.pages;
  }
  const first = chunks.find((c) => c.id === firstBodyId);
  return { chunks, total: pos, firstBody: first ? first.start : -1 };
}

/** Lower-case Roman numerals, for the front matter (1 to 3999; anything else is written as digits). */
export function roman(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3999) return String(n);
  const t: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [v, s] of t) while (n >= v) ((out += s), (n -= v));
  return out;
}

/** How the pages are numbered (the book's print settings). */
export interface Numbering {
  /** The number of the first page of the first chapter. */
  startPage: number;
  /** `roman`: the Contents page is numbered in Roman numerals, counted from the first page of the book. */
  frontNumbers: 'none' | 'roman';
  /** A number on the page a chapter opens on. */
  openerFolios: boolean;
}
export const PLAIN_NUMBERING: Numbering = { startPage: 1, frontNumbers: 'none', openerFolios: true };

/** The folio of a page: counted from the first chapter (at `startPage`), blank versos included, empty before it. */
export const folio = (index: number, firstBody: number, startPage = 1): string => (firstBody >= 0 && index >= firstBody ? String(index - firstBody + startPage) : '');

export interface ChunkLabels {
  /** Per page of the chunk. */
  labels: string[];
  heads: string[];
  /** Folio of the first page of each chunk, by chunk id (for the Contents page). */
  toc: Record<string, string>;
}

export interface RunningHeads {
  recto: string;
  verso: string;
}

/** The running heads of a chunk (a chapter's title can be part of them); null for none. */
export type HeadsFor = (chunkId: string) => RunningHeads | null;

/** The folios, running heads and Contents numbers a chunk is given before it is printed. */
export function labelsFor(c: PlacedChunk, all: Placement, heads: RunningHeads | HeadsFor | null, numbering: Numbering = PLAIN_NUMBERING): ChunkLabels {
  const labels: string[] = [];
  const out: string[] = [];
  const mine = typeof heads === 'function' ? heads(c.id) : heads;
  for (let j = 0; j < c.pages; j++) {
    const g = c.start + j;
    // a part page is counted but carries no number; a chapter's opening page carries one only if the book asks
    let label = c.kind === 'part' ? '' : folio(g, all.firstBody, numbering.startPage);
    if (label && j === 0 && c.opener && !numbering.openerFolios) label = '';
    if (!label && c.kind === 'toc' && numbering.frontNumbers === 'roman' && (all.firstBody < 0 || g < all.firstBody)) label = roman(g + 1);
    labels.push(label);
    const recto = g % 2 === 0;
    out.push(!mine || c.kind === 'front' || c.kind === 'toc' || c.noHead || (all.firstBody >= 0 && g < all.firstBody) || (j === 0 && c.opener) ? '' : recto ? mine.recto : mine.verso);
  }
  const toc: Record<string, string> = {};
  for (const p of all.chunks) toc[p.id] = folio(p.start, all.firstBody, numbering.startPage);
  return { labels, heads: out, toc };
}
