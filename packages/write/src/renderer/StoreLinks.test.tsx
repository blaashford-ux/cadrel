// @vitest-environment jsdom
// The Back matter form's per-store links: each title has a link for every store, a wrong-store address is called out, and typing one changes the Book.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultBookDetails, type BookDetails } from '../shared/export/model';
import { BackMatterForm } from './bookForms';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  (window as unknown as { cadrelWrite: unknown }).cadrelWrite = new Proxy({}, { get: () => vi.fn(async () => null) });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const typeIn = async (el: Element, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('per-store links', () => {
  it('lists a link for each store on a title, calls out another store’s address, and saves what is typed', async () => {
    let details: BookDetails = defaultBookDetails({ title: 'T', author: 'A' });
    details.back.alsoBy = { enabled: true, heading: '', items: [{ title: 'Book Two', url: 'https://books2read.com/two', blurb: '', stores: { kobo: 'https://www.amazon.com/dp/B1' } }] };
    const set = vi.fn((patch: Partial<BookDetails>) => void (details = { ...details, ...patch }));
    const draw = () => act(async () => root.render(<BackMatterForm details={details} set={set} />));
    await draw();
    const box = host.querySelector('details.store-links')!;
    expect(box.querySelector('summary')?.textContent).toBe('Links for each store (1)');
    expect([...box.querySelectorAll('input')].map((i) => i.getAttribute('aria-label'))).toEqual(['Amazon link', 'Apple Books link', 'Kobo link', 'Google Play Books link', 'Barnes & Noble link']);
    expect(box.textContent).toContain('This address belongs to Amazon; it won’t be used for Kobo.');
    await typeIn(box.querySelector('input[aria-label="Apple Books link"]')!, 'https://books.apple.com/us/book/two/id2');
    expect(set).toHaveBeenCalled();
    expect(details.back.alsoBy.items[0]!.stores).toEqual({ kobo: 'https://www.amazon.com/dp/B1', apple: 'https://books.apple.com/us/book/two/id2' });
    expect(details.back.alsoBy.items[0]!.url).toBe('https://books2read.com/two');
  });
});
