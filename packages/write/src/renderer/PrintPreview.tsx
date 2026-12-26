import { useEffect, useMemo, useRef, useState } from 'react';
import { Toolbar } from '@cadrel/ui';
import type { Edition } from '../shared/export/editions';
import { isPrint } from '../shared/export/editions';
import { applyEditions } from '../shared/export/applyEditions';
import type { BookDetails, PrintTweak } from '../shared/export/model';
import { applyProblemFix, removeTweak } from '../shared/export/printFixes';
import { TWEAK_LABEL } from '../shared/export/printTweaks';
import type { PrintProblem } from '../shared/export/printProblems';
import type { OutlineChapter, PageBlock } from '../shared/export/structure';
import { BlockBar, editInWrite, pick, reselect, StructurePanel, type Picked } from './previewNav';

type Result = { pages: number; problems: PrintProblem[]; staleTweaks: PrintTweak[]; errors: string[]; mode?: 'draft' | 'proof'; where?: Record<string, number>; outline?: OutlineChapter[] };

/** How long the settings must stay still before the draft is followed by the proof. */
export const PROOF_AFTER_MS = 1500;

/** The pages a spread shows: the first page alone on the right, then pairs (left, right). */
export const spreadPages = (s: number): number[] => (s === 0 ? [1] : [2 * s, 2 * s + 1]);
/** The pages one layout takes pictures of for a spread: the first page, and the spreads two either side (the most one request may ask for is 12). */
export const capturePages = (s: number): number[] => {
  const all = new Set<number>([1]);
  for (let i = Math.max(0, s - 2); i <= s + 2; i++) spreadPages(i).forEach((p) => all.add(p));
  return [...all].sort((a, b) => a - b);
};
export const spreadOf = (page: number): number => Math.floor(page / 2);

/**
 * The print preview: facing spreads of the real print layout (the PDF's own), the problem pages with a fix for each, and the print tweaks.
 * The first spreads appear as soon as their chapters are laid out; the rest of the book finishes in the background.
 */
