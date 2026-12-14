import { useEffect, useMemo, useState } from 'react';
import type { DocxReview, DocxReviewResult, ImportProgress } from '../shared/api';
import type { ImportItem } from '../shared/importDocx';
import { useEscape } from './useEscape';

type Choices = Record<string, Record<string, boolean>>;

/** What using each kind of item does to the count of chapters / scene breaks. */
const effect = (i: ImportItem, use: boolean): { chapters: number; scenes: number } =>
  i.kind === 'chapter' ? { chapters: use ? 1 : 0, scenes: 0 } : i.kind === 'scene' ? { chapters: 0, scenes: use ? 1 : 0 } : { chapters: use ? -1 : 0, scenes: 0 };

/** The counts for a file under the author's current choices (the review's own counts are those of the defaults). */
export function countsFor(f: DocxReview, choice: Record<string, boolean>): { chapters: number; scenes: number } {
  let { chapters, sceneBreaks: scenes } = f;
  for (const i of f.ask) {
    const a = effect(i, i.accept);
    const b = effect(i, choice[i.id] ?? i.accept);
    chapters += b.chapters - a.chapters;
    scenes += b.scenes - a.scenes;
  }
  return { chapters, scenes };
}

const LABEL: Record<ImportItem['kind'], [string, string]> = {
  chapter: ['Chapter', 'Plain text'],
  scene: ['Scene break', 'Plain text'],
  demote: ['Plain text', 'Keep heading']
};

const GROUPS: Array<{ kind: ImportItem['kind']; title: string }> = [
  { kind: 'chapter', title: 'Might be chapter starts' },
  { kind: 'scene', title: 'Might be scene breaks' },
  { kind: 'demote', title: 'Headings that look misused' }
];

interface Props {
  review: DocxReviewResult;
  onApply(decisions: Choices): void;
  onCancel(): void;
}

/**
 * The Word import review (TYPESETTING-SPEC-PLAN.md, T4). Only the doubtful things are asked about; the rest was decided by Word's own heading
 * styles or an unmistakable typed form. Every choice shows the evidence and the text around it, and the counts above update as you choose.
 */
