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

/** The folio of a page: counted from the first chapter, blank versos included, empty before it. */
export const folio = (index: number, firstBody: number): string => (firstBody >= 0 && index >= firstBody ? String(index - firstBody + 1) : '');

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

/** The folios, running heads and Contents numbers a chunk is given before it is printed. */
export function labelsFor(c: PlacedChunk, all: Placement, heads: RunningHeads | null): ChunkLabels {
  const labels: string[] = [];
  const out: string[] = [];
  for (let j = 0; j < c.pages; j++) {
    const g = c.start + j;
    // a part page is counted but carries no number
    labels.push(c.kind === 'part' ? '' : folio(g, all.firstBody));
    const recto = g % 2 === 0;
    out.push(!heads || c.kind === 'front' || c.kind === 'toc' || c.noHead || (all.firstBody >= 0 && g < all.firstBody) || (j === 0 && c.opener) ? '' : recto ? heads.recto : heads.verso);
  }
  const toc: Record<string, string> = {};
  for (const p of all.chunks) toc[p.id] = folio(p.start, all.firstBody);
  return { labels, heads: out, toc };
}
