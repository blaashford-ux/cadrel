// The Book's details, their one master (docs/UX-PLAN.md step 5): every cover, title page, EPUB and check reads what is saved here.
import { useCallback, useEffect, useState } from 'react';
import { PROJECT_DOCS } from '@cadrel/kernel';
import type { BookField, BookPlan, BookRecordView } from '../shared/api';
import { ProjectDoc } from './PhaseTools';

const LABEL: Record<BookField, string> = { title: 'Title', subtitle: 'Subtitle', author: 'Author or pen name' };
const message = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

const LANGUAGES = [['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['en-AU', 'English (Australian)'], ['en-CA', 'English (Canadian)']] as const;

/** Target length and language, kept with the book's manuscript. Each saves as it is left. */
function PlanFields({ projectId }: { projectId: string }) {
  const [plan, setPlan] = useState<BookPlan | null>(null);
  const [words, setWords] = useState('');
  const [error, setError] = useState('');
  const took = (p: BookPlan) => (setPlan(p), setWords(p.targetWords ? String(p.targetWords) : ''), setError(''));
  useEffect(() => {
    setPlan(null);
    void window.cadrel.bookRecord.plan?.(projectId).then(took, (e) => setError(message(e)));
  }, [projectId]);
  if (!plan?.folder) return error ? <p className="error" role="alert">{error}</p> : null;
  const save = (patch: { targetWords?: number | null; language?: string }) => void window.cadrel.bookRecord.savePlan(projectId, patch).then(took, (e) => setError(message(e)));
  return (
    <>
      <label className="field">
        <span>Target length (words)</span>
        <input type="number" min={0} step={1000} value={words} onChange={(e) => setWords(e.target.value)} onBlur={() => Number(words || 0) !== (plan.targetWords ?? 0) && save({ targetWords: words ? Number(words) : null })} />
      </label>
      {plan.language && (
        <label className="field">
          <span>Language</span>
          <select value={plan.language} onChange={(e) => save({ language: e.target.value })}>
            {!LANGUAGES.some(([v]) => v === plan.language) && <option value={plan.language}>{plan.language === 'en' ? 'English' : plan.language}</option>}
            {LANGUAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

export function BookCard({ projectId }: { projectId: string }) {
  const [record, setRecord] = useState<BookRecordView | null>(null);
  const [draft, setDraft] = useState<Partial<Record<BookField, string>>>({});
  const [error, setError] = useState('');
  const took = useCallback((r: BookRecordView) => (setRecord(r), setDraft({}), setError('')), []);
  useEffect(() => {
    setRecord(null);
    setDraft({});
    void window.cadrel.bookRecord.get(projectId).then(took, (e) => setError(message(e)));
  }, [projectId, took]);
  if (!record) return error ? <section className="card" aria-labelledby="pd-book"><h3 id="pd-book">Book details</h3><p className="error" role="alert">{error}</p></section> : null;
  const value = (f: BookField) => draft[f] ?? record[f];
  const changed = Object.keys(draft).some((f) => draft[f as BookField] !== record[f as BookField]);
  const save = (patch: Partial<Record<BookField, string>>) => void window.cadrel.bookRecord.save(projectId, patch).then(took, (e) => setError(message(e)));

  return (
    <section className="card" aria-labelledby="pd-book">
      <h3 id="pd-book">Book details</h3>
      {record.matches.map((m) => (
        <p key={m.bookId} className="notice">
          My Books has “{m.title}”{m.author && ` by ${m.author}`}. <button type="button" onClick={() => void window.cadrel.bookRecord.link(projectId, m.bookId).then(took, (e) => setError(message(e)))}>This is that book</button>
        </p>
      ))}
      {record.conflicts.map((c) => (
        <div key={c.field} className="notice" role="group" aria-label={`${LABEL[c.field]} differs`}>
          <p>{LABEL[c.field]} is not the same everywhere. Each screen keeps its own until you pick one:</p>
          {c.values.map((v) => (
            <button key={`${v.from}|${v.value}`} type="button" onClick={() => save({ [c.field]: v.value })}>Use “{v.value}” ({v.from})</button>
          ))}
        </div>
      ))}
      <form onSubmit={(e) => (e.preventDefault(), save(draft))}>
        {(Object.keys(LABEL) as BookField[]).map((f) => (
          <label key={f} className="field">
            <span>{LABEL[f]}</span>
            <input value={value(f)} list={f === 'author' ? 'pd-authors' : undefined} disabled={!record.available} onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value }))} />
          </label>
        ))}
        <datalist id="pd-authors">{record.authors.map((a) => <option key={a} value={a} />)}</datalist>
        <PlanFields projectId={projectId} />
        {record.series && <p className="muted small">{record.series.number === null ? record.series.name : `Book ${record.series.number} of ${record.series.name}`}, from its place in the project tree.</p>}
        {record.editions.length > 0 && (
          <ul className="muted small" aria-label="Formats">
            {record.editions.map((e, i) => <li key={i}>{e.format}{e.isbn && ` · ISBN ${e.isbn}`}{e.asin && ` · ASIN ${e.asin}`}{e.price !== null && ` · ${e.price} ${e.currency}`}</li>)}
          </ul>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          {(changed || !record.linked) && <button type="submit" disabled={!record.available}>Save details</button>}
          <span className="muted small">Formats, ISBNs and prices are edited in My Books.</span>
        </div>
      </form>
      <details>
        <summary>Blurb and keywords</summary>
        <ProjectDoc projectId={projectId} level="book" file={PROJECT_DOCS.blurb!.file} label="Blurb" minWords={PROJECT_DOCS.blurb!.minWords} rows={8} />
        <ProjectDoc projectId={projectId} level="book" file={PROJECT_DOCS.keywords!.file} label="Keywords" minWords={PROJECT_DOCS.keywords!.minWords} rows={7} hint="One keyword box per line." />
      </details>
    </section>
  );
}
