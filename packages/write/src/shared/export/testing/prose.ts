/** Deterministic English-like filler prose for tests and benchmarks: a wide vocabulary (short function words and long Latinate ones), dialogue, dashes and ellipses. Not real text, but its word lengths are close to fiction's. */
const SHORT = 'the of and a to in is you that it he was for on are as with his they at be this from have or by one had not but what all were when we there can an your which their said if do will each about how up out them then she many some so these would other into has more her two like him see time could no make than first been its who now people my made over did down only way find use may water long little very after know back door hand eyes night light dark road stone fire blood sword king hall wind rain cold'.split(' ');
const LONG = 'nevertheless extraordinary uncharacteristically understanding unexpectedly remembered immediately questioned wondering distance beautiful impossible silence everything something throughout gathering darkness strangely carefully suddenly mountains terrible forgotten crossing travellers company protection measurement unfortunately consideration atmosphere confident approaching overwhelming mysterious experience atmosphere reluctantly nonetheless incomprehensible administration conversation commander shoulders presence expression whispered pavement staircase architecture'.split(' ');
const NAMES = ['Kael', 'Mira', 'Thorne', 'Eldrith', 'Sorrel', 'Brannoch'];

export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** One sentence of roughly `n` words. */
export function sentence(r: () => number, n: number): string {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const w = r() < 0.22 ? LONG[Math.floor(r() * LONG.length)]! : r() < 0.06 ? NAMES[Math.floor(r() * NAMES.length)]! : SHORT[Math.floor(r() * SHORT.length)]!;
    out.push(w);
    if (i < n - 2 && r() < 0.09) out[out.length - 1] += ',';
  }
  let s = out.join(' ');
  if (n > 8 && r() < 0.12) s = s.replace(' ', ' — ');
  return s[0]!.toUpperCase() + s.slice(1) + (r() < 0.07 ? '…' : r() < 0.06 ? '?' : '.');
}

/** A paragraph of `sentences` sentences; some are dialogue in curly quotes. */
export function paragraph(r: () => number, sentences: number): string {
  const parts: string[] = [];
  for (let i = 0; i < sentences; i++) {
    const s = sentence(r, 6 + Math.floor(r() * 16));
    parts.push(r() < 0.18 ? `“${s}” ${NAMES[Math.floor(r() * NAMES.length)]} said.` : s);
  }
  return parts.join(' ');
}

/** About `words` words of paragraphs, separated by blank lines. */
export function prose(seed: number, words: number): string {
  const r = rng(seed);
  const out: string[] = [];
  let n = 0;
  while (n < words) {
    const p = r() < 0.12 ? sentence(r, 4 + Math.floor(r() * 5)) : paragraph(r, 2 + Math.floor(r() * 5));
    out.push(p);
    n += p.split(/\s+/).length;
  }
  return out.join('\n\n');
}
