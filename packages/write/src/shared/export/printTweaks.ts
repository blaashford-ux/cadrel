import type { Block, Inline } from './manuscript';
import type { PrintTweak, TweakKind } from './model';

/**
 * Print tweaks (FORMAT-PLAN.md, F4): small fixes to one paragraph of the printed book, kept beside the manuscript instead of in it.
 * A tweak is anchored by what the paragraph says (a hash of its text, how it begins, and the end of the paragraph before it), so it
 * follows the paragraph when other text moves. When the paragraph itself has changed, the tweak is stale: it is listed, never applied,
 * never moved to some other paragraph.
 */

const inlineText = (inlines: Inline[]): string =>
  inlines
    .map((i) => {
      const x = i as { text?: string; children?: Inline[] };
      return typeof x.text === 'string' ? x.text : x.children ? inlineText(x.children) : '';
    })
    .join('');

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

/** FNV-1a over the paragraph's words (spacing and line breaks do not count). */
export function hashText(text: string): string {
  const t = norm(text);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export const paragraphText = (b: Block): string => (b.t === 'para' ? norm(inlineText(b.inlines)) : '');

/** The anchor for the paragraph at `index` (a top-level block of the chapter). */
export function anchorFor(blocks: Block[], index: number): { quote: string; before: string; hash: string } | null {
  const b = blocks[index];
  if (!b || b.t !== 'para') return null;
  const text = paragraphText(b);
  if (!text) return null;
  let before = '';
  for (let j = index - 1; j >= 0 && !before; j--) before = paragraphText(blocks[j]!).slice(-40);
  return { quote: text.slice(0, 60), before, hash: hashText(text) };
}

export interface ResolvedTweaks {
  /** chapter title → block index → kinds. */
  applied: Map<string, Map<number, TweakKind[]>>;
  stale: PrintTweak[];
}

/** Finds each tweak's paragraph. `edition`: only tweaks for this edition (or for every one) count. */
export function resolveTweaks(chapters: { title: string; blocks: Block[] }[], tweaks: readonly PrintTweak[], edition = ''): ResolvedTweaks {
  const applied = new Map<string, Map<number, TweakKind[]>>();
  const stale: PrintTweak[] = [];
  for (const t of tweaks) {
    if (t.edition && edition && t.edition !== edition) continue;
    const ch = chapters.find((c) => c.title === t.chapter);
    let at = -1;
    if (ch) {
      const hits: number[] = [];
      ch.blocks.forEach((b, i) => {
        if (b.t === 'para' && hashText(paragraphText(b)) === t.hash) hits.push(i);
      });
      at = hits.length <= 1 ? (hits[0] ?? -1) : (hits.find((i) => !t.before || prevText(ch.blocks, i).endsWith(t.before)) ?? hits[0]!);
    }
    if (at < 0) {
      stale.push(t);
      continue;
    }
    const m = applied.get(t.chapter) ?? new Map<number, TweakKind[]>();
    const list = (m.get(at) ?? []).filter((k) => !(OPPOSITE[t.kind] === k)); // tighten and loosen cancel: the later one wins
    list.push(t.kind);
    m.set(at, list);
    applied.set(t.chapter, m);
  }
  return { applied, stale };
}

const OPPOSITE: Record<TweakKind, TweakKind | null> = { tighten: 'loosen', loosen: 'tighten', keepNext: null, breakBefore: null, extraLine: null };

function prevText(blocks: Block[], i: number): string {
  for (let j = i - 1; j >= 0; j--) {
    const t = paragraphText(blocks[j]!);
    if (t) return t;
  }
  return '';
}

export const TWEAK_LABEL: Record<TweakKind, string> = {
  tighten: 'Tighten the spacing',
  loosen: 'Loosen the spacing',
  keepNext: 'Keep with the next paragraph',
  breakBefore: 'Start a new page here',
  extraLine: 'Allow one more line on this page'
};
