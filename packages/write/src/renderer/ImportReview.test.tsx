// @vitest-environment jsdom
// The Word import review (T4) drawn for real: only doubtful things are asked, the counts follow the choices, the choices are what gets sent;
// the workspace imports straight away when nothing is doubtful, and the progress bar appears for a read that takes a while.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocxReview, DocxReviewResult } from '../shared/api';
import type { ImportItem } from '../shared/importDocx';
import { FakeApi } from './testing/fakeApi';
import { ImportBusy, ImportReviewDialog, countsFor } from './ImportReviewDialog';
import { Workspace } from './workspace';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = (id: string, kind: ImportItem['kind'], text: string, accept: boolean, confidence: ImportItem['confidence'] = 'medium'): ImportItem => ({
  id, kind, confidence, evidence: 'because', text, para: 3, chapter: 'Chapter 1', before: 'before it', after: 'after it', accept, byStyle: false
});
const file = (o: Partial<DocxReview> = {}): DocxReview => ({
  file: '/in/Story.docx', name: 'Story.docx', chapters: 5, sceneBreaks: 2, sure: 6,
  ask: [item('c9', 'chapter', 'Chapter 3', true), item('c12', 'chapter', '12', false, 'low'), item('g14', 'scene', '(3 blank paragraphs)', false, 'low'), item('d16', 'demote', 'A long heading', true)],
  words: { source: 1000, imported: 1000, match: true }, carried: [{ what: 'Footnotes and endnotes', count: 2, detail: 'Written as footnotes.' }], skipped: [{ what: 'Comments', count: 1, detail: 'Not imported.' }],
  ...o
});
const review = (o?: Partial<DocxReview>): DocxReviewResult => ({ files: [file(o)], failed: [] });

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const click = (el: Element | null | undefined) => act(() => void (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })));
const button = (label: string, within: ParentNode = host) => [...within.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
const row = (text: string) => [...host.querySelectorAll('.import-item')].find((r) => r.querySelector('.import-quote')?.textContent === text)!;

describe('ImportReviewDialog', () => {
  it('asks only about the doubtful things, with evidence and context, and starts from the defaults', () => {
    act(() => root.render(<ImportReviewDialog review={review()} onApply={() => undefined} onCancel={() => undefined} />));
    expect(host.textContent).toContain('Might be chapter starts');
    expect(host.textContent).toContain('Might be scene breaks');
    expect(host.textContent).toContain('Headings that look misused');
    expect(row('Chapter 3').textContent).toMatch(/because.*paragraph 3.*in Chapter 1/);
    expect(row('Chapter 3').textContent).toContain('before it');
    expect(row('Chapter 3').querySelector('button.on')!.textContent).toBe('Chapter'); // a medium item is used by default
    expect(row('12').querySelector('button.on')!.textContent).toBe('Plain text'); // a low one is not
    expect(host.querySelector('.import-counts')!.textContent).toContain('5 chapters and 2 scene breaks');
    expect(host.querySelector('.import-words.ok')!.textContent).toContain('All 1,000 words');
    expect(host.textContent).toContain('What else was in the file (2)');
  });

  it('follows the choices in its counts and sends them', () => {
    const onApply = vi.fn();
    act(() => root.render(<ImportReviewDialog review={review()} onApply={onApply} onCancel={() => undefined} />));
    click(button('Chapter', row('12')));
    expect(host.querySelector('.import-counts')!.textContent).toContain('6 chapters');
    click(button('Plain text', row('Chapter 3')));
    expect(host.querySelector('.import-counts')!.textContent).toContain('5 chapters');
    click(button('Scene break', row('(3 blank paragraphs)')));
    expect(host.querySelector('.import-counts')!.textContent).toContain('3 scene breaks');
    click(button('Keep heading', row('A long heading')));
    expect(host.querySelector('.import-counts')!.textContent).toContain('6 chapters');
    click(button('Import'));
    expect(onApply).toHaveBeenCalledWith({ '/in/Story.docx': { c9: false, c12: true, g14: true, d16: false } });
  });

  it('has Use all, Use none and Reset for a group, and Escape cancels', () => {
    const onCancel = vi.fn();
    act(() => root.render(<ImportReviewDialog review={review()} onApply={() => undefined} onCancel={onCancel} />));
    const group = host.querySelector('.import-group')!; // chapters
    click(button('Use all', group));
    expect(row('12').querySelector('button.on')!.textContent).toBe('Chapter');
    click(button('Use none', group));
    expect(row('Chapter 3').querySelector('button.on')!.textContent).toBe('Plain text');
    click(button('Reset', group));
    expect(row('Chapter 3').querySelector('button.on')!.textContent).toBe('Chapter');
    expect(row('12').querySelector('button.on')!.textContent).toBe('Plain text');
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(onCancel).toHaveBeenCalled();
  });

  it('warns when the word counts differ', () => {
    act(() => root.render(<ImportReviewDialog review={review({ words: { source: 1000, imported: 990, match: false } })} onApply={() => undefined} onCancel={() => undefined} />));
    expect(host.querySelector('.import-words.bad')!.textContent).toContain('1,000 in the Word file, 990 imported');
  });

  it('countsFor starts from the review’s own counts', () => {
    const f = file();
    expect(countsFor(f, {})).toEqual({ chapters: 5, scenes: 2 });
    expect(countsFor(f, { c12: true, g14: true })).toEqual({ chapters: 6, scenes: 3 });
  });
});

describe('ImportBusy', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  it('stays hidden for a quick read and shows a progress bar for a slow one', () => {
    act(() => root.render(<ImportBusy verb="Reading" progress={null} />));
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
    act(() => void vi.advanceTimersByTime(300));
    const bar = host.querySelector('[role="progressbar"]')!;
    expect(bar).not.toBeNull();
    expect(bar.classList.contains('indeterminate')).toBe(true);
    act(() => root.render(<ImportBusy verb="Reading" progress={{ name: 'Story.docx', index: 1, total: 2, fraction: 0.4 }} />));
    expect(host.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('40');
    expect(host.textContent).toContain('Reading Story.docx (1 of 2)');
  });

  it('shows at once when progress arrives, because the read is already slow', () => {
    act(() => root.render(<ImportBusy verb="Importing" progress={{ name: 'Big.docx', index: 1, total: 1, fraction: 0.2 }} />));
    expect(host.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('20');
  });
});

describe('the import flow in the workspace', () => {
  let api: FakeApi;
  let ws: Workspace;
  beforeEach(async () => {
    api = new FakeApi('/proj');
    api.add('Story.md', '# One\ntext\n');
    ws = new Workspace(api, { draftDelayMs: 5, sessionDelayMs: 5 });
    await ws.openPath('/proj');
  });

  it('imports straight away when nothing is doubtful', async () => {
    api.importReview = review({ ask: [] });
    expect(await ws.importDocx('/proj')).toBe(true);
    expect(api.importApplied).toEqual([{}]);
    expect(ws.getState().importing).toBeNull();
    expect(ws.getState().notice).toMatch(/Imported Story\.md\. The import report is Story - Import report\.md/);
  });

  it('asks first when something is doubtful, and imports with what was decided', async () => {
    api.importReview = review();
    expect(await ws.importDocx('/proj')).toBe(false);
    expect(api.importApplied).toEqual([]);
    expect(ws.getState().importing?.stage).toBe('review');
    expect(await ws.applyImport('/proj', { '/in/Story.docx': { c12: true } })).toBe(true);
    expect(api.importApplied).toEqual([{ '/in/Story.docx': { c12: true } }]);
    expect(ws.getState().importing).toBeNull();
  });

  it('a cancelled picker or a cancelled review imports nothing', async () => {
    api.importReview = null;
    expect(await ws.importDocx('/proj')).toBe(false);
    expect(ws.getState().importing).toBeNull();
    api.importReview = review();
    await ws.importDocx('/proj');
    ws.cancelImport();
    expect(ws.getState().importing).toBeNull();
    expect(api.importApplied).toEqual([]);
  });
});
