import type { DocRole } from '../shared/api';
import { PROJECT_DOCS } from '@cadrel/kernel';
import { reportPage } from '@cadrel/write/src/shared/analysis/page';
/**
 * What every tool shows of the production plan (docs/OVERHAUL-PLAN.md step 5), so a phase can be finished without leaving its tool: the
 * planned tasks of the tool's phases (ticked by hand, or closed by the work itself), the documents the phase is made of (premise, outline,
 * series arc, blurb, keywords) edited in place in the Book's or Series' Write folder, and the Market research kept with the Series.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAutoText, useKeptText, formatDay, Message, Table } from '@cadrel/ui';
import { describeRule, getProject, linksOf, type Rule, type TaskRecord } from '@cadrel/kernel';
import type { ProductionState, ScopeView, StudioState } from '../shared/api';
import { parseMarkdown, plainQuote, type Inline } from '../shared/markdownBlocks';
import type { DocNote } from '../shared/api';
import { openTask } from './Planner';
import { PRODUCTION_CHANGED } from './plannerModel';

const api = window.cadrel;
const message = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const day = (d: string | null | undefined) => (d ? formatDay(d) : '');
const changed = () => window.dispatchEvent(new Event(PRODUCTION_CHANGED));
const words = (t: string) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

/** Which tasks a tool lists: by phase key and/or track, at the Book or the Series level. */
export interface PhasePick {
  phases?: string[];
  tracks?: string[];
}

/** The production state of a project, kept fresh when any page changes the plan. */
export function useProduction(projectId: string | null): { s: ProductionState | null; error: string | null; reload: (force?: boolean) => void } {
  const [s, setS] = useState<ProductionState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [force, setForce] = useState(false);
  useEffect(() => {
    if (!projectId || !api.work?.productionState) return void setS(null);
    let live = true;
    api.work.productionState(projectId, force).then((x) => live && (setS(x), setError(null)), (e) => live && setError(message(e)));
    const again = () => setTick((n) => n + 1);
    window.addEventListener(PRODUCTION_CHANGED, again);
    return () => {
      live = false;
      window.removeEventListener(PRODUCTION_CHANGED, again);
    };
  }, [projectId, tick, force]);
  const reload = useCallback((f = false) => (setForce(f), setTick((n) => n + 1)), []);
  return { s, error, reload };
}

export const pickTasks = (tasks: TaskRecord[], pick: PhasePick): TaskRecord[] =>
  tasks.filter((t) => (!pick.phases || (t.phase !== null && pick.phases.includes(t.phase))) && (!pick.tracks || (t.track !== null && pick.tracks.includes(t.track))));

/**
 * A tool's checklist: the planned tasks of its phases, in date order. A task whose rule the work meets closes by itself (Check now asks at
 * once); one ticked by hand is a manual step. Opening a task's title goes to it in the Planner.
 */
