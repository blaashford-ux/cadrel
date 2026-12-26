import { Modal } from '@cadrel/ui';
import { useKeptText, useSaveOnLeave } from '@cadrel/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TASK_PRIORITIES, TASK_STATUSES, TASK_STATUS_NAMES, TASK_TRACKS, describeRule, type CheckItem, type TaskActivity, type TaskComment, type TaskPatch, type TaskStatus } from '@cadrel/kernel';
import { insertMention, mentionQuery, type PlannerTask } from './plannerModel';
import { AssistantBox } from './AssistantBox';

/** The Assignee picker's value for the assistant. */
const ASSISTANT = '__assistant';

const api = window.cadrel.work;
const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
type Person = { id: string; name: string };
type Detail = { comments: TaskComment[]; checklist: CheckItem[]; watchers: string[]; activity: TaskActivity[] };

/** 'task.assign_x' style actions as words for the activity list. */
const ACTIVITY: Record<string, string> = {
  'task.create': 'created the task', 'task.update': 'changed it', 'task.status': 'moved it', 'task.done': 'finished it', 'task.reopen': 'reopened it', 'task.cancelled': 'cancelled it',
  'task.depend': 'made it wait on another task', 'task.undepend': 'stopped it waiting on a task', 'task.comment': 'commented', 'task.comment_edit': 'edited a comment', 'task.comment_delete': 'removed a comment',
  'task.check_add': 'added a checklist item', 'task.check_set': 'changed a checklist item', 'task.check_remove': 'removed a checklist item'
};
const activityText = (a: TaskActivity) => {
  const d = a.detail as { to?: TaskStatus } | null;
  if ((a.action === 'task.status' || a.action === 'task.done' || a.action === 'task.reopen' || a.action === 'task.cancelled') && d?.to) return `moved it to ${TASK_STATUS_NAMES[d.to]}`;
  return ACTIVITY[a.action] ?? a.action;
};

interface Props {
  task: PlannerTask;
  /** Every task the Planner holds, for subtasks and dependencies. */
  tasks: PlannerTask[];
  people: Person[];
  me: string;
  onClose: () => void;
  /** Something changed: the Planner reloads. */
  onChanged: () => void;
  onOpen: (taskId: string) => void;
}

/**
 * One task, everything about it (docs/OVERHAUL-PLAN.md section 7.1): status, people, dates, labels and the description; its subtasks, checklist
 * and what it waits on; who watches it; the comments, with @mentions; and what has happened to it. Each field saves when it is changed. What a
 * person may not change, the server refuses, and the refusal is shown.
 */