export function PrintPreview({ file, details, editions, edit, edition, onEdition }: { file: string; details: BookDetails; editions: Edition[]; edit(fn: (d: BookDetails) => void): void; edition: string | null; onEdition(id: string): void }) {
  const printEditions = editions.filter((e) => isPrint(e.kind));
  const chosen = printEditions.find((e) => e.id === edition) ?? printEditions[0] ?? null;
  const [spread, setSpread] = useState(0);
  const [images, setImages] = useState<Map<number, string>>(new Map());
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  // a change shows a draft (one layout pass, no checks); once nothing has changed for a moment the proof (the PDF's own layout, with every check) follows
  const [proofKey, setProofKey] = useState('');
  const [shownMode, setShownMode] = useState<'draft' | 'proof'>('draft');
  const [blocks, setBlocks] = useState<Map<number, PageBlock[]>>(new Map());
  const [sel, setSel] = useState<Picked | null>(null);
  const [structure, setStructure] = useState(false);
  // what the layout depends on: the Book's details (as the chosen edition would print them) and which spread is wanted
  const forPrint = useMemo(() => {
    const d = structuredClone(details);
    if (chosen) applyEditions(d, [chosen]);
    return d;
  }, [details, chosen]);
  const key = useMemo(() => JSON.stringify(forPrint.export) + forPrint.title + forPrint.author, [forPrint]);
  // the pictures taken in one layout: the first page and the spreads around this one, so turning a few pages needs no new layout
  const wanted = useMemo(() => capturePages(spread), [spread]);
  // the pictures (and the page count) already made, and for which layout: turning to a page that is among them lays nothing out again
  const cache = useRef<{ tag: string; images: Map<number, string>; blocks: Map<number, PageBlock[]> }>({ tag: '', images: new Map(), blocks: new Map() });
  const done = useRef<{ tag: string; pages: number }>({ tag: '', pages: 0 });

  useEffect(() => {
    const api = window.cadrelWrite.printPreview;
    if (!api || !chosen) return;
    const mode: 'draft' | 'proof' = proofKey === key ? 'proof' : 'draft';
    const tag = `${chosen.id}|${mode}|${key}`;
    // already laid out like this, with the pages of this spread: nothing to do
    if (done.current.tag === tag && spreadPages(spread).every((n) => n > done.current.pages || cache.current.images.has(n))) return;
    const n = ++seq.current;
    setBusy(true);
    const t = setTimeout(() => {
      // the same layout asked for more pages keeps the pictures it has; a changed layout starts again
      const same = cache.current.tag === tag;
      const fresh = new Map<number, string>(same ? cache.current.images : []);
      const freshBlocks = new Map<number, PageBlock[]>(same ? cache.current.blocks : []);
      api(file, forPrint, wanted, chosen.id, (page, url, bl) => {
        if (n !== seq.current) return;
        fresh.set(page, url);
        freshBlocks.set(page, bl ?? []);
        cache.current = { tag, images: fresh, blocks: freshBlocks };
        setImages(new Map(fresh));
        setBlocks(new Map(freshBlocks));
      }, mode).then(
        (r) => {
          if (n !== seq.current) return;
          done.current = { tag, pages: r.pages };
          setResult(r);
          setShownMode(mode);
          setError(r.errors.join(' ') || null);
          setBusy(false);
        },
        (e) => n === seq.current && (setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)), setBusy(false))
      );
    }, 500);
    return () => clearTimeout(t);
  }, [file, key, spread, chosen?.id, proofKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // once nothing has changed for a moment, the draft is followed by the proof (also after turning pages, which must not cancel it)
  useEffect(() => {
    if (busy || shownMode !== 'draft' || proofKey === key) return;
    const t = setTimeout(() => setProofKey(key), PROOF_AFTER_MS);
    return () => clearTimeout(t);
  }, [busy, shownMode, key, proofKey]);

  if (!chosen) return <section className="format-preview print-preview"><p className="muted pad">This book has no print edition. Add a paperback, hardcover or large-print edition in Editions to see its pages.</p></section>;
  const pages = result?.pages ?? 0;
  const last = Math.max(0, Math.floor(pages / 2));
  const shown = spreadPages(spread);
  const tweaksFor = forPrint.export.printTweaks.filter((t) => !t.edition || t.edition === chosen.id);
  const outline = result?.outline;
  // the manuscript changed: the selected block is the one with the same words, wherever it now is (or nothing, if its words changed)
  useEffect(() => {
    setSel((cur) => (cur && outline ? reselect(outline, cur) : cur));
  }, [outline]);
  /** Selects a block and shows its page (the first one it is on). */
  const select = (chapterId: string, b: number) => {
    const picked = pick(outline, chapterId, b);
    setSel(picked);
    const page = result?.where?.[`${chapterId}#${b}`];
    if (page) setSpread(spreadOf(page));
  };
  /** A click on a page picture: the smallest block under the pointer. */
  const clickPage = (n: number, e: React.MouseEvent<HTMLImageElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    const hit = (blocks.get(n) ?? []).filter((x) => fx >= x.x && fx <= x.x + x.w && fy >= x.y && fy <= x.y + x.h).sort((a, c) => a.w * a.h - c.w * c.h)[0];
    setSel(hit ? pick(outline, hit.chapterId, hit.b) : null);
  };
  /** A problem's own paragraph: its chapter by title, its block by place. */
  const problemBlock = (p: PrintProblem): Picked | null => {
    const c = outline?.find((x) => x.title === p.chapter);
    if (!c) return null;
    return pick(outline, c.id, p.block ?? -1);
  };
  const make = (p: PrintProblem['fixes'][number]) => edit((d) => void applyProblemFix(d, p, chosen.id, () => crypto.randomUUID().slice(0, 8)));
  return (
    <section className="format-preview print-preview" aria-label="Print preview">
      <Toolbar className="preview-bar">
        <strong>Print preview</strong>
        {printEditions.length > 1 && (
          <select aria-label="Print edition" value={chosen.id} onChange={(e) => onEdition(e.target.value)}>
            {printEditions.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        )}
        <span className="muted small">{pages ? `${pages} pages` : 'Laying out…'}</span>
        {busy && <span className="muted small">{pages ? 'Updating…' : ''}</span>}
        {pages > 0 && (
          <span className={`mode-badge ${shownMode}`} title={shownMode === 'draft' ? 'Page breaks and the checks below are not final. The proof follows when you stop changing things.' : 'The book’s own layout, as the PDF will have it, with every check run.'}>
            {shownMode === 'draft' ? 'Draft' : 'Proof'}
          </span>
        )}
        <span className="spacer" />
        <button type="button" className={structure ? 'active small' : 'small'} aria-pressed={structure} onClick={() => setStructure(!structure)}>
          Structure
        </button>
        <button type="button" disabled={spread <= 0} onClick={() => setSpread(spread - 1)} aria-label="Previous spread">
          ←
        </button>
        <span className="small">{shown.length === 1 ? `Page ${shown[0]}` : `Pages ${shown[0]}–${shown[1]}`}</span>
        <button type="button" disabled={pages > 0 && spread >= last} onClick={() => setSpread(spread + 1)} aria-label="Next spread">
          →
        </button>
      </Toolbar>
      {error && <div className="preview-notes"><div className="bad small">{error}</div></div>}
      {shownMode === 'draft' && pages > 0 && <div className="preview-notes"><div className="small">Draft: page breaks and the checks are not final yet. The proof follows when you stop changing things.</div></div>}
      <BlockBar file={file} picked={sel} onClear={() => setSel(null)} />
      <div className={structure ? 'preview-with-structure' : undefined}>
        {structure && result?.outline && <StructurePanel outline={result.outline} selected={sel} onPick={(c, b) => select(c, b)} />}
      <div className="print-spread" data-testid="spread">
        {shown.length === 1 && <div className="print-page blank" aria-hidden="true" />}
        {shown.map((n) => (
          <div key={n} className={`print-page${shownMode === 'draft' ? ' draft' : ''}`}>
            {images.get(n) ? (
              <img src={images.get(n)} alt={`Page ${n}`} onClick={(e) => clickPage(n, e)} />
            ) : (
              <div className="print-page-wait muted small">{n <= pages || !pages ? 'Laying out…' : ''}</div>
            )}
            {sel &&
              (blocks.get(n) ?? [])
                .filter((x) => x.chapterId === sel.chapterId && x.b === sel.b)
                .map((x, i) => <div key={i} className="block-hit" data-testid="block-hit" style={{ left: `${x.x * 100}%`, top: `${x.y * 100}%`, width: `${x.w * 100}%`, height: `${x.h * 100}%` }} />)}
          </div>
        ))}
      </div>
      </div>
      <div className="print-lists">
        {result && result.problems.length === 0 && result.staleTweaks.length === 0 && (shownMode === 'draft' ? <p className="muted small">The checks run in the proof, a moment after you stop changing things.</p> : <p className="muted small">No problem pages found.</p>)}
        {result && result.problems.length > 0 && (
          <>
            <h4>Problem pages ({result.problems.length})</h4>
            <ul className="problem-list">
              {result.problems.slice(0, 200).map((p, i) => (
                <li key={`${p.page}-${p.kind}-${i}`}>
                  <button type="button" className="link" onClick={() => (setSpread(spreadOf(p.page)), setSel(problemBlock(p)))}>
                    Page {p.page}
                  </button>{' '}
                  <span className={`problem-sev ${p.severity}`}>{p.severity === 'fix' ? 'Fix' : 'Suggestion'}</span>{' '}
                  <span>{p.message}</span>
                  {p.chapter && <span className="muted small"> · {p.chapter}</span>}
                  {p.snippet && <span className="muted small"> · “{p.snippet}”</span>}
                  <div className="problem-fixes">
                    {problemBlock(p) && (
                      <button type="button" className="small" onClick={() => void editInWrite(file, problemBlock(p)!)}>
                        Show in Write
                      </button>
                    )}
                    {p.fixes.map((f) =>
                      f.advice ? (
                        <span key={f.label} className="muted small" title={f.advice}>
                          {f.label}
                        </span>
                      ) : (
                        <button key={f.label} type="button" className="small" onClick={() => make(f)}>
                          {f.label}
                        </button>
                      )
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        {(tweaksFor.length > 0 || (result?.staleTweaks.length ?? 0) > 0) && (
          <>
            <h4>Print tweaks</h4>
            <ul className="problem-list">
              {tweaksFor.map((t) => {
                const stale = result?.staleTweaks.some((s) => s.id === t.id) ?? false;
                return (
                  <li key={t.id} className={stale ? 'stale' : ''}>
                    <strong>{TWEAK_LABEL[t.kind]}</strong> <span className="muted small">· {t.chapter} · “{t.quote.slice(0, 50)}”</span>
                    {stale && <span className="bad small"> · Out of date: the paragraph has changed, so this is not applied.</span>}
                    <button type="button" className="small" onClick={() => edit((d) => removeTweak(d, t.id))}>
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