export function PhaseChecklist({ projectId, pick, heading, intro }: { projectId: string; pick: PhasePick; heading: string; intro?: string }) {
  const { s, error, reload } = useProduction(projectId);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!s) return error ? <Message tone="error" role="alert">{error}</Message> : null;
  const tasks = pickTasks(s.tasks, pick).sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title));
  const done = tasks.filter((t) => t.state === 'done').length;
  const tick = async (t: TaskRecord) => {
    setBusy(t.id);
    setErr(null);
    try {
      await api.work.setState(t.id, t.state === 'done' ? 'open' : 'done');
      changed();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="card phase-checklist" aria-label={heading}>
      <div className="row">
        <h3 style={{ margin: 0 }}>{heading}</h3>
        {tasks.length > 0 && <span className={`chip${done === tasks.length ? ' ok' : ''}`}>{done} of {tasks.length} done</span>}
        <span className="grow" />
        {tasks.length > 0 && <button type="button" className="quiet" onClick={() => reload(true)} title="Close what the work has finished now, without waiting">Check now</button>}
      </div>
      {intro && <p className="muted small">{intro}</p>}
      {err && <Message tone="error" role="alert">{err}</Message>}
      {!s.plan && !tasks.length ? (
        <p className="muted small">This {s.level === 'series' ? 'series' : 'book'} has no production plan yet. Plan it from the Overview and its steps appear here.</p>
      ) : !tasks.length ? (
        <p className="muted small">Nothing planned for this part.</p>
      ) : (
        <ul className="plain checklist-rows">
          {tasks.map((t) => {
            const auto = !!t.rule && (t.rule as Rule).kind !== 'manual';
            const late = t.state === 'open' && !!t.due && t.due < s.today;
            return (
              <li key={t.id} className={t.state === 'done' ? 'done' : ''}>
                <input type="checkbox" aria-label={t.title} checked={t.state === 'done'} disabled={busy === t.id} onChange={() => void tick(t)} />
                <button type="button" className="link" onClick={() => openTask(t.id)}>{t.title}</button>
                {t.due && <span className={`chip${late ? ' warn' : ''}`}>{late ? 'late · ' : ''}{day(t.due)}</span>}
                <span className="muted small"> {t.state === 'done' ? (t.doneReason ?? 'Done') : auto ? describeRule(t.rule) : ''}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The Book (when one is chosen) or the Series a tool works on, and the level its checklist is at. */
export function toolTarget(scope: ScopeView | null): { id: string; level: 'book' | 'series'; name: string } | null {
  if (!scope?.project) return null;
  return scope.book ? { id: scope.book, level: 'book', name: scope.bookName ?? scope.bookNames?.[scope.book] ?? 'this book' } : { id: scope.project, level: 'series', name: scope.projectName ?? 'this series' };
}

/** The checklist for the Book in view, or the Series' when it has its own phases for this tool; otherwise a pointer to choose a Book. */
export function ToolChecklist({ scope, book, series, heading, intro }: { scope: ScopeView | null; book: PhasePick; series?: PhasePick; heading: string; intro?: string }) {
  const t = toolTarget(scope);
  if (!t) return null;
  if (t.level === 'series' && !series) {
    return <section className="card phase-checklist" aria-label={heading}><h3>{heading}</h3><p className="muted small">Choose a Book in the header to see its checklist.</p></section>;
  }
  return <PhaseChecklist key={t.id} projectId={t.id} pick={t.level === 'book' ? book : series!} heading={heading} intro={intro} />;
}

// ---- documents ---------------------------------------------------------------------------------------------------------------------

type DocsList = Awaited<ReturnType<typeof api.docs.list>>;

/** A project's documents in its Write folder; `null` while loading. */
export function useDocs(projectId: string | null): { list: DocsList | null; error: string | null; reload: () => void } {
  const [list, setList] = useState<DocsList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!projectId || !api.docs?.list) return void setList(null);
    let live = true;
    api.docs.list(projectId).then((l) => live && (setList(l), setError(null)), (e) => live && setError(message(e)));
    return () => void (live = false);
  }, [projectId, tick]);
  return { list, error, reload: useCallback(() => setTick((n) => n + 1), []) };
}

/** Shown where a document needs a Write folder the project does not have yet: makes one, the way the Overview does. */
export function FolderNeeded({ projectId, level, onMade }: { projectId: string; level: 'book' | 'series'; onMade: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const make = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.manage.addManuscript(projectId, level === 'series' ? 'series' : 'novel');
      onMade();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="folder-needed">
      <p className="muted small">The {level === 'series' ? 'series' : 'book'} has no Write folder yet. Its documents are kept there, next to the manuscript.</p>
      <button type="button" disabled={busy} onClick={() => void make()}>Make its Write folder</button>
      {err && <Message tone="error" role="alert">{err}</Message>}
    </div>
  );
}

const inline = (xs: Inline[]): ReactNode[] => xs.map((x, i) => (x.t === 'text' ? x.v : x.t === 'code' ? <code key={i}>{x.v}</code> : x.t === 'b' ? <strong key={i}>{inline(x.v)}</strong> : <em key={i}>{inline(x.v)}</em>));

/** A document read formatted: headings, lists and emphasis instead of the Markdown marks. */
export function MarkdownView({ text }: { text: string }) {
  const blocks = parseMarkdown(text);
  if (!blocks.length) return <p className="muted small">Nothing written yet.</p>;
  return (
    <div className="md-view">
      {blocks.map((b, i) => {
        if (b.t === 'h') {
          const H = `h${Math.min(6, b.level + 2)}` as 'h3';
          return <H key={i}>{inline(b.v)}</H>;
        }
        if (b.t === 'ul' || b.t === 'ol') {
          const L = b.t;
          return <L key={i}>{b.items.map((it, j) => <li key={j}>{inline(it)}</li>)}</L>;
        }
        if (b.t === 'hr') return <hr key={i} />;
        if (b.t === 'table')
          return (
            <Table key={i}>
              <thead><tr>{b.head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
              <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody>
            </Table>
          );
        if (b.t === 'quote') return <blockquote key={i}>{inline(b.v)}</blockquote>;
        return <p key={i}>{inline(b.v)}</p>;
      })}
    </div>
  );
}

/**
 * One document, edited in place: read from the Write folder, saved back (the old copy is kept in the folder's history). Saving tells the plan,
 * so a task the document closes (Blurb, Keywords) closes at once.
 */
type DocProps = Parameters<typeof DocBody>[0];
/** One document, edited in place. Each file gets its own editor, so what was typed can never be saved to another. */
export function DocEditor(props: DocProps) {
  return <DocBody key={`${props.projectId}|${props.file}`} {...props} />;
}

function DocBody({ projectId, file, label, hint, minWords, rows = 8, placeholder, onSaved, notes = false }: { projectId: string; file: string; label: string; hint?: string; minWords?: number; rows?: number; placeholder?: string; onSaved?: () => void; /** Offer notes on the document (the same ones Write's Notes panel shows). */ notes?: boolean }) {
  const [stored, setStored] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const auto = useAutoText(`doc:${projectId}:${file}`, stored, async (text) => {
    await api.docs.save(projectId, file, text);
    setNote('Saved.');
    await api.work.syncProduction(projectId).catch(() => null);
    changed();
    onSaved?.();
  });
  const { text, setText } = auto;
  /** Read formatted or edit the Markdown; a document that has something in it opens to reading. */
  const [mode, setMode] = useState<'read' | 'edit' | null>(null);
  const area = useRef<HTMLTextAreaElement | null>(null);
  const reading = useRef<HTMLDivElement | null>(null);
  /** What the person last selected in the document: the passage a note is attached to. */
  const [picked, setPicked] = useState('');
  useEffect(() => {
    // a selection in the formatted view (it is already plain text)
    const on = () => {
      const sel = window.getSelection();
      const t = sel?.toString().trim() ?? '';
      if (t && reading.current && sel?.anchorNode && reading.current.contains(sel.anchorNode)) setPicked(plainQuote(t));
    };
    document.addEventListener('selectionchange', on);
    return () => document.removeEventListener('selectionchange', on);
  }, []);
  useEffect(() => {
    let live = true;
    api.docs.read(projectId, file).then((r) => live && (setStored(r?.text ?? ''), setMode(r?.text?.trim() ? 'read' : 'edit')), (e) => live && setErr(message(e)));
    return () => void (live = false);
  }, [projectId, file]);
  if (stored === null) return err ? <Message tone="error" role="alert">{err}</Message> : <p className="muted small">Loading {label.toLowerCase()}…</p>;
  const n = words(text);
  const view = mode ?? 'edit';
  const report = reportPage(text);
  const id = `doc-${file.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
  return (
    <div className={`doc-editor${notes ? ' with-notes' : ''}`}>
      <div className="doc-main">
      <div className="row">
        <label htmlFor={id}><strong>{label}</strong></label>
        <span className={`chip${minWords && n >= minWords ? ' ok' : ''}`}>{n.toLocaleString()} words{minWords && n < minWords ? ` · ${minWords} to count` : ''}</span>
        <span className="muted small">{file}</span>
      </div>
      {hint && <p className="muted small">{hint}</p>}
      <div className="row">
        <button type="button" className="quiet" aria-pressed={view === 'read'} onClick={() => setMode('read')}>Read</button>
        <button type="button" className="quiet" aria-pressed={view === 'edit'} onClick={() => setMode('edit')}>Edit</button>
        <span className="grow" />
        <button type="button" className="quiet" title="Open this file in the Write editor" onClick={() => void api.manage.open(projectId, file).catch((e) => setErr(message(e)))}>Open in Write</button>
      </div>
      {view === 'read' ? (
        <div ref={reading}>{report ? <iframe className="doc-report" title={label} sandbox="allow-same-origin" srcDoc={report} /> : <MarkdownView text={text} />}</div>
      ) : (
        <textarea id={id} ref={area} rows={rows} value={text} placeholder={placeholder} onChange={(e) => (setText(e.target.value), setNote(null))} onSelect={(e) => { const t = e.currentTarget; if (t.selectionEnd > t.selectionStart) setPicked(plainQuote(t.value.slice(t.selectionStart, t.selectionEnd))); }} />
      )}
      <div className="row">
        <button type="button" disabled={auto.state === 'saved' || auto.state === 'saving'} onClick={auto.flush}>Save</button>
        {auto.state === 'saved' && note && <span className="muted small" role="status">{note}</span>}
        {auto.state === 'unsaved' && <span className="muted small">Saves by itself</span>}
        {auto.error && <span className="banner error" role="alert">Not saved: {auto.error}. Your text is kept here.</span>}
        {err && <span className="banner error" role="alert">{err}</span>}
      </div>
      {auto.other !== null && (
        <Message tone="warn" role="alert">
          This was changed elsewhere since you last typed in it. <button type="button" onClick={auto.takeOther}>Restore what you typed</button>{' '}
          <button type="button" className="quiet" onClick={auto.dropOther}>Keep the newer text</button>
        </Message>
      )}
      </div>
      {notes && <DocNotes projectId={projectId} file={file} picked={picked} text={text} onUsed={() => setPicked('')} />}
    </div>
  );
}

/**
 * The notes on a document: the author's comments, each attached to a passage, shown here and in Write's Notes panel. A note is attached to the
 * passage last selected in the document (formatted or edited), or to its first line when nothing is.
 */
export function DocNotes({ projectId, file, picked, text, onUsed }: { projectId: string; file: string; picked: string; text: string; onUsed?(): void }) {
  const [list, setList] = useState<DocNote[]>([]);
  const [body, setBody] = useKeptText(`docnote:${projectId}:${file}`);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  // a note half written when the page was left is opened again
  const [composing, setComposing] = useState(() => !!body);
  const [wholeDoc, setWholeDoc] = useState(() => !!body);
  useEffect(() => {
    let live = true;
    setList([]);
    if (api.docs?.notes) api.docs.notes(projectId, file).then((l) => live && setList(l), () => undefined);
    return () => void (live = false);
  }, [projectId, file]);
  // Selecting a passage opens the composer on it, as in Write.
  useEffect(() => {
    if (picked) {
      setComposing(true);
      setWholeDoc(false);
    }
  }, [picked]);
  if (!api.docs?.notes) return null;
  const quote = wholeDoc || !picked ? plainQuote(text) : picked;
  const close = () => {
    setComposing(false);
    setWholeDoc(false);
    setBody('');
    onUsed?.();
  };
  const add = async () => {
    setErr(null);
    try {
      setList(await api.docs.addNote(projectId, file, quote, body));
      close();
    } catch (e) {
      setErr(message(e));
    }
  };
  const set = async (id: string, status: 'open' | 'resolved' | 'deleted') => {
    setErr(null);
    try {
      await api.docs.setNote(projectId, id, status);
      setList(await api.docs.notes(projectId, file));
    } catch (e) {
      setErr(message(e));
    }
  };
  const shown = list.filter((n) => n.status === 'open' || open);
  return (
    <aside className="doc-notes" aria-label="Notes">
      <div className="row">
        <strong>Notes</strong>
        <span className="chip">{list.filter((n) => n.status === 'open').length} open</span>
        <span className="grow" />
        {!composing && <button type="button" className="quiet" disabled={!text.trim()} title="Select a passage first to comment on it; this comments on the document's opening" onClick={() => (setWholeDoc(true), setComposing(true))}>+ Note</button>}
      </div>
      {composing && (
        <div className="doc-compose">
          {quote && <blockquote className="muted small">{quote}</blockquote>}
          <textarea aria-label="New note" autoFocus rows={3} placeholder="Write a note…" value={body} maxLength={2000} onChange={(e) => setBody(e.target.value)} />
          <div className="row">
            <button type="button" disabled={!body.trim() || !quote} onClick={() => void add()}>Comment</button>
            <button type="button" className="quiet" onClick={close}>Cancel</button>
          </div>
        </div>
      )}
      {!composing && shown.length === 0 && <p className="muted small">No notes yet. Select a passage to comment on it.</p>}
      <ul className="plain doc-note-list">
        {shown.map((n) => (
          <li key={n.id} className={`doc-note${n.status === 'resolved' ? ' resolved' : ''}`}>
            {n.quote && <blockquote className="muted small">{n.quote}</blockquote>}
            <div>{n.body}</div>
            {n.replies.map((r, i) => <div key={i} className="muted small">{r.author}: {r.body}</div>)}
            <div className="row small">
              <span className="muted">{n.reviewer}</span>
              <span className="grow" />
              {n.status === 'open' ? <button type="button" className="quiet" onClick={() => void set(n.id, 'resolved')}>Resolve</button> : <button type="button" className="quiet" onClick={() => void set(n.id, 'open')}>Reopen</button>}
              <button type="button" className="quiet" onClick={() => void set(n.id, 'deleted')}>Delete</button>
            </div>
          </li>
        ))}
      </ul>
      {list.some((n) => n.status === 'resolved') && <label className="inline small muted"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> Show resolved</label>}
      {err && <Message tone="error" role="alert">{err}</Message>}
    </aside>
  );
}

/** A document of the Book or Series in view, or the way to give it a Write folder first. */
export function ProjectDoc({ projectId, level, file, label, hint, minWords, rows, placeholder }: { projectId: string; level: 'book' | 'series'; file: string; label: string; hint?: string; minWords?: number; rows?: number; placeholder?: string }) {
  const { list, error, reload } = useDocs(projectId);
  if (error) return <Message tone="error" role="alert">{error}</Message>;
  if (!list) return null;
  if (!list.folder) return <FolderNeeded projectId={projectId} level={level} onMade={reload} />;
  // a file chosen for this (Files → Use this file as…) is the one edited, wherever it is
  const role = Object.entries(PROJECT_DOCS).find(([, d]) => d.file === file)?.[0] as DocRole | undefined;
  const chosen = role ? list.designated?.[role] : undefined;
  return <DocEditor projectId={chosen?.projectId ?? projectId} file={chosen?.file ?? file} label={label} hint={hint} minWords={minWords} rows={rows} placeholder={placeholder} />;
}

// ---- market research ----------------------------------------------------------------------------------------------------------------

/**
 * The Market research kept with the Series (and the Book in view): categories and comparable titles saved from Market's *Save to series*,
 * which the Categories and Comps tasks count. Removing one here unlinks it from this project only.
 */
export function MarketResearch({ scope, studio }: { scope: ScopeView; studio: StudioState | null }) {
  const [names, setNames] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.overview?.().then((o) => live && setNames(Object.fromEntries(o.market.categories.map((c) => [c.key, c.name]))), () => undefined);
    return () => void (live = false);
  }, []);
  const tree = studio?.tree;
  if (!tree || !scope.project) return null;
  const ids = [scope.project, ...(scope.book ? [scope.book] : [])];
  const rows = (module: string) => ids.flatMap((id) => linksOf(tree, id, module).map((l) => ({ ...l, on: getProject(tree, id)?.name ?? '' })));
  const cats = rows('market');
  const comps = rows('comp');
  const remove = async (module: string, ref: string, projectId: string) => {
    setErr(null);
    try {
      await api.studio.unlink(module, ref, projectId);
      changed();
    } catch (e) {
      setErr(message(e));
    }
  };
  const item = (l: { module: string; ref: string; projectId: string; on: string }, label: string) => (
    <li key={`${l.module}:${l.projectId}:${l.ref}`}>
      {label} {ids.length > 1 && <span className="muted small">· {l.on}</span>}{' '}
      <button type="button" className="quiet" onClick={() => void remove(l.module, l.ref, l.projectId)}>Remove</button>
    </li>
  );
  return (
    <section className="card market-research" aria-label="Market research">
      <div className="row">
        <h3 style={{ margin: 0 }}>Market research</h3>
        <span className="grow" />
        <button type="button" onClick={() => void api.navigate('market')}>Open Market</button>
      </div>
      <p className="muted small">In Market, a category's page and a book's page each have <strong>Save to {scope.projectName ?? 'the series'}</strong>. What you save is kept here for every book in the series.</p>
      {err && <Message tone="error" role="alert">{err}</Message>}
      <div className="grid2">
        <div>
          <h4>Categories ({cats.length})</h4>
          {cats.length ? <ul className="plain">{cats.map((l) => item(l, names[l.ref] ?? l.ref))}</ul> : <p className="muted small">None saved yet.</p>}
        </div>
        <div>
          <h4>Comps ({comps.length})</h4>
          {comps.length ? <ul className="plain">{comps.map((l) => item(l, l.ref))}</ul> : <p className="muted small">None saved yet.</p>}
        </div>
      </div>
    </section>
  );
}
