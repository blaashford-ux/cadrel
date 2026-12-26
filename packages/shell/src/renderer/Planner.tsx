import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { inViewScope } from '@cadrel/kernel';
import type { PlanProject, PlanState, StudioState } from '../shared/api';
import { usePageScope } from './PageScope';
import { byDate, lateTasks, monthGrid, monthTitle, relativeDay, shiftMonth } from './calendar';

const api = window.cadrel.work;
type Ready = Extract<PlanState, { available: true }>;

import { TASK_PRIORITIES, TASK_STATUSES, TASK_STATUS_NAMES, type TaskStatus } from '@cadrel/kernel';
import { TaskPanel } from './TaskPanel';
import { assistantBadge } from './AssistantBox';
import { useStudios } from './useStudios';
import {
  BOARD_COLUMNS, NO_FILTER, PRODUCTION_CHANGED, byUrgency, filterTasks, labelsIn, lanes, loadViews, saveViews, sortTasks, timelineModel, type TimelineBar, type PlannerFilter, type PlannerTask, type SavedView, type SortKey, type Swimlane
} from './plannerModel';

const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
type Tab = 'board' | 'list' | 'timeline' | 'calendar' | 'stages';
const TAB_NAMES: Record<Tab, string> = { board: 'Board', list: 'List', timeline: 'Timeline', calendar: 'Calendar', stages: 'Stages' };

/** Another page asks the Planner to open a task (a notification, a task on the Overview). */
let wantedTask: string | null = null;
export function openTask(taskId: string) {
  wantedTask = taskId;
  void window.cadrel.navigate('planner');
}

interface Props {
  /** Changes elsewhere (a stage move, a task) reload the plan. */
  studio: StudioState | null;
  onProject: (id: string) => void;
}

/**
 * The Planner (docs/OVERHAUL-PLAN.md section 7): the open Series' (or Book's) tasks as a Board (columns by status, drag to move, swimlanes by
 * Book, person, phase or track), a List (sortable, edited in place, several at once), the Calendar, and the Books' Stages. A task opens in a
 * panel with everything about it. Filters can be saved as views.
 */
