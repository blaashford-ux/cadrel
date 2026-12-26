// @vitest-environment jsdom
// The print preview drawn for real: spreads with their pictures, the problem list with a working fix for each, stale tweaks shown and removable.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDITION_TEMPLATES, type Edition } from '../shared/export/editions';
import { defaultBookDetails, type BookDetails } from '../shared/export/model';
import type { PrintProblem } from '../shared/export/printProblems';
import { PROOF_AFTER_MS, PrintPreview, capturePages, spreadOf, spreadPages } from './PrintPreview';
import { takeWriteRequest } from './writeRequest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let details: BookDetails;
const editions: Edition[] = EDITION_TEMPLATES.filter((t) => t.id === 'pb-6x9').map((t) => ({ ...t, isbn: '' }));
const problem: PrintProblem = {
  page: 12,
  kind: 'widow',
  severity: 'suggestion',
  chapter: 'One',
  snippet: 'It was a dark',
  message: 'Widow: a single line of a paragraph alone at the top of a page',
  fixes: [
    { label: 'Tighten this paragraph a little', tweak: { kind: 'tighten', anchor: { chapter: 'One', quote: 'It was a dark night.', before: '', hash: 'deadbeef' } } },
    { label: 'Turn hyphenation off', set: { path: 'export.pdf.hyphenate', value: false } }
  ]
};
const printPreview = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  details = defaultBookDetails({ title: 'T', author: 'A' });
  details.export.pdf.hyphenate = true;
  printPreview.mockReset();
  printPreview.mockImplementation(async (_f, _d, pages: number[], _e, onImage: (n: number, u: string) => void) => {
    pages.forEach((n) => onImage(n, `data:image/png;base64,${n}`));
    return { pages: 40, problems: [problem], staleTweaks: details.export.printTweaks.slice(0, 1), errors: [] };
  });
  (window as unknown as { cadrelWrite: unknown }).cadrelWrite = { printPreview };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const draw = async () => {
  const edit = vi.fn((fn: (d: BookDetails) => void) => fn(details));
  await act(async () => root.render(<PrintPreview file="b.md" details={details} editions={editions} edit={edit} edition={null} onEdition={() => undefined} />));
  await act(async () => void (await vi.advanceTimersByTimeAsync(600)));
  return edit;
};

describe('spreads', () => {
  it('page 1 stands alone on the right, then pairs of facing pages', () => {
    expect(spreadPages(0)).toEqual([1]);
    expect(spreadPages(1)).toEqual([2, 3]);
    expect(spreadPages(5)).toEqual([10, 11]);
    expect([1, 2, 3, 4, 11, 12].map(spreadOf)).toEqual([0, 1, 1, 2, 5, 6]);
  });
});

