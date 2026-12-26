import { scopedFolders } from '@cadrel/write/src/shared/scope';
import { useScope } from './useScope';
import { offerUndo } from '@cadrel/ui';
import { useCallback, useEffect, useState } from 'react';
import type { FileVersion } from '@cadrel/kernel';
import type { VaultState } from '../shared/api';

const api = window.cadrel.vault;
type Ready = Extract<VaultState, { available: true }>;
type Entry = Ready['entries'][number];
const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const kb = (n: number | null) => (n === null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);

const STATUS: Record<Entry['status'], { label: string; hint: string }> = {
  untracked: { label: 'Not in a project', hint: 'It is not inside a project’s folder, so it is not saved to the Studio. Move it into a project’s folder, or add it here.' },
  'not-local': { label: 'Not downloaded', hint: 'It is in the vault; get it to work with it here.' },
  latest: { label: 'Checked in', hint: 'Your copy is the newest version and is read-only. Check it out to edit it.' },
  'out-of-date': { label: 'Newer version available', hint: 'Get latest to update your copy.' },
  'checked-out-by-me': { label: 'Checked out by you', hint: 'Only you can change it, and it is not saved automatically while it is checked out. Check it in to save a new version.' },
  'checked-out-by-other': { label: 'Checked out', hint: 'Someone else is editing it. You can read your copy.' },
  'modified-unprotected': { label: 'Changed without a check-out', hint: 'This copy was changed without checking the file out, so it is left exactly as it is and never overwritten. Check it out keeping your changes, then check it in to make a version; or discard the changes.' },
  missing: { label: 'Missing from your folder', hint: 'The file is gone from your folder. Restore it, or delete it from the Studio too.' }
};

function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // a choice that cannot be remembered still works
  }
}
/** Only a Markdown file inside a project can be a manuscript. */
const canSet = (path: string): boolean => path.includes('/') && /\.(md|markdown)$/i.test(path);

/** The right-click menu of a file: setting it as a manuscript (the same setting as Write's menu). */
function ManuscriptMenu({ menu, on, can, onChoose, onClose }: { menu: { x: number; y: number; path: string }; on: boolean; can: boolean; onChoose: (on: boolean) => void; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="ctx-backdrop" onMouseDown={onClose} onContextMenu={(e) => (e.preventDefault(), onClose())}>
      <ul className="ctx-menu" role="menu" aria-label={`Menu for ${menu.path}`} style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
        <li role="none">
          <button type="button" role="menuitem" disabled={!can} title={can ? '' : 'Only a Markdown file inside a project can be a manuscript.'} onClick={() => onChoose(!on)}>{on ? 'Remove from Manuscripts' : 'Set as Manuscript'}</button>
        </li>
      </ul>
    </div>
  );
}