export function Planner({ studio, onProject }: Props) {
  const [plan, setPlan] = useState<PlanState | null>(null);
  const ps = usePageScope('planner');
  const [tab, setTab] = useState<Tab>('board');
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<PlannerFilter>(NO_FILTER);
  const [lane, setLane] = useState<Swimlane>('none');
  const [openId, setOpenId] = useState<string | null>(() => {
    const t = wantedTask;
    wantedTask = null;
    return t;
  });
  const [checks, setChecks] = useState<Record<string, { done: number; total: number }>>({});
  const [views, setViews] = useState<SavedView[]>([]);
  const studioId = useStudios()?.activeId ?? 'local';
  useEffect(() => setViews(loadViews(studioId)), [studioId]);

  const reload = useCallback(() => {
    void api.plan().then((p) => (setPlan(p), setError(null)), (e) => setError(clean(e)));
  }, []);
  useEffect(reload, [studio, reload]);
  useEffect(() => {
    window.addEventListener(PRODUCTION_CHANGED, reload);
    return () => window.removeEventListener(PRODUCTION_CHANGED, reload);
  }, [reload]);
  // the assistant claims, logs and submits in the background: its badges follow
  useEffect(() => window.cadrel.assistant.onChanged(reload), [reload]);
  useEffect(() => {
    if (plan?.available && plan.tasks.length) void api.checklists(plan.tasks.map((t) => t.id)).then(setChecks, () => undefined);
  }, [plan]);

  if (error && !plan) return <div className="banner error" role="alert">{error}</div>;
  if (!plan) return <p className="muted">Loading…</p>;
  if (!plan.available) return <section className="card"><p className="muted">{plan.reason}</p></section>;
  // The Project in scope: its Books' stages and its tasks, deadlines and what is inside it; closed Books are left out with the rest of the scope.
  const view: Ready = ps.scope && studio ? { ...plan, projects: plan.projects.filter((p) => inViewScope(studio.tree, ps.scope!, p.id)), tasks: plan.tasks.filter((t) => inViewScope(studio.tree, ps.scope!, t.projectId)) } : plan;
  const tasks = view.tasks as PlannerTask[];
  const shown = filterTasks(tasks, filter, plan.me);
  const nameOf = (id: string) => plan.people.find((p) => p.id === id)?.name ?? 'Someone';
  const opened = openId ? (plan.tasks as PlannerTask[]).find((t) => t.id === openId) ?? null : null;
  /** Where a new task goes: the Book in scope, else the Series. */
  const home = ps.scope?.book ?? ps.scope?.project ?? null;
  const move = (id: string, status: TaskStatus) => api.setStatus(id, status).then(reload, (e) => setError(clean(e)));
  const add = (title: string, extra: { status?: TaskStatus; projectId?: string } = {}) =>
    home ? api.createTask({ projectId: extra.projectId ?? home, title, status: extra.status }).then((t) => (reload(), t), (e) => (setError(clean(e)), null)) : Promise.resolve(null);
  const remember = (name: string) => {
    const next = [...views.filter((v) => v.name !== name), { name, filter, lane }];
    setViews(next);
    saveViews(studioId, next);
  };
  const forget = (name: string) => {
    const next = views.filter((v) => v.name !== name);
    setViews(next);
    saveViews(studioId, next);
  };

  return (
    <div className={`planner${opened ? ' with-panel' : ''}`}>
      <div className="planner-main">
        <div className="row planner-top">
          <div className="tabs" role="tablist" aria-label="Planner">
            {(['board', 'list', 'timeline', 'calendar', 'stages'] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{TAB_NAMES[t]}</button>
            ))}
          </div>
          {(tab === 'board' || tab === 'list') && home && <NewTask onAdd={(title) => add(title).then((t) => t && setOpenId(t.id))} />}
        </div>
        {(tab === 'board' || tab === 'list') && (
          <Filters filter={filter} setFilter={setFilter} lane={tab === 'board' ? lane : null} setLane={setLane} people={plan.people} me={plan.me} labels={labelsIn(tasks)} views={views} onView={(v) => (setFilter(v.filter), setLane(v.lane))} onSave={remember} onForget={forget} />
        )}
        {error && <div className="banner error" role="alert">{error} <button type="button" className="link" onClick={() => setError(null)}>Dismiss</button></div>}
        {tab === 'board' && <Board tasks={shown} all={tasks} lane={lane} showBook={!ps.scope?.book} nameOf={nameOf} checks={checks} today={plan.today} onOpen={setOpenId} onMove={move} onAdd={home ? (title, status, projectId) => add(title, { status, projectId }) : null} />}
        {tab === 'list' && <TaskTable tasks={shown} people={plan.people} me={plan.me} nameOf={nameOf} today={plan.today} onOpen={setOpenId} onChanged={reload} onError={setError} />}
        {tab === 'timeline' && <Timeline tasks={tasks} today={plan.today} onOpen={setOpenId} />}
        {tab === 'calendar' && <Calendar plan={view} onProject={onProject} onOpen={setOpenId} />}
        {tab === 'stages' && <Pipeline plan={view} onProject={onProject} />}
      </div>
      {opened && <TaskPanel task={opened} tasks={plan.tasks as PlannerTask[]} people={plan.people} me={plan.me} onClose={() => setOpenId(null)} onChanged={reload} onOpen={setOpenId} />}
    </div>
  );
}

/**
 * The Timeline (docs/OVERHAUL-PLAN.md section 5.3): every dated task as a bar from its start to its due date, by Book and then by track, with
 * each Book's release date, today, and a line from each task to what waits on it.
 */
