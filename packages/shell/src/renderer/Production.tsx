/**
 * The production template on the pages (docs/OVERHAUL-PLAN.md section 5): the Overview's card (the phase a Series or Book is in, its next action,
 * how far it has slipped), planning a project from the template with a preview, the re-plan proposal, and the template's editor in Admin.
 */
import { useEffect, useMemo, useState } from 'react';
import type { PlanLevel, PlannedTask, ProductionBody, ProductionTask, ProductionTemplate, ReplanProposal, Rule, Stage, TaskTrack, WorkflowRecord } from '@cadrel/kernel';
import { DEFAULT_ASSISTANT_KEYS } from '@cadrel/kernel';
import type { ProductionState } from '../shared/api';
import { openTask } from './Planner';
import { PRODUCTION_CHANGED } from './plannerModel';
import { WorkflowBuilder } from './WorkflowBuilder';

const api = window.cadrel;
const TRACK_NAMES: Record<string, string> = { manuscript: 'Manuscript', cover: 'Cover', beta: 'Beta', marketing: 'Marketing' };
export const day = (d: string | null | undefined) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const changed = () => window.dispatchEvent(new Event(PRODUCTION_CHANGED));

const today = () => new Date().toLocaleDateString('sv');
const addTo = (d: string, days: number) => new Date(Date.parse(`${d}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** The first release date on which no task of this plan would start in the past. */
const laterRelease = (target: string, tasks: PlannedTask[]) => {
  const first = tasks.map((t) => t.start ?? t.due).filter((d): d is string => !!d).sort()[0];
  return first && first < today() ? addTo(target, Math.round((Date.parse(today()) - Date.parse(first)) / 86_400_000)) : target;
};

/** Where a Series or Book stands: phases, the next action, and the plan's date. */
export function ProductionCard({ projectId, projectName, level, onChanged }: { projectId: string; projectName: string; level: PlanLevel; onChanged?: () => void }) {
  const [s, setS] = useState<ProductionState | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'plan' | 'replan' | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    api.work.productionState(projectId, tick > 0).then((x) => {
      if (!live) return;
      setS(x);
      if (x.closed.length) onChanged?.();
    }, (e) => live && (setS(null), setError((e as Error).message)));
    const again = () => setTick((n) => n + 1);
    window.addEventListener(PRODUCTION_CHANGED, again);
    return () => {
      live = false;
      window.removeEventListener(PRODUCTION_CHANGED, again);
    };
  }, [projectId, tick]);

  if (s === undefined) return null;
  const what = level === 'series' ? 'series' : 'book';
  const done = () => {
    setDialog(null);
    changed();
    onChanged?.();
  };
  return (
    <section className="card production" aria-labelledby="prod-h">
      <div className="row between">
        <h3 id="prod-h">Production</h3>
        {s?.plan?.targetDate && <span className="muted small">Release {day(s.plan.targetDate)} · <button type="button" className="link" onClick={() => setDialog('replan')}>Change date…</button></span>}
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
      {s && (
        <>
          {s.phases.length > 0 && (
            <ol className="phase-steps" aria-label="Phases">
              {s.phases.map((p) => {
                const row = s.view.phases.find((r) => r.key === p.key);
                const total = (row?.open ?? 0) + (row?.done ?? 0);
                const state = s.view.current?.key === p.key ? 'current' : total && !row?.required ? 'done' : 'todo';
                return (
                  <li key={p.key} className={`phase-step ${state}`} aria-current={state === 'current' ? 'step' : undefined}>
                    <span className="phase-name">{p.name}</span>
                    {total > 0 && <span className="phase-count">{row!.done}/{total}</span>}
                  </li>
                );
              })}
            </ol>
          )}
          {s.view.next && (
            <p className="next-action">
              <strong>Next:</strong> <button type="button" className="link" onClick={() => openTask(s.view.next!.id)}>{s.view.next.title}</button>
              {s.view.next.due && <span className={`muted small${s.view.next.due < s.today ? ' late' : ''}`}> · due {day(s.view.next.due)}</span>}
            </p>
          )}
          {s.view.complete && <p className="muted">Every required task is done.</p>}
          {s.slipDays > 0 && s.plan?.targetDate && (
            <p className="banner warn small" role="status">
              The work is {plural(s.slipDays, 'day')} behind its dates. <button type="button" onClick={() => setDialog('replan')}>Re-plan…</button>
            </p>
          )}
          {s.closed.length > 0 && <p className="muted small" role="status">Ticked by the work: {s.closed.map((c) => `${c.title} (${c.reason})`).join('; ')}</p>}
          {!s.plan && (
            <p className="muted small">
              {s.view.phases.some((r) => r.open + r.done > 0) ? `This ${what} has tasks but no plan. Planning adds only the phases that have none.` : `No plan yet. Plan this ${what} and its tasks, dates and order come from the production template.`}{' '}
              <button type="button" onClick={() => setDialog('plan')}>Plan this {what}…</button>
            </p>
          )}
        </>
      )}
      {dialog === 'plan' && <PlanDialog projectId={projectId} projectName={projectName} level={level} onDone={done} onCancel={() => setDialog(null)} />}
      {dialog === 'replan' && s?.plan?.targetDate && <ReplanDialog projectId={projectId} target={s.plan.targetDate} slip={s.slipDays} onDone={done} onCancel={() => setDialog(null)} />}
    </section>
  );
}

/** Plans a Series or Book from the template, after showing what it will make. Used by the Overview and by *Add book*. */
export function PlanDialog({ projectId, projectName, level, initialTarget = '', onDone, onCancel }: { projectId: string; projectName: string; level: PlanLevel; initialTarget?: string; onDone(created: number): void; onCancel(): void }) {
  const [target, setTarget] = useState(initialTarget);
  const [preview, setPreview] = useState<PlannedTask[] | null>(null);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [me, setMe] = useState('');
  const [assignee, setAssignee] = useState('');
  const [cover, setCover] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fit, setFit] = useState(false);
  const [phaseNames, setPhaseNames] = useState<Record<string, string>>({});
  // the tasks the assistant can do (blurb, keywords, first edit pass) go to it from the start, where it may work on this Book
  const [giveAssistant, setGiveAssistant] = useState(false);
  const [assistantOff, setAssistantOff] = useState<string | null>(null);
  useEffect(() => {
    if (level !== 'book') return;
    void window.cadrel.assistant.mayWorkOn(projectId).then((m) => (m.ok ? (setGiveAssistant(true), setAssistantOff(null)) : setAssistantOff(m.reason)), (e) => setAssistantOff((e as Error).message));
  }, [projectId, level]);
  useEffect(() => {
    void api.work.productionTemplate().then((t) => setPhaseNames(Object.fromEntries((level === 'series' ? t.seriesPhases : t.bookPhases).map((p) => [p.key, p.name]))), () => undefined);
    void api.work.plan().then((p) => {
      if (!p.available) return;
      setPeople(p.people);
      setMe(p.me);
      setAssignee(p.me);
      setCover(p.me);
    }, () => undefined);
  }, []);
  useEffect(() => {
    let live = true;
    setError(null);
    api.work.previewPlan({ projectId, level, target: target || null, ...(fit ? { fit } : {}) }).then((x) => live && setPreview(x), (e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [projectId, level, target, fit]);
  const phases = useMemo(() => [...new Set((preview ?? []).map((t) => t.phase))], [preview]);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.work.planProject({ projectId, level, target: target || null, ...(fit ? { fit } : {}), assignee: assignee || null, ...(level === 'book' ? { assignees: { cover: cover || null } } : {}), ...(giveAssistant ? { assistantKeys: DEFAULT_ASSISTANT_KEYS } : {}) });
      onDone(r.created);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-label={`Plan ${projectName}`}>
        <h3>Plan “{projectName}”</h3>
        {level === 'book' && (
          <label className="field">
            <span className="field-label">Target release date</span>
            <input type="date" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Target release date" />
            <span className="field-hint">Every task’s date works back from this. Leave it empty for “no date yet”; the tasks are made without dates.</span>
          </label>
        )}
        <div className="row gap">
          <label className="field">
            <span className="field-label">Give the tasks to</span>
            <select value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Give the tasks to">
              <option value="">Nobody yet</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.id === me ? `${p.name} (me)` : p.name}</option>)}
            </select>
          </label>
          {level === 'book' && (
            <label className="field">
              <span className="field-label">Cover tasks to</span>
              <select value={cover} onChange={(e) => setCover(e.target.value)} aria-label="Cover tasks to">
                <option value="">Nobody yet</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.id === me ? `${p.name} (me)` : p.name}</option>)}
              </select>
            </label>
          )}
        </div>
        {level === 'book' && (
          <label className="inline field">
            <input type="checkbox" checked={giveAssistant} disabled={!!assistantOff} onChange={(e) => setGiveAssistant(e.target.checked)} aria-label="Give the assistant the tasks it can do" />{' '}
            Give the assistant the tasks it can do (blurb, keywords, first edit pass). Each starts as soon as what it waits on is done, and comes back to you to review.
            {assistantOff && <span className="field-hint"> The assistant is off here: {assistantOff}.</span>}
          </label>
        )}
        {error && <p className="error small" role="alert">{error}</p>}
        {preview && preview.length === 0 && <p className="muted">Every phase already has tasks; there is nothing to add.</p>}
        {preview && preview.length > 0 && (
          <div className="plan-preview" aria-label="What planning makes">
            {level === 'book' && !fit && preview.some((t) => t.due && t.due < today()) && (
              <div className="banner warn small" role="alert">
                With this release date, {plural(preview.filter((t) => t.due && t.due < today()).length, 'task')} would already be past on the day the plan is made.
                <div className="row gap">
                  <button type="button" onClick={() => setFit(true)}>Fit the time left</button>
                  <button type="button" onClick={() => setTarget(laterRelease(target, preview))}>Move the release to {day(laterRelease(target, preview))}</button>
                </div>
              </div>
            )}
            {fit && <p className="muted small">The dates are squeezed into the time left. <button type="button" className="link" onClick={() => setFit(false)}>Use the usual lengths</button></p>}
            <p className="muted small">{plural(preview.length, 'task')} in {plural(phases.length, 'phase')}. Those marked ✱ tick themselves when the work is there.</p>
            {phases.map((ph) => (
              <div key={ph}>
                <h4>{phaseNames[ph] ?? ph}</h4>
                <ul>
                  {preview.filter((t) => t.phase === ph).map((t) => (
                    <li key={t.key}>
                      <span>{t.title}{t.rule ? ' ✱' : ''}{t.required ? '' : <span className="muted small"> (optional)</span>}</span>
                      <span className="muted small">{t.track ? `${TRACK_NAMES[t.track] ?? t.track} · ` : ''}{t.due ? `${t.start && t.start !== t.due ? `${day(t.start)} → ` : ''}${day(t.due)}` : 'no date'}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="button" className="primary" disabled={busy || !preview?.length} onClick={() => void go()}>{busy ? 'Planning…' : 'Make these tasks'}</button>
        </div>
      </div>
    </div>
  );
}

/** Shows what a new release date does to every open task before anything moves. */
export function ReplanDialog({ projectId, target, slip, onDone, onCancel }: { projectId: string; target: string; slip: number; onDone(): void; onCancel(): void }) {
  const [to, setTo] = useState('');
  const [p, setP] = useState<ReplanProposal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setError(null);
    api.work.proposeReplan(projectId, to || null).then((x) => {
      if (!live) return;
      setP(x);
      if (!to) setTo(x.to);
    }, (e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [projectId, to]);
  const apply = async () => {
    if (!p) return;
    setBusy(true);
    try {
      await api.work.applyReplan(projectId, p);
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="modal-backdrop" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-label="Re-plan">
        <h3>Re-plan</h3>
        <p className="muted small">{slip > 0 ? `The work has slipped ${plural(slip, 'day')}, so the release moves by that much unless you choose another date.` : 'Choose the new release date.'} Done tasks keep their dates.</p>
        <label className="field">
          <span className="field-label">Release date (now {day(target)})</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="New release date" />
        </label>
        {error && <p className="error small" role="alert">{error}</p>}
        {p && p.shiftDays === 0 && <p className="muted">Nothing moves.</p>}
        {p && p.changes.length > 0 && (
          <table className="replan" aria-label="What moves">
            <thead><tr><th>Task</th><th>Due now</th><th>Due after</th></tr></thead>
            <tbody>{p.changes.map((c) => <tr key={c.taskId}><td>{c.title}</td><td>{day(c.from.due)}</td><td>{day(c.to.due)}</td></tr>)}</tbody>
          </table>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="button" className="primary" disabled={busy || !p || p.shiftDays === 0} onClick={() => void apply()}>Move {p ? plural(p.changes.length, 'task') : 'tasks'} and the date</button>
        </div>
      </div>
    </div>
  );
}

// ---- the template's editor (Admin) ------------------------------------------------------------------------------------------------

const RULE_LABELS: Record<string, string> = {
  manual: 'Ticked by hand', brief: 'A brief exists', canon: 'Series bible entries', manuscript: 'Manuscript linked', outline: 'Outline saved', words: 'Draft reaches its goal',
  edit_pass: 'Editorial pass closed', continuity: 'Continuity clear', cover_approved: 'Cover approved', preflight_clear: 'Preflight clear', approval: 'Sign-off', market_links: 'Market categories linked',
  comps: 'Comps linked', release_plan: 'Release plan made', launch_review: 'Launch reviewed'
};
const ruleText = (r: Rule | undefined): string => {
  if (!r || r.kind === 'manual') return RULE_LABELS.manual!;
  const extra = 'brief' in r ? r.brief : 'canon' in r ? `${r.min} ${r.canon}` : 'pass' in r ? r.pass : 'label' in r ? `“${r.label}”` : 'min' in r && r.min ? String(r.min) : '';
  return `${RULE_LABELS[r.kind] ?? r.kind}${extra ? `: ${extra}` : ''}`;
};

/** The Studio's production template: titles, phases, days from release, durations and whether a task holds its phase. Saving makes a new version. */
export function ProductionTemplateEditor() {
  const [t, setT] = useState<ProductionTemplate | null>(null);
  const [draft, setDraft] = useState<ProductionBody | null>(null);
  const [level, setLevel] = useState<PlanLevel>('book');
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowRecord[]>([]);
  const bodyOf = (x: ProductionBody): ProductionBody => ({ seriesPhases: x.seriesPhases, bookPhases: x.bookPhases, tasks: x.tasks, ...(x.doneStage ? { doneStage: x.doneStage } : {}) });
  const load = (x: ProductionTemplate) => {
    setT(x);
    setDraft(bodyOf(x));
  };
  useEffect(() => void api.work.productionTemplate().then(load, (e) => setError((e as Error).message)), []);
  const [advanced, setAdvanced] = useState(false);
  useEffect(() => void api.workflow?.state().then((s) => setWorkflows(s.available ? s.workflows : []), () => undefined), []);
  if (!t || !draft) return error ? <section className="card"><h3>Production template</h3><p className="error small">{error}</p></section> : null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(bodyOf(t));
  const phases = level === 'series' ? draft.seriesPhases : draft.bookPhases;
  const set = (key: string, patch: Partial<ProductionTask>) => setDraft({ ...draft, tasks: draft.tasks.map((x) => (x.key === key ? { ...x, ...patch } : x)) });
  const add = () => {
    const key = `${level === 'series' ? 's' : 'b'}.custom${Date.now().toString(36)}`;
    setDraft({ ...draft, tasks: [...draft.tasks, { key, title: 'New task', level, phase: phases[phases.length - 1]!.key, offsetDays: 0, durationDays: 3, required: false }] });
  };
  const remove = (key: string) => setDraft({ ...draft, tasks: draft.tasks.filter((x) => x.key !== key).map((x) => (x.dependsOn?.includes(key) ? { ...x, dependsOn: x.dependsOn.filter((d) => d !== key) } : x)) });
  const save = async () => {
    setError(null);
    setNote(null);
    try {
      load(await api.work.saveProductionTemplate({ body: draft, basedOn: t.version }));
      setNote('Saved as a new version. New plans use it; Books already planned keep the version they were planned from.');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <section className="card prod-template" aria-labelledby="a-prod">
      <h3 id="a-prod">Production template</h3>
      <p className="muted small">The tasks every new Series and Book is planned from, in phases, with their dates as days before release (Books) and how long each takes. A required task holds its phase open. Version {t.version || 'shipped with Cadrel'}{t.createdAt ? `, saved ${t.createdAt.slice(0, 10)}` : ''}.</p>
      <div className="seg" role="group" aria-label="Level">
        {(['book', 'series'] as const).map((l) => <button key={l} type="button" aria-pressed={level === l} onClick={() => setLevel(l)}>{l === 'book' ? 'Book' : 'Series'}</button>)}
      </div>
      <table className="prod-table">
        <thead><tr><th>Task</th><th>Phase</th><th>Track</th>{level === 'book' && <th title="Days from release; negative is before">Due (days)</th>}<th>Takes (days)</th><th>Required</th><th>Done when</th><th /></tr></thead>
        <tbody>
          {draft.tasks.filter((x) => x.level === level).map((x) => (
            <tr key={x.key}>
              <td><input value={x.title} onChange={(e) => set(x.key, { title: e.target.value })} aria-label={`Title of ${x.title}`} maxLength={200} /></td>
              <td><select value={x.phase} onChange={(e) => set(x.key, { phase: e.target.value })} aria-label={`Phase of ${x.title}`}>{phases.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></td>
              <td><select value={x.track ?? ''} onChange={(e) => set(x.key, { track: (e.target.value || undefined) as TaskTrack | undefined })} aria-label={`Track of ${x.title}`}><option value="">—</option>{Object.entries(TRACK_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
              {level === 'book' && <td><input type="number" className="num" value={x.offsetDays} onChange={(e) => set(x.key, { offsetDays: Math.round(Number(e.target.value) || 0) })} aria-label={`Days from release of ${x.title}`} /></td>}
              <td><input type="number" className="num" min={0} value={x.durationDays} onChange={(e) => set(x.key, { durationDays: Math.max(0, Math.round(Number(e.target.value) || 0)) })} aria-label={`Duration of ${x.title}`} /></td>
              <td><input type="checkbox" checked={x.required} onChange={(e) => set(x.key, { required: e.target.checked })} aria-label={`${x.title} is required`} /></td>
              <td className="muted small">{ruleText(x.rule)}</td>
              <td><button type="button" className="quiet" onClick={() => remove(x.key)} aria-label={`Remove ${x.title}`}>×</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {error && <p className="error small" role="alert">{error}</p>}
      {note && <p className="muted small" role="status">{note}</p>}
      {level === 'book' && <PhaseStages draft={draft} workflows={workflows} onChange={setDraft} />}
      <div className="actions">
        <button type="button" onClick={add}>Add a task</button>
        <button type="button" disabled={!dirty} onClick={() => load(t)}>Discard changes</button>
        <button type="button" className="primary" disabled={!dirty} onClick={() => void save()}>Save as a new version</button>
      </div>
      <details className="prod-advanced" onToggle={(e) => setAdvanced((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>Advanced: stages and workflows</summary>
        <p className="muted small">The stages above come from these workflows. A Book with a production plan moves through them as its phases finish, so their gates only matter for Books made without a plan; for a planned Book, each phase’s required tasks are its gate.</p>
        {advanced && <WorkflowBuilder />}
      </details>
    </section>
  );
}

/**
 * Which workflow stage a planned Book is in during each of its phases, and once it is finished (docs/OVERHAUL-PLAN.md 5.4). The stages offered are
 * those of the workflow new Books start in (else every workflow's). A phase left on "stays where it is" does not move the Book.
 */
function PhaseStages({ draft, workflows, onChange }: { draft: ProductionBody; workflows: WorkflowRecord[]; onChange: (b: ProductionBody) => void }) {
  const forBooks = workflows.find((w) => w.defaultFor.includes('subproject'));
  const stages: Stage[] = forBooks ? forBooks.stages : [...new Map(workflows.flatMap((w) => w.stages).map((x) => [x.key, x])).values()];
  // A template saved before phases had stages shows (and saves) the shipped default's.
  const shipped: Record<string, string | undefined> = { details: 'planning', outline: 'planning', write: 'drafting', edit: 'revising', publish: 'editing', launch: 'editing' };
  const anySet = draft.bookPhases.some((p) => p.stage);
  const stageOf = (key: string) => draft.bookPhases.find((p) => p.key === key)?.stage ?? (anySet ? '' : shipped[key] ?? '');
  const done = draft.doneStage ?? (anySet ? '' : 'published');
  const options = (value: string) => (
    <>
      <option value="">— stays where it is</option>
      {stages.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
      {value && !stages.some((x) => x.key === value) && <option value={value}>{value} (not in the workflow)</option>}
    </>
  );
  const fill = () => draft.bookPhases.map((p) => ({ ...p, stage: stageOf(p.key) || undefined }));
  const setPhase = (key: string, stage: string) => onChange({ ...draft, doneStage: done || undefined, bookPhases: fill().map((p) => (p.key === key ? { ...p, stage: stage || undefined } : p)) });
  const setDone = (stage: string) => onChange({ ...draft, bookPhases: fill(), doneStage: stage || undefined });
  return (
    <div className="phase-stages">
      <h4>Stage of a Book in each phase</h4>
      <p className="muted small">A planned Book’s stage follows its phase: when the last required task of a phase is done it moves to the next phase’s stage, with no gate to pass. On hold and closing stay moves made by hand.{forBooks ? ` Stages of “${forBooks.name}”, the workflow new Books start in.` : ''}</p>
      <table className="phase-stage-table">
        <thead><tr><th>Phase</th><th>Stage</th></tr></thead>
        <tbody>
          {draft.bookPhases.map((p) => (
            <tr key={p.key}>
              <td>{p.name}</td>
              <td><select value={stageOf(p.key)} onChange={(e) => setPhase(p.key, e.target.value)} aria-label={`Stage during ${p.name}`}>{options(stageOf(p.key))}</select></td>
            </tr>
          ))}
          <tr>
            <td><i>Every phase done</i></td>
            <td><select value={done} onChange={(e) => setDone(e.target.value)} aria-label="Stage when every phase is done">{options(done)}</select></td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
