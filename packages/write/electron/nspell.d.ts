declare module 'nspell' {
  interface Speller {
    correct(word: string): boolean;
    suggest(word: string): string[];
  }
  export default function NSpell(aff: Buffer | string, dic?: Buffer | string): Speller;
}
