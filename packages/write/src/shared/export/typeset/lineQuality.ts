/**
 * Judges how good a set of justified lines is, from the lines' text alone (so a browser's breaks and a reference breaker's breaks
 * are measured the same way). T0 of the typesetting plan.
 *
 * `g` is how much a line's spaces grow beyond a normal space: 0.5 means each space is half again as wide. Negative means the
 * line is tighter than natural (only a breaker that shrinks spaces makes those).
 */
export interface QualityLine {
  text: string;
  hyphenated: boolean;
}

export interface QualityOptions {
  measure: number;
  indent: number;
  width: (text: string) => number;
  /** Stretch and shrink allowed per space for the badness figure, as a fraction of a space (TeX: 1/2 and 1/3). */
  stretch?: number;
  shrink?: number;
}

export interface Quality {
  paragraphs: number;
  lines: number;
  /** Per cent of lines that end in a hyphen. */
  hyphenated: number;
  /** Paragraphs holding a run of three or more hyphenated lines. */
  hyphenLadders: number;
  /** Per cent of full lines (not last lines) whose spaces are more than half again as wide. */
  loose: number;
  /** ... more than twice as wide. */
  veryLoose: number;
  /** ... tighter than 20 % below natural. */
  tight: number;
  meanBadness: number;
  /** 95th percentile of g among full lines. */
  p95Space: number;
  /** Per cent of paragraphs whose last line is a single word or under 15 % of the measure. */
  shortLast: number;
  /** Per cent of paragraphs of three or more lines that end in a lone word (a very short last line). */
  loneWordLast: number;
}

export function lineMetrics(paragraphs: QualityLine[][], o: QualityOptions): Quality {
  const space = o.width(' ');
  const stretch = o.stretch ?? 0.5;
  const shrink = o.shrink ?? 1 / 3;
  const gs: number[] = [];
  let lines = 0;
  let hyph = 0;
  let ladders = 0;
  let loose = 0;
  let veryLoose = 0;
  let tight = 0;
  let bad = 0;
  let shortLast = 0;
  let lone = 0;
  let longParas = 0;
  for (const p of paragraphs) {
    let run = 0;
    let maxRun = 0;
    p.forEach((ln, i) => {
      lines++;
      if (ln.hyphenated) hyph++;
      run = ln.hyphenated ? run + 1 : 0;
      maxRun = Math.max(maxRun, run);
      const last = i === p.length - 1;
      const avail = i === 0 ? o.measure - o.indent : o.measure;
      const w = o.width(ln.text);
      if (last) {
        const words = ln.text.trim().split(/\s+/).length;
        if (words === 1 || w < 0.15 * o.measure) shortLast++;
        if (words === 1 && p.length >= 3) lone++;
        return;
      }
      const spaces = (ln.text.match(/ /g) ?? []).length;
      const g = spaces === 0 ? 4 : (avail - w) / (spaces * space);
      gs.push(g);
      if (g > 0.5) loose++;
      if (g > 1) veryLoose++;
      if (g < -0.2) tight++;
      const r = g >= 0 ? g / stretch : g / shrink;
      bad += 100 * Math.abs(r) ** 3;
    });
    if (p.length >= 3) longParas++;
    if (maxRun >= 3) ladders++;
  }
  const full = gs.length || 1;
  const sorted = [...gs].sort((a, b) => a - b);
  const pct = (n: number, d: number) => (d ? Math.round((1000 * n) / d) / 10 : 0);
  return {
    paragraphs: paragraphs.length,
    lines,
    hyphenated: pct(hyph, lines),
    hyphenLadders: ladders,
    loose: pct(loose, full),
    veryLoose: pct(veryLoose, full),
    tight: pct(tight, full),
    meanBadness: Math.round((bad / full) * 10) / 10,
    p95Space: Math.round((sorted[Math.floor(0.95 * (sorted.length - 1))] ?? 0) * 100) / 100,
    shortLast: pct(shortLast, paragraphs.length),
    loneWordLast: pct(lone, longParas)
  };
}
