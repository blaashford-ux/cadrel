// The dictionaries that come with Cadrel, for the four kinds of English (docs/UX-PLAN.md step 24). The computer's own checker is used where it
// has the book's language; these stand in where it has not, or could not fetch it.
/// <reference path="./nspell.d.ts" />
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import NSpell from 'nspell';
import { assetsDir } from './export/deps';

export const BUNDLED = ['en-US', 'en-GB', 'en-AU', 'en-CA'] as const;
/** The bundled dictionary for a book's language: its own region, else US English for any other English; none for other languages. */
export const bundledFor = (language: string): (typeof BUNDLED)[number] | null =>
  BUNDLED.find((b) => b.toLowerCase() === language.toLowerCase()) ?? (/^en(-|$)/i.test(language) ? 'en-US' : null);

/** Whether the computer's own checker has this very language (a bare "en" is met by any English). */
export const computerHas = (language: string, available: readonly string[], failed: ReadonlySet<string>): boolean =>
  available.some((a) => (a.toLowerCase() === language.toLowerCase() || (!language.includes('-') && a.toLowerCase().startsWith(`${language.toLowerCase()}-`))) && !failed.has(a));

const loaded = new Map<string, Promise<ReturnType<typeof NSpell>>>();
const load = (tag: string) => {
  let d = loaded.get(tag);
  if (!d) {
    const dir = path.join(assetsDir(), 'dictionaries');
    d = Promise.all([fsp.readFile(path.join(dir, `${tag}.aff`)), fsp.readFile(path.join(dir, `${tag}.dic`))]).then(([aff, dic]) => NSpell(aff, dic));
    d.catch(() => loaded.delete(tag));
    loaded.set(tag, d);
  }
  return d;
};

const suggested = new Map<string, string[]>();

/** Which of these words are spelt wrongly, each with what may have been meant. */
export async function misspelt(language: string, words: readonly string[]): Promise<Record<string, string[]>> {
  const tag = bundledFor(language);
  if (!tag) return {};
  const dictionary = await load(tag);
  const out: Record<string, string[]> = {};
  for (const word of new Set(words.slice(0, 5000))) {
    const plain = word.replace(/’/g, "'");
    if (dictionary.correct(plain)) continue;
    const key = `${tag}|${plain}`;
    let s = suggested.get(key);
    if (!s) {
      // two letters the wrong way round are the commonest slip, so those come first
      const swapped = [...plain].slice(1).map((c, i) => plain.slice(0, i) + c + plain[i] + plain.slice(i + 2)).filter((w) => w !== plain && dictionary.correct(w));
      suggested.set(key, (s = plain.length > 30 ? [] : [...new Set([...swapped, ...dictionary.suggest(plain)])].slice(0, 6)));
    }
    out[word] = s;
  }
  return out;
}
