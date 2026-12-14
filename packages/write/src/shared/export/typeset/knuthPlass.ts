/**
 * A reference Knuth-Plass paragraph breaker (T0 of the typesetting plan). It is used by the composition benchmark to say what
 * an optimal justified paragraph looks like, so the browser's line breaking can be judged against it. Nothing in the print
 * pipeline calls it yet; if the benchmark shows a large gap it is the starting point of the compositor spike (plan, option C).
 *
 * Words carry soft hyphens (U+00AD) at their allowed hyphenation points. Widths come from a caller-supplied `width(text)`, so the
 * same code works with real font metrics (the benchmark) and a fixed-width fake (the tests).
 */
export const SHY = '­';

export interface BreakOptions {
  /** Text width in the caller's unit. */
  measure: number;
  /** First-line indent, same unit. */
  indent: number;
  width: (text: string) => number;
  /** How much a line's spaces may shrink, as a fraction of a space (TeX: 1/3). 0 means lines may never be tighter than natural. */
  shrink: number;
  /** How much a line's spaces may stretch, as a fraction of a space (TeX: 1/2). */
  stretch: number;
  /** Cost of breaking at a hyphen. */
  hyphenPenalty?: number;
  /** Extra cost of two hyphenated lines in a row. */
  doubleHyphen?: number;
  /** Extra cost when neighbouring lines differ a lot in looseness. */
  adjacent?: number;
  /** Words shorter than this are never split (the app hyphenates at 6). */
  noHyphens?: boolean;
}

export interface BrokenLine {
  /** What the line shows, with a trailing hyphen when it ends inside a word. */
  text: string;
  hyphenated: boolean;
  spaces: number;
}

interface Item {
  kind: 'box' | 'glue' | 'pen';
  w: number;
  /** Text the item stands for when it is on a line. */
  s: string;
  /** Breakable at this item. */
  flagged?: boolean;
}

function items(words: string[], o: BreakOptions): { list: Item[]; space: number } {
  const space = o.width(' ');
  const hy = o.width('-');
  const list: Item[] = [];
  words.forEach((word, wi) => {
    if (wi > 0) list.push({ kind: 'glue', w: space, s: ' ' });
    const parts = o.noHyphens ? [word.split(SHY).join('')] : word.split(SHY);
    parts.forEach((p, pi) => {
      if (pi > 0) list.push({ kind: 'pen', w: hy, s: '-', flagged: true });
      list.push({ kind: 'box', w: o.width(p), s: p });
    });
  });
  return { list, space };
}

interface Node {
  pos: number;
  cls: number;
  flagged: boolean;
  total: number;
  prev: Node | null;
}

const cls = (r: number) => (r < -0.5 ? 0 : r <= 0.5 ? 1 : r <= 1 ? 2 : 3);

/** Breaks one paragraph into lines. Never fails: if no line set fits, the least bad one is returned (some lines may be too wide). */
export function breakParagraph(words: string[], o: BreakOptions): BrokenLine[] {
  if (!words.length) return [];
  const { list, space } = items(words, o);
  const n = list.length;
  const hp = o.hyphenPenalty ?? 50;
  const dh = o.doubleHyphen ?? 3000;
  const adj = o.adjacent ?? 3000;
  const W = new Float64Array(n + 1);
  const Y = new Float64Array(n + 1);
  const Z = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const it = list[i]!;
    // a hyphen penalty has width only when the line breaks there
    W[i + 1] = W[i]! + (it.kind === 'pen' ? 0 : it.w);
    Y[i + 1] = Y[i]! + (it.kind === 'glue' ? space * o.stretch : 0);
    Z[i + 1] = Z[i]! + (it.kind === 'glue' ? space * o.shrink : 0);
  }
  const breaks: number[] = [];
  for (let i = 1; i < n; i++) if (list[i]!.kind !== 'box') breaks.push(i);
  breaks.push(n);
  const startOf = (pos: number) => (pos === 0 ? 0 : pos + 1);

  // passes: strict, looser, then anything (overfull lines allowed at a heavy cost), so a paragraph always gets lines
  for (const tol of [1.5, 4, Infinity]) {
    const states: Node[][] = [[{ pos: 0, cls: 1, flagged: false, total: 0, prev: null }]];
    const at = new Map<number, Node[]>([[0, states[0]!]]);
    let lastNode: Node | null = null;
    const order = [0, ...breaks];
    for (let bi = 1; bi < order.length; bi++) {
      const b = order[bi]!;
      const isEnd = b === n;
      const hyphen = !isEnd && list[b]!.kind === 'pen';
      const hw = hyphen ? list[b]!.w : 0;
      const bestHere = new Map<string, Node>();
      for (let ai = bi - 1; ai >= 0; ai--) {
        const apos = order[ai]!;
        const start = startOf(apos);
        const L = apos === 0 ? o.measure - o.indent : o.measure;
        const w = W[b]! - W[start]! + hw;
        const y = Y[b]! - Y[start]!;
        const z = Z[b]! - Z[start]!;
        // too wide even fully shrunk: earlier starts only get wider, so stop (unless we are in the last pass and have nothing)
        if (w - z > L + 1e-9 && tol !== Infinity) break;
        let r: number;
        if (isEnd && w <= L) r = 0;
        else if (w < L) r = y > 0 ? (L - w) / y : 99;
        else if (w > L) r = z > 0 && w - L <= z ? (L - w) / z : -99;
        else r = 0;
        const overfull = r <= -98;
        const bad = overfull ? 1e12 : isEnd && r === 0 ? 0 : 100 * Math.abs(r) ** 3;
        if (Math.abs(r) > tol && tol !== Infinity) continue;
        if (overfull && tol !== Infinity) continue;
        for (const a of at.get(apos) ?? []) {
          let d = (1 + bad) ** 2 + (hyphen ? hp * hp : 0);
          if (a.flagged && hyphen) d += dh;
          const c = cls(r);
          if (!isEnd && apos !== 0 && Math.abs(c - a.cls) > 1) d += adj;
          const node: Node = { pos: b, cls: c, flagged: hyphen, total: a.total + d, prev: a };
          if (isEnd) {
            if (!lastNode || node.total < lastNode.total) lastNode = node;
          } else {
            const k = `${c}:${hyphen ? 1 : 0}`;
            const old = bestHere.get(k);
            if (!old || node.total < old.total) bestHere.set(k, node);
          }
        }
      }
      if (!isEnd && bestHere.size) at.set(b, [...bestHere.values()]);
    }
    if (lastNode) return lines(lastNode, list);
  }
  return words.map((w) => ({ text: w.split(SHY).join(''), hyphenated: false, spaces: 0 }));
}

function lines(end: Node, list: Item[]): BrokenLine[] {
  const stops: number[] = [];
  for (let nd: Node | null = end; nd; nd = nd.prev) stops.push(nd.pos);
  stops.reverse();
  const out: BrokenLine[] = [];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!;
    const b = stops[i]!;
    const start = a === 0 ? 0 : a + 1;
    let text = '';
    let spaces = 0;
    for (let k = start; k < b; k++) {
      const it = list[k]!;
      if (it.kind === 'pen') continue;
      if (it.kind === 'glue') spaces++;
      text += it.s;
    }
    const hyphenated = b < list.length && list[b]!.kind === 'pen';
    out.push({ text: hyphenated ? text + '-' : text, hyphenated, spaces });
  }
  return out;
}