/** The vault's files: what state each is in for you on this computer, and what you can do with it. */
export function Files({ find }: { /** A file to show, picked elsewhere: the list opens narrowed to it. */ find?: string } = {}) {
  const [s, setS] = useState<VaultState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [filter, setFilter] = useState(find ?? '');
  const [open, setOpen] = useState<string | null>(null);
  /** The list is the Series or Book in view; `everything` looks outside it, for this visit only. */
  const scope = useScope();
  const [everything, setEverything] = useState(!!find);
  const [onlyMs, setOnlyMsState] = useState(() => remembered('cadrel.files.manuscripts') === '1');
  const setOnlyMs = (v: boolean) => (setOnlyMsState(v), remember('cadrel.files.manuscripts', v ? '1' : '0'));
  const [menu, setMenu] = useState<{ x: number; y: number; path: string } | null>(null);
  /** The files ticked to be moved together. */
  const [picked, setPicked] = useState<string[]>([]);
  const load = useCallback(() => api.state().then((v) => (setS(v), v), (e) => (setError(clean(e)), null)), []);
  useEffect(() => {
    void load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  const run = async <T,>(job: () => Promise<T>, ok?: string | ((v: T) => string | null)): Promise<{ ok: true; value: T } | { ok: false }> => {
    setError(null);
    setNote(null);
    try {
      const value = await job();
      const said = typeof ok === 'function' ? ok(value) : ok;
      if (said) setNote(said);
      await load();
      return { ok: true, value };
    } catch (e) {
      setError(clean(e));
      await load();
      return { ok: false };
    }
  };

  if (!s) return error ? <div className="banner error" role="alert">{error}</div> : <p className="muted">Loading…</p>;
  if (!s.available) return <section className="card"><p className="muted">{s.reason}</p></section>;
  const nameOf = (id: string) => s.people.find((p) => p.id === id)?.name ?? 'someone';
  const q = filter.trim().toLowerCase();
  const manuscripts = new Set(s.manuscripts);
  const here = everything ? null : scopedFolders(scope);
  const inView = (path: string) => !here || here.some((f) => path === f.folder || path.startsWith(`${f.folder}/`));
  const shownTitle = scope?.bookName ? `${scope.projectName}: ${scope.bookName}` : scope?.projectName ?? '';
  const rows = s.entries.filter((e) => (!q || e.path.toLowerCase().includes(q)) && inView(e.path) && (!onlyMs || manuscripts.has(e.path)));
  const narrowed = !!here || onlyMs || q !== '';
  const mine = s.entries.filter((e) => e.status === 'checked-out-by-me').length;
  const stale = s.entries.filter((e) => e.status === 'out-of-date').length;

  const chosen = picked.filter((p) => s.entries.some((e) => e.path === p));
  const move = (to: string) =>
    void run(() => api.move(chosen, to)).then((r) => {
      if (!r.ok) return;
      setPicked([]);
      offerUndo(`Moved ${r.value.length === 1 ? r.value[0]!.from : `${r.value.length} files`} to ${to}`, () => run(async () => {
        const back = new Map<string, string[]>();
        for (const m of r.value) back.set(m.from.slice(0, m.from.indexOf('/')), [...(back.get(m.from.slice(0, m.from.indexOf('/'))) ?? []), m.to]);
        for (const [folder, files] of back) await api.move(files, folder);
      }));
    });

  return (
    <div className="files">
      <details>
      <summary>How files work</summary>
      <p className="muted">These are your projects’ own files, in your Projects folder: one folder, not a copy. A file is read-only until you <em>check it out</em>; edit it (in Write, which has a Check out button, or any program), then <em>check it in</em> to make a new version. Only a check-in makes a version. New files are added to the Studio automatically and stay checked out to you; new versions made elsewhere come in by themselves. A project’s notes travel with it. <button type="button" className="link" onClick={() => void api.openFolder()}>Open the folder</button> <span className="muted small">{s.dir}</span></p>
      </details>
      <SyncLine s={s} onNow={() => void run(() => api.syncNow(), 'Saved and brought up to date.')} />
      {s.offline && <div className="banner" role="status"><strong>The Studio cannot be reached.</strong> This is what was last known. Files you have checked out can still be edited here; check them in when you are back online. Check-out, check-in and Get latest need the connection.</div>}
      {s.kept.map((k) => (
        <div key={k.path} className="banner" role="alert">
          <strong>{nameOf(k.removedBy)} released your check-out of {k.path}.</strong> {k.reason && `“${k.reason}”. `}
          {k.savedAs ? <>What you had not saved is kept as <code>{k.savedAs}</code> in your folder; nothing was deleted.</> : 'You had no unsaved changes.'}
        </div>
      ))}
      {error && <div className="banner error" role="alert">{error} <button type="button" className="link" onClick={() => setError(null)}>Dismiss</button></div>}
      {note && <div className="banner info" role="status">{note}</div>}
      <div className="row">
        <input aria-label="Search files" placeholder="Search files" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {!!scope?.project && (
          <label className="small" title={`Off: only the files of ${shownTitle}`}>
            <input type="checkbox" checked={everything} onChange={(e) => setEverything(e.target.checked)} /> View all files
          </label>
        )}
        <label className="small" title="Show only the files set as manuscripts (right-click a file and choose Set as Manuscript)">
          <input type="checkbox" checked={onlyMs} onChange={(e) => setOnlyMs(e.target.checked)} /> Manuscripts only
        </label>
        <button type="button" onClick={() => void run(() => api.getLatest(), 'Copies updated where they could be.').then((r) => r.ok && r.value.skipped.length && setNote(`Updated ${r.value.updated.length}. Left alone: ${r.value.skipped.map((k) => `${k.path} (${k.why})`).join(' ')}`))}>
          Get latest{stale ? ` (${stale})` : ''}
        </button>
        <span className="muted small">{mine ? `${mine} checked out by you` : 'Nothing checked out by you'}</span>
        {chosen.length > 0 && (
          <label className="small">Move {chosen.length === 1 ? '1 file' : `${chosen.length} files`} to{' '}
            <select aria-label="Move to" value="" onChange={(e) => e.target.value && move(e.target.value)}>
              <option value="">Choose a project or book…</option>
              {s.projects.map((p) => <option key={p.folder} value={p.folder}>{p.name}</option>)}
            </select>
          </label>
        )}
        {narrowed && <span className="muted small" role="status">Showing {rows.length} of {s.entries.length} files</span>}
      </div>
      {s.entries.length === 0 ? (
        <div className="empty"><p><strong>No files yet.</strong></p><p className="muted">Create a project and write in it, or put files in a project’s folder: they are saved to the Studio automatically.</p></div>
      ) : (
        <table className="table">
          <thead><tr><th>File</th><th>State</th><th className="num">Version</th><th className="num">Size</th><th /></tr></thead>
          <tbody>
            {rows.map((e) => <Row key={e.path} picked={picked.includes(e.path)} onPick={(on) => setPicked((c) => (on ? [...c, e.path] : c.filter((p) => p !== e.path)))} e={e} s={s} nameOf={nameOf} run={run} manuscript={manuscripts.has(e.path)} onMenu={(x, y) => setMenu({ x, y, path: e.path })} open={open === e.path} onOpen={() => setOpen(open === e.path ? null : e.path)} />)}
          </tbody>
        </table>
      )}
      {s.entries.length > 0 && rows.length === 0 && (
        <p className="muted" role="status">
          {onlyMs && manuscripts.size === 0 ? 'No file is set as a manuscript yet. Right-click a file and choose “Set as Manuscript”, or turn off Manuscripts only.' : 'No files match.'}{' '}
          <button type="button" className="link" onClick={() => { setFilter(''); setEverything(true); setOnlyMs(false); }}>Show all files</button>
        </p>
      )}
      {menu && <ManuscriptMenu menu={menu} on={manuscripts.has(menu.path)} can={canSet(menu.path)} onClose={() => setMenu(null)} onChoose={(on) => { const m = menu; setMenu(null); void run(() => api.setManuscript(m.path, on), on ? `${m.path} is set as a manuscript.` : `${m.path} is no longer a manuscript.`); }} />}
      {s.duplicates.length > 0 && (
        <section className="card" aria-labelledby="f-dup">
          <h3 id="f-dup">Duplicates</h3>
          <p className="muted small">The same contents twice, one never changed since: usually left by an old rename. Nothing is removed unless you choose it.</p>
          <ul className="plain">{s.duplicates.map((d) => (
            <li key={d.stale} className="row"><span className="grow-text"><code>{d.stale}</code> <span className="muted small">is the same as {d.keep}</span></span>
              <button type="button" onClick={() => void run(() => api.remove(d.stale), `Deleted ${d.stale}. It is under Deleted files if you want it back.`)}>Delete this copy</button></li>
          ))}</ul>
        </section>
      )}
      {s.removed.length > 0 && (
        <details className="card">
          <summary>Deleted files ({s.removed.length})</summary>
          <ul className="plain">{s.removed.map((r) => (
            <li key={r.id} className="row"><span className="grow-text"><code>{r.path}</code> <span className="muted small">deleted by {nameOf(r.by)} on {r.at.slice(0, 10)}</span></span>
              <button type="button" onClick={() => void run(() => api.restore([r.id]), `${r.path} is back.`)}>Restore</button></li>
          ))}</ul>
        </details>
      )}
      {s.orphans.length > 0 && (
        <section className="card" aria-labelledby="f-orph">
          <h3 id="f-orph">Copies kept aside</h3>
          <p className="muted small">When an administrator releases a check-out, the work you had not saved is kept next to the file, never deleted. Save it as a new file or merge it by hand.</p>
          <ul className="plain">{s.orphans.map((o) => <li key={o.savedAs}><code>{o.savedAs}</code> <span className="muted small">from {o.path}, released by {nameOf(o.removedBy)} on {o.removedAt.slice(0, 10)}{o.reason ? `: ${o.reason}` : ''}</span></li>)}</ul>
        </section>
      )}
    </div>
  );
}

function SyncLine({ s, onNow }: { s: Ready; onNow(): void }) {
  const y = s.sync;
  if (!y) return null;
  const sum = y.summary;
  const when = y.lastAt ? new Date(y.lastAt).toLocaleTimeString() : null;
  return (
    <>
      <div className="row">
        <span className={`sync-line s-${y.state}`} role="status">
          {y.state === 'syncing' ? 'Saving to the Studio…' : y.state === 'offline' ? 'Not connected: what you write is kept here and saved later' : y.state === 'error' ? 'Some files could not be saved' : y.state === 'off' ? 'Not saving: this Studio’s files are kept by its owner' : 'Saved to the Studio automatically'}
          {when && y.state !== 'off' ? <span className="muted small"> · last checked {when}{sum && (sum.added + sum.received > 0) ? ` · ${[sum.added && `${sum.added} added`, sum.received && `${sum.received} received`].filter(Boolean).join(', ')}` : ''}</span> : null}
        </span>
        <button type="button" onClick={onNow} disabled={y.state === 'syncing' || y.state === 'off'}>Sync now</button>
      </div>
      {y.message && y.state !== 'offline' && <div className="banner error" role="alert">{y.message}</div>}
      {sum && sum.unprotected.length > 0 && <div className="banner info" role="status"><strong>{sum.unprotected.length === 1 ? '1 file was' : `${sum.unprotected.length} files were`} changed without a check-out.</strong> They are left exactly as they are and never overwritten. Check one out keeping your changes, then check it in to make a version; or discard the changes.</div>}
      {sum?.conflicts.map((c) => <div key={c.path} className="banner" role="status"><strong>{c.path} was changed in two places.</strong> Both are kept: the other computer’s version is in place, and what you had is <code>{c.savedAs}</code> beside it. Nothing was lost.</div>)}
      {sum && sum.held.length > 0 && <div className="banner info" role="status">Waiting because someone has these checked out: {sum.held.join(', ')}. What you changed here is kept and is saved when they are checked in.</div>}
      {sum && sum.tooLarge.length > 0 && <div className="banner info" role="status">Too large for the Studio’s file store (over 95 MB), so not saved: {sum.tooLarge.join(', ')}.</div>}
      {sum && sum.errors.length > 0 && <ul className="plain">{sum.errors.slice(0, 5).map((e) => <li key={e.path}><code>{e.path}</code> <span className="muted small">{e.message}</span></li>)}</ul>}
    </>
  );
}

type Run = <T>(job: () => Promise<T>, ok?: string | ((v: T) => string | null)) => Promise<{ ok: true; value: T } | { ok: false }>;

function Row({ e, s, nameOf, run, manuscript, onMenu, open, onOpen, picked, onPick }: { picked: boolean; onPick: (on: boolean) => void; e: Entry; s: Ready; nameOf: (id: string) => string; run: Run; manuscript: boolean; onMenu: (x: number, y: number) => void; open: boolean; onOpen: () => void }) {
  const [comment, setComment] = useState('');
  const [mode, setMode] = useState<'in' | 'force' | null>(null);
  const [reason, setReason] = useState('');
  const st = STATUS[e.status];
  // a check-out older than the Studio's warning is flagged to whoever holds it and to anyone who may force a release; nobody else needs to see it
  const days = e.lock ? Math.floor((Date.now() - Date.parse(e.lock.since)) / 86_400_000) : 0;
  const stale = !!e.lock && days >= s.staleDays && (e.lock.personId === s.me || s.may.force);
  const holder = e.lock ? (e.lock.personId === s.me ? 'you, on another computer' : nameOf(e.lock.personId)) : null;
  return (
    <>
      <tr data-path={e.path} onContextMenu={(ev) => { ev.preventDefault(); onMenu(ev.clientX, ev.clientY); }}>
        <th>{e.fileId && e.status !== 'checked-out-by-other' && <input type="checkbox" aria-label={`Select ${e.path}`} checked={picked} onChange={(ev) => onPick(ev.target.checked)} />} {e.fileId ? <button type="button" className="link" aria-expanded={open} onClick={onOpen}>{e.path}</button> : e.path} <span className="chip">{e.kind}</span>{manuscript && <span className="chip ok" title="Set as a manuscript of its project (Write's Set as Manuscript)"> set as manuscript</span>}</th>
        <td title={st.hint}>
          {st.label}{e.status === 'checked-out-by-other' && holder ? ` by ${holder}` : ''}{e.status === 'checked-out-by-me' && e.modified ? ' · changed' : ''}
          {e.lock && <span className="muted small"> since {e.lock.since.slice(0, 10)}</span>}
          {stale && <span className="chip warn" role="note" title={`Checked out for ${days} days, longer than this Studio’s ${s.staleDays}-day warning. It is never released automatically.`}> {days} days</span>}
        </td>
        <td className="num">{e.version ?? ''}{e.localVersion !== null && e.version !== null && e.localVersion !== e.version ? <span className="muted small"> (yours {e.localVersion})</span> : null}</td>
        <td className="num">{kb(e.size)}</td>
        <td className="wf-actions">
          {e.status === 'untracked' && <button type="button" onClick={() => void run(() => api.add(e.path), `${e.path} is in the vault.`)}>Add to the vault</button>}
          {(e.status === 'not-local' || e.status === 'out-of-date') && <button type="button" onClick={() => void run(() => api.getLatest([e.path]))}>Get latest</button>}
          {(e.status === 'latest' || e.status === 'not-local' || e.status === 'out-of-date') && <button type="button" className="primary" onClick={() => void run(() => api.checkOut(e.path))}>Check out</button>}
          {e.status === 'checked-out-by-me' && <button type="button" className="primary" onClick={() => setMode(mode === 'in' ? null : 'in')}>Check in…</button>}
          {(e.status === 'checked-out-by-me' || (e.status === 'missing' && !!e.lock)) && <button type="button" onClick={() => { if (!e.modified || window.confirm(`Discard your changes to ${e.path}?`)) void run(() => api.undoCheckOut(e.path)); }}>Undo check-out</button>}
          {e.status === 'missing' && !e.lock && <button type="button" className="primary" onClick={() => void run(() => api.getLatest([e.path]), `${e.path} is back.`)}>Restore</button>}
          {e.status !== 'untracked' && e.status !== 'checked-out-by-other' && e.status !== 'modified-unprotected' && <button type="button" className="quiet" onClick={() => void run(() => api.remove(e.path)).then((r) => r.ok && offerUndo(`Deleted ${e.path}`, () => run(async () => { const now = await api.state(); if (now.available) await api.restore(now.removed.filter((x) => x.path === e.path).slice(0, 1).map((x) => x.id)); })))}>Delete</button>}
          {e.status === 'modified-unprotected' && <button type="button" className="primary" onClick={() => void run(() => api.checkOut(e.path, { keepChanges: true }), 'Checked out with your changes kept.')}>Check out, keeping my changes</button>}
          {e.status === 'modified-unprotected' && <button type="button" onClick={() => { if (window.confirm(`Discard the changes to your copy of ${e.path}? They cannot be recovered.`)) void run(() => api.discardLocalChanges(e.path)); }}>Discard changes</button>}
          {s.may.force && e.lock && !(e.lock.personId === s.me && e.lock.machine === s.machine) && <button type="button" className="quiet" onClick={() => setMode(mode === 'force' ? null : 'force')}>Release…</button>}
        </td>
      </tr>
      {mode === 'in' && (
        <tr><td colSpan={5}>
          <form className="row" onSubmit={(ev) => (ev.preventDefault(), void run(() => api.checkIn(e.path, comment), 'Saved.').then((r) => r.ok && (setMode(null), setComment(''))))}>
            <input aria-label="What changed" placeholder="What changed (optional)" value={comment} onChange={(ev) => setComment(ev.target.value)} autoFocus />
            <button type="submit" className="primary">Check in</button>
            <button type="button" className="quiet" onClick={() => setMode(null)}>Cancel</button>
          </form>
        </td></tr>
      )}
      {mode === 'force' && (
        <tr><td colSpan={5}>
          <div className="banner" role="alertdialog" aria-label="Release a check-out">
            <p><strong>{holder} has this file checked out.</strong> Releasing it means whatever they have not checked in is not in the vault. It is kept aside on their computer, never deleted, and they are told. This is recorded.</p>
            <form className="row" onSubmit={(ev) => (ev.preventDefault(), void run(() => api.forceRelease(e.path, reason), 'Released.').then((r) => r.ok && (setMode(null), setReason(''))))}>
              <input aria-label="Reason" placeholder="Why" value={reason} onChange={(ev) => setReason(ev.target.value)} autoFocus />
              <button type="submit" className="danger" disabled={!reason.trim()}>Release the lock</button>
              <button type="button" className="quiet" onClick={() => setMode(null)}>Cancel</button>
            </form>
          </div>
        </td></tr>
      )}
      {open && e.fileId && <tr><td colSpan={5}><History path={e.path} entries={s.entries} canWrite={e.kind === 'manuscript' || e.kind === 'asset'} onChanged={() => undefined} /></td></tr>}
    </>
  );
}

function History({ path, entries, canWrite, onChanged }: { path: string; entries: Entry[]; canWrite: boolean; onChanged: () => void }) {
  const [d, setD] = useState<Awaited<ReturnType<typeof api.detail>> | null>(null);
  const [asName, setAsName] = useState<Record<number, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<'versions' | 'links' | 'card'>('versions');
  const [to, setTo] = useState('');
  const [fields, setFields] = useState<[string, string][]>([]);
  const [newKey, setNewKey] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    void api.detail(path).then((x) => (setD(x), setFields(Object.entries(x.card.fields))), (e) => setErr(clean(e)));
  }, [path, tick]);
  const go = async (job: () => Promise<unknown>) => {
    setErr(null);
    try {
      await job();
      setTick((t) => t + 1);
      onChanged();
    } catch (e) {
      setErr(clean(e));
    }
  };
  if (err && !d) return <p className="warn small">{err}</p>;
  if (!d) return <p className="muted small">Loading…</p>;
  const others = entries.filter((e) => e.fileId && e.path !== path && !d.uses.some((u) => u.path === e.path));
  return (
    <div className="file-detail">
      <div className="tabs" role="tablist" aria-label={`About ${path}`}>
        {([['versions', 'Versions'], ['links', `Uses and used by (${d.uses.length + d.usedBy.length})`], ['card', 'Data card']] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {err && <p className="warn small" role="alert">{err}</p>}
      {tab === 'versions' && (
        <ul className="plain" aria-label={`Versions of ${path}`}>
          {d.versions.map((x) => (
            <li key={x.n}>
              <strong>Version {x.n}</strong> <span className="muted small">{x.createdAt.slice(0, 16).replace('T', ' ')} · {kb(x.size)}{x.comment ? ` · ${x.comment}` : ''}</span>{' '}
              <input aria-label={`Save version ${x.n} as`} placeholder="Save as…" value={asName[x.n] ?? ''} onChange={(e) => setAsName({ ...asName, [x.n]: e.target.value })} size={22} />
              <button type="button" disabled={!(asName[x.n] ?? '').trim()} onClick={() => void go(() => api.saveVersionAs(path, x.n, asName[x.n]!))}>Save a copy</button>
            </li>
          ))}
        </ul>
      )}
      {tab === 'links' && (
        <>
          <h4>Uses</h4>
          {d.uses.length === 0 && <p className="muted small">Not using any other file.</p>}
          <ul className="plain" aria-label="Files this one uses">
            {d.uses.map((r) => (
              <li key={r.fileId}>
                {r.path} <span className="muted small">{r.version === null ? 'latest' : `version ${r.version}`}{r.note ? ` · ${r.note}` : ''}</span>
                {r.stale && <> <span className="warn small">version {r.currentVersion} exists</span>{canWrite && <button type="button" className="link" onClick={() => void go(() => api.setReferenceVersion(path, r.path, r.currentVersion))}>Update to it</button>}</>}
                {canWrite && <button type="button" className="quiet" onClick={() => void go(() => api.removeReference(path, r.path))}>Remove</button>}
              </li>
            ))}
          </ul>
          {canWrite && others.length > 0 && (
            <div className="row">
              <select aria-label="File to use" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Use another file…</option>{others.map((e) => <option key={e.path} value={e.path}>{e.path}</option>)}</select>
              <button type="button" disabled={!to} onClick={() => void go(() => api.addReference(path, to, null)).then(() => setTo(''))}>Add (always the latest)</button>
            </div>
          )}
          <h4>Used by</h4>
          {d.usedBy.length === 0 ? <p className="muted small">Nothing uses this file. Changing it affects no other file.</p> : (
            <ul className="plain" aria-label="Files that use this one">
              {d.usedBy.map((r) => <li key={r.fileId}>{r.path} <span className="muted small">{r.version === null ? 'follows the latest' : `uses version ${r.version}`}</span>{r.stale && <span className="warn small"> · newer version exists</span>}</li>)}
            </ul>
          )}
        </>
      )}
      {tab === 'card' && (
        <>
          <p className="muted small">A few facts about the file that people can read and search: trim size, licence, purpose…{d.card.updatedAt ? ` Last changed ${d.card.updatedAt.slice(0, 10)}.` : ''}</p>
          {fields.map(([k, v], i) => (
            <div key={k} className="row">
              <strong className="small">{k}</strong>
              <input aria-label={k} value={v} disabled={!canWrite} onChange={(e) => setFields(fields.map((f, j) => (j === i ? [k, e.target.value] : f)))} />
            </div>
          ))}
          {canWrite && (
            <div className="row">
              <input aria-label="New field" placeholder="New field name" value={newKey} onChange={(e) => setNewKey(e.target.value)} />
              <button type="button" disabled={!newKey.trim() || fields.some(([k]) => k.toLowerCase() === newKey.trim().toLowerCase())} onClick={() => (setFields([...fields, [newKey.trim(), '']]), setNewKey(''))}>Add field</button>
              <button type="button" className="primary" onClick={() => void go(() => api.setCard(path, Object.fromEntries(fields), d.card.projectId))}>Save card</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
