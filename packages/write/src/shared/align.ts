/**
 * Text alignment in Markdown, as a fenced block:
 *
 *     ::: center
 *     Any blocks: paragraphs, headings, quotes, lists.
 *     :::
 *
 * `left`, `center`, `right` and `justify` are the four alignments (`centre` and `justified` are accepted too).
 * Plain Markdown viewers show the two fence lines; Cadrel Write draws and exports the alignment.
 */
import { segmentFences } from './fences';

export type Align = 'left' | 'center' | 'right' | 'justify';

export const ALIGNS: readonly Align[] = ['left', 'center', 'right', 'justify'];

export { isCloser, openerAlign } from './fences';

export interface AlignedSegment {
  align: Align | null;
  /** The text of the segment, line endings included, without the fence lines. */
  text: string;
}

/**
 * Splits Markdown into runs with one alignment each (an element's body counts as a run of its own). The fence lines are dropped;
 * see `segmentFences` for the full grammar.
 */
export function splitAligned(source: string): AlignedSegment[] {
  const out: AlignedSegment[] = [];
  for (const s of segmentFences(source)) {
    if (s.kind === 'text') out.push({ align: s.align, text: s.text });
    else if (s.body !== '') out.push({ align: s.align, text: s.body });
  }
  return out.length ? out : [{ align: null, text: '' }];
}

/** The text without its fence lines (for word counts and plain-text analysis). Elements count as their content. */
export function stripFences(source: string): string {
  if (!source.includes(':::')) return source;
  return splitAligned(source).map((s) => s.text).join('');
}
