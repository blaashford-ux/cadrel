// @vitest-environment jsdom
// The Art and Preflight pages drawn for real (React in jsdom) over a stand-in bridge: what a person sees, what they are offered, and which calls their clicks make.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ArtState, AssetView, PreflightRunView, PreflightState } from '../src/shared/api';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scopeListeners: ((s: unknown) => void)[] = [];
const scopeOf = (project: string | null, book: string | null = null) => ({ project, book, projectName: project && 'Dragon Rider', bookName: book && 'Book Four', bookImplied: false, links: [], hidden: [] });
const bridge = {
  vault: { remove: vi.fn(async () => undefined) },
  art: { state: vi.fn(), asset: vi.fn(), brief: vi.fn(), call: vi.fn(), preview: vi.fn(), exportVersion: vi.fn() },
  preflight: { state: vi.fn(), run: vi.fn(), get: vi.fn(), waive: vi.fn(), checks: vi.fn(), checkCall: vi.fn() },
  cover: { context: vi.fn(), open: vi.fn(), image: vi.fn(), importPicture: vi.fn(), save: vi.fn(), duplicateAsset: vi.fn(), fonts: vi.fn() },
  scope: { get: vi.fn(async () => scopeOf('s')), onChange: (f: (s: unknown) => void) => void scopeListeners.push(f), set: vi.fn(), openMenu: vi.fn() }
};
let ArtPage: typeof import('../src/renderer/Art').ArtPage;
let PreflightPage: typeof import('../src/renderer/Preflight').PreflightPage;
let root: Root;
let host: HTMLElement;
const changeScope = async (project: string | null, book: string | null = null) => act(async () => scopeListeners.forEach((f) => f(scopeOf(project, book))));

