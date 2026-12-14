/// <reference path="./hyphen.d.ts" />
import * as de from 'hyphen/de';
import * as en from 'hyphen/en-gb';
import * as us from 'hyphen/en-us';
import * as es from 'hyphen/es';
import * as fr from 'hyphen/fr';
import * as it from 'hyphen/it';
import * as nl from 'hyphen/nl';
import * as pt from 'hyphen/pt';
import * as sv from 'hyphen/sv';

interface Hyph {
  hyphenateHTMLSync(html: string, opts?: { minWordLength?: number }): string;
}

const BY_LANG: Record<string, Hyph> = { de: de as unknown as Hyph, es: es as unknown as Hyph, fr: fr as unknown as Hyph, it: it as unknown as Hyph, nl: nl as unknown as Hyph, pt: pt as unknown as Hyph, sv: sv as unknown as Hyph };

/** Which languages have hyphenation patterns (the rest are left unhyphenated rather than broken wrongly). */
export function hyphenationSupported(language: string): boolean {
  return patternsFor(language) !== null;
}

function patternsFor(language: string): Hyph | null {
  const l = language.toLowerCase();
  if (l === 'en-gb' || l === 'en-au' || l === 'en-nz' || l === 'en-ie') return en as unknown as Hyph;
  const base = l.split(/[-_]/)[0]!;
  if (base === 'en' || base === '') return us as unknown as Hyph;
  return BY_LANG[base] ?? null;
}

/** Puts soft hyphens (U+00AD) into the words of some HTML, where the language's patterns allow a break. Tags are left alone. */
export function hyphenateHtml(html: string, language: string): string {
  const h = patternsFor(language);
  return h ? h.hyphenateHTMLSync(html, { minWordLength: 6 }) : html;
}
