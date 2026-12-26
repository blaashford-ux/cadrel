// The shipped dictionaries as a checker in the editor, for a language the computer's own checker has not got.
import { plugIn, type Checker, type Problem } from '../shared/problems';

const WORD = /\p{L}+(?:['’]\p{L}+)*/gu;
let off: (() => void) | null = null;
let using = '';

export function spellingChecker(language: string, check: (language: string, words: string[]) => Promise<Record<string, string[]>>): Checker {
  return {
    id: 'bundled-spelling',
    kinds: ['spelling'],
    async check(text, context) {
      const words = [...text.matchAll(WORD)].filter((m) => m[0].length > 1 && !context.words.has(m[0]));
      if (!words.length) return [];
      const wrong = await check(language, words.map((m) => m[0]));
      return words.flatMap<Problem>((m) => (wrong[m[0]] ? [{ from: m.index, to: m.index + m[0].length, kind: 'spelling', message: `“${m[0]}” is not in the dictionary`, suggestions: wrong[m[0]]! }] : []));
    }
  };
}

/** Plugs the shipped dictionary in, or takes it out again, for the book's language. */
export async function useSpelling(language: string): Promise<'computer' | 'bundled' | 'none'> {
  const api = window.cadrelWrite;
  const source = (await api.spellingSource?.(language)) ?? 'computer';
  const want = source === 'bundled' ? language : '';
  if (want !== using) {
    off?.();
    off = want && api.checkSpelling ? plugIn(spellingChecker(want, (l, w) => api.checkSpelling!(l, w))) : null;
    using = want;
  }
  return source;
}