beforeAll(async () => {
  (window as unknown as { cadrel: unknown }).cadrel = bridge;
  ArtPage = (await import('../src/renderer/Art')).ArtPage;
  PreflightPage = (await import('../src/renderer/Preflight')).PreflightPage;
});
beforeEach(() => {
  for (const m of [...Object.values(bridge.art), ...Object.values(bridge.preflight), ...Object.values(bridge.cover)]) m.mockReset();
  bridge.cover.context.mockResolvedValue({ available: false, reason: 'No designer in this test.' });
  bridge.cover.fonts.mockResolvedValue([]);
  bridge.preflight.checks.mockResolvedValue({ available: false, reason: 'No checks in this test.' });
  bridge.art.preview.mockResolvedValue({ kind: 'none', reason: 'No picture in this test.' });
  scopeListeners.forEach((f) => f(scopeOf('s')));
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const click = async (el: Element | null | undefined) => {
  expect(el, 'the control is there').toBeTruthy();
  await act(async () => (el as HTMLElement).click());
};
const byText = (text: string | RegExp, tag = 'button') => [...host.querySelectorAll(tag)].find((e) => (typeof text === 'string' ? e.textContent === text : text.test(e.textContent ?? '')));
const type = async (el: Element | null, value: string) => {
  const input = el as HTMLInputElement | HTMLTextAreaElement;
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const T = '2026-11-19T10:00:00.000Z';
const licence = (o: object = {}) => ({ kind: '', licensor: '', ref: '', expires: null, territory: '', creditLine: '', fileId: null, ...o });
const asset = (o: object = {}) => ({ id: 'a1', projectId: 'b4', fileId: 'cov', kind: 'cover', name: 'Cover', channel: '', state: 'approved', licence: licence(), createdAt: T, createdBy: 'art', updatedAt: T, projectName: 'Book Four', path: 'Book Four/Art/cover.psd', latestVersion: 3, approved: [{ version: 2, hash: 'h2', at: T, byName: 'Ada' }], approvedNow: 2, licenceDaysLeft: null, licenceExpired: false, needUpdate: 0, uses: 1, openFeedback: 0, newerThanApproved: true, ...o });
const may = (o: object = {}) => ({ read: true, write: true, comment: true, approve: true, manage: true, brief: true, ...o });
const state = (o: object = {}): ArtState => ({ available: true, me: 'ann', project: { id: 's', name: 'Dragon Rider' }, may: may(), assets: [asset()], briefs: [], candidates: [], licencesDue: [], deleted: [], retired: [], ...o }) as never;
const drawArt = async (s: ArtState) => {
  bridge.art.state.mockResolvedValue(s);
  await act(async () => root.render(<ArtPage studio={null} />));
  await act(async () => undefined);
};

describe('the Art page and the Cover Designer', () => {
  const ctx = (o: object = {}) => ({ available: true, project: { id: 's', name: 'Dragon Rider' }, may: { write: true }, pictures: [], designs: [{ fileId: 'd1', path: 'Art/Front.cadrel-cover.json', imagePath: 'Book Four/Art/cover.psd', version: 2, name: 'Front' }], fields: { title: '', series: 'Dragon Rider', author: '' }, ...o });
  it('has Create asset with Cover under it, and eBook and Paperback under that, and each opens the designer for that kind', async () => {
    bridge.cover.context.mockResolvedValue(ctx());
    await drawArt(state());
    await click(byText(/^Create asset/));
    expect([...host.querySelectorAll('[role=menuitem]')].map((e) => e.textContent!.trim())).toEqual(['Cover ▸']);
    await click(byText(/^Cover/));
    await click(byText(/^Paperback/));
    await click(byText('Blank'));
    expect(host.querySelector('[aria-label="Cover Designer"]')).toBeTruthy();
    expect(host.textContent).toContain('Paperback wrap');
    expect(host.textContent).toContain('Dragon Rider');
    // back to Art
    await click(byText(/Back to Art/));
    expect(host.querySelector('[aria-label="Cover Designer"]')).toBeNull();
    expect(host.textContent).toContain('Assets (1)');
  });
  it('stays open, with its work, when the page reloads and the context cannot be read for a moment', async () => {
    bridge.cover.context.mockResolvedValue(ctx());
    await drawArt(state());
    await click(byText(/^Create asset/));
    await click(byText(/^Cover/));
    await click(byText('eBook'));
    await click(byText('Add a title'));
    // the Studio refreshes: the cover context is refused once, then unavailable once, then fine again
    bridge.cover.context.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce({ available: false, reason: 'later' });
    for (let i = 0; i < 3; i++) await changeScope('s', 'b4');
    await act(async () => undefined);
    expect(host.querySelector('[aria-label="Cover Designer"]')).toBeTruthy();
    expect([...host.querySelectorAll('.cv-layers li .cv-pick')].map((b) => b.textContent!.trim().replace(/^\S+\s/, ''))).toEqual(['Title']); // not closed, not restarted empty
  });
  it('offers to resume unsaved cover work kept from before', async () => {
    try { localStorage.clear(); localStorage.setItem('cadrel.cover.draft.s.new-ebook', JSON.stringify({ v: 1, kind: 'ebook', designPath: null, name: 'Front', design: JSON.stringify({ format: 1, kind: 'ebook', layers: [{ id: 't1', type: 'text', name: 'Kept', text: 'Kept' }] }), at: Date.parse('2026-11-30T10:00:00Z') })); } catch { /* none */ }
    bridge.cover.context.mockResolvedValue(ctx());
    await drawArt(state());
    expect(host.textContent).toContain('Unsaved cover work');
    await click(byText('Resume'));
    expect(host.querySelector('.cv-layers')!.textContent).toContain('Kept');
    await click(byText(/Back to Art/));
    await click(byText('Leave without saving'));
    expect(host.textContent).not.toContain('Unsaved cover work');
  });
  it('is not offered to a role that may not write, nor when the designer is not available', async () => {
    bridge.cover.context.mockResolvedValue(ctx({ may: { write: false } }));
    await drawArt(state());
    expect(byText(/^Create asset/)).toBeUndefined();
    await act(async () => root.render(<div />));
    bridge.cover.context.mockResolvedValue({ available: false, reason: 'No.' });
    await drawArt(state());
    expect(byText(/^Create asset/)).toBeUndefined();
  });
  it('shows Edit design on a cover that has a design, in the list and on its page, and opens it', async () => {
    bridge.cover.context.mockResolvedValue(ctx());
    bridge.cover.open.mockResolvedValue({ text: JSON.stringify({ format: 1, kind: 'ebook', layers: [] }), path: 'Art/Front.cadrel-cover.json', fileId: 'd1', version: 2, assetId: 'a1', pictures: [] });
    await drawArt(state());
    await click(byText('Edit design'));
    await act(async () => undefined);
    expect(bridge.cover.open).toHaveBeenCalledWith('Art/Front.cadrel-cover.json');
    expect(host.querySelector('.cv-title')!.textContent).toBe('Front');
  });
  it('exports an asset from the list (its latest version) and from its page (the version shown)', async () => {
    bridge.cover.context.mockResolvedValue(ctx({ designs: [] }));
    bridge.art.exportVersion.mockResolvedValue(true);
    const view: AssetView = { available: true, asset: asset() as never, may: may() as never, versions: [{ n: 3, hash: 'h3', at: T, byName: 'Artie', comment: '', approved: false }, { n: 2, hash: 'h2', at: T, byName: 'Artie', comment: '', approved: true }], approvals: [], uses: [], fileUses: [], replacements: [], feedback: [] };
    bridge.art.asset.mockResolvedValue(view);
    await drawArt(state());
    await click(byText('Export…'));
    expect(bridge.art.exportVersion).toHaveBeenCalledWith(asset().fileId, asset().latestVersion);
    await click(byText('Cover'));
    await act(async () => undefined);
    await click(byText(/^Export version \d+…$/));
    expect(bridge.art.exportVersion).toHaveBeenLastCalledWith(asset().fileId, 3);
  });
  it('duplicates an asset under a name you can change, and opens the copy', async () => {
    bridge.cover.context.mockResolvedValue(ctx());
    bridge.cover.duplicateAsset.mockResolvedValue({ assetId: 'a2', path: 'Book Four/Art/Cover copy.psd', licenceCopied: true });
    bridge.art.asset.mockResolvedValue({ available: true, asset: asset({ id: 'a2', name: 'Cover copy' }), may: may(), versions: [], approvals: [], uses: [], fileUses: [], replacements: [], feedback: [] } as never);
    await drawArt(state());
    await click(byText('Duplicate…'));
    expect((host.querySelector('[aria-label="Name of the copy"]') as HTMLInputElement).value).toBe('Cover copy');
    await click(byText('Duplicate'));
    await act(async () => undefined);
    expect(bridge.cover.duplicateAsset).toHaveBeenCalledWith('a1', 'Cover copy');
    expect(bridge.art.asset).toHaveBeenLastCalledWith('a2');
    // not offered to someone who may only look
    await act(async () => root.render(<div />));
    await drawArt(state({ may: may({ write: false }) }));
    expect(byText('Duplicate…')).toBeUndefined();
  });
  it('does not show Edit design on a cover with no design', async () => {
    bridge.cover.context.mockResolvedValue(ctx({ designs: [] }));
    await drawArt(state());
    expect(byText('Edit design')).toBeUndefined();
  });
});

describe('the Art page', () => {
  it('shows the assets of the project in view, with the approved version, a newer one that is not approved, and the licence', async () => {
    await drawArt(state({ assets: [asset({ licenceDaysLeft: 12, licence: licence({ expires: '2026-12-01' }) })], licencesDue: [{ assetId: 'a1', name: 'Cover', days: 12 }] }));
    expect(bridge.art.state).toHaveBeenLastCalledWith('s');
    const t = host.textContent!;
    expect(t).toContain('Cover');
    expect(t).toContain('version 2 approved');
    expect(t).toContain('newer version not approved');
    expect(t).toContain('Licence runs out in 12 days');
    expect(t).toContain('1 licence to renew');
  });

  it('deletes the ticked assets together, without asking when nothing would be missed', async () => {
    const quiet = (o: object) => asset({ state: 'draft', uses: 0, approvedNow: null, approved: [], ...o });
    bridge.art.call.mockResolvedValue(undefined);
    await drawArt(state({ assets: [quiet({}), quiet({ id: 'a2', name: 'Back', fileId: 'c2', path: 'Book Four/Art/back.png' })] }));
    await click(host.querySelector('[aria-label="Select all assets"]') as HTMLElement);
    await click(byText('Delete 2 assets'));
    await act(async () => undefined);
    expect(bridge.art.call.mock.calls.filter((c) => c[0] === 'delete').map((c) => c[1])).toEqual(['a1', 'a2']);
  });

  it('follows the book in view, and a change of project, without asking which', async () => {
    await drawArt(state());
    await changeScope('s', 'b4');
    expect(bridge.art.state).toHaveBeenLastCalledWith('b4');
    await changeScope('other');
    expect(bridge.art.state).toHaveBeenLastCalledWith('other');
  });

  it('offers only this project’s files to add, picks a lone one, and adds it as the chosen kind', async () => {
    bridge.art.call.mockResolvedValue({});
    await drawArt(state({ assets: [], candidates: [{ fileId: 'jpg', path: 'Book Four/Art/cover-b.jpg', version: 1 }] }));
    expect(host.querySelector('select[aria-label="File"]')).toBeNull(); // one file: no choice to make
    expect(host.textContent).toContain('Book Four/Art/cover-b.jpg');
    await click(byText('Add as an asset'));
    expect(bridge.art.call).toHaveBeenCalledWith('create', { projectId: 's', fileId: 'jpg', kind: 'cover' });
    await act(async () => root.render(<div />));
    await drawArt(state({ assets: [], candidates: [{ fileId: 'a', path: 'A.jpg', version: 1 }, { fileId: 'b', path: 'B.jpg', version: 1 }] }));
    expect(host.querySelector('select[aria-label="File"]')).toBeTruthy();
    expect((byText('Add as an asset') as HTMLButtonElement).disabled).toBe(true);
  });

  it('someone who may only read is offered no way to add, approve or write a brief', async () => {
    await drawArt(state({ may: may({ write: false, approve: false, manage: false, brief: false, comment: false }), candidates: [{ fileId: 'j', path: 'x.jpg', version: 1 }] }));
    expect(byText('Add as an asset')).toBeUndefined();
    await click(byText(/Briefs and concepts/));
    expect(host.querySelector('form[aria-label="New brief"]')).toBeNull();
  });

  it('an asset opens with its versions; an approver approves one exact version, and the unapproved one is the one offered', async () => {
    bridge.art.call.mockResolvedValue({});
    const view: AssetView = {
      available: true, asset: asset() as never, may: may() as never,
      versions: [{ n: 3, hash: 'h3', at: T, byName: 'Artie', comment: 'Recoloured', approved: false }, { n: 2, hash: 'h2', at: T, byName: 'Artie', comment: '', approved: true }],
      approvals: [], uses: [], fileUses: [], replacements: [], feedback: []
    };
    bridge.art.asset.mockResolvedValue(view);
    await drawArt(state());
    await click(byText('Cover'));
    await act(async () => undefined);
    expect(host.textContent).toContain('Version 3');
    expect(byText('Approve version 2')).toBeUndefined(); // already approved
    await click(byText('Approve version 3'));
    expect(bridge.art.call).toHaveBeenCalledWith('approve', 'a1', 3);
    expect(byText('Take back approval of version 2')).toBeTruthy();
  });

  it('taking an approval back needs a reason', async () => {
    bridge.art.call.mockResolvedValue({});
    bridge.art.asset.mockResolvedValue({ available: true, asset: asset() as never, may: may() as never, versions: [{ n: 2, hash: 'h2', at: T, byName: 'Artie', comment: '', approved: true }], approvals: [], uses: [], fileUses: [], replacements: [], feedback: [] } satisfies AssetView);
    await drawArt(state());
    await click(byText('Cover'));
    await act(async () => undefined);
    await click(byText('Take back approval of version 2'));
    expect((byText('Take it back') as HTMLButtonElement).disabled).toBe(true);
    await type(host.querySelector('input[aria-label="Why"]'), 'Wrong trim.');
    await click(byText('Take it back'));
    expect(bridge.art.call).toHaveBeenCalledWith('revoke', 'a1', 2, 'Wrong trim.');
  });

  it('a refusal comes back in the Studio’s own words', async () => {
    bridge.art.call.mockRejectedValue(new Error("Error invoking remote method 'shell:art:call': Error: The licence ran out on 2026-01-01, so a new version cannot be approved until it is renewed."));
    bridge.art.asset.mockResolvedValue({ available: true, asset: asset() as never, may: may() as never, versions: [{ n: 3, hash: 'h3', at: T, byName: 'A', comment: '', approved: false }], approvals: [], uses: [], fileUses: [], replacements: [], feedback: [] } satisfies AssetView);
    await drawArt(state());
    await click(byText('Cover'));
    await act(async () => undefined);
    await click(byText('Approve version 3'));
    expect(host.querySelector('[role="alert"]')!.textContent).toBe('The licence ran out on 2026-01-01, so a new version cannot be approved until it is renewed.');
  });
});

// ---- Preflight ---------------------------------------------------------------------------------------------------------------------

const pack = (o: object = {}) => ({ id: 'kdp-ebook', title: 'Amazon KDP, Kindle eBook', version: '1', verified: '2026-11-19', ageMonths: 1, sources: [{ rule: 'cover', url: 'https://kdp.amazon.com/x', read: '2026-11-19' }], notChecked: ['Print interiors'], ...o });
const run = (o: object = {}) => ({ id: 'r1', projectId: 'b4', editionId: 'e1', fileId: 'epub', fileVersion: 2, fileHash: 'h', coverAssetId: 'a1', coverVersion: 2, metadataHash: '', packId: 'kdp-ebook', packVersion: '1', packVerified: '2026-11-19', runBy: 'ann', at: T, errors: 1, warnings: 0, suggestions: 0, notChecked: ['Print interiors'], ready: false, ...o });
const result = (o: object = {}) => ({ seq: 1, ruleId: 'cover.size', grade: 'error', what: 'The cover is too small to be accepted.', location: 'OEBPS/cover.jpg', measured: '400 × 450 pixels', expected: 'at least 500 pixels on the longest side', state: 'open', waivedBy: null, waivedReason: null, waivedAt: null, carried: false, ...o });
const runView = (o: object = {}, r: object = {}): PreflightRunView => ({ available: true, run: run(o) as never, results: [result(r)] as never, path: 'Book Four/Exports/book.epub', editionLabel: 'Dragon Rider, ebook', pack: pack() as never, may: { run: true }, byName: 'you', coverPath: 'Cover', epubcheck: 'not installed' });
const pstate = (o: object = {}): PreflightState => ({ available: true, me: 'ann', project: { id: 's', name: 'Dragon Rider' }, may: { read: true, run: true }, files: [{ fileId: 'epub', path: 'Book Four/Exports/book.epub', version: 2, latest: null }], editions: [{ id: 'e1', label: 'Dragon Rider, ebook', bookTitle: 'Dragon Rider', projectId: 'b4' }], pack: pack() as never, packs: [(o as { pack?: unknown }).pack ?? pack()], epubcheck: false, ...o }) as never;
const drawPre = async (s: PreflightState) => {
  bridge.preflight.state.mockResolvedValue(s);
  await act(async () => root.render(<PreflightPage studio={null} />));
  await act(async () => undefined);
};

describe('the Preflight page', () => {
  it('offers the one EPUB and the one edition without asking, runs, and shows each result with what was measured and expected, worst first', async () => {
    bridge.preflight.run.mockResolvedValue(runView());
    await drawPre(pstate());
    expect(bridge.preflight.state).toHaveBeenLastCalledWith('s');
    expect(host.querySelector('select')).toBeNull();
    await click(byText('Run Preflight'));
    expect(bridge.preflight.run).toHaveBeenCalledWith('epub', 'e1', 'kdp-ebook');
    const t = host.textContent!;
    expect(t).toContain('Not ready: 1 error');
    expect(t).toContain('The cover is too small to be accepted.');
    expect(t).toContain('Found: 400 × 450 pixels.');
    expect(t).toContain('Expected: at least 500 pixels on the longest side.');
    expect(t).toContain('OEBPS/cover.jpg');
    expect(t).toContain('Errors');
  });

  it('offers the store’s rules, says a store’s limits were never read from its pages, and runs against the one chosen (F7)', async () => {
    bridge.preflight.run.mockResolvedValue(runView());
    const apple = pack({ id: 'apple-ebook', title: 'Apple Books', verified: '', ageMonths: null, sources: [{ rule: 'cover', url: '', read: '', note: 'not read' }] });
    await drawPre(pstate({ packs: [pack(), apple] }));
    const sel = host.querySelector('select[aria-label="Store rules"]') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Amazon KDP, Kindle eBook', 'Apple Books (limits not verified)']);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, 'apple-ebook');
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(host.textContent).toContain('Apple Books');
    expect(host.textContent).toContain('The limits have not been read from the retailer’s pages.');
    await click(byText('Run Preflight'));
    expect(bridge.preflight.run).toHaveBeenCalledWith('epub', 'e1', 'apple-ebook');
  });

  it('says when EPUBCheck did not run, and what that is not (F7)', async () => {
    bridge.preflight.run.mockResolvedValue(runView({}, { ruleId: 'epubcheck.notrun', grade: 'warning', what: 'EPUBCheck did not run, so the EPUB has not been checked by the standard validator.', measured: 'EPUBCheck is not bundled with this build' }));
    await drawPre(pstate());
    await click(byText('Run Preflight'));
    const t = host.textContent!;
    expect(t).toContain('EPUBCheck did not run, so its checks are not in this result');
    expect(t).toContain('which is not the same as it passing');
  });

  it('a waiver needs a reason and sends it; a waived result shows its reason, and where it was carried from', async () => {
    bridge.preflight.run.mockResolvedValue(runView());
    bridge.preflight.waive.mockResolvedValue(runView({ errors: 0, ready: true }, { state: 'waived', waivedReason: 'Fine for a box set.', carried: false }));
    await drawPre(pstate());
    await click(byText('Run Preflight'));
    await click(byText('Waive…'));
    expect((byText('Waive it') as HTMLButtonElement).disabled).toBe(true);
    await type(host.querySelector('input[aria-label="Reason to waive"]'), 'Fine for a box set.');
    await click(byText('Waive it'));
    expect(bridge.preflight.waive).toHaveBeenCalledWith('r1', 1, 'Fine for a box set.');
    expect(host.textContent).toContain('Fine for a box set.');
    expect(host.textContent).toContain('No errors');
  });

  it('the earlier run on the file is shown at once, and a rerun is offered as "Check again"', async () => {
    bridge.preflight.get.mockResolvedValue(runView());
    await drawPre(pstate({ files: [{ fileId: 'epub', path: 'Book Four/Exports/book.epub', version: 2, latest: run() }] }));
    await act(async () => undefined);
    expect(bridge.preflight.get).toHaveBeenCalledWith('r1');
    expect(host.textContent).toContain('Not ready: 1 error');
    expect(byText('Check again')).toBeTruthy();
  });

  it('says how old the rules are, warns when they are old, and lists what it does not check', async () => {
    await drawPre(pstate());
    expect(host.textContent).toContain('1 month ago');
    expect(host.textContent).not.toContain('check the retailer’s own pages');
    await act(async () => root.render(<div />));
    await drawPre(pstate({ pack: pack({ ageMonths: 8 }) }));
    expect(host.textContent).toContain('check the retailer’s own pages before relying on a result');
    expect(host.textContent).toContain('Print interiors');
  });

  it('a person who may read but not run sees results and no run button; with no EPUB it says so; it follows the project in view', async () => {
    await drawPre(pstate({ may: { read: true, run: false } }));
    expect(byText('Run Preflight')).toBeUndefined();
    expect(host.textContent).toContain('may read Preflight but not run it');
    await act(async () => root.render(<div />));
    await drawPre(pstate({ files: [], editions: [] }));
    expect(host.textContent).toContain('There is no EPUB in Dragon Rider yet');
    await changeScope('s', 'b4');
    expect(bridge.preflight.state).toHaveBeenLastCalledWith('b4');
  });

  it('with several EPUBs, the person chooses; with none chosen it cannot run', async () => {
    await drawPre(pstate({ files: [{ fileId: 'a', path: 'A.epub', version: 1, latest: null }, { fileId: 'b', path: 'B.epub', version: 1, latest: run({ errors: 2 }) }] }));
    expect(host.querySelector('select[aria-label="EPUB"]')).toBeTruthy();
    expect((byText('Run Preflight') as HTMLButtonElement).disabled).toBe(true);
    expect(host.textContent).toContain('2 errors');
  });
});

const choose = async (el: Element | null, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    el!.dispatchEvent(new Event('change', { bubbles: true }));
  });
};

describe('the Studio’s own Preflight checks', () => {
  const check = (o: object = {}) => ({ id: 'c1', key: 'community_links', name: 'Community links', description: 'Link your community.', rule: { type: 'link_host', hosts: ['discord', 'patreon.com'] }, grade: 'warning', enabled: true, shipped: true, archived: false, updatedAt: T, updatedBy: 'x', ...o });
  const withChecks = (checks: object[], manage = true) => bridge.preflight.checks.mockResolvedValue({ available: true, checks, may: { manage } });

  it('lists the checks with what each looks for; a manager switches one off, edits one and adds one', async () => {
    withChecks([check(), check({ id: 'c2', key: 'posts', name: 'Preorder posts', shipped: false, rule: { type: 'manual' }, grade: 'suggestion' })]);
    bridge.preflight.checkCall.mockResolvedValue({});
    await drawPre(pstate());
    const t = host.textContent!;
    expect(t).toContain('Community links');
    expect(t).toContain('A link to discord, patreon.com');
    expect(t).toContain('Marked done by a person');
    await click(host.querySelector('button[aria-label="Switch off Community links"]'));
    expect(bridge.preflight.checkCall).toHaveBeenCalledWith('update', 'c1', { enabled: false });
    await click(host.querySelector('button[aria-label="Edit Community links"]'));
    await type(host.querySelector('input[aria-label="Link addresses"]'), 'discord, kit.com');
    await click(byText('Save the check'));
    expect(bridge.preflight.checkCall).toHaveBeenCalledWith('update', 'c1', { name: 'Community links', description: 'Link your community.', grade: 'warning', rule: { type: 'link_host', hosts: ['discord', 'kit.com'] } });
    await click(byText('Add a check'));
    await type(host.querySelector('input[aria-label="Check name"]'), 'Has a blurb');
    await choose(host.querySelector('select[aria-label="Check kind"]'), 'book_field');
    await choose(host.querySelector('select[aria-label="Catalogue field"]'), 'blurb');
    await click(byText('Add the check'));
    expect(bridge.preflight.checkCall).toHaveBeenCalledWith('create', { name: 'Has a blurb', description: '', grade: 'warning', rule: { type: 'book_field', field: 'blurb' } });
    await click(host.querySelector('button[aria-label="Remove Preorder posts"]'));
    await act(async () => { [...document.querySelectorAll<HTMLButtonElement>('.cd-dialog button')].at(-1)!.click(); await new Promise((r) => setTimeout(r, 10)); });
    expect(bridge.preflight.checkCall).toHaveBeenCalledWith('archive', 'c2');
  });

  it('a reader sees the checks and cannot change them', async () => {
    withChecks([check()], false);
    await drawPre(pstate());
    expect(host.textContent).toContain('Community links');
    expect(host.querySelector('button[aria-label="Edit Community links"]')).toBeNull();
    expect(byText('Add a check')).toBeUndefined();
  });

  it('a manual check in a run is cleared with one click, recorded as done', async () => {
    withChecks([]);
    bridge.preflight.run.mockResolvedValue(runView({ errors: 0, suggestions: 1, ready: true }, { ruleId: 'custom.posts', grade: 'suggestion', what: 'Preorder posts are scheduled.', location: '', measured: 'not confirmed yet', expected: 'someone marks it done' }));
    bridge.preflight.waive.mockResolvedValue(runView({ errors: 0, ready: true }, { ruleId: 'custom.posts', grade: 'suggestion', state: 'waived', waivedReason: 'Done' }));
    await drawPre(pstate());
    await click(byText('Run Preflight'));
    await click(byText('Mark done'));
    expect(bridge.preflight.waive).toHaveBeenCalledWith('r1', 1, 'Done');
    expect(host.textContent).toContain('done');
  });
});
