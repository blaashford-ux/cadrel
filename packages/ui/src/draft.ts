// Typed text is never only on screen (docs/UX-PLAN.md step 13). Every change is kept in a local copy at once; a text that belongs to a file
// or record is also saved after a pause, when the page is left and when the window is hidden. The local copy goes once it is stored.
import { useCallback, useEffect, useRef, useState } from 'react';

const PREFIX = 'cadrel.draft:';
export interface StoredDraft {
  text: string;
  /** What was stored when typing began: if it has changed since, someone else wrote it. */
  base: string;
}

export function readDraft(key: string): StoredDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null') as StoredDraft | null;
    return d && typeof d.text === 'string' && typeof d.base === 'string' ? d : null;
  } catch {
    return null;
  }
}
export function writeDraft(key: string, draft: StoredDraft | null): void {
  try {
    if (draft) localStorage.setItem(PREFIX + key, JSON.stringify(draft));
    else localStorage.removeItem(PREFIX + key);
  } catch {
    // no room or no storage: the save after a pause still happens
  }
}

/** A box for something not stored yet (a new note, a new brief): it is still there after leaving the page or closing the app. */
export function useKeptText(key: string, initial = ''): [string, (text: string) => void, () => void] {
  // a copy made against something else than what is there now is out of date
  const read = () => {
    const d = readDraft(key);
    return { key, initial, text: d && d.base === initial ? d.text : initial };
  };
  const [state, setState] = useState(read);
  if (state.key !== key || state.initial !== initial) setState(read());
  const set = useCallback((text: string) => {
    setState({ key, initial, text });
    writeDraft(key, text === initial ? null : { text, base: initial });
  }, [key, initial]);
  const clear = useCallback(() => {
    writeDraft(key, null);
    setState({ key, initial, text: initial });
  }, [key, initial]);
  return [state.text, set, clear];
}

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'failed';
export interface AutoText {
  text: string;
  setText(text: string): void;
  state: SaveState;
  /** Why the last save failed; the text stays on screen and in the local copy. */
  error: string | null;
  /** Saves now if there is anything to save. */
  flush(): void;
  /** A local copy made before the file was changed by someone else: offered, never applied by itself. */
  other: string | null;
  takeOther(): void;
  dropOther(): void;
}

/**
 * A text that lives in a file or record. `stored` is what is there now (null while loading); `save` writes it. The caller remounts it (by
 * `key`) for another file.
 */
export function useAutoText(key: string, stored: string | null, save: (text: string) => Promise<unknown>, delay = 4000): AutoText {
  const [text, setTextState] = useState('');
  const [state, setState] = useState<SaveState>('saved');
  const [error, setError] = useState<string | null>(null);
  const [other, setOther] = useState<string | null>(null);
  const ref = useRef({ key, text: '', base: '', loaded: false, timer: undefined as ReturnType<typeof setTimeout> | undefined, queue: Promise.resolve(), alive: true });
  const saveRef = useRef(save);
  saveRef.current = save;

  const flush = useCallback(() => {
    const r = ref.current;
    clearTimeout(r.timer);
    // one save at a time, each of the newest text, so an older one can never land last
    r.queue = r.queue.then(async () => {
      if (!r.loaded || r.text === r.base) return;
      const sent = r.text;
      if (r.alive) setState('saving');
      try {
        await saveRef.current(sent);
        r.base = sent;
        writeDraft(r.key, r.text === sent ? null : { text: r.text, base: sent });
        if (r.alive) {
          setError(null);
          setState(r.text === sent ? 'saved' : 'unsaved');
        }
      } catch (e) {
        if (r.alive) {
          setError(e instanceof Error ? e.message : String(e));
          setState('failed');
        }
      }
    });
  }, []);

  const setText = useCallback((next: string) => {
    const r = ref.current;
    r.text = next;
    setTextState(next);
    setState(next === r.base ? 'saved' : 'unsaved');
    writeDraft(r.key, next === r.base ? null : { text: next, base: r.base });
    clearTimeout(r.timer);
    r.timer = setTimeout(flush, delay);
  }, [delay, flush]);

  useEffect(() => {
    const r = ref.current;
    if (stored === null || r.loaded) return;
    r.loaded = true;
    r.base = stored;
    r.text = stored;
    const kept = readDraft(r.key);
    if (kept && kept.text !== stored && kept.base === stored) {
      setText(kept.text);
      return;
    }
    if (kept && kept.text !== stored) setOther(kept.text);
    else writeDraft(r.key, null);
    setTextState(stored);
  }, [stored, setText]);

  useEffect(() => {
    const r = ref.current;
    r.alive = true;
    const hidden = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', flush);
    window.addEventListener('blur', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('blur', flush);
      document.removeEventListener('visibilitychange', hidden);
      flush();
      r.alive = false;
    };
  }, [flush]);

  const takeOther = useCallback(() => {
    if (other !== null) setText(other);
    setOther(null);
  }, [other, setText]);
  const dropOther = useCallback(() => {
    const r = ref.current;
    writeDraft(r.key, r.text === r.base ? null : { text: r.text, base: r.base });
    setOther(null);
  }, []);
  return { text, setText, state, error, flush, other, takeOther, dropOther };
}

/**
 * For a form with its own Save button: what was changed is saved anyway when the form is left or the window closes, so a click elsewhere
 * cannot throw it away. Returns `drop`, for a Discard button: what is on screen is then not saved.
 */
export function useSaveOnLeave(dirty: boolean, save: () => unknown): () => void {
  const latest = useRef({ dirty, save });
  latest.current = { dirty, save };
  useEffect(() => {
    const leave = () => {
      if (!latest.current.dirty) return;
      latest.current.dirty = false;
      void latest.current.save();
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, []);
  return useCallback(() => void (latest.current.dirty = false), []);
}
