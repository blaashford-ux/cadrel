import { useKeptText, askConfirm, Message } from '@cadrel/ui';
import { useState } from 'react';
import { mergeItems, type ParsedChecklist, type Requirement, type TemplateItem } from '@cadrel/kernel';
import type { LaunchItemRow, LaunchPlanView, LaunchState } from '../shared/api';

// The editors of the Launch page: a template's items, a pasted checklist, and the items of a plan that is already made. Everything here only
// builds the values the Studio's calls validate again; the checks are the Studio's.

const api = window.cadrel.launch;
type Ready = Extract<LaunchState, { available: true }>;
type PlanReady = Extract<LaunchPlanView, { available: true }>;
type Run = (job: () => Promise<unknown>) => Promise<boolean>;
const message = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const REQ_LABEL: Record<Requirement['kind'], string> = {
  manual: 'Someone ticks it',
  cover_approved: 'The cover is approved',
  preflight_clear: 'Preflight is clear',
  approval: 'A sign-off',
  asset_request: 'A campaign asset is delivered',
  brief: 'A marketing brief is written',
  arc: 'ARC readers have the file'
};
const ROLES = ['', 'author', 'marketing', 'art', 'director'];

/** "3 weeks before"-style timing as a number of days and a side of the release date. */
export function Timing({ value, onChange, label }: { value: number; onChange: (days: number) => void; label: string }) {
  const side = value === 0 ? 'on' : value < 0 ? 'before' : 'after';
  const n = Math.abs(value);
  return (
    <span className="row">
      <input aria-label={`${label} days`} type="number" min={0} max={730} style={{ width: '4.5em' }} value={side === 'on' ? '' : n} disabled={side === 'on'} onChange={(ev) => { const d = Math.max(0, Math.round(Number(ev.target.value) || 0)); onChange(side === 'after' ? d : -d); }} />
      <select aria-label={`${label} side`} value={side} onChange={(ev) => onChange(ev.target.value === 'on' ? 0 : ev.target.value === 'after' ? Math.max(n, 1) : -Math.max(n, 1))}>
        <option value="before">days before release</option>
        <option value="on">on release day</option>
        <option value="after">days after release</option>
      </select>
    </span>
  );
}

export function RequirementField({ value, onChange, label }: { value: Requirement; onChange: (r: Requirement) => void; label: string }) {
  return (
    <span className="row">
      <select aria-label={`${label} needs`} value={value.kind} onChange={(ev) => {
        const k = ev.target.value as Requirement['kind'];
        onChange(k === 'approval' ? { kind: 'approval', label: 'Ready to publish' } : k === 'arc' ? { kind: 'arc', minReaders: 10 } : k === 'brief' ? { kind: 'brief', briefKind: 'launch' } : ({ kind: k } as Requirement));
      }}>{(Object.keys(REQ_LABEL) as Requirement['kind'][]).map((k) => <option key={k} value={k}>{REQ_LABEL[k]}</option>)}</select>
      {value.kind === 'arc' && <input aria-label={`${label} readers`} type="number" min={1} style={{ width: '4.5em' }} value={value.minReaders} onChange={(ev) => onChange({ kind: 'arc', minReaders: Math.max(1, Math.round(Number(ev.target.value) || 1)) })} />}
      {value.kind === 'approval' && <input aria-label={`${label} sign-off`} value={value.label} onChange={(ev) => onChange({ kind: 'approval', label: ev.target.value })} />}
      {value.kind === 'brief' && <select aria-label={`${label} brief`} value={value.briefKind} onChange={(ev) => onChange({ kind: 'brief', briefKind: ev.target.value as 'launch' | 'campaign' })}><option value="launch">launch brief</option><option value="campaign">campaign brief</option></select>}
    </span>
  );
}

const keyFrom = (title: string, used: Set<string>): string => {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30).replace(/_+$/, '') || 'item';
  let k = base;
  for (let n = 2; used.has(k); n++) k = `${base}_${n}`;
  return k;
};

