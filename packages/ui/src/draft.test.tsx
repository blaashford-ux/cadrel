// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askName } from './dialog';
import { readDraft, useAutoText, useKeptText, useSaveOnLeave, writeDraft, type AutoText } from './draft';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let now: AutoText;
function Box({ stored, save }: { stored: string; save(t: string): Promise<unknown> }) {
  const auto = useAutoText('k', stored, save, 100);
  useEffect(() => void (now = auto));
  return null;
}
const mount = async (el: React.ReactElement) => {
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(el));
  return root;
};
beforeEach(() => (localStorage.clear(), vi.useFakeTimers()));
afterEach(() => vi.useRealTimers());

describe('useAutoText', () => {
  it('keeps a local copy at once, saves after a pause and then drops the copy', async () => {
    const save = vi.fn(async () => undefined);
    await mount(<Box stored="old" save={save} />);
    await act(async () => now.setText('new words'));
    expect(readDraft('k')).toEqual({ text: 'new words', base: 'old' });
    expect(save).not.toHaveBeenCalled();
    await act(async () => void (await vi.advanceTimersByTimeAsync(150)));
    expect(save).toHaveBeenCalledWith('new words');
    expect(readDraft('k')).toBeNull();
    expect(now.state).toBe('saved');
  });
  it('saves when the page is left before the pause is over', async () => {
    const save = vi.fn(async () => undefined);
    const root = await mount(<Box stored="" save={save} />);
    await act(async () => now.setText('half a sentence'));
    await act(async () => root.unmount());
    expect(save).toHaveBeenCalledWith('half a sentence');
  });
  it('keeps the text and the copy when saving fails, and brings them back next time', async () => {
    const save = vi.fn(async () => Promise.reject(new Error('checked out by Sam')));
    const root = await mount(<Box stored="old" save={save} />);
    await act(async () => now.setText('mine'));
    await act(async () => void (await vi.advanceTimersByTimeAsync(150)));
    expect([now.state, now.error, now.text]).toEqual(['failed', 'checked out by Sam', 'mine']);
    await act(async () => root.unmount());
    const again = vi.fn(async () => undefined);
    await mount(<Box stored="old" save={again} />);
    expect(now.text).toBe('mine');
  });
  it('offers, and does not apply, a copy made before someone else changed the file', async () => {
    writeDraft('k', { text: 'mine', base: 'older' });
    const save = vi.fn(async () => undefined);
    await mount(<Box stored="theirs" save={save} />);
    expect([now.text, now.other]).toEqual(['theirs', 'mine']);
    await act(async () => now.takeOther());
    expect(now.text).toBe('mine');
  });
});

describe('useKeptText', () => {
  it('is still there after leaving and coming back', async () => {
    let set!: (t: string) => void;
    let text = '';
    function Note() {
      const [t, s] = useKeptText('note');
      text = t;
      set = s;
      return null;
    }
    const root = await mount(<Note />);
    await act(async () => set('do not lose me'));
    await act(async () => root.unmount());
    text = '';
    await mount(<Note />);
    expect(text).toBe('do not lose me');
  });
});

describe('askName', () => {
  it('gives the name typed, or null on Esc', async () => {
    let p!: Promise<string | null>;
    await act(async () => void (p = askName({ title: 'Copy as', value: 'Editor' })));
    const input = document.querySelector('input')!;
    expect(document.activeElement).toBe(input);
    await act(async () => void input.form!.requestSubmit());
    expect(await p).toBe('Editor');
    await act(async () => void vi.runAllTimers());
    await act(async () => void (p = askName({ title: 'Copy as' })));
    await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(await p).toBeNull();
  });
});

describe('useSaveOnLeave', () => {
  it('saves a changed form when it is left, and not one that was discarded', async () => {
    const save = vi.fn();
    let drop!: () => void;
    function Form() {
      drop = useSaveOnLeave(true, save);
      return null;
    }
    const first = await mount(<Form />);
    await act(async () => first.unmount());
    expect(save).toHaveBeenCalledTimes(1);
    const second = await mount(<Form />);
    await act(async () => (drop(), second.unmount()));
    expect(save).toHaveBeenCalledTimes(1);
  });
});
