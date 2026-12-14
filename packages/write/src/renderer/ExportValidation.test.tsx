// @vitest-environment jsdom
// The Export step's checks block drawn for real: what EPUBCheck found (or that it did not run), the pack's age, each problem with a working fix.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ExportResult, ExportValidation } from '../shared/api';
import { ExportOutcome } from './ExportDialog';
import { fixFor } from './problemFixes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const result = (validation: ExportValidation): ExportResult => ({ ok: true, errors: [], warnings: [], outputs: [{ kind: 'epub', path: '/x/Book.epub', bytes: 1000, warnings: [], validation }] });
const show = (v: ExportValidation) => act(() => root.render(<ExportOutcome result={result(v)} fixes={(m) => (fixFor(m) ? <button className="fix">{fixFor(m)!.label}</button> : null)} />));
const text = () => host.textContent ?? '';

describe('the checks on the Export step', () => {
  it('lists EPUBCheck’s errors with the chapter and a button to go to it', () => {
    show({
      epubcheck: { status: 'ran', version: '5.4.0', errors: 1, warnings: 0 },
      problems: [{ source: 'epubcheck', ruleId: 'epubcheck.RSC-005', grade: 'error', what: 'Element "p" not allowed here.', location: 'OEBPS/text/chapter2.xhtml:12', chapter: 'Chapter 2: Two' }]
    });
    expect(host.querySelector('[data-check="epubcheck"]')!.textContent).toContain('EPUBCheck 5.4.0: 1 error, 0 warnings.');
    expect(text()).toContain('EPUBCheck found a problem in “Chapter 2: Two”: Element "p" not allowed here.');
    expect([...host.querySelectorAll('.fix')].map((b) => b.textContent)).toContain('Go to the chapter');
  });
  it('says when EPUBCheck could not run, as a warning, never as passed', () => {
    show({ epubcheck: { status: 'not run', reason: 'it did not finish in 120 seconds' }, problems: [] });
    const line = host.querySelector('[data-check="epubcheck"]')!;
    expect(line.textContent).toContain('EPUBCheck could not run: it did not finish in 120 seconds');
    expect(line.textContent).toContain('has not been checked');
    expect(line.textContent).not.toMatch(/✓|no errors/i);
    expect(line.className).toContain('warn-text');
  });
  it('says a clean run was clean, and that a store pack’s limits are not verified', () => {
    show({ epubcheck: { status: 'ran', version: '5.4.0', errors: 0, warnings: 0 }, pack: { id: 'kobo-ebook', title: 'Kobo Writing Life', verified: '' }, problems: [] });
    expect(text()).toContain('EPUBCheck 5.4.0: no errors or warnings.');
    expect(host.querySelector('[data-check="pack"]')!.textContent).toContain('have not been read from the store’s own pages');
  });
  it('shows a print file’s checks without an EPUBCheck line', () => {
    show({ epubcheck: { status: 'not applicable' }, problems: [{ source: 'print', ruleId: 'print.fonts', grade: 'warning', what: 'Whether the fonts are embedded could not be checked, so this check did not run.', location: 'P' }] });
    expect(host.querySelector('[data-check="epubcheck"]')).toBeNull();
    expect(text()).toContain('Whether the fonts are embedded could not be checked');
  });
});
