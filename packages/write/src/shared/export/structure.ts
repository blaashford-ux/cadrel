/**
 * The book's structure for the preview (typesetting plan T3): what a block is called, its plain text, the chapter-and-block outline shown beside the
 * preview, and the address the preview hands to Write when a block is clicked ("Edit in Write"). Blocks are numbered by their place among the chapter's
 * top-level blocks (the `data-b` the preview HTML carries); nothing is stored in the manuscript.
 */
import type { Block, Inline } from './manuscript';
import { blockIds, headingId } from './blockId';

export const BLOCK_NAME: Record<Block['t'] | 'heading', string> = {
  heading: 'Chapter heading',
  para: 'Paragraph',
  sub: 'Subheading',
  scene: 'Scene break',
  quote: 'Quotation',
  list: 'List',
  code: 'Code',
  stats: 'Stat sheet',
  box: 'System or notice box',
  texts: 'Text messages',
  letter: 'Letter',
  verse: 'Verse',
  image: 'Picture',
  pagebreak: 'Page break',
  space: 'Space'
};

const inlineText = (xs: readonly Inline[]): string =>
  xs
    .map((i) => {
      switch (i.t) {
        case 'text':
        case 'code':
          return i.text;
        case 'br':
          return ' ';
        case 'em':
        case 'strong':
        case 'link':
          return inlineText(i.children);
        default:
          return '';
      }
    })
    .join('');

/** The block's words as plain text, in reading order. */
export function blockText(b: Block): string {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  switch (b.t) {
    case 'para':
    case 'sub':
      return norm(inlineText(b.inlines));
    case 'quote':
    case 'box':
    case 'letter':
      return norm(b.blocks.map(blockText).join(' '));
    case 'list':
      return norm(b.items.map((it) => it.map(blockText).join(' ')).join(' '));
    case 'code':
      return norm(b.text);
    case 'stats':
      return norm([b.title, ...b.sections.flat().map((r) => `${r.key} ${inlineText(r.value)}`)].join(' '));
    case 'texts':
      return norm(b.messages.map((m) => `${m.name} ${inlineText(m.inlines)}`).join(' '));
    case 'verse':
      return norm(b.stanzas.flat().map((l) => inlineText(l.inlines)).join(' '));
    case 'image':
      return norm(b.alt || b.src);
    default:
      return '';
  }
}

export interface OutlineBlock {
  /** Position among the chapter's blocks; -1 is the chapter heading. */
  index: number;
  /** Made from the block's words (`blockId.ts`), so it follows the block when the manuscript changes. */
  id: string;
  kind: Block['t'] | 'heading';
  label: string;
  /** The block's first words, for a line in the outline. */
  text: string;
}
export interface OutlineChapter {
  id: string;
  title: string;
  blocks: OutlineBlock[];
}

/** Blocks that draw nothing (a page break or space leaves no element to click) are still listed so the outline matches the manuscript. */
export function outline(chapters: readonly { id: string; title: string; blocks: Block[] }[]): OutlineChapter[] {
  return chapters.map((c) => {
    const ids = blockIds(c.blocks);
    return {
      id: c.id,
      title: c.title,
      blocks: [
        { index: -1, id: headingId(c.title), kind: 'heading' as const, label: BLOCK_NAME.heading, text: c.title },
        ...c.blocks.map((b, index) => ({ index, id: ids[index]!, kind: b.t, label: BLOCK_NAME[b.t], text: blockText(b).slice(0, 70) }))
      ]
    };
  });
}

/** What the preview hands to Write: the chapter by its title and place, and the words to find in it. */
export interface WriteTarget {
  chapterId: string;
  chapterTitle: string;
  /** The chapter's place among the book's chapters (0-based, parts included). */
  chapterIndex: number;
  block: number;
  /** The block's content-anchored id (`blockId.ts`). */
  blockId: string;
  kind: Block['t'] | 'heading';
  /** The block's first words (a heading: its title), used to find it in the chapter's text. */
  quote: string;
}

export function writeTarget(chapters: readonly { id: string; title: string; blocks: Block[] }[], chapterId: string, block: number): WriteTarget | null {
  const ci = chapters.findIndex((c) => c.id === chapterId);
  const c = chapters[ci];
  if (!c) return null;
  if (block < 0) return { chapterId, chapterTitle: c.title, chapterIndex: ci, block: -1, blockId: headingId(c.title), kind: 'heading', quote: c.title };
  const b = c.blocks[block];
  if (!b) return null;
  return { chapterId, chapterTitle: c.title, chapterIndex: ci, block, blockId: blockIds(c.blocks)[block]!, kind: b.t, quote: blockText(b).slice(0, 60) };
}

/** A block on a laid-out page: its place among its chapter's blocks (-1 is the heading), its kind, and its box as fractions of the page. */
export interface PageBlock {
  chapterId: string;
  b: number;
  k: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
