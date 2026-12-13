/**
 * Beta (docs/OVERHAUL-PLAN.md step 5): its own tool, and not tied to editing: a round can start any time after the draft has begun. A round is a
 * task on the Book's beta track (so it is in the Planner, with a due date) whose checklist has one line per reader; readers are the people who
 * may see the Book, and someone from outside the Studio is invited from People & access. What readers read, and their notes, are in Write:
 * chapters are switched on for beta reading there, and notes come back into the manuscript.
 */
import { useCallback, useEffect, useState } from 'react';
import type { CheckItem, TaskRecord } from '@cadrel/kernel';
import type { StudioState, WorkState } from '../shared/api';
import { useScope } from './useScope';
import { openTask } from './Planner';
import { PRODUCTION_CHANGED } from './plannerModel';

const api = window.cadrel;
const message = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'no date');
/** A reader's line in a round's checklist: their name, then what they are asked to do. */
export const readerLine = (name: string) => `${name}: read and send notes`;

export function BetaPage({ studio }: { studio: StudioState | null }) {
  const scope = useScope();
  const book = scope?.book ?? null;
  const [w, setW] = useState<WorkState | null>(null);
  const [checks, setChecks] = useState<Record<string, CheckItem[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    if (!book) return void setW(null);
    let live = true;
    api.work.state(book).then(async (s) => {
      if (!live) return;
      setW(s);
      if (!s.available) return;
      const rounds = s.tasks.filter((t) => t.projectId === book && t.track === 'beta' && !t.parentId && t.state !== 'cancelled');
      const out: Record<string, CheckItem[]> = {};
      for (const r of rounds) out[r.id] = (await api.work.detail(r.id).catch(() => null))?.checklist ?? [];
      if (live) setChecks(out);
    }, (e) => live && setError(message(e)));
    return () => void (live = false);
  }, [book, studio, tick]);

  if (!scope) return <p className="muted">Loading…</p>;
  if (!scope.project) return <section className="card"><p className="muted">Open a series to run a beta read.</p></section>;
  if (!book) return <section className="card"><p className="muted">Beta reading is for one Book. Choose a Book in the header.</p></section>;
  if (error && !w) return <div className="banner error" role="alert">{error}</div>;
  if (!w) return <p className="muted">Loading…</p>;
  if (!w.available) return <section className="card"><p className="muted">{w.reason}</p></section>;
  const rounds = w.tasks.filter((t) => t.projectId === book && t.track === 'beta' && !t.parentId && t.state !== 'cancelled').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const act = async (job: () => Promise<unknown>) => {
    setError(null);
    try {
      await job();
      reload();
      window.dispatchEvent(new Event(PRODUCTION_CHANGED));
    } catch (e) {
      setError(message(e));
    }
  };
  return (
    <div className="beta-tool">
      <section className="card">
        <div className="row">
          <h3 style={{ margin: 0 }}>Beta reading: {scope.bookName ?? scope.bookNames?.[book] ?? 'this book'}</h3>
          <span className="grow" />
          <button type="button" onClick={() => void api.navigate('write')}>Choose chapters in Write</button>
          <button type="button" className="quiet" onClick={() => void api.navigate('people')}>Invite a reader</button>
        </div>
        <p className="muted small">
          A round can start as soon as there is a draft. Readers read the chapters you switch on in Write (<strong>Manage Beta Read</strong>) and leave notes there; each
          round here tracks who has read and sent notes. Someone from outside the Studio is invited from People &amp; access, then given this Book.
        </p>
        {error && <div className="banner error" role="alert">{error}</div>}
      </section>
      {w.may.edit && <NewRound w={w} book={book} count={rounds.length} act={act} />}
      {rounds.length === 0 ? (
        <section className="card"><p className="muted">No beta round for this Book yet.</p></section>
      ) : (
        rounds.map((r) => <Round key={r.id} r={r} items={checks[r.id] ?? []} w={w} act={act} />)
      )}
    </div>
  );
}

function NewRound({ w, book, count, act }: { w: Extract<WorkState, { available: true }>; book: string; count: number; act: (job: () => Promise<unknown>) => Promise<void> }) {
  const [due, setDue] = useState('');
  const [readers, setReaders] = useState<string[]>([]);
  const toggle = (id: string) => setReaders((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]));
  const start = () =>
    act(async () => {
      const t = await api.work.createTask({ projectId: book, title: `Beta round ${count + 1}`, track: 'beta', due: due || null, assigneeId: w.me, notes: 'Readers read the chapters switched on in Write and leave their notes there.' });
      for (const id of readers) await api.work.addCheck(t.id, readerLine(w.people.find((p) => p.id === id)?.name ?? 'Reader'));
      setReaders([]);
      setDue('');
    });
  const people = w.assignable.filter((p) => p.id !== w.me);
  return (
    <section className="card" aria-label="New beta round">
      <h4>Start beta round {count + 1}</h4>
      {people.length === 0 ? (
        <p className="muted small">No one else can see this Book yet. Invite readers from People &amp; access first, or start the round and add them later.</p>
      ) : (
        <fieldset className="plain-fieldset">
          <legend className="small">Readers</legend>
          <div className="row">{people.map((p) => <label key={p.id} className="small"><input type="checkbox" checked={readers.includes(p.id)} onChange={() => toggle(p.id)} /> {p.name}</label>)}</div>
        </fieldset>
      )}
      <div className="row">
        <label className="small">Notes due <input type="date" aria-label="Notes due" value={due} onChange={(e) => setDue(e.target.value)} /></label>
        <button type="button" onClick={() => void start()}>Start the round</button>
      </div>
    </section>
  );
}

function Round({ r, items, w, act }: { r: TaskRecord; items: CheckItem[]; w: Extract<WorkState, { available: true }>; act: (job: () => Promise<unknown>) => Promise<void> }) {
  const [reader, setReader] = useState('');
  const done = items.filter((i) => i.done).length;
  const closed = r.state === 'done';
  return (
    <section className="card beta-round-card" aria-label={r.title}>
      <div className="row">
        <h3 style={{ margin: 0 }}><button type="button" className="link" onClick={() => openTask(r.id)}>{r.title}</button></h3>
        <span className={`chip${closed ? ' ok' : ''}`}>{closed ? 'Closed' : `${done} of ${plural(items.length, 'reader')} done`}</span>
        <span className="muted small">notes due {day(r.due)}</span>
        <span className="grow" />
        {!closed && <button type="button" onClick={() => void act(() => api.work.setState(r.id, 'done'))}>Close the round</button>}
        {closed && <button type="button" className="quiet" onClick={() => void act(() => api.work.setState(r.id, 'open'))}>Reopen</button>}
      </div>
      {items.length > 0 && (
        <ul className="plain checklist-rows">
          {items.map((i) => (
            <li key={i.id} className={i.done ? 'done' : ''}>
              <input type="checkbox" aria-label={i.text} checked={i.done} disabled={closed} onChange={() => void act(() => api.work.setCheck(i.id, { done: !i.done }))} />
              <span>{i.text}</span>
            </li>
          ))}
        </ul>
      )}
      {!closed && (
        <div className="row">
          <select aria-label="Add a reader" value={reader} onChange={(e) => setReader(e.target.value)}>
            <option value="">Add a reader…</option>
            {w.assignable.filter((p) => !items.some((i) => i.text.startsWith(`${p.name}:`))).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button type="button" disabled={!reader} onClick={() => void act(async () => (await api.work.addCheck(r.id, readerLine(w.people.find((p) => p.id === reader)?.name ?? 'Reader')), setReader('')))}>Add</button>
        </div>
      )}
    </section>
  );
}
