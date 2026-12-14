/**
 * Content-anchored block ids (typesetting plan T4). A block's id is made from what it says, never stored in the manuscript, so it is the same
 * for the same text wherever the block moves, and it changes only when the block's own words change. Used where something has to follow a
 * block through edits: the selection in a preview, a diagnostic, a note. (Print tweaks keep their older anchor, which uses the same hash
 * plus the end of the paragraph before; see `printTweaks.ts`.)
 *
 * - A block with words: its kind and a hash of its text. Two identical blocks in a chapter get `.2`, `.3` … in order.
 * - A block with none (a scene break, a page break, a space): its kind and a hash of the block before it, so "the scene break after that paragraph".
 * - The chapter heading is `heading-` and a hash of the title.
 */
import type { Block } from './manuscript';
import { blockText } from './structure';
import { hashText } from './printTweaks';

export const headingId = (title: string): string => `heading-${hashText(title)}`;

/** The id of each of a chapter's top-level blocks, in order. */
export function blockIds(blocks: readonly Block[]): string[] {
  const seen = new Map<string, number>();
  const out: string[] = [];
  let before = '';
  for (const b of blocks) {
    const text = blockText(b);
    const base = `${b.t}-${hashText(text ? text : 'after:' + before)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.push(n === 1 ? base : `${base}.${n}`);
    if (text) before = text;
  }
  return out;
}

/** The place of the block with this id (-1 is the heading), or null when no block has it any more. */
export function findBlock(title: string, blocks: readonly Block[], id: string): number | null {
  if (id === headingId(title)) return -1;
  const i = blockIds(blocks).indexOf(id);
  return i < 0 ? null : i;
}
