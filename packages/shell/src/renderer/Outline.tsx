/**
 * Outline (docs/OVERHAUL-PLAN.md step 5): its own tool. For a Book: its chapter outlines in the Write folder, edited in place, a new one started
 * from a three-act skeleton, and the *Outline approved* sign-off asked for and seen here. For the Series: the book-by-book arc. The plan's
 * outline (or arc) tasks are listed above, so the phase is finished without leaving the page.
 */
import { Message } from '@cadrel/ui';
import { useEffect, useState } from 'react';
import type { StudioState, WorkState } from '../shared/api';
import { useScope } from './useScope';
import { DocEditor, FolderNeeded, PhaseChecklist, ProjectDoc, toolTarget, useDocs } from './PhaseTools';
import { PRODUCTION_CHANGED } from './plannerModel';
import { ChosenDoc, fileSources } from './SeriesFiles';

const api = window.cadrel;
const message = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
/** The sign-off the plan's *Outline review sign-off* task waits for. */
export const OUTLINE_SIGN_OFF = 'Outline approved';

export function OutlinePage({ studio }: { studio: StudioState | null }) {
  const scope = useScope();
  const t = toolTarget(scope);
  if (!scope) return <p className="muted">Loading…</p>;
  if (!t) return <section className="card"><p className="muted">Open a series to outline it.</p></section>;
  return (
    <div className="outline-tool">
      {t.level === 'book' ? (
        <>
          <PhaseChecklist key={`c-${t.id}`} projectId={t.id} pick={{ phases: ['outline'] }} heading="Outline checklist" intro="The chapter outline closes when it is saved with something in it; the sign-off closes when it is approved." />
          <BookOutlines key={t.id} bookId={t.id} bookName={t.name} studio={studio} />
          <ChosenDoc key={`o-${t.id}`} projectId={t.id} role="outline" sources={fileSources(scope, t.id)} />
        </>
      ) : (
        <>
          <PhaseChecklist key={`c-${t.id}`} projectId={t.id} pick={{ phases: ['arc'] }} heading="Series arc checklist" />
          <section className="card">
            <ProjectDoc projectId={t.id} level="series" file="Series Arc.md" label="Series arc" rows={16} hint="Book by book: what each one is about, where each character starts and ends, and what carries over. Choose a Book in the header to outline it." placeholder={'## Book 1\n\n## Book 2\n\n## Book 3'} />
          </section>
        </>
      )}
    </div>
  );
}

function BookOutlines({ bookId, bookName, studio }: { bookId: string; bookName: string; studio: StudioState | null }) {
  const { list, error, reload } = useDocs(bookId);
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const outlines = (list?.files ?? []).filter((f) => f.kind === 'outline');
  // the book's outline: the one chosen, or the only one there is
  const chosen = list?.designated?.outline?.projectId === bookId ? list.designated.outline.file : null;
  const the = outlines.some((o) => o.file === chosen) ? chosen : outlines.length === 1 ? outlines[0]!.file : null;
  const shown = open && outlines.some((o) => o.file === open) ? open : the ?? outlines[0]?.file ?? null;
  if (error) return <Message tone="error" role="alert">{error}</Message>;
  if (!list) return null;
  if (!list.folder) return <section className="card"><FolderNeeded projectId={bookId} level="book" onMade={reload} /></section>;
  const start = async () => {
    setErr(null);
    try {
      const r = await api.docs.newOutline(bookId, bookName);
      setOpen(r.file);
      reload();
    } catch (e) {
      setErr(message(e));
    }
  };
  return (
    <>
      <section className="card" aria-label="Chapter outlines">
        <div className="row">
          <h3 style={{ margin: 0 }}>Chapter outline</h3>
          <span className="grow" />
          {outlines.length > 1 && shown && (shown === the
            ? <span className="chip ok">This is the book’s outline</span>
            : <button type="button" onClick={() => void api.docs.designate(bookId, 'outline', { projectId: bookId, file: shown }).then(reload, (e) => setErr(message(e)))}>Use this as the outline</button>)}
          <button type="button" onClick={() => void start()}>New outline</button>
        </div>
        {err && <Message tone="error" role="alert">{err}</Message>}
        {outlines.length === 0 ? (
          <p className="muted small">No outline in {list.folder} yet. Start one from the three-act skeleton, or ask the assistant to turn the premise into one.</p>
        ) : (
          <div className="tool-split">
            <ul className="plain file-list" aria-label="Outlines">
              {outlines.map((o) => (
                <li key={o.file}><button type="button" className="quiet" aria-current={o.file === shown} onClick={() => setOpen(o.file)}>{o.file}</button></li>
              ))}
            </ul>
            {shown && <DocEditor key={shown} projectId={bookId} file={shown} label={shown.replace(/\.[^.]+$/, '')} rows={22} minWords={50} notes />}
          </div>
        )}
      </section>
      <SignOff projectId={bookId} label={OUTLINE_SIGN_OFF} studio={studio} />
    </>
  );
}

/** Asks for a sign-off on the project and shows where it stands; the production rule that waits on it closes when it is approved. */
export function SignOff({ projectId, label, studio }: { projectId: string; label: string; studio: StudioState | null }) {
  const [w, setW] = useState<WorkState | null>(null);
  const [who, setWho] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    api.work.state(projectId).then((s) => live && setW(s), (e) => live && setErr(message(e)));
    return () => void (live = false);
  }, [projectId, studio, tick]);
  if (!w || !w.available) return null;
  const mine = w.approvals.filter((a) => a.projectId === projectId && a.label.toLowerCase() === label.toLowerCase());
  const pending = mine.find((a) => a.state === 'pending');
  const approved = w.approved.some((a) => a.toLowerCase() === label.toLowerCase());
  const ask = async () => {
    setErr(null);
    try {
      await api.work.requestApproval({ projectId, label, approverIds: [who] });
      setTick((n) => n + 1);
      window.dispatchEvent(new Event(PRODUCTION_CHANGED));
    } catch (e) {
      setErr(message(e));
    }
  };
  return (
    <section className="card" aria-label="Sign-off">
      <div className="row">
        <h3 style={{ margin: 0 }}>Sign-off: {label}</h3>
        {approved ? <span className="chip ok">Approved</span> : pending ? <span className="chip">Waiting on an answer</span> : <span className="chip">Not asked yet</span>}
      </div>
      {!approved && !pending && (
        <div className="row">
          <select aria-label="Who approves" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Who approves…</option>
            {w.assignable.map((p) => <option key={p.id} value={p.id}>{p.id === w.me ? `${p.name} (you)` : p.name}</option>)}
          </select>
          <button type="button" disabled={!who} onClick={() => void ask()}>Ask for sign-off</button>
        </div>
      )}
      {pending && <p className="muted small">Asked of {pending.approvers.map((a) => w.people.find((p) => p.id === a.personId)?.name ?? 'someone').join(', ')}. They answer from their Inbox.</p>}
      {err && <Message tone="error" role="alert">{err}</Message>}
    </section>
  );
}
