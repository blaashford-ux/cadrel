// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { trapDialogs } from './trap';

let off: () => void;
beforeEach(() => (off = trapDialogs()));
afterEach(() => (off(), (document.body.innerHTML = '')));

const tab = (shiftKey = false) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
const byId = (id: string) => document.getElementById(id) as HTMLInputElement;

describe('trapDialogs', () => {
  it('keeps Tab inside the open dialog', () => {
    document.body.innerHTML = '<button id="out">Out</button><div role="dialog" aria-modal="true"><button id="a">A</button><button id="b">B</button></div>';
    byId('b').focus();
    tab();
    expect(document.activeElement).toBe(byId('a'));
    tab(true);
    expect(document.activeElement).toBe(byId('b'));
    byId('out').focus();
    tab();
    expect(document.activeElement).toBe(byId('a'));
  });
  it('turns spelling off in a field for a name or an address, and leaves prose alone', () => {
    document.body.innerHTML = '<input id="n" aria-label="Pen name"><input id="p" aria-label="Premise">';
    for (const id of ['n', 'p']) byId(id).dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(byId('n').spellcheck).toBe(false);
    expect(byId('p').spellcheck).not.toBe(false);
  });
});
