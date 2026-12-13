import type { ChapterHeadingStyle } from './model';

const ONES = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

/** 1 → "One", 21 → "Twenty-One", 100 → "One Hundred", up to 999. */
export function numberToWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  const rest = n % 100;
  return `${ONES[Math.floor(n / 100)]} Hundred${rest ? ` ${numberToWords(rest)}` : ''}`;
}

export interface ChapterHeading {
  /** The part before the colon ("Chapter Twelve"), or the whole title. */
  prefix: string;
  /** The italic subtitle after the colon, if the title has one. */
  rest: string | null;
  /** The heading as one plain string (TOC, nav, bookmarks). */
  plain: string;
}

const NUMBERED = /^\s*(chapter|part|book)\s+(\d{1,3})\s*(?:[:.–—-]\s*(.*))?$/i;

export function toRoman(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3999) return String(n);
  const t: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, r] of t) while (n >= v) ((out += r), (n -= v));
  return out;
}

/**
 * 'verbatim' uses the heading exactly as written. 'numberWord' turns "Chapter 12: Coming Back" into "Chapter Twelve" + italic
 * "Coming Back"; 'numeral' keeps "Chapter 12" and 'roman' makes it "Chapter XII". Headings that don't start with a number stay verbatim.
 * A `prefix` replaces the word before the number ("Chapter", "Part", "Book") in the styles that reformat it.
 */
export function formatChapterHeading(title: string, style: ChapterHeadingStyle, prefix = ''): ChapterHeading {
  const plainTitle = title.trim();
  if (style !== 'verbatim') {
    const m = NUMBERED.exec(plainTitle);
    if (m) {
      const n = parseInt(m[2], 10);
      const word = prefix.trim() || m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
      const label = style === 'numberWord' ? numberToWords(n) : style === 'roman' ? toRoman(n) : String(n);
      const head = `${word} ${label}`;
      const rest = m[3]?.trim() ? m[3].trim() : null;
      return { prefix: head, rest, plain: rest ? `${head}: ${rest}` : head };
    }
  }
  return { prefix: plainTitle, rest: null, plain: plainTitle };
}