/** The rows of a template: each can be changed, removed or given what it waits for. New rows are added at the end. */
function ItemRows({ items, onChange }: { items: TemplateItem[]; onChange: (items: TemplateItem[]) => void }) {
  const set = (i: number, patch: Partial<TemplateItem>) => onChange(items.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  const drop = (i: number) => {
    const gone = items[i]!.key;
    onChange(items.filter((_, n) => n !== i).map((x) => (x.dependsOn?.includes(gone) ? { ...x, dependsOn: x.dependsOn.filter((d) => d !== gone) } : x)));
  };
  return (
    <ul className="plain work-list" aria-label="Items">
      {items.map((it, i) => (
        <li key={it.key}>
          <div className="row">
            <input aria-label={`Item ${i + 1} title`} value={it.title} style={{ flex: 1, minWidth: '16em' }} onChange={(ev) => set(i, { title: ev.target.value })} />
            <Timing label={`Item ${i + 1}`} value={it.offsetDays} onChange={(d) => set(i, { offsetDays: d })} />
            <button type="button" aria-label={`Remove item ${i + 1}`} onClick={() => drop(i)}>Remove</button>
          </div>
          <div className="row small">
            <label><input type="checkbox" checked={it.required} onChange={(ev) => set(i, { required: ev.target.checked })} /> required</label>
            <label><input type="checkbox" checked={!!it.deadline} onChange={(ev) => set(i, { deadline: ev.target.checked })} /> a fixed date (deadline)</label>
            <label>For <select aria-label={`Item ${i + 1} role`} value={it.role ?? ''} onChange={(ev) => set(i, { role: ev.target.value || undefined })}>{[...new Set([...ROLES, it.role ?? ''])].map((r) => <option key={r} value={r}>{r || 'anyone'}</option>)}</select></label>
            <RequirementField label={`Item ${i + 1}`} value={it.requirement ?? { kind: 'manual' }} onChange={(r) => set(i, { requirement: r })} />
            {i > 0 && (
              <label>Waits for <select multiple aria-label={`Item ${i + 1} waits for`} value={it.dependsOn ?? []} onChange={(ev) => set(i, { dependsOn: [...ev.target.selectedOptions].map((o) => o.value) })}>
                {items.slice(0, i).map((e) => <option key={e.key} value={e.key}>{e.title}</option>)}
              </select></label>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Pasting a checklist: read into items the person looks over, with what was guessed, before anything is added. */
function PasteChecklist({ onRead, action }: { onRead: (r: ParsedChecklist) => void; action: string }) {
  const [text, setText] = useKeptText('checklist:paste');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const read = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = (await api.call('parseChecklist', text)) as ParsedChecklist;
      if (r.items.length === 0) setErr(r.notes[0] ?? 'No checklist items were found.');
      else (onRead(r), setText(''));
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <textarea aria-label="Pasted checklist" rows={7} style={{ width: '100%' }} placeholder={'One item a line. Say when: "2 weeks before launch", "launch day", "3 days after".\nAdd community links to the back matter - 5 weeks before\nSchedule preorder posts on social media - 3 weeks before'} value={text} onChange={(ev) => setText(ev.target.value)} />
      <button type="button" disabled={!text.trim() || busy} onClick={() => void read()}>{action}</button>
      {err && <Message tone="error" role="alert">{err}</Message>}
    </div>
  );
}

// ---- templates ------------------------------------------------------------------------------------------------------------------

interface Draft {
  id: string | null;
  name: string;
  version: number;
  items: TemplateItem[];
  notes: string[];
  skipped: string[];
}

export function TemplatesTab({ s, act }: { s: Ready; act: Run }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  if (draft) return <TemplateEditor d={draft} setD={setDraft} act={act} s={s} onClose={() => setDraft(null)} />;
  return (
    <section className="card" aria-label="Templates">
      <p className="muted small">A template is the shape of a launch: its items as days from the release date. A plan is made from one and keeps the version it was made from, so changing a template never changes a plan that exists.</p>
      <ul className="plain work-list">
        {s.templates.map((t) => (
          <li key={t.id}>
            <strong>{t.name}</strong> <span className="chip">version {t.version}</span> <span className="muted small">{plural(t.items, 'item')}{t.key ? ' · shipped with Cadrel' : ''}</span>
            {s.may.manage && <>
              {' '}<button type="button" aria-label={`Edit ${t.name}`} onClick={() => setDraft({ id: t.id, name: t.name, version: t.version, items: t.list, notes: [], skipped: [] })}>Edit</button>
              <button type="button" aria-label={`Archive ${t.name}`} onClick={async () => { if ((await askConfirm({ title: 'Archive template', body: `Archive “${t.name}”? Plans already made from it are not changed.`, action: 'Archive' }))) void act(() => api.call('archiveTemplate', t.id)); }}>Archive</button>
            </>}
          </li>
        ))}
      </ul>
      {s.may.manage && (
        <div className="row">
          <button type="button" onClick={() => setDraft({ id: null, name: '', version: 0, items: [{ key: 'item', title: '', offsetDays: -14, required: true }], notes: [], skipped: [] })}>New template</button>
          <button type="button" onClick={() => setDraft({ id: null, name: '', version: 0, items: [], notes: [], skipped: [] })}>New from a checklist…</button>
        </div>
      )}
    </section>
  );
}

function TemplateEditor({ d, setD, act, s, onClose }: { d: Draft; setD: (d: Draft) => void; act: Run; s: Ready; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const ordered = (items: TemplateItem[]) => items.map((x, n) => ({ x, n })).sort((a, b) => a.x.offsetDays - b.x.offsetDays || a.n - b.n).map((e) => e.x);
  const save = async () => {
    setError(null);
    // earlier items first, which is what "waits for" needs; a title left empty is not an item
    const items = ordered(d.items.filter((x) => x.title.trim())).map((x) => ({ ...x, title: x.title.trim() }));
    const seen = new Set<string>();
    const clean = items.map((x) => {
      const deps = (x.dependsOn ?? []).filter((k) => seen.has(k));
      seen.add(x.key);
      const { dependsOn: _d, ...rest } = x;
      return deps.length ? { ...rest, dependsOn: deps } : rest;
    });
    const ok = await act(() => (d.id ? api.call('reviseTemplate', d.id, { items: clean, name: d.name, note, basedOn: d.version }) : api.call('createTemplate', { name: d.name, items: clean })));
    if (ok) onClose();
    else setError('The template was not saved. See the message above.');
  };
  return (
    <section className="card" aria-label="Edit template">
      <button type="button" className="link" onClick={onClose}>← All templates</button>
      <h4>{d.id ? `Edit “${s.templates.find((t) => t.id === d.id)?.name ?? d.name}”` : 'New template'}</h4>
      <label>Name <input aria-label="Template name" value={d.name} onChange={(ev) => setD({ ...d, name: ev.target.value })} /></label>
      {d.id && <p className="muted small">Saving makes version {d.version + 1}. Plans already made keep the version they were made from.</p>}
      <ItemRows items={d.items} onChange={(items) => setD({ ...d, items })} />
      <div className="row">
        <button type="button" onClick={() => setD({ ...d, items: [...d.items, { key: keyFrom('item', new Set(d.items.map((x) => x.key))), title: '', offsetDays: -7, required: true }] })}>Add an item</button>
      </div>
      <details open={d.items.length === 0}>
        <summary>Add items from a checklist</summary>
        <PasteChecklist action="Read the checklist" onRead={(r) => { const m = mergeItems(d.items, r.items); setD({ ...d, items: m.items, notes: r.notes, skipped: m.skipped }); }} />
      </details>
      {d.notes.map((n) => <p key={n} className="small muted">{n}</p>)}
      {d.skipped.length > 0 && <p className="small muted">Left out because the template already has them: {d.skipped.join('; ')}.</p>}
      {d.id && <label>What changed <input aria-label="What changed" value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="Optional" /></label>}
      <div className="row">
        <button type="button" disabled={!d.name.trim() || d.items.every((x) => !x.title.trim())} onClick={() => void save()}>{d.id ? 'Save as a new version' : 'Save the template'}</button>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
      {error && <p className="small muted">{error}</p>}
    </section>
  );
}

// ---- the items of a plan ------------------------------------------------------------------------------------------------------

/** What a manager can do to one item of a plan that exists: change it, or take it out. */
export function ItemEdit({ r, v, run }: { r: LaunchItemRow; v: PlanReady; run: Run }) {
  const { item, task } = r.view;
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [offset, setOffset] = useState(item.offsetDays);
  const [required, setRequired] = useState(item.required);
  const [role, setRole] = useState(item.role);
  const [req, setReq] = useState<Requirement>(item.requirement);
  const keyOf = (taskId: string) => v.items.find((x) => x.view.task.id === taskId)?.view.item.key;
  const [deps, setDeps] = useState<string[]>(task.dependsOn.map(keyOf).filter((k): k is string => !!k));
  if (task.state !== 'open' || v.plan.state === 'cancelled' || v.plan.state === 'reviewed') return null;
  if (!editing) {
    return (
      <>
        <button type="button" aria-label={`Edit ${task.title}`} onClick={() => setEditing(true)}>Edit</button>
        <button type="button" aria-label={`Remove ${task.title}`} onClick={async () => { if ((await askConfirm({ title: 'Remove task', body: `Take “${task.title}” out of this plan?`, action: 'Remove' }))) void run(() => api.call('removeItem', v.plan.id, item.key)); }}>Remove</button>
      </>
    );
  }
  return (
    <div className="card" aria-label={`Edit ${task.title}`}>
      <div className="row">
        <input aria-label="Title" value={title} style={{ flex: 1 }} onChange={(ev) => setTitle(ev.target.value)} />
        <Timing label="Timing" value={offset} onChange={setOffset} />
      </div>
      <div className="row small">
        <label><input type="checkbox" checked={required} onChange={(ev) => setRequired(ev.target.checked)} /> required</label>
        <label>For <select aria-label="Role" value={role} onChange={(ev) => setRole(ev.target.value)}>{[...new Set([...ROLES, role])].map((x) => <option key={x} value={x}>{x || 'anyone'}</option>)}</select></label>
        <RequirementField label="Item" value={req} onChange={setReq} />
        <label>Waits for <select multiple aria-label="Waits for" value={deps} onChange={(ev) => setDeps([...ev.target.selectedOptions].map((o) => o.value))}>
          {v.items.filter((x) => x.view.item.key !== item.key).map((x) => <option key={x.view.item.key} value={x.view.item.key}>{x.view.task.title}</option>)}
        </select></label>
      </div>
      <button type="button" disabled={!title.trim()} onClick={() => void run(() => api.call('updateItem', v.plan.id, item.key, { title, offsetDays: offset, required, role, requirement: req, dependsOn: deps })).then((ok) => ok && setEditing(false))}>Save the item</button>
      <button type="button" onClick={() => setEditing(false)}>Cancel</button>
    </div>
  );
}

/** Adds to a plan that is made: one item by hand, or a pasted checklist read into items and added together. */
export function AddItems({ v, run }: { v: PlanReady; run: Run }) {
  const [title, setTitle] = useState('');
  const [offset, setOffset] = useState(-7);
  const [role, setRole] = useState('');
  const [required, setRequired] = useState(true);
  const [read, setRead] = useState<ParsedChecklist | null>(null);
  const add = (i: object) => run(() => api.call('addItem', v.plan.id, i));
  return (
    <section className="card" aria-label="Add to the plan">
      <h4>Add to this plan</h4>
      <form className="row" onSubmit={(ev) => { ev.preventDefault(); void add({ title, offsetDays: offset, role: role || undefined, required }).then((ok) => ok && setTitle('')); }}>
        <input aria-label="New item title" placeholder="What needs doing" value={title} style={{ flex: 1, minWidth: '16em' }} onChange={(ev) => setTitle(ev.target.value)} />
        <Timing label="New item timing" value={offset} onChange={setOffset} />
        <label className="small">For <select aria-label="New item role" value={role} onChange={(ev) => setRole(ev.target.value)}>{ROLES.map((x) => <option key={x} value={x}>{x || 'anyone'}</option>)}</select></label>
        <label className="small"><input type="checkbox" checked={required} onChange={(ev) => setRequired(ev.target.checked)} /> required</label>
        <button type="submit" disabled={!title.trim()}>Add the item</button>
      </form>
      <details>
        <summary>Add a pasted checklist</summary>
        <PasteChecklist action="Read the checklist" onRead={setRead} />
        {read && (
          <div>
            <ul className="plain">{read.items.map((i) => <li key={i.key}>{i.title} <span className="muted small">({i.offsetDays === 0 ? 'release day' : `${Math.abs(i.offsetDays)} days ${i.offsetDays < 0 ? 'before' : 'after'}`}{i.required ? '' : ', optional'})</span></li>)}</ul>
            {read.notes.map((n) => <p key={n} className="small muted">{n}</p>)}
            <button type="button" onClick={() => void (async () => { for (const i of read.items) { const { dependsOn: _d, key: _k, ...rest } = i; if (!(await add(rest))) return; } setRead(null); })()}>Add these {plural(read.items.length, 'item')} to the plan</button>
            <button type="button" onClick={() => setRead(null)}>Discard</button>
          </div>
        )}
      </details>
    </section>
  );
}