describe('PrintPreview', () => {
  it('captures the first page and the spreads around the current one, never more than a request may ask for', () => {
    expect(capturePages(0)).toEqual([1, 2, 3, 4, 5]);
    expect(capturePages(10)).toEqual([1, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]);
    expect(capturePages(10).length).toBeLessThanOrEqual(12);
  });

  it('turning pages inside the pictures already made lays nothing out again; going past them does, and the proof still follows', async () => {
    await draw();
    await toProof();
    const calls = printPreview.mock.calls.length;
    for (let i = 0; i < 2; i++) await act(async () => (host.querySelector('button[aria-label="Next spread"]') as HTMLButtonElement).click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(PROOF_AFTER_MS + 1500)));
    expect(host.textContent).toContain('Pages 4–5');
    expect(host.querySelector('img[alt="Page 4"]')).not.toBeNull();
    expect(printPreview.mock.calls.length).toBe(calls);
    for (let i = 0; i < 3; i++) await act(async () => (host.querySelector('button[aria-label="Next spread"]') as HTMLButtonElement).click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
    expect(printPreview.mock.calls.length).toBe(calls + 1);
    expect(printPreview.mock.calls.at(-1)![2]).toEqual(expect.arrayContaining([10, 11]));
    expect(host.querySelector('img[alt="Page 10"]')).not.toBeNull();
  });

  it('asks the layout for the first spreads under the edition’s own settings, and shows the picture of page 1', async () => {
    await draw();
    expect(printPreview).toHaveBeenCalledTimes(1);
    const [file, sent, pages, edition] = printPreview.mock.calls[0];
    expect(file).toBe('b.md');
    expect(pages).toEqual([1, 2, 3, 4, 5]);
    expect(edition).toBe('pb-6x9');
    expect((sent as BookDetails).export.pdf.trim).toBe('6x9');
    expect(host.querySelector('img[alt="Page 1"]')).not.toBeNull();
    expect(host.textContent).toContain('40 pages');
  });

  it('lists problem pages and the fix buttons make their tweak or setting change', async () => {
    const edit = await draw();
    expect(host.textContent).toContain('Page 12');
    expect(host.textContent).toContain('Widow');
    const buttons = [...host.querySelectorAll('.problem-fixes button')] as HTMLButtonElement[];
    await act(async () => buttons.find((b) => /Tighten/.test(b.textContent!))!.click());
    expect(details.export.printTweaks).toHaveLength(1);
    expect(details.export.printTweaks[0]).toMatchObject({ kind: 'tighten', chapter: 'One', hash: 'deadbeef', edition: 'pb-6x9' });
    await act(async () => buttons.find((b) => /hyphenation/.test(b.textContent!))!.click());
    expect(details.export.pdf.hyphenate).toBe(false);
    expect(edit).toHaveBeenCalledTimes(2);
  });

  it('jumping to a problem page shows that spread; the arrows step through spreads', async () => {
    await draw();
    await act(async () => (host.querySelector('.problem-list button.link') as HTMLButtonElement).click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(600)));
    expect(host.textContent).toContain('Pages 12–13');
    expect(printPreview.mock.calls.at(-1)![2]).toEqual(expect.arrayContaining([12, 13]));
    await act(async () => (host.querySelector('button[aria-label="Previous spread"]') as HTMLButtonElement).click());
    expect(host.textContent).toContain('Pages 10–11');
  });

  it('shows a stale tweak as out of date and lets it be removed', async () => {
    details.export.printTweaks = [{ id: 's1', kind: 'keepNext', edition: '', chapter: 'One', quote: 'Old words', before: '', hash: '00000000' }];
    await draw();
    expect(host.textContent).toContain('Out of date');
    expect(host.textContent).toContain('Keep with the next paragraph');
    const remove = [...host.querySelectorAll('.problem-list li.stale button')].find((b) => b.textContent === 'Remove') as HTMLButtonElement;
    await act(async () => remove.click());
    expect(details.export.printTweaks).toEqual([]);
  });
});

/** Time for the draft to finish, the quiet moment, and the proof's own request (React starts it after the timer's update is drawn). */
const toProof = async () => {
  await act(async () => void (await vi.advanceTimersByTimeAsync(PROOF_AFTER_MS + 100)));
  await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
};