export function ImportReviewDialog({ review, onApply, onCancel }: Props) {
  useEscape(onCancel);
  const files = review.files.filter((f) => f.ask.length);
  const [choice, setChoice] = useState<Choices>(() => Object.fromEntries(review.files.map((f) => [f.file, Object.fromEntries(f.ask.map((i) => [i.id, i.accept]))])));
  const set = (file: string, ids: string[], v: boolean | null, defaults: ImportItem[]) =>
    setChoice((c) => ({ ...c, [file]: { ...c[file], ...Object.fromEntries(ids.map((id) => [id, v ?? defaults.find((d) => d.id === id)!.accept])) } }));
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal import-review" role="dialog" aria-label="Check the Word import">
        <h3>Check the import</h3>
        <p className="import-lead">
          Most of {files.length === 1 ? 'this file' : 'these files'} was clear. Choose what to do with the few things the importer wasn’t sure of. A report of every choice is saved beside the imported file.
        </p>
        <div className="import-files">
          {files.map((f) => (
            <FileReview key={f.file} f={f} choice={choice[f.file] ?? {}} onSet={(ids, v) => set(f.file, ids, v, f.ask)} />
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={() => onApply(choice)}>
            Import
          </button>
        </div>
      </div>
    </div>
  );
}

function FileReview({ f, choice, onSet }: { f: DocxReview; choice: Record<string, boolean>; onSet(ids: string[], v: boolean | null): void }) {
  const n = countsFor(f, choice);
  return (
    <section className="import-file">
      <h4>{f.name}</h4>
      <p className="import-counts" aria-live="polite">
        {n.chapters} chapter{n.chapters === 1 ? '' : 's'} and {n.scenes} scene break{n.scenes === 1 ? '' : 's'} so far
        <span className="import-sure"> · {f.sure} more found with confidence</span>
      </p>
      <p className={f.words.match ? 'import-words ok' : 'import-words bad'}>
        {f.words.match ? `All ${f.words.source.toLocaleString()} words are accounted for.` : `Word count differs: ${f.words.source.toLocaleString()} in the Word file, ${f.words.imported.toLocaleString()} imported.`}
      </p>
      {GROUPS.map((g) => {
        const items = f.ask.filter((i) => i.kind === g.kind);
        if (!items.length) return null;
        const ids = items.map((i) => i.id);
        return (
          <div className="import-group" key={g.kind}>
            <div className="import-group-head">
              <strong>{g.title}</strong> <span className="import-count">({items.length})</span>
              <span className="spacer" />
              <button type="button" className="link" onClick={() => onSet(ids, true)}>
                Use all
              </button>
              <button type="button" className="link" onClick={() => onSet(ids, false)}>
                Use none
              </button>
              <button type="button" className="link" onClick={() => onSet(ids, null)}>
                Reset
              </button>
            </div>
            <ul>
              {items.map((i) => (
                <ItemRow key={i.id} i={i} use={choice[i.id] ?? i.accept} onChoose={(v) => onSet([i.id], v)} />
              ))}
            </ul>
          </div>
        );
      })}
      <Notes f={f} />
    </section>
  );
}

function ItemRow({ i, use, onChoose }: { i: ImportItem; use: boolean; onChoose(v: boolean): void }) {
  const [a, b] = LABEL[i.kind];
  return (
    <li className={`import-item ${i.confidence}`}>
      <div className="import-item-text">
        <span className="import-quote">{i.text}</span>
        <span className="import-evidence">
          {i.confidence} · {i.evidence} · paragraph {i.para}
          {i.chapter ? ` · in ${i.chapter}` : ''}
        </span>
        <span className="import-context">
          {i.before ? <span>{i.before}</span> : null} <b>¶</b> {i.after ? <span>{i.after}</span> : null}
        </span>
      </div>
      <div className="import-choice" role="group" aria-label={`What to do with “${i.text}”`}>
        <button type="button" aria-pressed={use} className={use ? 'on' : ''} onClick={() => onChoose(true)}>
          {a}
        </button>
        <button type="button" aria-pressed={!use} className={!use ? 'on' : ''} onClick={() => onChoose(false)}>
          {b}
        </button>
      </div>
    </li>
  );
}

function Notes({ f }: { f: DocxReview }) {
  if (!f.carried.length && !f.skipped.length) return null;
  return (
    <details className="import-notes">
      <summary>
        What else was in the file ({f.carried.length + f.skipped.length})
      </summary>
      <ul>
        {f.carried.map((n) => (
          <li key={n.what}>
            <b>{n.what}</b> ({n.count}): {n.detail}
          </li>
        ))}
        {f.skipped.map((n) => (
          <li key={n.what}>
            <b>Not imported: {n.what}</b> ({n.count}): {n.detail}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Shown while Word files are read or written, once that takes long enough to notice (a quarter of a second). */
export function ImportBusy({ verb, progress }: { verb: string; progress: ImportProgress | null }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 250);
    return () => clearTimeout(t);
  }, []);
  const pct = progress ? Math.round(progress.fraction * 100) : null;
  const shown = late || (progress !== null && progress.fraction < 1 && pct !== null);
  if (!shown) return null;
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal import-busy" role="dialog" aria-label={`${verb} Word document`}>
        <h3>
          {verb} {progress ? progress.name : 'Word document'}
          {progress && progress.total > 1 ? ` (${progress.index} of ${progress.total})` : ''}
        </h3>
        <div className={`import-bar${pct === null ? ' indeterminate' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
          <span style={{ width: `${pct ?? 100}%` }} />
        </div>
        <p className="import-lead">{pct === null ? 'Opening the file…' : `${pct}%`}</p>
      </div>
    </div>
  );
}