export function TaskPanel({ task, tasks, people, me, onClose, onChanged, onOpen }: Props) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [assignable, setAssignable] = useState<Person[]>(people);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: task.title, notes: task.notes, labels: task.labels.join(', ') });
  const nameOf = (id: string | null) => (id ? people.find((p) => p.id === id)?.name ?? 'Someone' : '');

  const load = useCallback(() => void api.detail(task.id).then(setDetail, (e) => setError(clean(e))), [task.id]);
  useEffect(() => {
    setDraft({ title: task.title, notes: task.notes, labels: task.labels.join(', ') });
    setError(null);
  }, [task.id, task.title, task.notes, task.labels.join(',')]);
  useEffect(load, [load, task.updatedAt]);
  useEffect(() => void api.state(task.projectId).then((s) => s.available && setAssignable(s.assignable), () => undefined), [task.projectId]);

  // closed with a field still being typed in (Esc, another tool, the window): it is saved, not thrown away
  const typed = { ...(draft.title.trim() && draft.title !== task.title ? { title: draft.title } : {}), ...(draft.notes !== task.notes ? { notes: draft.notes } : {}), ...(draft.labels !== task.labels.join(', ') ? { labels: draft.labels.split(',').map((x) => x.trim()).filter(Boolean) } : {}) };
  useSaveOnLeave(Object.keys(typed).length > 0, () => api.updateTask(task.id, typed).then(onChanged, () => undefined));

  const run = async (job: () => Promise<unknown>) => {
    setError(null);
    try {
      await job();
      onChanged();
      load();
    } catch (e) {
      setError(clean(e));
    }
  };
  const patch = (p: TaskPatch) => run(() => api.updateTask(task.id, p));
  const open = task.state === 'open';
  const subtasks = tasks.filter((t) => t.parentId === task.id);
  const parent = task.parentId ? tasks.find((t) => t.id === task.parentId) : null;
  const sameProject = tasks.filter((t) => t.projectId === task.projectId && t.id !== task.id);
  const watching = !!detail?.watchers.includes(me);
  const choose = assignable.length ? assignable : people;
  // the task stays the person's; while the assistant has a live job on it, the assistant is shown as doing it
  const withAssistant = !!task.assistant && (task.assistant.status === 'queued' || task.assistant.status === 'claimed');

  return (
    <Modal as="aside" backdrop={null} className="task-panel" aria-label={`Task: ${task.title}`}>
      <div className="tk-head">
        <span className="muted small">{task.projectName}{parent ? <> · subtask of <button type="button" className="link" onClick={() => onOpen(parent.id)}>{parent.title}</button></> : null}</span>
        <button type="button" className="link" aria-label="Close the task" onClick={onClose}>×</button>
      </div>
      <input className="tk-title" aria-label="Title" value={draft.title} disabled={!open} onChange={(e) => setDraft({ ...draft, title: e.target.value })} onBlur={() => draft.title.trim() && draft.title !== task.title && void patch({ title: draft.title })} />
      {error && <div className="banner error" role="alert">{error} <button type="button" className="link" onClick={() => setError(null)}>Dismiss</button></div>}

      {(task.rule || task.doneReason) && (
        <p className="tk-rule small muted">
          {task.doneReason ? <>✱ Done by the work: {task.doneReason}</> : <>✱ {describeRule(task.rule)}, this ticks itself.</>}
        </p>
      )}
      <div className="tk-fields">
        <label>Status
          <select aria-label="Status" value={task.status} onChange={(e) => void run(() => api.setStatus(task.id, e.target.value as TaskStatus))}>
            {TASK_STATUSES.map((s) => <option key={s} value={s}>{TASK_STATUS_NAMES[s]}</option>)}
          </select>
        </label>
        <label>Priority
          <select aria-label="Priority" value={task.priority} disabled={!open} onChange={(e) => void patch({ priority: e.target.value as TaskPatch['priority'] })}>
            {TASK_PRIORITIES.map((p) => <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>)}
          </select>
        </label>
        <label>Assignee
          <select aria-label="Assignee" value={withAssistant ? ASSISTANT : task.assigneeId ?? ''} disabled={!open} onChange={(e) => void (e.target.value === ASSISTANT ? run(() => window.cadrel.assistant.queue({ taskId: task.id })) : patch({ assigneeId: e.target.value || null }))}>
            <option value="">Unassigned</option>
            {(withAssistant || task.kind === 'task') && <option value={ASSISTANT}>Assistant{withAssistant ? '' : ' (start now)'}</option>}
            {choose.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === me ? ' (you)' : ''}</option>)}
          </select>
        </label>
        <label>Reviewer
          <select aria-label="Reviewer" value={task.reviewerId ?? ''} disabled={!open} onChange={(e) => void patch({ reviewerId: e.target.value || null })}>
            <option value="">No review</option>
            {choose.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === me ? ' (you)' : ''}</option>)}
          </select>
        </label>
        <label>Start<input type="date" aria-label="Start" value={task.start ?? ''} disabled={!open} onChange={(e) => void patch({ start: e.target.value || null })} /></label>
        <label>Due<input type="date" aria-label="Due" value={task.due ?? ''} disabled={!open} onChange={(e) => void patch({ due: e.target.value || null })} /></label>
        <label>Estimate (days)<input type="number" min={0} step={0.5} aria-label="Estimate in days" defaultValue={task.estimateDays ?? ''} key={`e${task.estimateDays}`} disabled={!open} onBlur={(e) => String(task.estimateDays ?? '') !== e.target.value && void patch({ estimateDays: e.target.value === '' ? null : Number(e.target.value) })} /></label>
        <label>Track
          <select aria-label="Track" value={task.track ?? ''} disabled={!open} onChange={(e) => void patch({ track: (e.target.value || null) as TaskPatch['track'] })}>
            <option value="">None</option>
            {TASK_TRACKS.map((t) => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
          </select>
        </label>
        <label>Phase<input aria-label="Phase" defaultValue={task.phase ?? ''} key={`p${task.phase}`} disabled={!open} onBlur={(e) => (e.target.value.trim() || null) !== task.phase && void patch({ phase: e.target.value.trim() || null })} /></label>
        <label className="wide">Labels<input aria-label="Labels" placeholder="comma separated" value={draft.labels} disabled={!open} onChange={(e) => setDraft({ ...draft, labels: e.target.value })} onBlur={() => draft.labels !== task.labels.join(', ') && void patch({ labels: draft.labels.split(',').map((l) => l.trim()).filter(Boolean) })} /></label>
      </div>

      {task.assistant && <AssistantBox taskId={task.id} onChanged={onChanged} />}

      <h4>Description</h4>
      <textarea aria-label="Description" rows={5} value={draft.notes} disabled={!open} placeholder="What is needed, links, acceptance notes…" onChange={(e) => setDraft({ ...draft, notes: e.target.value })} onBlur={() => draft.notes !== task.notes && void patch({ notes: draft.notes })} />

      {!task.parentId && (
        <>
          <h4>Subtasks <span className="count">{subtasks.filter((t) => t.state === 'done').length}/{subtasks.length}</span></h4>
          <ul className="plain tk-subtasks">
            {subtasks.map((t) => (
              <li key={t.id}>
                <input type="checkbox" aria-label={`Done: ${t.title}`} checked={t.state === 'done'} onChange={(e) => void run(() => api.setStatus(t.id, e.target.checked ? 'done' : 'todo'))} />{' '}
                <button type="button" className="link" onClick={() => onOpen(t.id)}>{t.title}</button>{t.assigneeId && <span className="muted small"> · {nameOf(t.assigneeId)}</span>}
              </li>
            ))}
          </ul>
          {open && <AddLine label="Add a subtask" onAdd={(title) => run(() => api.createTask({ projectId: task.projectId, title, parentId: task.id, phase: task.phase, track: task.track }))} />}
        </>
      )}

      <h4>Checklist {detail && detail.checklist.length > 0 && <span className="count">{detail.checklist.filter((i) => i.done).length}/{detail.checklist.length}</span>}</h4>
      <ul className="plain tk-checklist">
        {detail?.checklist.map((i) => (
          <li key={i.id}>
            <label className="inline"><input type="checkbox" checked={i.done} onChange={(e) => void run(() => api.setCheck(i.id, { done: e.target.checked }))} /> <span className={i.done ? 'done' : ''}>{i.text}</span></label>
            <button type="button" className="link" aria-label={`Remove ${i.text}`} onClick={() => void run(() => api.removeCheck(i.id))}>×</button>
          </li>
        ))}
      </ul>
      {open && <AddLine label="Add a checklist item" onAdd={(text) => run(() => api.addCheck(task.id, text))} />}

      <h4>Waits on</h4>
      <ul className="plain">
        {task.dependsOn.map((d) => {
          const t = tasks.find((x) => x.id === d);
          return (
            <li key={d}>
              <button type="button" className="link" onClick={() => onOpen(d)}>{t?.title ?? 'a task you cannot see'}</button>{t && <span className="muted small"> · {TASK_STATUS_NAMES[t.status]}</span>}{' '}
              {open && <button type="button" className="link" aria-label={`Stop waiting on ${t?.title ?? 'it'}`} onClick={() => void run(() => api.removeDependency(task.id, d))}>×</button>}
            </li>
          );
        })}
      </ul>
      {open && (
        <select aria-label="Wait on another task" value="" onChange={(e) => e.target.value && void run(() => api.addDependency(task.id, e.target.value))}>
          <option value="">Wait on another task…</option>
          {sameProject.filter((t) => !task.dependsOn.includes(t.id) && t.state === 'open').map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
      )}

      <div className="row tk-watch">
        <button type="button" onClick={() => void run(() => api.watch(task.id, !watching))}>{watching ? 'Stop watching' : 'Watch'}</button>
        <span className="muted small">{detail ? `Watching: ${detail.watchers.map((w) => (w === me ? 'you' : nameOf(w))).join(', ') || 'no one'}` : ''}</span>
      </div>

      <h4>Comments</h4>
      {detail && <Comments taskId={task.id} comments={detail.comments} people={people} me={me} nameOf={nameOf} run={run} />}

      <h4>Activity</h4>
      <ul className="plain tk-activity">
        {detail?.activity.map((a, i) => <li key={i} className="small"><span className="muted">{new Date(a.at).toLocaleString()}</span> {nameOf(a.actor) || a.actor} {activityText(a)}</li>)}
      </ul>
    </Modal>
  );
}

function AddLine({ label, onAdd }: { label: string; onAdd: (text: string) => Promise<unknown> }) {
  const [v, setV] = useState('');
  return (
    <form className="row" onSubmit={(e) => (e.preventDefault(), v.trim() && void onAdd(v.trim()).then(() => setV('')))}>
      <input aria-label={label} placeholder={`${label}…`} value={v} onChange={(e) => setV(e.target.value)} />
      <button type="submit" disabled={!v.trim()}>Add</button>
    </form>
  );
}

function Comments({ taskId, comments, people, me, nameOf, run }: { taskId: string; comments: TaskComment[]; people: Person[]; me: string; nameOf: (id: string) => string; run: (job: () => Promise<unknown>) => Promise<void> }) {
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const top = comments.filter((c) => !c.parentId);
  const replies = (id: string) => comments.filter((c) => c.parentId === id);
  const one = (c: TaskComment) => (
    <li key={c.id} className="tk-comment">
      <div className="small"><strong>{nameOf(c.authorId)}</strong> <span className="muted">{new Date(c.createdAt).toLocaleString()}{c.editedAt ? ' · edited' : ''}</span></div>
      {c.deletedAt ? <p className="muted small">Removed.</p> : editing === c.id ? (
        <MentionBox draftKey={`edit:${c.id}`} label="Edit comment" people={people} initial={c.body} submit="Save" onSubmit={(body) => run(() => api.editComment(c.id, body)).then(() => setEditing(null))} onCancel={() => setEditing(null)} />
      ) : (
        <p className="tk-body">{c.body}</p>
      )}
      {!c.deletedAt && editing !== c.id && (
        <div className="row small">
          {!c.parentId && <button type="button" className="link" onClick={() => setReplyTo(c.id)}>Reply</button>}
          {c.authorId === me && <button type="button" className="link" onClick={() => setEditing(c.id)}>Edit</button>}
          {c.authorId === me && <button type="button" className="link" onClick={() => void run(() => api.deleteComment(c.id))}>Remove</button>}
        </div>
      )}
    </li>
  );
  return (
    <>
      <ul className="plain tk-comments">
        {top.map((c) => (
          <li key={c.id}>
            <ul className="plain">{one(c)}</ul>
            <ul className="plain tk-replies">{replies(c.id).map(one)}</ul>
            {replyTo === c.id && <MentionBox draftKey={`reply:${c.id}`} label="Reply" people={people} submit="Reply" onSubmit={(body) => run(() => api.comment({ taskId, body, parentId: c.id })).then(() => setReplyTo(null))} onCancel={() => setReplyTo(null)} />}
          </li>
        ))}
      </ul>
      {top.length === 0 && <p className="muted small">No comments yet. Type @ and a name to bring someone in.</p>}
      <MentionBox draftKey={`comment:${taskId}`} label="Comment" people={people} submit="Comment" onSubmit={(body) => run(() => api.comment({ taskId, body }))} />
    </>
  );
}

/** A text box that offers people's names after an @, and inserts "@Name " when one is chosen. */
export function MentionBox({ draftKey, label, people, initial = '', submit, onSubmit, onCancel }: { draftKey: string; label: string; people: Person[]; initial?: string; submit: string; onSubmit: (body: string) => Promise<unknown>; onCancel?: () => void }) {
  const [text, setText] = useKeptText(draftKey, initial);
  const [caret, setCaret] = useState(initial.length);
  const ref = useRef<HTMLTextAreaElement>(null);
  const q = mentionQuery(text, caret);
  const offers = q ? people.filter((p) => p.name.toLowerCase().startsWith(q.query.toLowerCase())).slice(0, 6) : [];
  const pick = (name: string) => {
    if (!q) return;
    const next = insertMention(text, q.start, caret, name);
    setText(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => ref.current?.setSelectionRange(next.caret, next.caret));
    ref.current?.focus();
  };
  return (
    <form className="mention-box" onSubmit={(e) => (e.preventDefault(), text.trim() && void onSubmit(text.trim()).then(() => (setText(''), setCaret(0))))}>
      <textarea ref={ref} aria-label={label} rows={3} value={text} placeholder="Write a comment. @ mentions someone." onChange={(e) => (setText(e.target.value), setCaret(e.target.selectionStart))} onSelect={(e) => setCaret(e.currentTarget.selectionStart)} />
      {offers.length > 0 && (
        <ul className="mention-offers" role="listbox" aria-label="People to mention">
          {offers.map((p) => <li key={p.id}><button type="button" role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p.name)}>{p.name}</button></li>)}
        </ul>
      )}
      <div className="row">
        <button type="submit" disabled={!text.trim()}>{submit}</button>
        {onCancel && <button type="button" className="link" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