describe('T3: draft and proof, selecting a block, structure, Edit in Write', () => {
  const outline = [{ id: 'chapter1', title: 'One', blocks: [{ index: -1, kind: 'heading', label: 'Chapter heading', text: 'One' }, { index: 0, kind: 'para', label: 'Paragraph', text: 'It was a dark night.' }, { index: 1, kind: 'scene', label: 'Scene break', text: '' }] }];
  const goToWrite = vi.fn(async () => undefined);
  beforeEach(() => {
    goToWrite.mockClear();
    printPreview.mockImplementation(async (_f, _d, pages: number[], _e, onImage: (n: number, u: string, b: unknown[]) => void, mode: string) => {
      pages.forEach((n) => onImage(n, `data:image/png;base64,${n}`, n === 2 ? [{ chapterId: 'chapter1', b: 0, k: 'para', x: 0.1, y: 0.2, w: 0.8, h: 0.1 }, { chapterId: 'chapter1', b: -1, k: 'heading', x: 0.3, y: 0.05, w: 0.4, h: 0.05 }] : []));
      return { pages: 40, mode, where: { 'chapter1#0': 2, 'chapter1#-1': 2 }, outline, problems: mode === 'proof' ? [{ ...problem, block: 0 }] : [], staleTweaks: [], errors: [] };
    });
    (window as unknown as { cadrelWrite: unknown }).cadrelWrite = { printPreview, goToWrite };
  });

  it('shows a draft first, labelled, with no checks; the proof follows when nothing changes, and a change goes back to a draft', async () => {
    await draw();
    expect(printPreview.mock.calls[0]![5]).toBe('draft');
    expect(host.querySelector('.mode-badge')!.textContent).toBe('Draft');
    expect(host.querySelector('.print-page.draft')).not.toBeNull();
    expect(host.textContent).toContain('not final');
    expect(host.textContent).toContain('The checks run in the proof');
    await toProof();
    expect(printPreview.mock.calls.at(-1)![5]).toBe('proof');
    expect(host.querySelector('.mode-badge')!.textContent).toBe('Proof');
    expect(host.querySelector('.print-page.draft')).toBeNull();
    expect(host.textContent).toContain('Widow');
    // a change to the book starts over with a draft
    details.export.pdf.fontSize = 12;
    await act(async () => root.render(<PrintPreview file="b.md" details={{ ...details }} editions={editions} edit={() => undefined} edition={null} onEdition={() => undefined} />));
    await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
    expect(printPreview.mock.calls.at(-1)![5]).toBe('draft');
    expect(host.querySelector('.mode-badge')!.textContent).toBe('Draft');
  });

  it('a click on a page picks the block under it, outlines it, and Edit in Write hands it to Write', async () => {
    await draw();
    await toProof();
    // spread 0 shows page 1 only; step to the spread with page 2
    await act(async () => (host.querySelector('button[aria-label="Next spread"]') as HTMLButtonElement).click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
    const img = host.querySelector('img[alt="Page 2"]') as HTMLImageElement;
    img.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    await act(async () => void img.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 25 })));
    expect(host.querySelector('.preview-select')!.textContent).toContain('Paragraph');
    expect(host.querySelector('.preview-select')!.textContent).toContain('It was a dark night.');
    expect(host.querySelectorAll('[data-testid="block-hit"]')).toHaveLength(1);
    // the heading is smaller and elsewhere: a click on it picks the heading
    await act(async () => void img.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 7 })));
    expect(host.querySelector('.preview-select')!.textContent).toContain('Chapter heading');
    await act(async () => void img.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 25 })));
    const edit = [...host.querySelectorAll('.preview-select button')].find((b) => b.textContent === 'Edit in Write') as HTMLButtonElement;
    await act(async () => edit.click());
    expect(goToWrite).toHaveBeenCalled();
    expect(takeWriteRequest()).toMatchObject({ file: 'b.md', chapterId: 'chapter1', chapterTitle: 'One', block: 0, kind: 'para', quote: 'It was a dark night.' });
  });

  it('the structure view lists the chapter and its blocks, and picking one shows its page', async () => {
    await draw();
    await toProof();
    await act(async () => ([...host.querySelectorAll('button')].find((b) => b.textContent === 'Structure') as HTMLButtonElement).click());
    const nav = host.querySelector('nav.structure')!;
    expect(nav.textContent).toContain('One');
    await act(async () => (nav.querySelector('.structure-head') as HTMLButtonElement).click());
    expect(nav.textContent).toContain('It was a dark night.');
    await act(async () => ([...nav.querySelectorAll('.structure-block')].find((b) => b.textContent!.includes('dark')) as HTMLButtonElement).click());
    await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
    expect(host.textContent).toContain('Pages 2–3');
    expect(host.querySelector('.preview-select')!.textContent).toContain('Paragraph');
  });

  it('a problem has a Show in Write button for its own paragraph', async () => {
    await draw();
    await toProof();
    const show = [...host.querySelectorAll('.problem-fixes button')].find((b) => b.textContent === 'Show in Write') as HTMLButtonElement;
    await act(async () => show.click());
    expect(goToWrite).toHaveBeenCalled();
    expect(takeWriteRequest()).toMatchObject({ chapterId: 'chapter1', block: 0 });
  });
});
