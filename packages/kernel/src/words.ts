// The dictionary that belongs to the work (docs/UX-PLAN.md step 24): words for a book or series (`scopeId` is its project) or the whole Studio
// (''), shared and synced with the Studio.
import type { Db } from './vault';
import type { Ctx } from './catalogue';
import { WorkError } from './work';

export interface StudioWord {
  word: string;
  scopeId: string;
}
const cleanWord = (w: unknown): string => {
  const s = typeof w === 'string' ? w.trim() : '';
  if (!s || s.length > 60 || /\s/.test(s)) throw new WorkError('invalid', 'A dictionary word is one word of up to 60 characters.');
  return s;
};

export const listWords = (db: Db, c: Pick<Ctx, 'studioId'>): Promise<StudioWord[]> =>
  db.all<StudioWord>('SELECT word, scope_id AS scopeId FROM studio_word WHERE studio_id = ? ORDER BY lower(word), scope_id', [c.studioId]);

export async function addWord(db: Db, c: Ctx, word: string, scopeId = ''): Promise<void> {
  await db.run('INSERT OR IGNORE INTO studio_word (studio_id, scope_id, word, added_at, added_by) VALUES (?, ?, ?, ?, ?)', [c.studioId, scopeId, cleanWord(word), c.now, c.actor]);
}
export async function removeWord(db: Db, c: Pick<Ctx, 'studioId'>, word: string, scopeId = ''): Promise<void> {
  await db.run('DELETE FROM studio_word WHERE studio_id = ? AND scope_id = ? AND word = ?', [c.studioId, scopeId, cleanWord(word)]);
}
