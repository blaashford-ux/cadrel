import { Message } from '@cadrel/ui';
import { extractAnalysis } from '@cadrel/write/src/shared/analysis/embed';
import { ReportFrame } from '@cadrel/write/src/renderer/ReportFrame';
/**
 * The Series' own files: its bible, characters, locations, magic systems and the rest of what the series has agreed (docs/OVERHAUL-PLAN.md,
 * Develop). A folder tree of the Series' Write folder with new files made from a kind, formatted reading and editing in place, rename and
 * delete, and an Open in Write for the full editor. Also the two ways to reach series files that are not yet in one place: setting up the
 * series folder (moving the series material out of the first Book) and choosing an existing file as the series bible or an outline.
 */
import { useCallback, useEffect, useState } from 'react';
import { DocEditor, useDocs } from './PhaseTools';
import { PRODUCTION_CHANGED } from './plannerModel';
import type { ScopeView } from '../shared/api';
import type { DocRole } from '../shared/api';

const api = window.cadrel;
const message = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const HIDDEN_FOLDER = /^(manuscripts?|exports?)$/i;

// ---- the series folder -----------------------------------------------------------------------------------------------------------

/** A Series with Books but no folder of its own: makes one and moves the series material into it from the Book that holds it. */
const ROLE_NAMES: Record<DocRole, string> = { bible: 'series bible', outline: 'outline', blurb: 'blurb', keywords: 'keywords', premise: 'premise', arc: 'series arc' };

/** The style sheet shows the words the checkers accept: one list, kept in Settings. */
function SheetWords() {
  const [words, setWords] = useState<string[]>([]);
  useEffect(() => void window.cadrel.dictionary.list().then((w) => setWords([...new Set(w.map((x) => x.word))].sort((a, b) => a.localeCompare(b))), () => undefined), []);
  return words.length ? <p className="muted small" aria-label="Dictionary words">Spelt as in the dictionary (Settings): {words.join(', ')}</p> : null;
}

/** A report is drawn and is only for reading: no editor, no notes. Any other file gets what is passed. */
function ReportOr({ projectId, file, children }: { projectId: string; file: string; children: React.ReactNode }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void window.cadrel.docs.read(projectId, file).then((r) => live && setText(r?.text ?? ''), () => live && setText(''));
    return () => void (live = false);
  }, [projectId, file]);
  if (text === null) return null;
  if (extractAnalysis(text)) return <ReportFrame text={text} />;
  return <>{children}{/style[ -]?sheet/i.test(file) && <SheetWords />}</>;
}

export function SeriesFolderSetup({ seriesId, onMade }: { seriesId: string; onMade: () => void }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<Awaited<ReturnType<typeof api.manage.giveSeriesFolder>> | null>(null);
  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      setDone(await api.manage.giveSeriesFolder(seriesId));
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  };
  if (done) {
    return (
      <section className="card" role="status">
        <h3>Series folder ready</h3>
        {done.from ? <p>Moved {done.moved.length === 1 ? 'one item' : `${done.moved.length} items`} from <strong>{done.from.bookName}</strong> into <code>{done.folder}</code>: {done.moved.join(', ') || 'nothing'}.</p> : <p>Made <code>{done.folder}</code>. None of the books had series files to move.</p>}
        {done.kept.length > 0 && <p className="muted small">Left in the book because the series folder already had one of that name: {done.kept.join(', ')}.</p>}
        <p className="muted small">Nothing was copied or overwritten. Files moved in the Studio’s folder show in Files as moved.</p>
        <button type="button" onClick={onMade}>Continue</button>
      </section>
    );
  }
  return (
    <section className="card folder-needed">
      <h3>This series has no folder of its own</h3>
      <p className="muted">Its bible, characters and worldbuilding are probably inside Book 1’s folder, from before the series had books. Set up a series folder and they are moved out of the book into it, so they are kept at the series level and read by every book. The books keep their manuscripts and outlines.</p>
      {sure ? (
        <div className="row">
          <button type="button" className="primary" disabled={busy} onClick={() => void run()}>{busy ? 'Moving…' : 'Make the folder and move them'}</button>
          <button type="button" disabled={busy} onClick={() => setSure(false)}>Not now</button>
        </div>
      ) : (
        <button type="button" onClick={() => setSure(true)}>Set up the series folder…</button>
      )}
      {err && <Message tone="error" role="alert">{err}</Message>}
    </section>
  );
}

// ---- choosing an existing file -------------------------------------------------------------------------------------------------------

type Role = 'bible' | 'outline';
const ROLE_NAME: Record<Role, string> = { bible: 'series bible', outline: 'outline' };

