// @vitest-environment jsdom
// The print preview drawn for real: spreads with their pictures, the problem list with a working fix for each, stale tweaks shown and removable.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EDITION_TEMPLATES, type Edition } from '../shared/export/editions';
import { defaultBookDetails, type BookDetails } from '../shared/export/model';
import type { PrintProblem } from '../shared/export/printProblems';
import { PrintPreview, spreadOf, spreadPages } from './PrintPreview';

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
  it('asks the layout for the first spreads under the edition’s own settings, and shows the picture of page 1', async () => {
    await draw();
    expect(printPreview).toHaveBeenCalledTimes(1);
    const [file, sent, pages, edition] = printPreview.mock.calls[0];
    expect(file).toBe('b.md');
    expect(pages).toEqual([1, 2, 3]);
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
