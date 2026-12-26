import { Message } from '@cadrel/ui';
import { useCallback, useEffect, useState } from 'react';

/** The words this Studio accepts as spelt right: seen, added and removed here, and by right-clicking a word anywhere. */
export function Dictionary() {
  const [words, setWords] = useState<{ word: string; scopeId: string }[] | null>(null);
  const [word, setWord] = useState('');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => window.cadrel.dictionary.list().then(setWords, () => setWords([])), []);
  useEffect(() => void load(), [load]);
  const [on, setOn] = useState(true);
  useEffect(() => void window.cadrel.dictionary.enabled?.().then(setOn, () => undefined), []);
  const run = (job: () => Promise<unknown>) => void job().then(() => (setError(null), load()), (e) => setError(String((e as Error).message ?? e).replace(/^.*?Error: /, '')));
  return (
    <section className="card" aria-labelledby="s-words">
      <h3 id="s-words">Dictionary</h3>
      <p className="muted small">Words spelt right in this Studio. They are shared with everyone in it and checked on every computer.</p>
      <label className="small"><input type="checkbox" checked={on} onChange={(e) => (setOn(e.target.checked), run(() => window.cadrel.dictionary.setEnabled(e.target.checked)))} /> Check spelling on this computer</label>
      {error && <Message tone="error" role="alert">{error}</Message>}
      <form className="row" onSubmit={(e) => (e.preventDefault(), word.trim() && run(async () => { await window.cadrel.dictionary.add(word.trim()); setWord(''); }))}>
        <input aria-label="New word" value={word} onChange={(e) => setWord(e.target.value)} />
        <button type="submit" disabled={!word.trim()}>Add word</button>
      </form>
      {words && words.length === 0 && <p className="muted small">No words added yet.</p>}
      <ul className="plain">
        {words?.map((w) => (
          <li key={`${w.scopeId}|${w.word}`}>{w.word} <button type="button" className="quiet" aria-label={`Remove ${w.word}`} onClick={() => run(() => window.cadrel.dictionary.remove(w.word, w.scopeId))}>Remove</button></li>
        ))}
      </ul>
    </section>
  );
}