/**
 * The file chosen by hand as `projectId`'s series bible or outline: shown and edited here, with a way to change or clear the choice. Without one,
 * a picker offers the files of the Series and its Books. `sources` are those projects (the one in view first).
 */
export function ChosenDoc({ projectId, role, sources, onChanged }: { projectId: string; role: Role; sources: { id: string; name: string }[]; onChanged?: () => void }) {
  const { list, error, reload } = useDocs(projectId);
  const [options, setOptions] = useState<{ id: string; name: string; files: string[] }[]>([]);
  const [pick, setPick] = useState('');
  const [changing, setChanging] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const key = sources.map((s) => s.id).join(',');
  useEffect(() => {
    let live = true;
    if (!api.docs?.list) return;
    void Promise.all(sources.map((s) => api.docs.list(s.id).then((l) => ({ id: s.id, name: s.name, files: l.files.filter((f) => /\.(md|markdown|txt)$/i.test(f.file) && !HIDDEN_FOLDER.test(f.file.split('/')[0]!)).map((f) => f.file) }), () => ({ id: s.id, name: s.name, files: [] as string[] })))).then((o) => live && setOptions(o.filter((x) => x.files.length)));
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, list]);
  if (error) return <Message tone="error" role="alert">{error}</Message>;
  if (!list) return null;
  if (!list.folder) return null;
  const chosen = list.designated?.[role];
  const label = ROLE_NAME[role];
  const set = async (ref: { projectId: string; file: string } | null) => {
    setErr(null);
    try {
      await api.docs.designate(projectId, role, ref);
      setChanging(false);
      setPick('');
      reload();
      onChanged?.();
      window.dispatchEvent(new Event(PRODUCTION_CHANGED));
    } catch (e) {
      setErr(message(e));
    }
  };
  const picker = (
    <div className="row">
      <select aria-label={`Existing file to use as the ${label}`} value={pick} onChange={(e) => setPick(e.target.value)}>
        <option value="">Choose an existing file…</option>
        {options.map((o) => <optgroup key={o.id} label={o.name}>{o.files.map((f) => <option key={`${o.id}|${f}`} value={`${o.id}|${f}`}>{f}</option>)}</optgroup>)}
      </select>
      <button type="button" disabled={!pick} onClick={() => { const [id, ...f] = pick.split('|'); void set({ projectId: id!, file: f.join('|') }); }}>Use as the {label}</button>
      {chosen && <button type="button" onClick={() => setChanging(false)}>Cancel</button>}
    </div>
  );
  const owner = chosen ? sources.find((s) => s.id === chosen.projectId)?.name : null;
  return (
    <section className="card" aria-label={`Chosen ${label}`}>
      <div className="row">
        <h3 style={{ margin: 0 }}>{role === 'bible' ? 'Series bible file' : 'Chosen outline'}</h3>
        {chosen && <span className="chip ok">{chosen.file}{owner ? ` · ${owner}` : ''}</span>}
        <span className="grow" />
        {chosen && !changing && <button type="button" onClick={() => setChanging(true)}>Change</button>}
        {chosen && <button type="button" onClick={() => void set(null)}>Clear</button>}
      </div>
      {!chosen && <p className="muted small">Already have the {label} in a file somewhere in this series? Choose it and it is used here, wherever it is kept; nothing is moved.</p>}
      {(!chosen || changing) && (options.length ? picker : <p className="muted small">There are no text files in the series or its books to choose from yet.</p>)}
      {err && <Message tone="error" role="alert">{err}</Message>}
      {chosen && !changing && <DocEditor key={`${chosen.projectId}|${chosen.file}`} projectId={chosen.projectId} file={chosen.file} label={chosen.file.replace(/\.[^.]+$/, '')} rows={20} notes />}
    </section>
  );
}

// ---- the file workspace ------------------------------------------------------------------------------------------------------------

interface KindDef { id: string; name: string; folder: string; body: (n: string) => string }
const KINDS: KindDef[] = [
  { id: 'character', name: 'Character', folder: 'Characters', body: (n) => `# ${n}\n\n## Role\n\n## Appearance\n\n## Voice and manner\n\n## History\n\n## Wants and fears\n\n## Relationships\n` },
  { id: 'location', name: 'Location', folder: 'Worldbuilding/Locations', body: (n) => `# ${n}\n\n## What it is\n\n## What it looks, sounds and smells like\n\n## Who is there\n\n## History\n\n## Why it matters to the story\n` },
  { id: 'magic', name: 'Magic system', folder: 'Worldbuilding/Magic', body: (n) => `# ${n}\n\n## How it works\n\n## What it costs\n\n## Limits and rules\n\n## Who can use it\n\n## What it looks like in use\n` },
  { id: 'faction', name: 'Faction or culture', folder: 'Worldbuilding/Factions', body: (n) => `# ${n}\n\n## Who they are\n\n## What they want\n\n## Leaders and structure\n\n## Customs and beliefs\n\n## Allies and enemies\n` },
  { id: 'creature', name: 'Creature', folder: 'Worldbuilding/Creatures', body: (n) => `# ${n}\n\n## What it is\n\n## Abilities and weaknesses\n\n## Where it is found\n\n## How people see it\n` },
  { id: 'lore', name: 'History or lore', folder: 'Worldbuilding/Lore', body: (n) => `# ${n}\n\n## What happened\n\n## When\n\n## Who remembers it, and how\n` },
  { id: 'bible', name: 'Series bible page', folder: 'Series Bible', body: (n) => `# ${n}\n\n` },
  { id: 'note', name: 'Note', folder: '', body: (n) => `# ${n}\n\n` }
];
const safeName = (n: string) => n.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');

