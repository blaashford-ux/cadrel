// @vitest-environment jsdom
// The Design step's controls drawn for real: the heading gallery picks a design, the controls change the Book's settings, and the font library
// shows an upload's refusal with its reason.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HEADING_DESIGNS } from '../shared/export/design';
import { defaultBookDetails, type BookDetails } from '../shared/export/model';
import { DesignControls, FontLibraryPanel } from './DesignStep';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let details: BookDetails;
const addFonts = vi.fn();
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  details = defaultBookDetails({ title: 'T', author: 'A' });
  addFonts.mockReset();
  (window as unknown as { cadrelWrite: unknown }).cadrelWrite = {
    fontLibrary: vi.fn(async () => []),
    addFonts,
    removeFont: vi.fn(async () => undefined),
    bundledFontPreview: vi.fn(async () => null),
    listInstalledFonts: vi.fn(async () => [])
  };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = async (canManage = true) => {
  const edit = vi.fn((fn: (d: BookDetails) => void) => fn(details));
  const jump = vi.fn();
  await act(async () => {
    root.render(<DesignControls details={details} edit={edit} preview={null} onShow={jump} canManageFonts={canManage} />);
  });
  return { edit, jump };
};
const shadow = () => host.querySelector('.heading-gallery')!.shadowRoot!;

describe('DesignControls', () => {
  it('draws every heading design as a live sample and picking one changes the Book', async () => {
    const { edit } = await draw();
    const cells = shadow().querySelectorAll('[data-id]');
    expect(cells.length).toBe(HEADING_DESIGNS.length);
    expect(cells.length).toBeGreaterThanOrEqual(20);
    expect(shadow().querySelector('[data-id="rules-around"] h1.chapter.hd-rules-around')).toBeTruthy();
    expect(shadow().querySelector('[data-id="classic"]')?.getAttribute('aria-pressed')).toBe('true');
    await act(async () => {
      (shadow().querySelector('[data-id="rules-around"]') as HTMLElement).click();
    });
    expect(edit).toHaveBeenCalled();
    expect(details.export.design.heading.design).toBe('rules-around');
  });

  it('the controls edit the numbering, first paragraph, scene ornament and element styles', async () => {
    await draw();
    const sel = (label: string) => [...host.querySelectorAll('label.field')].find((l) => l.textContent?.startsWith(label))!.querySelector('select')!;
    const change = async (el: HTMLSelectElement | HTMLInputElement, v: string) =>
      act(async () => {
        const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
        el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
      });
    await change(sel('Numbering'), 'roman');
    expect(details.export.chapterHeading).toBe('roman');
    await draw();
    await change(sel('Lead-in'), 'words');
    expect(details.export.design.firstParagraph.leadIn).toBe('words');
    await draw();
    const scene = [...host.querySelectorAll('.design-block')].find((b) => b.querySelector('h4')?.textContent === 'Scene breaks')!;
    await change(scene.querySelector('select')!, 'fleuron');
    expect(details.export.design.sceneOrnament).toBe('fleuron');
    await draw();
    await change(sel('Stat sheet border'), 'double');
    expect(details.export.design.elements.stats.border).toBe('double');
  });

  it('shows a sample for the first paragraph, scene breaks and elements, made by the real ebook code', async () => {
    details.export.design.firstParagraph.leadIn = 'words';
    details.export.design.sceneOrnament = 'fleuron';
    await draw();
    const samples = [...host.querySelectorAll('.design-sample')].map((s) => s.shadowRoot!.innerHTML);
    expect(samples).toHaveLength(3);
    expect(samples[0]).toMatch(/<span class="leadin">/);
    expect(samples[1]).toMatch(/class="orn"|scenebreak/);
    expect(samples[2]).toMatch(/table [^>]*class="stats"/);
    expect(samples[2]).toMatch(/class="texts"/);
  });

  it('asks the preview to show the part of the design being edited', async () => {
    const { jump } = await draw();
    const showing = [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Show in the preview');
    expect(showing.length).toBe(4);
    await act(async () => showing[0].click());
    expect(jump).toHaveBeenCalled();
  });
});

describe('FontLibraryPanel', () => {
  // jsdom's File has no arrayBuffer(); a browser's does
  const file = (name: string) => Object.assign(new File([new Uint8Array([1, 2, 3])], name), { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
  const pick = async (files: File[]) => {
    const input = host.querySelector('input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: Object.assign(files, { item: (i: number) => files[i] }), configurable: true });
    await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
  };
  it('shows why a font that forbids embedding was refused', async () => {
    addFonts.mockResolvedValue({ added: [], refused: [{ name: 'Locked.ttf', reason: '“Locked” can’t be added: its licence is marked Restricted (embedding is forbidden, OS/2 fsType 2).' }], shared: null, errors: [] });
    await act(async () => root.render(<FontLibraryPanel canManage />));
    await pick([file('Locked.ttf')]);
    expect(addFonts).toHaveBeenCalledOnce();
    expect(host.querySelector('[role=alert]')?.textContent).toMatch(/Locked\.ttf.*Restricted.*embedding is forbidden/);
  });
  it('says so when a font is for print only, and hides the upload from a role that cannot manage', async () => {
    addFonts.mockResolvedValue({ added: [{ family: 'Zed', note: '“Zed” is licensed for preview and print only.', use: 'print' }], refused: [], shared: true, errors: [] });
    await act(async () => root.render(<FontLibraryPanel canManage />));
    await pick([file('Zed.ttf')]);
    expect(host.textContent).toMatch(/Added “Zed”.*preview and print only/);
    await act(async () => root.render(<FontLibraryPanel canManage={false} />));
    expect(host.querySelector('input[type=file]')).toBeNull();
  });

  it('T2: the drop-cap style, type details and heading space controls change the Book, and the sample follows', async () => {
    await draw();
    const lab = (label: string) => [...host.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!;
    const set = async (el: HTMLSelectElement | HTMLInputElement, v: string) =>
      act(async () => {
        const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
        el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
      });
    await set(lab('Drop cap size').querySelector('input')!, '1.2');
    expect(details.export.design.firstParagraph.dropSize).toBeCloseTo(1.2);
    await set(lab('Gap to the text').querySelector('input')!, '0.2');
    expect(details.export.design.firstParagraph.dropGap).toBeCloseTo(0.2);
    await set(lab('Drop cap colour').querySelector('select')!, 'custom');
    expect(details.export.design.firstParagraph.dropColour).toMatch(/^#[0-9a-f]{6}$/);
    await set(lab('Figures').querySelector('select')!, 'oldstyle');
    expect(details.export.design.type.figures).toBe('oldstyle');
    await act(async () => void (lab('Kerning').querySelector('input') as HTMLInputElement).click());
    expect(details.export.design.type.kerning).toBe(false);
    await set(lab('Extra space above').querySelector('input')!, '1');
    expect(details.export.design.heading.spaceBefore).toBe(1);
  });
});
