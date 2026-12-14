import { useEffect, useMemo, useRef, useState } from 'react';
import type { Edition } from '../shared/export/editions';
import { isPrint } from '../shared/export/editions';
import { applyEditions } from '../shared/export/applyEditions';
import type { BookDetails, PrintTweak } from '../shared/export/model';
import { applyProblemFix, removeTweak } from '../shared/export/printFixes';
import { TWEAK_LABEL } from '../shared/export/printTweaks';
import type { PrintProblem } from '../shared/export/printProblems';

type Result = { pages: number; problems: PrintProblem[]; staleTweaks: PrintTweak[]; errors: string[] };

/** The pages a spread shows: the first page alone on the right, then pairs (left, right). */
export const spreadPages = (s: number): number[] => (s === 0 ? [1] : [2 * s, 2 * s + 1]);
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
  // what the layout depends on: the Book's details (as the chosen edition would print them) and which spread is wanted
  const forPrint = useMemo(() => {
    const d = structuredClone(details);
    if (chosen) applyEditions(d, [chosen]);
    return d;
  }, [details, chosen]);
  const key = useMemo(() => JSON.stringify(forPrint.export) + forPrint.title + forPrint.author, [forPrint]);
  const wanted = useMemo(() => [...new Set([...spreadPages(0), ...spreadPages(1), ...spreadPages(spread)])], [spread]);

  useEffect(() => {
    const api = window.cadrelWrite.printPreview;
    if (!api || !chosen) return;
    const n = ++seq.current;
    setBusy(true);
    const t = setTimeout(() => {
      const fresh = new Map<number, string>();
      api(file, forPrint, wanted, chosen.id, (page, url) => {
        if (n !== seq.current) return;
        fresh.set(page, url);
        setImages(new Map(fresh));
      }).then(
        (r) => n === seq.current && (setResult(r), setError(r.errors.join(' ') || null), setBusy(false)),
        (e) => n === seq.current && (setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)), setBusy(false))
      );
    }, 500);
    return () => clearTimeout(t);
  }, [file, key, wanted.join(','), chosen?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!chosen) return <section className="format-preview print-preview"><p className="muted pad">This book has no print edition. Add a paperback, hardcover or large-print edition in Editions to see its pages.</p></section>;
  const pages = result?.pages ?? 0;
  const last = Math.max(0, Math.floor(pages / 2));
  const shown = spreadPages(spread);
  const tweaksFor = forPrint.export.printTweaks.filter((t) => !t.edition || t.edition === chosen.id);
  const make = (p: PrintProblem['fixes'][number]) => edit((d) => void applyProblemFix(d, p, chosen.id, () => crypto.randomUUID().slice(0, 8)));
  return (
    <section className="format-preview print-preview" aria-label="Print preview">
      <div className="preview-bar">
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
        <span className="spacer" />
        <button type="button" disabled={spread <= 0} onClick={() => setSpread(spread - 1)} aria-label="Previous spread">
          ←
        </button>
        <span className="small">{shown.length === 1 ? `Page ${shown[0]}` : `Pages ${shown[0]}–${shown[1]}`}</span>
        <button type="button" disabled={pages > 0 && spread >= last} onClick={() => setSpread(spread + 1)} aria-label="Next spread">
          →
        </button>
      </div>
      {error && <div className="preview-notes"><div className="bad small">{error}</div></div>}
      <div className="print-spread" data-testid="spread">
        {shown.length === 1 && <div className="print-page blank" aria-hidden="true" />}
        {shown.map((n) => (
          <div key={n} className="print-page">
            {images.get(n) ? <img src={images.get(n)} alt={`Page ${n}`} /> : <div className="print-page-wait muted small">{n <= pages || !pages ? 'Laying out…' : ''}</div>}
          </div>
        ))}
      </div>
      <div className="print-lists">
        {result && result.problems.length === 0 && result.staleTweaks.length === 0 && <p className="muted small">No problem pages found.</p>}
        {result && result.problems.length > 0 && (
          <>
            <h4>Problem pages ({result.problems.length})</h4>
            <ul className="problem-list">
              {result.problems.slice(0, 200).map((p, i) => (
                <li key={`${p.page}-${p.kind}-${i}`}>
                  <button type="button" className="link" onClick={() => setSpread(spreadOf(p.page))}>
                    Page {p.page}
                  </button>{' '}
                  <span className={`problem-sev ${p.severity}`}>{p.severity === 'fix' ? 'Fix' : 'Suggestion'}</span>{' '}
                  <span>{p.message}</span>
                  {p.chapter && <span className="muted small"> · {p.chapter}</span>}
                  {p.snippet && <span className="muted small"> · “{p.snippet}”</span>}
                  <div className="problem-fixes">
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