interface TreeNode { dirs: Map<string, TreeNode>; files: string[] }
function treeOf(files: string[]): TreeNode {
  const root: TreeNode = { dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.split('/');
    let n = root;
    for (const d of parts.slice(0, -1)) {
      if (!n.dirs.has(d)) n.dirs.set(d, { dirs: new Map(), files: [] });
      n = n.dirs.get(d)!;
    }
    n.files.push(f);
  }
  return root;
}

function Branch({ node, base, open, on, mark }: { node: TreeNode; base: string; open: string | null; on: (f: string) => void; mark: (f: string) => string | null }) {
  return (
    <ul className="plain file-tree">
      {[...node.dirs].sort(([a], [b]) => a.localeCompare(b)).map(([name, child]) => (
        <li key={name}>
          <details open>
            <summary>{name}</summary>
            <Branch node={child} base={`${base}${name}/`} open={open} on={on} mark={mark} />
          </details>
        </li>
      ))}
      {node.files.sort((a, b) => a.localeCompare(b)).map((f) => (
        <li key={f}>
          <button type="button" className="quiet" aria-current={f === open} onClick={() => on(f)}>{f.split('/').pop()}</button>
          {mark(f) && <span className="chip small">{mark(f)}</span>}
        </li>
      ))}
    </ul>
  );
}

