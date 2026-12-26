// Keeps the spelling checker of every window in step with the Studio's dictionary (docs/UX-PLAN.md step 24).
import type { Session } from 'electron';
import type { PeopleHost } from './people';

export interface DictionaryExtras {
  /** Names of people, places and things in the World pages: they count as known. */
  names?(): Promise<string[]>;
  /** Whether spelling is checked at all, kept on this computer. */
  enabled?: { get(): boolean; set(on: boolean): void };
}

export function createDictionary(people: () => PeopleHost, sessions: () => Session[], extras: DictionaryExtras = {}) {
  /** Left alone until Cadrel closes. */
  const ignored = new Set<string>();
  /** Words this computer's checker was given from the Studio. */
  let loaded = new Set<string>();
  const words = () => people().service?.as(people().me).words;
  const api = {
    list: async () => (await words()?.list()) ?? [],
    /** Gives the checkers every word of the Studio and takes back the ones removed since. Quiet when there is no Studio. */
    async sync(): Promise<void> {
      const kept = (await api.list().catch(() => null))?.map((w) => w.word);
      const names = (await extras.names?.().catch(() => [])) ?? [];
      const now = new Set([...(kept ?? loaded), ...names.flatMap((n) => n.split(/[^\p{L}’']+/u)).filter((w) => w.length > 1)]);
      for (const s of sessions()) s.setSpellCheckerEnabled?.(extras.enabled?.get() ?? true);
      for (const s of sessions()) {
        for (const w of now) s.addWordToSpellCheckerDictionary(w);
        for (const w of loaded) if (!now.has(w)) s.removeWordFromSpellCheckerDictionary(w);
      }
      loaded = now;
    },
    async add(word: string, scopeId?: string): Promise<void> {
      const w = words();
      if (!w) throw new Error('The dictionary of this Studio is kept by its owner.');
      await w.add(word, scopeId);
      await api.sync();
    },
    /** Every word the checkers accept, for a checker plugged into the editor. */
    words: (): string[] => [...loaded, ...ignored],
    ignore(word: string): void {
      ignored.add(word);
      for (const s of sessions()) s.addWordToSpellCheckerDictionary(word);
    },
    /** The computer's checker only knows how to remember: what was ignored is taken back on the way out. */
    forget(): void {
      for (const word of ignored) if (!loaded.has(word)) for (const s of sessions()) s.removeWordFromSpellCheckerDictionary(word);
      ignored.clear();
    },
    enabled: (): boolean => extras.enabled?.get() ?? true,
    async setEnabled(on: boolean): Promise<void> {
      extras.enabled?.set(on);
      await api.sync();
    },
    async remove(word: string, scopeId?: string): Promise<void> {
      await words()?.remove(word, scopeId);
      await api.sync();
    }
  };
  return api;
}
