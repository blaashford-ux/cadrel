// Keeps the spelling checker of every window in step with the Studio's dictionary (docs/UX-PLAN.md step 24).
import type { Session } from 'electron';
import type { PeopleHost } from './people';

export function createDictionary(people: () => PeopleHost, sessions: () => Session[]) {
  /** Words this computer's checker was given from the Studio. */
  let loaded = new Set<string>();
  const words = () => people().service?.as(people().me).words;
  const api = {
    list: async () => (await words()?.list()) ?? [],
    /** Gives the checkers every word of the Studio and takes back the ones removed since. Quiet when there is no Studio. */
    async sync(): Promise<void> {
      const now = new Set((await api.list().catch(() => null))?.map((w) => w.word) ?? loaded);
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
    async remove(word: string, scopeId?: string): Promise<void> {
      await words()?.remove(word, scopeId);
      await api.sync();
    }
  };
  return api;
}
