// @vitest-environment jsdom
// The Format step's print controls for the T1 composition settings, drawn for real: each control changes the Book's setting.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultBookDetails, type BookDetails } from '../shared/export/model';
import { OutputsForm } from './exportForms';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let details: BookDetails;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  details = defaultBookDetails({ title: 'T', author: 'A' });
  details.export.outputs.pdf = true;
  (window as unknown as { cadrelWrite: unknown }).cadrelWrite = { fontLibrary: vi.fn(async () => []), addFonts: vi.fn(), removeFont: vi.fn(), bundledFontPreview: vi.fn(async () => null), listInstalledFonts: vi.fn(async () => []) };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const field = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!;
const setValue = async (el: HTMLSelectElement | HTMLInputElement, v: string) =>
  act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });

describe('print composition controls', () => {
  it('change the running head, front-matter numbers, first page number, opener folios, word spacing and last-line balance', async () => {
    const edit = vi.fn((fn: (d: BookDetails) => void) => fn(details));
    await act(async () => {
      root.render(<OutputsForm details={details} edit={edit} only={['pdf']} noToggle noCover />);
    });
    await setValue(field('Running head').querySelector('select')!, 'titleChapter');
    expect(details.export.pdf.runningHead).toBe('titleChapter');
    await setValue(field('Page numbers in the front matter').querySelector('select')!, 'roman');
    expect(details.export.pdf.frontNumbers).toBe('roman');
    await setValue(field('First chapter').querySelector('input')!, '5');
    expect(details.export.pdf.startPage).toBe(5);
    await act(async () => void (field('Page number on a chapter').querySelector('input') as HTMLInputElement).click());
    expect(details.export.pdf.openerFolios).toBe(false);
    await setValue(field('Space between words').querySelector('select')!, 'tight');
    expect(details.export.pdf.wordSpacing).toBeCloseTo(-0.05);
    await act(async () => void (field('Avoid a one-word last line').querySelector('input') as HTMLInputElement).click());
    expect(details.export.pdf.balanceLastLines).toBe(true);
  });
  it('tunes the inside margin and the PDF’s links', async () => {
    const edit = vi.fn((fn: (d: BookDetails) => void) => fn(details));
    const draw = () => act(async () => root.render(<OutputsForm details={structuredClone(details)} edit={edit} only={['pdf']} noToggle noCover />));
    await draw();
    await setValue(field('Extra inside margin').querySelector('input')!, '0.125');
    expect(details.export.pdf.gutterExtra).toBe(0.125);
    await act(async () => void (field('Clickable web links').querySelector('input') as HTMLInputElement).click());
    expect(details.export.pdf.links).toBe(true);
    await setValue(field('Inside (gutter) margin').querySelector('select')!, 'manual');
    await draw();
    expect(field('Extra inside margin')).toBeUndefined();
    expect(field('Gutter')).toBeDefined();
  });
});
