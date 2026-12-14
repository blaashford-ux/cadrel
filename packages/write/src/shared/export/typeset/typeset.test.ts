import { describe, expect, it } from 'vitest';
import { breakParagraph, SHY } from './knuthPlass';
import { lineMetrics } from './lineQuality';
import { prose, rng, paragraph } from '../testing/prose';

// a fixed-width "font": every character is 10 wide, so line arithmetic is exact
const width = (s: string) => s.length * 10;
const base = { width, measure: 300, indent: 0, stretch: 0.5, shrink: 1 / 3 };

/** What a browser does: fill each line with as many words as fit, then justify. */
function greedy(words: string[], measure: number, indent: number) {
  const lines: { text: string; hyphenated: boolean }[] = [];
  let cur = '';
  for (const w of words.map((x) => x.split(SHY).join(''))) {
    const room = lines.length === 0 ? measure - indent : measure;
    const next = cur ? cur + ' ' + w : w;
    if (width(next) <= room || !cur) cur = next;
    else {
      lines.push({ text: cur, hyphenated: false });
      cur = w;
    }
  }
  if (cur) lines.push({ text: cur, hyphenated: false });
  return lines;
}

describe('Knuth-Plass reference breaker', () => {
  const words = 'In the beginning there was a word and the word was long and the other words were short enough to share a line'.split(' ');

  it('breaks a paragraph into lines that fit the measure', () => {
    const lines = breakParagraph(words, base);
    expect(lines.length).toBeGreaterThan(3);
    for (const l of lines) expect(width(l.text)).toBeLessThanOrEqual(300 + 300 * 0.1); // shrink at most a third of each space
    expect(lines.map((l) => l.text).join(' ').replace(/-? /g, '')).toBe(words.join('').replace(/ /g, ''));
  });

  it('keeps every word, in order, even when it breaks inside words', () => {
    const hy = ['ex' + SHY + 'traor' + SHY + 'di' + SHY + 'nar' + SHY + 'i' + SHY + 'ly', 'un' + SHY + 'char' + SHY + 'ac' + SHY + 'ter' + SHY + 'is' + SHY + 'tic', 'in' + SHY + 'com' + SHY + 'pre' + SHY + 'hen' + SHY + 'si' + SHY + 'ble'];
    const lines = breakParagraph([...hy, ...hy, ...hy], { ...base, measure: 120 });
    const text = lines.map((l) => (l.hyphenated ? l.text.slice(0, -1) : l.text + ' ')).join('');
    expect(text.replace(/ /g, '')).toBe([...hy, ...hy, ...hy].join('').split(SHY).join(''));
    expect(lines.some((l) => l.hyphenated)).toBe(true);
  });

  it('is never worse than greedy breaking on mean badness (it minimises it)', () => {
    const r = rng(7);
    const paras = Array.from({ length: 40 }, () => paragraph(r, 5).split(' '));
    const kp = paras.map((p) => breakParagraph(p, { ...base, noHyphens: true }));
    const gr = paras.map((p) => greedy(p, 300, 0));
    const mk = (ps: { text: string; hyphenated: boolean }[][]) => lineMetrics(ps, { measure: 300, indent: 0, width });
    expect(mk(kp).meanBadness).toBeLessThanOrEqual(mk(gr).meanBadness);
  });

  it('with shrink 0 never makes a line wider than the measure', () => {
    const r = rng(9);
    for (let i = 0; i < 30; i++) {
      const lines = breakParagraph(paragraph(r, 4).split(' '), { ...base, shrink: 0, noHyphens: true });
      for (const l of lines) expect(width(l.text)).toBeLessThanOrEqual(300);
    }
  });

  it('charges for hyphens, so a high penalty gives fewer hyphenated lines', () => {
    const hyph = words.map((w, i) => (i % 3 === 0 && w.length > 4 ? w.slice(0, 2) + SHY + w.slice(2) : w));
    const cheap = breakParagraph(hyph, { ...base, hyphenPenalty: 0 }).filter((l) => l.hyphenated).length;
    const dear = breakParagraph(hyph, { ...base, hyphenPenalty: 5000 }).filter((l) => l.hyphenated).length;
    expect(dear).toBeLessThanOrEqual(cheap);
  });

  it('gives the first line a smaller width when there is an indent', () => {
    const lines = breakParagraph(words, { ...base, indent: 60, shrink: 0, noHyphens: true });
    expect(width(lines[0]!.text)).toBeLessThanOrEqual(240);
  });
});

describe('line quality', () => {
  it('counts loose lines, hyphen ladders and short last lines', () => {
    const p = [
      { text: 'aa bb', hyphenated: true }, // 5 chars of 30: very loose
      { text: 'cc dd ee ff', hyphenated: true },
      { text: 'gg hh ii jj kk', hyphenated: true },
      { text: 'zz', hyphenated: false }
    ];
    const q = lineMetrics([p], { measure: 150, indent: 0, width });
    expect(q.lines).toBe(4);
    expect(q.hyphenLadders).toBe(1);
    expect(q.veryLoose).toBeGreaterThan(0);
    expect(q.shortLast).toBe(100);
    expect(q.loneWordLast).toBe(100);
  });

  it('is reproducible', () => {
    const t = prose(3, 300).replace(/\n\n/g, ' ').split(' ');
    const a = breakParagraph(t, base);
    expect(breakParagraph(t, base)).toEqual(a);
  });
});
