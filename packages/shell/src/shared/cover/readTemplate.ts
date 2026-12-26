/**
 * Finds the spine on an imported KDP template from its own lines and colours (docs/UX-PLAN.md step 18): a template is symmetric, so the two folds are
 * a pair of near-vertical edges the same distance either side of the middle, running most of the way down. Says nothing when it cannot tell.
 */
export function readSpine(rgba: ArrayLike<number>, width: number, height: number): { back: number; front: number } | null {
  if (width < 200 || height < 100) return null;
  const rows: number[] = [];
  for (let y = Math.floor(height * 0.08); y < height * 0.92; y += Math.max(1, Math.floor(height / 400))) rows.push(y);
  const lo = Math.floor(width * 0.3), hi = Math.ceil(width * 0.7);
  /** The share of rows where this column differs plainly from the one before it. */
  const edge = new Float64Array(width);
  for (let x = lo; x <= hi; x++) {
    let n = 0;
    for (const y of rows) {
      const a = (y * width + x) * 4, b = a - 4;
      if (Math.abs(rgba[a]! - rgba[b]!) + Math.abs(rgba[a + 1]! - rgba[b + 1]!) + Math.abs(rgba[a + 2]! - rgba[b + 2]!) > 45) n++;
    }
    edge[x] = n / rows.length;
  }
  // a line drawn a few pixels wide has an edge on each side: take the strongest near each place
  const near = (x: number, r: number) => {
    let best = x;
    for (let i = x - r; i <= x + r; i++) if ((edge[i] ?? 0) > (edge[best] ?? 0)) best = i;
    return best;
  };
  const tolerance = Math.max(3, Math.round(width * 0.003));
  let found: { back: number; front: number; score: number } | null = null;
  // the folds are at least a sixteenth of an inch or so apart, and no book is thicker than a fifth of its wrap
  for (let x = Math.ceil(width * 0.4); x < width / 2 - width * 0.002; x++) {
    if (edge[x]! < 0.45) continue;
    const other = near(width - x, tolerance);
    const score = Math.min(edge[x]!, edge[other]!);
    if (score >= 0.45 && (!found || score > found.score + 0.02)) found = { back: x / width, front: other / width, score };
  }
  return found && { back: Math.round(found.back * 10000) / 10000, front: Math.round(found.front * 10000) / 10000 };
}