function Timeline({ tasks, today, onOpen }: { tasks: PlannerTask[]; today: string; onOpen: (id: string) => void }) {
  const [releases, setReleases] = useState<Record<string, string | null>>({});
  const ids = useMemo(() => [...new Set(tasks.map((t) => t.projectId))].sort(), [tasks]);
  useEffect(() => {
    let live = true;
    void window.cadrel.work.plans(ids).then((ps) => live && setReleases(Object.fromEntries(ps.map((p) => [p.projectId, p.targetDate]))), () => undefined);
    return () => {
      live = false;
    };
  }, [ids.join('|')]);
  const m = useMemo(() => timelineModel(tasks, today, releases), [tasks, today, releases]);
  if (!m.groups.length) return <p className="muted pad">No task has a date yet. Plan a Book with a release date (on its Overview) and its tasks appear here.</p>;
  // Rows, in order, so a dependency can be drawn from one bar to another.
  const rows: { bar: TimelineBar }[] = [];
  for (const g of m.groups) for (const l of g.lanes) for (const b of l.bars) rows.push({ bar: b });
  const rowOf = new Map(rows.map((r, i) => [r.bar.id, i]));
  const ROW = 24;
  let index = 0;
  return (
    <div className="timeline" aria-label="Timeline">
      <div className="tl-head">
        <div className="tl-label" />
        <div className="tl-axis">{m.months.map((x) => <span key={x.left} className="tl-month" style={{ left: `${x.left}%` }}>{x.label}</span>)}</div>
      </div>
      <div className="tl-body">
        <div className="tl-labels">
          {m.groups.map((g) => (
            <div key={g.projectId} className="tl-group">
              <div className="tl-book">{g.projectName}{g.release && <span className="muted small">{' · release '}{g.release.date}</span>}</div>
              {g.lanes.map((l) => (
                <div key={l.track} className="tl-lane">
                  <div className="tl-track muted small">{l.track ? l.track.charAt(0).toUpperCase() + l.track.slice(1) : 'Other'}</div>
                  {l.bars.map((b) => <div key={b.id} className="tl-rowlabel" style={{ height: ROW }} title={b.title}>{b.title}</div>)}
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="tl-chart">
          {m.today !== null && <div className="tl-today" style={{ left: `${m.today}%` }} title={`Today, ${today}`} />}
          {m.groups.map((g) => (
            <div key={g.projectId} className="tl-group">
              <div className="tl-book">{g.release && <span className="tl-release" style={{ left: `${g.release.left}%` }} title={`Release ${g.release.date}`}>◆</span>}</div>
              {g.lanes.map((l) => (
                <div key={l.track} className="tl-lane">
                  <div className="tl-track" />
                  {l.bars.map((b) => {
                    index++;
                    return (
                      <div key={b.id} className="tl-row" style={{ height: ROW }}>
                        <button type="button" className={`tl-bar track-${b.track ?? 'other'}${b.late ? ' late' : ''}${b.done ? ' done' : ''}${b.deadline ? ' deadline' : ''}`} style={{ left: `${b.left}%`, width: `${b.width}%` }} title={`${b.title}: ${b.start === b.due ? b.due : `${b.start} → ${b.due}`}`} onClick={() => onOpen(b.id)} aria-label={`${b.title}, due ${b.due}`} data-row={index} />
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
          <TimelineLinks rows={rows} rowOf={rowOf} />
        </div>
      </div>
      {m.undated > 0 && <p className="muted small">{m.undated} open task{m.undated === 1 ? ' has' : 's have'} no date and {m.undated === 1 ? 'is' : 'are'} not shown.</p>}
    </div>
  );
}

/** The dependency lines, drawn once the bars are laid out: from the end of what a task waits on to the start of the task. */
function TimelineLinks({ rows, rowOf }: { rows: { bar: TimelineBar }[]; rowOf: Map<string, number> }) {
  const ref = useRef<SVGSVGElement | null>(null);
  const [lines, setLines] = useState<{ key: string; d: string }[]>([]);
  useLayoutEffect(() => {
    const svg = ref.current;
    const chart = svg?.parentElement;
    if (!svg || !chart) return;
    const box = chart.getBoundingClientRect();
    const rect = (id: string) => (chart.querySelector(`[data-row="${(rowOf.get(id) ?? -1) + 1}"]`) as HTMLElement | null)?.getBoundingClientRect();
    const out: { key: string; d: string }[] = [];
    for (const { bar } of rows) {
      const to = rect(bar.id);
      for (const d of bar.dependsOn) {
        const from = rowOf.has(d) ? rect(d) : undefined;
        if (!from || !to) continue;
        const x1 = from.right - box.left, y1 = from.top + from.height / 2 - box.top, x2 = to.left - box.left, y2 = to.top + to.height / 2 - box.top;
        out.push({ key: `${d}>${bar.id}`, d: `M${x1},${y1} C${x1 + 12},${y1} ${x2 - 12},${y2} ${x2},${y2}` });
      }
    }
    setLines(out);
  }, [rows, rowOf]);
  return <svg ref={ref} className="tl-links" aria-hidden="true">{lines.map((l) => <path key={l.key} d={l.d} />)}</svg>;
}

function NewTask({ onAdd }: { onAdd: (title: string) => Promise<unknown> }) {
  const [v, setV] = useState('');
  return (
    <form className="row new-task" onSubmit={(e) => (e.preventDefault(), v.trim() && void onAdd(v.trim()).then(() => setV('')))}>
      <input aria-label="New task" placeholder="New task…" value={v} onChange={(e) => setV(e.target.value)} />
      <button type="submit" className="primary" disabled={!v.trim()}>Add task</button>
    </form>
  );
}

function Filters(p: {
  filter: PlannerFilter; setFilter: (f: PlannerFilter) => void; lane: Swimlane | null; setLane: (l: Swimlane) => void; people: { id: string; name: string }[]; me: string; labels: string[];
  views: SavedView[]; onView: (v: SavedView) => void; onSave: (name: string) => void; onForget: (name: string) => void;
}) {
  const f = p.filter;
  const set = (patch: Partial<PlannerFilter>) => p.setFilter({ ...f, ...patch });
  const [naming, setNaming] = useState<string | null>(null);
  return (
    <div className="row planner-filters" role="group" aria-label="Filters">
      <input type="search" aria-label="Search tasks" placeholder="Search…" value={f.text} onChange={(e) => set({ text: e.target.value })} />
      <select aria-label="Whose tasks" value={f.who} onChange={(e) => set({ who: e.target.value })}>
        <option value="">Everyone’s</option>
        <option value="me">Mine</option>
        <option value="none">Unassigned</option>
        {p.people.filter((x) => x.id !== p.me).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <select aria-label="Priority filter" value={f.priority} onChange={(e) => set({ priority: e.target.value as PlannerFilter['priority'] })}>
        <option value="">Any priority</option>
        {TASK_PRIORITIES.map((x) => <option key={x} value={x}>{x.charAt(0).toUpperCase() + x.slice(1)}</option>)}
      </select>
      {p.labels.length > 0 && (
        <select aria-label="Label filter" value={f.label} onChange={(e) => set({ label: e.target.value })}>
          <option value="">Any label</option>
          {p.labels.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
      )}
      {p.lane && (
        <select aria-label="Swimlanes" value={p.lane} onChange={(e) => p.setLane(e.target.value as Swimlane)}>
          <option value="none">No swimlanes</option>
          <option value="book">By Book</option>
          <option value="assignee">By person</option>
          <option value="phase">By phase</option>
          <option value="track">By track</option>
        </select>
      )}
      <label className="inline small muted"><input type="checkbox" checked={f.subtasks} onChange={(e) => set({ subtasks: e.target.checked })} /> Subtasks</label>
      <label className="inline small muted"><input type="checkbox" checked={f.closed} onChange={(e) => set({ closed: e.target.checked })} /> Finished</label>
      <span className="grow" />
      {p.views.length > 0 && (
        <select aria-label="Saved views" value="" onChange={(e) => { const v = p.views.find((x) => x.name === e.target.value); if (v) p.onView(v); }}>
          <option value="">Saved views…</option>
          {p.views.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
        </select>
      )}
      {naming === null ? (
        <button type="button" className="link" onClick={() => setNaming('')}>Save view</button>
      ) : (
        <form className="row" onSubmit={(e) => (e.preventDefault(), naming.trim() && (p.onSave(naming.trim()), setNaming(null)))}>
          <input aria-label="View name" placeholder="Name this view" value={naming} onChange={(e) => setNaming(e.target.value)} autoFocus />
          <button type="submit" disabled={!naming.trim()}>Save</button>
          <button type="button" className="link" onClick={() => setNaming(null)}>Cancel</button>
        </form>
      )}
      {p.views.length > 0 && naming === null && (
        <select aria-label="Forget a view" value="" onChange={(e) => e.target.value && p.onForget(e.target.value)}>
          <option value="">Forget…</option>
          {p.views.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
        </select>
      )}
    </div>
  );
}

const PRIORITY_MARK: Record<string, string> = { urgent: '⏫', high: '▲', normal: '', low: '▽' };
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

function Board({ tasks, all, lane, showBook, nameOf, checks, today, onOpen, onMove, onAdd }: {
  tasks: PlannerTask[]; all: PlannerTask[]; lane: Swimlane; /** The Series is shown (not one Book), so each card says its Book. */ showBook: boolean; nameOf: (id: string) => string; checks: Record<string, { done: number; total: number }>; today: string;
  onOpen: (id: string) => void; onMove: (id: string, s: TaskStatus) => Promise<unknown>; onAdd: ((title: string, status: TaskStatus, projectId?: string) => Promise<unknown>) | null;
}) {
  const [over, setOver] = useState<string | null>(null);
  const rows = lanes(tasks, lane, nameOf);
  if (all.length === 0) return <p className="muted pad">No tasks yet. Add the first above; it lands in To do.</p>;
  return (
    <section aria-label="Board" className="board">
      {rows.map((r) => (
        <div key={r.key} className="board-lane" aria-label={r.name || undefined}>
          {lane !== 'none' && <h4 className="lane-name">{r.name} <span className="count">{r.tasks.length}</span></h4>}
          <div className="board-cols">
            {BOARD_COLUMNS.map((s) => {
              const here = r.tasks.filter((t) => t.status === s).sort(byUrgency);
              const id = `${r.key}|${s}`;
              return (
                <div
                  key={s} className={`board-col${over === id ? ' over' : ''}`} role="list" aria-label={`${TASK_STATUS_NAMES[s]}, ${here.length}`}
                  onDragOver={(e) => (e.preventDefault(), setOver(id))} onDragLeave={() => setOver(null)}
                  onDrop={(e) => { e.preventDefault(); setOver(null); const t = e.dataTransfer.getData('text/x-cadrel-task'); if (t) void onMove(t, s); }}
                >
                  <h5>{TASK_STATUS_NAMES[s]} <span className="count">{here.length}</span></h5>
                  {here.map((t) => {
                    const subs = all.filter((x) => x.parentId === t.id);
                    const c = checks[t.id];
                    const late = t.state === 'open' && t.due && t.due < today;
                    return (
                      <div key={t.id} role="listitem" className={`board-card prio-${t.priority}`} draggable onDragStart={(e) => (e.dataTransfer.setData('text/x-cadrel-task', t.id), (e.dataTransfer.effectAllowed = 'move'))}>
                        <button type="button" className="board-open" onClick={() => onOpen(t.id)}>
                          {PRIORITY_MARK[t.priority] && <span className="prio" title={t.priority}>{PRIORITY_MARK[t.priority]}</span>} {t.title}
                        </button>
                        <div className="card-meta small">
                          {showBook && lane !== 'book' && <span className="muted">{t.projectName}</span>}
                          {t.labels.map((l) => <span key={l} className="chip">{l}</span>)}
                          {t.due && <span className={late ? 'warn' : 'muted'}>{late ? 'late ' : ''}{t.due.slice(5)}</span>}
                          {subs.length > 0 && <span className="muted" title="Subtasks done">⊟ {subs.filter((x) => x.state === 'done').length}/{subs.length}</span>}
                          {c && c.total > 0 && <span className="muted" title="Checklist">☑ {c.done}/{c.total}</span>}
                          {assistantBadge(t.assistant) && <span className="chip assistant-chip" title="The assistant has this task">✦ {assistantBadge(t.assistant)}</span>}
                          {t.assigneeId && <span className="avatar-dot" title={nameOf(t.assigneeId)}>{initials(nameOf(t.assigneeId))}</span>}
                        </div>
                      </div>
                    );
                  })}
                  {onAdd && s === 'todo' && <QuickAdd onAdd={(title) => onAdd(title, s, lane === 'book' && r.key ? r.key : undefined)} />}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}

function QuickAdd({ onAdd }: { onAdd: (title: string) => Promise<unknown> }) {
  const [v, setV] = useState<string | null>(null);
  if (v === null) return <button type="button" className="link small quick-add" onClick={() => setV('')}>+ Add</button>;
  return (
    <form onSubmit={(e) => (e.preventDefault(), v.trim() && void onAdd(v.trim()).then(() => setV('')))}>
      <input aria-label="Quick add a task" autoFocus placeholder="Title, then Enter" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => !v.trim() && setV(null)} onKeyDown={(e) => e.key === 'Escape' && setV(null)} />
    </form>
  );
}

function TaskTable({ tasks, people, me, nameOf, today, onOpen, onChanged, onError }: {
  tasks: PlannerTask[]; people: { id: string; name: string }[]; me: string; nameOf: (id: string) => string; today: string; onOpen: (id: string) => void; onChanged: () => void; onError: (m: string) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: 'status', asc: true });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const rows = sortTasks(tasks, sort.key, sort.asc, nameOf);
  const head = (key: SortKey, label: string) => (
    <th scope="col" aria-sort={sort.key === key ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="link" onClick={() => setSort({ key, asc: sort.key === key ? !sort.asc : true })}>{label}{sort.key === key ? (sort.asc ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );
  const each = async (job: (id: string) => Promise<unknown>) => {
    const failed: string[] = [];
    for (const id of [...picked]) await job(id).catch((e) => failed.push(clean(e)));
    if (failed.length) onError(`${failed.length} could not be changed: ${failed[0]}`);
    setPicked(new Set());
    onChanged();
  };
  const one = (job: Promise<unknown>) => job.then(onChanged, (e) => onError(clean(e)));
  const all = rows.length > 0 && rows.every((t) => picked.has(t.id));
  if (tasks.length === 0) return <p className="muted pad">No tasks match.</p>;
  return (
    <section aria-label="List">
      {picked.size > 0 && (
        <div className="row bulk-bar" role="group" aria-label="Change the chosen tasks">
          <strong>{picked.size} chosen</strong>
          <select aria-label="Set status of chosen" value="" onChange={(e) => { const v = e.target.value as TaskStatus; if (v) void each((id) => api.setStatus(id, v)); }}>
            <option value="">Status…</option>
            {TASK_STATUSES.map((s) => <option key={s} value={s}>{TASK_STATUS_NAMES[s]}</option>)}
          </select>
          <select aria-label="Assign chosen" value="" onChange={(e) => { const v = e.target.value; if (v) void each((id) => api.updateTask(id, { assigneeId: v === '-' ? null : v })); }}>
            <option value="">Assign…</option>
            <option value="-">Unassigned</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === me ? ' (you)' : ''}</option>)}
          </select>
          <select aria-label="Set priority of chosen" value="" onChange={(e) => { const v = e.target.value as PlannerTask['priority']; if (v) void each((id) => api.updateTask(id, { priority: v })); }}>
            <option value="">Priority…</option>
            {TASK_PRIORITIES.map((x) => <option key={x} value={x}>{x.charAt(0).toUpperCase() + x.slice(1)}</option>)}
          </select>
          <button type="button" className="link" onClick={() => setPicked(new Set())}>Clear</button>
        </div>
      )}
      <table className="task-table">
        <thead>
          <tr>
            <th scope="col"><input type="checkbox" aria-label="Choose all" checked={all} onChange={(e) => setPicked(e.target.checked ? new Set(rows.map((t) => t.id)) : new Set())} /></th>
            {head('title', 'Task')}{head('status', 'Status')}{head('assignee', 'Assignee')}{head('priority', 'Priority')}{head('due', 'Due')}{head('book', 'Series / Book')}
            <th scope="col">Labels</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td><input type="checkbox" aria-label={`Choose ${t.title}`} checked={picked.has(t.id)} onChange={(e) => setPicked((old) => { const n = new Set(old); if (e.target.checked) n.add(t.id); else n.delete(t.id); return n; })} /></td>
              <td><button type="button" className="link" onClick={() => onOpen(t.id)}>{t.parentId ? '↳ ' : ''}{t.title}</button>{assistantBadge(t.assistant) && <span className="chip assistant-chip small"> ✦ {assistantBadge(t.assistant)}</span>}</td>
              <td>
                <select aria-label={`Status of ${t.title}`} value={t.status} onChange={(e) => void one(api.setStatus(t.id, e.target.value as TaskStatus))}>
                  {TASK_STATUSES.map((s) => <option key={s} value={s}>{TASK_STATUS_NAMES[s]}</option>)}
                </select>
              </td>
              <td>
                <select aria-label={`Assignee of ${t.title}`} value={t.assigneeId ?? ''} disabled={t.state !== 'open'} onChange={(e) => void one(api.updateTask(t.id, { assigneeId: e.target.value || null }))}>
                  <option value="">Unassigned</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </td>
              <td className="small">{t.priority}</td>
              <td className={`small${t.state === 'open' && t.due && t.due < today ? ' warn' : ''}`}>{t.due ?? ''}</td>
              <td className="small muted">{t.projectName}</td>
              <td>{t.labels.map((l) => <span key={l} className="chip">{l}</span>)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Pipeline({ plan, onProject }: { plan: Ready; onProject: (id: string) => void }) {
  const [wfId, setWfId] = useState(plan.workflows[0]?.id ?? '');
  const [level, setLevel] = useState<'all' | 'top' | 'sub'>('all');
  const wf = plan.workflows.find((w) => w.id === wfId) ?? plan.workflows[0];
  if (!wf) return <p className="muted pad">No projects yet. Create one on the Projects page and it appears here, in its workflow’s first stage.</p>;
  const mine = plan.projects.filter((p) => p.workflowId === wf.id && (level === 'all' || (level === 'top') === (p.path.length === 0)));
  const noStage = mine.filter((p) => !wf.stages.some((s) => s.key === p.stage));
  return (
    <section aria-label="Stages">
      <div className="row">
        <label className="inline"><span className="muted small">Workflow</span>
          <select value={wf.id} onChange={(e) => setWfId(e.target.value)} aria-label="Workflow">{plan.workflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
        </label>
        <label className="inline"><span className="muted small">Show</span>
          <select value={level} onChange={(e) => setLevel(e.target.value as typeof level)} aria-label="Level">
            <option value="all">Projects and subprojects</option><option value="top">Projects only</option><option value="sub">Subprojects only</option>
          </select>
        </label>
        <span className="muted small">{mine.length} project{mine.length === 1 ? '' : 's'} in this workflow</span>
      </div>
      <div className="pipeline" role="list">
        {wf.stages.map((s) => {
          const here = mine.filter((p) => p.stage === s.key);
          return (
            <div key={s.key} className="pipe-col" role="listitem" aria-label={`${s.name}, ${here.length}`}>
              <h4 style={{ borderColor: s.color || undefined }}>{s.name} <span className="count">{here.length}</span></h4>
              {here.map((p) => <Card key={p.id} p={p} today={plan.today} onProject={onProject} />)}
              {here.length === 0 && <p className="muted small">Nothing here.</p>}
            </div>
          );
        })}
      </div>
      {noStage.length > 0 && <p className="muted small">Not in a stage of this workflow: {noStage.map((p) => p.name).join(', ')}.</p>}
    </section>
  );
}

function Card({ p, today, onProject }: { p: PlanProject; today: string; onProject: (id: string) => void }) {
  return (
    <button type="button" className="pipe-card" onClick={() => onProject(p.id)}>
      <strong>{p.name}</strong>
      {p.path.length > 0 && <span className="muted small">in {p.path.join(' / ')}</span>}
      <span className="small">
        <span className="chip">{p.kind}</span>
        {p.openTasks > 0 && <span className="muted"> {p.openTasks} open task{p.openTasks === 1 ? '' : 's'}</span>}
        {p.late > 0 && <span className="warn"> {p.late} late</span>}
        {p.nextDue && p.late === 0 && <span className="muted"> next {relativeDay(p.nextDue, today)}</span>}
      </span>
    </button>
  );
}

function Calendar({ plan, onOpen }: { plan: Ready; onProject: (id: string) => void; onOpen: (taskId: string) => void }) {
  const [y0, m0] = plan.today.split('-').map(Number) as [number, number];
  const [ym, setYm] = useState({ year: y0, month0: m0 - 1 });
  const [who, setWho] = useState<'all' | 'me'>('all');
  const [showDone, setShowDone] = useState(true);
  const tasks = useMemo(() => plan.tasks.filter((t) => (who === 'all' || t.assigneeId === plan.me) && (showDone || t.state === 'open')), [plan, who, showDone]);
  const days = useMemo(() => byDate(tasks), [tasks]);
  const weeks = monthGrid(ym.year, ym.month0);
  const late = lateTasks(tasks, plan.today);
  const undated = tasks.filter((t) => !t.due && t.state === 'open');
  const nameOf = (id: string | null) => (id ? plan.people.find((p) => p.id === id)?.name ?? '' : '');
  const go = (by: number) => setYm((c) => shiftMonth(c.year, c.month0, by));
  return (
    <section aria-label="Calendar" className="cal-wrap">
      <div className="row">
        <button type="button" aria-label="Previous month" onClick={() => go(-1)}>‹</button>
        <h3 className="cal-title" aria-live="polite">{monthTitle(ym.year, ym.month0)}</h3>
        <button type="button" aria-label="Next month" onClick={() => go(1)}>›</button>
        <button type="button" onClick={() => setYm({ year: y0, month0: m0 - 1 })}>Today</button>
        <label className="inline"><span className="muted small">Whose</span>
          <select value={who} onChange={(e) => setWho(e.target.value as 'all' | 'me')} aria-label="Whose work"><option value="all">Everyone’s</option><option value="me">Mine</option></select>
        </label>
        <label className="inline small muted"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Finished work</label>
      </div>
      <div className="cal-body">
        <table className="cal" aria-label={monthTitle(ym.year, ym.month0)}>
          <thead><tr>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <th key={d} scope="col">{d}</th>)}</tr></thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w[0]}>
                {w.map((d) => {
                  const inMonth = Number(d.slice(5, 7)) - 1 === ym.month0;
                  const items = days.get(d) ?? [];
                  return (
                    <td key={d} className={`${inMonth ? '' : 'out'}${d === plan.today ? ' today' : ''}`} aria-label={d}>
                      <span className="cal-day">{Number(d.slice(8))}</span>
                      <ul className="plain">
                        {items.slice(0, 4).map((t) => (
                          <li key={t.id}>
                            <button type="button" className={`cal-item${t.kind === 'deadline' ? ' deadline' : ''}${t.state !== 'open' ? ' done' : ''}${t.state === 'open' && t.due! < plan.today ? ' late' : ''}`} title={`${t.title} · ${t.projectName}${t.assigneeId ? ` · ${nameOf(t.assigneeId)}` : ''}`} onClick={() => onOpen(t.id)}>
                              {t.kind === 'deadline' ? '◆ ' : ''}{t.title}
                            </button>
                          </li>
                        ))}
                        {items.length > 4 && <li className="muted small">+{items.length - 4} more</li>}
                      </ul>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <aside className="cal-side" aria-label="Late and unscheduled">
          <h4>Late <span className="count">{late.length}</span></h4>
          {late.length === 0 && <p className="muted small">Nothing is late.</p>}
          <ul className="plain">{late.map((t) => <li key={t.id}><button type="button" className="link" title={t.title} onClick={() => onOpen(t.id)}>{t.title}</button> <span className="warn small">{relativeDay(t.due!, plan.today)}</span> <span className="muted small">{t.projectName}</span></li>)}</ul>
          <h4>No date <span className="count">{undated.length}</span></h4>
          <ul className="plain">{undated.slice(0, 20).map((t) => <li key={t.id}><button type="button" className="link" onClick={() => onOpen(t.id)}>{t.title}</button> <span className="muted small">{t.projectName}</span></li>)}</ul>
        </aside>
      </div>
    </section>
  );
}
