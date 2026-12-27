// The right-click menu for text, in every window and view (docs/UX-PLAN.md step 23): spelling first, then the usual edit commands.
// A page that draws its own menu (Write's editor) says so as the click happens, and is sent the spelling to put in it instead.
import type { MenuItemConstructorOptions, WebContents } from 'electron';

export interface TextContext {
  isEditable: boolean;
  selectionText: string;
  misspelledWord: string;
  dictionarySuggestions: string[];
}

export function textMenuItems(p: TextContext, act: { replace(word: string): void; learn(word: string): void; ignore?(word: string): void }): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = [];
  if (p.isEditable && p.misspelledWord) {
    const words = p.dictionarySuggestions.slice(0, 6);
    items.push(...(words.length ? words.map((w) => ({ label: w, click: () => act.replace(w) })) : [{ label: 'No suggestions', enabled: false }]));
    if (act.ignore) items.push({ label: 'Ignore', click: () => act.ignore!(p.misspelledWord) });
    items.push({ label: 'Add to dictionary', click: () => act.learn(p.misspelledWord) }, { type: 'separator' });
  }
  if (p.isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' });
  else if (p.selectionText.trim()) items.push({ role: 'copy' });
  return items;
}

/** Set on `window` by a page's own right-click handler just before the menu event arrives. */
export const OWN_MENU_MARK = '__cadrelOwnMenuAt';

export function attachTextMenu(contents: WebContents, popup: (items: MenuItemConstructorOptions[]) => void, learned?: (word: string) => void, ignore?: (word: string) => void): void {
  contents.on('context-menu', (_e, p) => {
    void contents.executeJavaScript(`Date.now() - (window.${OWN_MENU_MARK} || 0) < 1000`).then(
      (own) => {
        if (contents.isDestroyed()) return;
        if (own) return contents.send('text:spelling', { word: p.isEditable ? p.misspelledWord : '', suggestions: p.dictionarySuggestions.slice(0, 6) });
        const items = textMenuItems(p, { replace: (w) => contents.replaceMisspelling(w), learn: (w) => { contents.session.addWordToSpellCheckerDictionary(w); learned?.(w); }, ignore });
        if (items.length) popup(items);
      },
      () => undefined
    );
  });
}