/** The Series' folder as a tree, with the editor beside it. */
/** A character or location sheet gets its entry in the series bible (docs/UX-PLAN.md step 10), so it counts where entries are counted. */
async function addToBible(seriesId: string, file: string): Promise<string> {
  const name = file.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
  const state = await window.cadrel.canon.state(seriesId);
  if (!state.available) return state.reason;
  if (state.entries.some((e) => [e.name, ...e.aliases].some((n) => n.toLowerCase() === name.toLowerCase()))) return `${name} is already in the series bible.`;
  const change = { change: 'add_entry', kind: /(^|\/)characters\//i.test(file) ? 'character' : 'place', name, aliases: [], summary: `The full description is in ${file}.` };
  await window.cadrel.canon.call(state.may.approve ? 'apply' : 'propose', state.current.id, change);
  return state.may.approve ? `${name} is in the series bible.` : `${name} was proposed for the series bible.`;
}

export function SeriesFiles({ seriesId, scope, onFolder, initial = null }: { seriesId: string; scope: ScopeView; onFolder?: () => void; initial?: string | null }) {
  const { list, error, reload } = useDocs(seriesId);
  const [open, setOpen] = useState<string | null>(initial);
  const [kind, setKind] = useState(KINDS[0]!.id);
  const [name, setName] = useState('');
  const [rename, setRename] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const hasBooks = Object.keys(scope.bookNames ?? {}).length > 0;
  useEffect(() => {
    // the series developer and Write add files outside this page
    const again = () => reload();
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [reload]);
  const act = useCallback(async (job: () => Promise<unknown>) => {
    setErr(null);
    try {
      await job();
      reload();
      return true;
    } catch (e) {
      setErr(message(e));
      return false;
    }
  }, [reload]);
  if (error) return <Message tone="error" role="alert">{error}</Message>;
  if (!list) return <p className="muted">Loading…</p>;
  if (!list.folder) {
    return hasBooks ? <SeriesFolderSetup seriesId={seriesId} onMade={() => (reload(), onFolder?.())} /> : (
      <section className="card"><p className="muted">This series has no folder yet. Add a book, or give the series a folder from Manage series.</p></section>
    );
  }
  const files = list.files.map((f) => f.file).filter((f) => !HIDDEN_FOLDER.test(f.split('/')[0]!));
  const shown = open && files.includes(open) ? open : null;
  const def = KINDS.find((k) => k.id === kind)!;
  const mark = (f: string) => (list.designated?.bible?.projectId === seriesId && list.designated.bible.file === f ? 'Series bible' : list.designated?.outline?.projectId === seriesId && list.designated.outline.file === f ? 'Outline' : null);
  const create = async () => {
    const n = safeName(name);
    if (!n) return;
    const file = `${def.folder ? `${def.folder}/` : ''}${n}.md`;
    setNote(null);
    if (await act(() => api.docs.save(seriesId, file, def.body(n), true))) {
      setName('');
      setOpen(file);
    }
  };
  return (
    <>
      <section className="card" aria-label="Series files">
        <div className="row">
          <h3 style={{ margin: 0 }}>Series files</h3>
          <span className="muted small">{list.folder}</span>
          <span className="grow" />
          <button type="button" title={shown ? `Open ${shown} in Write` : 'Open the series folder in Write'} onClick={() => void act(() => api.manage.open(seriesId, shown ?? undefined))}>{shown ? 'Open this file in Write' : 'Open in Write'}</button>
        </div>
        <p className="muted small">Characters, locations, magic systems and the rest of what the series has agreed, kept at the series level and read by every book. The series developer saves here too.</p>
        <div className="row">
          <select aria-label="Kind of file" value={kind} onChange={(e) => setKind(e.target.value)}>
            {KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </select>
          <input aria-label="Name of the new file" placeholder={`${def.name} name`} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void create()} />
          <button type="button" className="primary" disabled={!safeName(name)} onClick={() => void create()}>New</button>
        </div>
        {err && <Message tone="error" role="alert">{err}</Message>}
        {note && <Message tone="info" role="status">{note}</Message>}
        {files.length === 0 ? (
          <p className="muted small">Nothing here yet. Make a character or a location above, or ask the series developer to start the series.</p>
        ) : (
          <div className="tool-split">
            <Branch node={treeOf(files)} base="" open={shown} on={(f) => (setOpen(f), setRename(null), setConfirmDelete(false))} mark={mark} />
            <div>
              {shown ? (
                <>
                  <div className="row">
                    <button type="button" onClick={() => setRename(shown)}>Rename or move</button>
                    <select aria-label="Use this file as" value="" onChange={(e) => { const role = e.target.value as DocRole; if (role) void act(() => api.docs.designate(seriesId, role, { projectId: seriesId, file: shown })).then((ok) => ok && setNote(`${shown} is now the ${ROLE_NAMES[role]}.`)); }}>
                      <option value="">Use this file as…</option>
                      {(Object.keys(ROLE_NAMES) as DocRole[]).map((r) => <option key={r} value={r}>{ROLE_NAMES[r]}</option>)}
                    </select>
                    {/^(characters|locations)\//i.test(shown) && (
                      <button type="button" onClick={() => void act(async () => setNote(await addToBible(seriesId, shown)))}>Add to the series bible</button>
                    )}
                    {confirmDelete ? (
                      <>
                        <button type="button" className="danger" onClick={() => void act(() => api.docs.remove(seriesId, shown)).then(() => (setOpen(null), setConfirmDelete(false)))}>Delete it</button>
                        <button type="button" onClick={() => setConfirmDelete(false)}>Keep it</button>
                      </>
                    ) : <button type="button" onClick={() => setConfirmDelete(true)}>Delete</button>}
                  </div>
                  {rename === shown && <RenameRow from={shown} onDone={async (to) => { if (to && (await act(() => api.docs.rename(seriesId, shown, to)))) setOpen(to); setRename(null); }} />}
                  <ReportOr key={shown} projectId={seriesId} file={shown}>
                    <DocEditor projectId={seriesId} file={shown} label={shown.replace(/\.[^.]+$/, '')} rows={22} notes />
                  </ReportOr>
                </>
              ) : <p className="muted small">Choose a file to read or edit it.</p>}
            </div>
          </div>
        )}
      </section>
    </>
  );
}

function RenameRow({ from, onDone }: { from: string; onDone: (to: string | null) => void }) {
  const [to, setTo] = useState(from);
  return (
    <div className="row">
      <input aria-label="New path" value={to} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onDone(to.trim() || null)} />
      <button type="button" disabled={!to.trim() || to === from} onClick={() => onDone(to.trim())}>Rename</button>
      <button type="button" onClick={() => onDone(null)}>Cancel</button>
    </div>
  );
}

/** The Series and then its Books, as the places a file can be chosen from. */
export function fileSources(scope: ScopeView, first?: string | null): { id: string; name: string }[] {
  const all = [...(scope.project ? [{ id: scope.project, name: scope.projectName ?? 'Series' }] : []), ...Object.entries(scope.bookNames ?? {}).map(([id, name]) => ({ id, name }))];
  return first ? [...all.filter((s) => s.id === first), ...all.filter((s) => s.id !== first)] : all;
}
