import { askConfirm } from '@cadrel/ui';
import { useCallback, useEffect, useState } from 'react';
import { FileSelect } from './FileSelect';
import { useScope } from './useScope';
import { PROJECT_DOCS } from '@cadrel/kernel';
import { ProjectDoc, ToolChecklist, toolTarget, useDocs } from './PhaseTools';
import { PRODUCTION_CHANGED } from './plannerModel';
import type { CheckRule, PreflightCheck } from '@cadrel/kernel';
import type { PackInfo, PreflightChecksView, PreflightRunView, PreflightState, StudioState } from '../shared/api';

const api = window.cadrel.preflight;
type Ready = Extract<PreflightState, { available: true }>;
type RunReady = Extract<PreflightRunView, { available: true }>;

const message = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const GRADE_NAME: Record<string, string> = { error: 'Errors', warning: 'Warnings', suggestion: 'Suggestions' };
const GRADE_HELP: Record<string, string> = { error: 'The retailer will reject it, or the file is broken.', warning: 'Accepted, but likely a problem.', suggestion: 'Better practice.' };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (iso: string) => iso.slice(0, 10);
/** Limits older than this many months are shown as possibly out of date. */
const STALE_MONTHS = 6;
/** The reason a person's own manual check is cleared with. */
const DONE = 'Done';

interface Props {
  /** Changes elsewhere reload the page. */
  studio: StudioState | null;
}

/** An EPUB checked before it is uploaded: the book's records and approved cover against its file, with each result graded and what was measured. */
export function PreflightPage({ studio }: Props) {
  return (
    <>
      <PublishPanel />
      <PreflightSection studio={studio} />
    </>
  );
}

/**
 * Publish's own part (docs/OVERHAUL-PLAN.md step 5): the Book's publishing checklist, its blurb and keyword set edited in place (both close
 * their tasks once written), and the exports in its Write folder. Preflight follows, for the EPUB.
 */
function PublishPanel() {
  const scope = useScope();
  const t = toolTarget(scope);
  const { list } = useDocs(t?.level === 'book' ? t.id : null);
  if (!scope || !t) return null;
  return (
    <div className="publish-panel">
      <ToolChecklist scope={scope} heading="Publish checklist" book={{ phases: ['publish'] }} intro="Blurb and keywords close when they are written below; the EPUB when Preflight is clear; the print PDF when it is exported." />
      {t.level === 'book' && (
        <>
          <section className="card" aria-label="Sales copy">
            <h3>Sales copy</h3>
            <ProjectDoc projectId={t.id} level="book" file={PROJECT_DOCS.blurb!.file} label="Blurb" minWords={PROJECT_DOCS.blurb!.minWords} rows={10} hint="The retailer description: a hook, the setup, what is at stake. No spoilers past the first act." />
            <ProjectDoc projectId={t.id} level="book" file={PROJECT_DOCS.keywords!.file} label="Keywords" minWords={PROJECT_DOCS.keywords!.minWords} rows={7} hint="Seven lines, one per keyword box, each up to 50 characters." placeholder={'one\ntwo\nthree\nfour\nfive\nsix\nseven'} />
            <KeywordLengths projectId={t.id} />
          </section>
          {list?.folder && (
            <section className="card" aria-label="Exports">
              <div className="row">
                <h3 style={{ margin: 0 }}>Exports</h3>
                <span className="grow" />
                <button type="button" onClick={() => void window.cadrel.navigate('matter')}>Front &amp; back matter</button>
                <button type="button" className="primary" onClick={() => void window.cadrel.navigate('format')}>Format &amp; export</button>
              </div>
              <p className="muted small">The front and back matter are saved sets any Book can use (Matter); the book is put together from the manuscript, the matter and the cover in Format, which previews the EPUB and makes the EPUB, print PDF and DOCX. What is in {list.folder}'s Exports folder:</p>
              {list.exports.length ? (
                <ul className="plain">{list.exports.map((e) => <li key={e.name}><span className="chip">{e.format.toUpperCase()}</span> {e.name} <span className="muted small">{e.modified ? day(e.modified) : ''}</span></li>)}</ul>
              ) : <p className="muted small">Nothing exported yet.</p>}
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** Each keyword line against the 50-character box it goes in. */
function KeywordLengths({ projectId }: { projectId: string }) {
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => window.cadrel.docs?.read?.(projectId, PROJECT_DOCS.keywords!.file).then((r) => live && setLines((r?.text ?? '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))), () => undefined);
    void load();
    window.addEventListener(PRODUCTION_CHANGED, load);
    return () => {
      live = false;
      window.removeEventListener(PRODUCTION_CHANGED, load);
    };
  }, [projectId]);
  const long = lines.filter((l) => l.length > 50);
  if (!lines.length) return null;
  return <p className={`small${long.length || lines.length > 7 ? '' : ' muted'}`} role="status">{lines.length} of 7 boxes{lines.length > 7 ? ` (${lines.length - 7} too many)` : ''}{long.length ? ` · over 50 characters: ${long.map((l) => `“${l.slice(0, 30)}…” (${l.length})`).join(', ')}` : ' · each within 50 characters'}</p>;
}

function PreflightSection({ studio }: Props) {
  // follows the project in view, like the other pages; its own EPUBs and editions are all it offers
  const scope = useScope();
  const project = scope?.book ?? scope?.project ?? undefined;
  const [state, setState] = useState<PreflightState | null>(null);
  const [file, setFile] = useState('');
  const [edition, setEdition] = useState('');
  const [packId, setPackId] = useState('');
  const [view, setView] = useState<PreflightRunView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => api.state(project).then((s) => (setState(s), setError(null)), (e) => setError(message(e))), [project]);
  useEffect(() => {
    setState(null);
    setView(null);
    setFile('');
    setEdition('');
  }, [project]);
  useEffect(() => {
    if (scope) void reload();
  }, [reload, studio, scope]);

  const ready = state && state.available ? state : null;
  const chosenFile = ready ? (ready.files.some((f) => f.fileId === file) ? file : ready.files.length === 1 ? ready.files[0]!.fileId : '') : '';
  const chosenEdition = ready ? (ready.editions.some((e) => e.id === edition) ? edition : ready.editions.length === 1 ? ready.editions[0]!.id : '') : '';
  // the latest run on the chosen file is shown until a new one is made
  const latest = ready?.files.find((f) => f.fileId === chosenFile)?.latest ?? null;
  useEffect(() => {
    setView(null);
    if (latest) void api.get(latest.id).then(setView, () => undefined);
  }, [latest?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !state) return <div className="banner error" role="alert">{error}</div>;
  if (!scope || !state) return <p className="muted">Loading…</p>;
  if (!state.available) return <section className="card"><p className="muted">{state.reason}</p></section>;
  const s = state;
  const chosenPack = s.packs.find((p) => p.id === packId) ?? s.pack;
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const v = await api.run(chosenFile, chosenEdition || null, chosenPack.id);
      setView(v);
      await reload();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const waive = async (runId: string, seq: number, reason: string) => {
    try {
      setView(await api.waive(runId, seq, reason));
      await reload();
    } catch (e) {
      setError(message(e));
    }
  };
  return (
    <div className="preflight">
      <div className="row"><h3 style={{ margin: 0 }}>Preflight</h3><span className="chip" title="The project in view">{s.project.name}</span></div>
      <p className="muted small">Checks an EPUB before it is uploaded: its structure, its navigation, its names against the catalogue, its cover against the approved cover and the retailer's limits. Each result says what was measured and what was expected.</p>
      <PackNotice pack={chosenPack} />
      {error && <div className="banner error" role="alert">{error}</div>}
      {s.files.length === 0 ? (
        <section className="card"><p className="muted">There is no EPUB in {s.project.name} yet. Export one from Write and check it in on the Files page.</p></section>
      ) : (
        <form className="row" aria-label="Run Preflight" onSubmit={(ev) => { ev.preventDefault(); void run(); }}>
          {s.files.length === 1 ? <span className="muted small">{s.files[0]!.path} (version {s.files[0]!.version})</span> : (
            <FileSelect aria-label="EPUB" placeholder="EPUB…" value={chosenFile} onPick={setFile} items={s.files.map((f) => ({ value: f.fileId, path: f.path, label: `${f.path} (version ${f.version})${f.latest ? (f.latest.ready ? ', ready' : `, ${plural(f.latest.errors, 'error')}`) : ''}` }))} />
          )}
          {s.editions.length > 1 && <select aria-label="Edition" value={chosenEdition} onChange={(ev) => setEdition(ev.target.value)}><option value="">Edition…</option>{s.editions.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select>}
          {s.editions.length === 1 && <span className="muted small">{s.editions[0]!.label}</span>}
          {s.packs.length > 1 && <select aria-label="Store rules" value={chosenPack.id} onChange={(ev) => setPackId(ev.target.value)}>{s.packs.map((p) => <option key={p.id} value={p.id}>{p.title}{p.verified ? '' : ' (limits not verified)'}</option>)}</select>}
          {s.may.run ? <button type="submit" disabled={!chosenFile || busy}>{busy ? 'Checking…' : latest ? 'Check again' : 'Run Preflight'}</button> : <span className="muted small">Your role may read Preflight but not run it.</span>}
        </form>
      )}
      {view && view.available && <RunResults v={view} onWaive={waive} />}
      {view && !view.available && <p className="muted">{view.reason}</p>}
      <ChecksPanel studio={studio} />
      <details>
        <summary>What this does not check</summary>
        <ul>{chosenPack.notChecked.map((n) => <li key={n}>{n}</li>)}</ul>
        <p className="muted small">EPUBCheck, the standard EPUB validator, {s.epubcheck ? 'ships with Cadrel and adds its messages to each run.' : 'could not be found on this computer (this build did not bundle it, or its Java runtime is missing); a run then says EPUBCheck did not run, which is not the same as it passing. Set EPUBCHECK_JAR to a jar, with Java installed, to use your own.'}</p>
      </details>
    </div>
  );
}

function PackNotice({ pack }: { pack: PackInfo }) {
  const old = pack.ageMonths === null || pack.ageMonths >= STALE_MONTHS;
  return (
    <p className={`small ${old ? 'banner' : 'muted'}`} role={old ? 'status' : undefined}>
      Rules: {pack.title}, version {pack.version}. {pack.verified ? `Limits last read from the retailer's pages on ${pack.verified}${pack.ageMonths !== null ? ` (${plural(pack.ageMonths, 'month')} ago)` : ''}.` : 'The limits have not been read from the retailer’s pages.'}{old ? ' Retailers change their limits: check the retailer’s own pages before relying on a result.' : ''}
      <details style={{ display: 'inline-block', marginLeft: 8 }}><summary>Where each limit came from</summary><ul>{pack.sources.map((x) => <li key={x.rule}>{x.rule}: {x.url.startsWith('http') ? <a href={x.url} target="_blank" rel="noreferrer">{x.url}</a> : x.url}{x.read ? ` (read ${x.read})` : ''}{x.note ? `. ${x.note}` : ''}</li>)}</ul></details>
    </p>
  );
}

function RunResults({ v, onWaive }: { v: RunReady; onWaive: (runId: string, seq: number, reason: string) => Promise<void> }) {
  const { run, results } = v;
  const [waiving, setWaiving] = useState<number | null>(null);
  const [why, setWhy] = useState('');
  return (
    <section className="card" aria-label="Result">
      <div className="row">
        <span className={`chip ${run.ready ? 'ok' : 'warn'}`}>{run.ready ? 'No errors' : `Not ready: ${plural(run.errors, 'error')}`}</span>
        {run.warnings > 0 && <span className="chip">{plural(run.warnings, 'warning')}</span>}
        {run.suggestions > 0 && <span className="chip">{plural(run.suggestions, 'suggestion')}</span>}
        <span className="muted small">{v.path}, version {run.fileVersion}, checked {day(run.at)} by {v.byName}{v.editionLabel ? ` against ${v.editionLabel}` : ''}{v.coverPath ? `, cover ${v.coverPath} version ${run.coverVersion}` : ', no approved cover'}</span>
      </div>
      {v.epubcheck === 'used' && <p className="muted small">EPUBCheck’s messages are included.</p>}
      {(v.epubcheck === 'failed' || v.epubcheck === 'not installed') && <p className="muted small" role="status">EPUBCheck did not run, so its checks are not in this result (see the warning below).</p>}
      {results.length === 0 && <p>Nothing found. {run.notChecked.length > 0 ? 'See what this does not check, below.' : ''}</p>}
      {(['error', 'warning', 'suggestion'] as const).map((g) => {
        const rows = results.filter((r) => r.grade === g);
        if (rows.length === 0) return null;
        return (
          <div key={g}>
            <h4>{GRADE_NAME[g]} <span className="muted small">{GRADE_HELP[g]}</span></h4>
            <ul className="plain work-list">
              {rows.map((r) => (
                <li key={r.seq} className={r.state === 'waived' ? 'muted' : ''}>
                  <strong>{r.what}</strong>
                  <div className="small">{r.location && <>In <code>{r.location}</code>. </>}{r.measured && <>Found: {r.measured}. </>}{r.expected && <>Expected: {r.expected}.</>}</div>
                  {r.state === 'waived' ? <div className="small"><span className="chip">{r.ruleId.startsWith('custom.') && r.waivedReason === DONE ? 'done' : 'waived'}</span> {r.waivedReason}{r.carried ? ' (waived on an earlier check of this file)' : ''}</div> : v.may.run && waiving !== r.seq && (
                    <>
                      {r.ruleId.startsWith('custom.') && r.measured === 'not confirmed yet' && <button type="button" onClick={() => void onWaive(run.id, r.seq, DONE)}>Mark done</button>}
                      <button type="button" onClick={() => (setWaiving(r.seq), setWhy(''))}>Waive…</button>
                    </>
                  )}
                  {waiving === r.seq && (
                    <form className="row" onSubmit={(ev) => { ev.preventDefault(); void onWaive(run.id, r.seq, why).then(() => setWaiving(null)); }}>
                      <input aria-label="Reason to waive" placeholder="Why this is acceptable" value={why} onChange={(ev) => setWhy(ev.target.value)} />
                      <button type="submit" disabled={!why.trim()}>Waive it</button>
                      <button type="button" onClick={() => setWaiving(null)}>Cancel</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

// ---- the Studio's own checks ----------------------------------------------------------------------------------------------------------

const RULE_NAME: Record<CheckRule['type'], string> = { link_host: 'A link to look for', heading: 'A heading to look for', book_field: 'A catalogue field that is filled in', manual: 'Someone confirms it by hand' };
const FIELD_NAME: Record<string, string> = { isbn: 'ISBN', asin: 'ASIN', subtitle: 'Subtitle', series: 'Series', blurb: 'Blurb', keywords: 'Keywords', price: 'Price' };
const GRADE_ONE: Record<string, string> = { error: 'error', warning: 'warning', suggestion: 'suggestion' };
const rulePhrase = (r: CheckRule): string => (r.type === 'link_host' ? `${r.min && r.min > 1 ? `${r.min} links` : 'A link'} to ${r.hosts.join(', ')}` : r.type === 'heading' ? `A heading with ${r.texts.map((t) => `“${t}”`).join(' or ')}` : r.type === 'book_field' ? `The edition’s ${FIELD_NAME[r.field] ?? r.field} is filled in` : 'Marked done by a person');
const wordsOf = (t: string) => t.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

interface CheckDraft {
  id: string | null;
  name: string;
  description: string;
  grade: PreflightCheck['grade'];
  type: CheckRule['type'];
  values: string;
  min: number;
  field: string;
}
const blank = (): CheckDraft => ({ id: null, name: '', description: '', grade: 'warning', type: 'link_host', values: '', min: 1, field: 'isbn' });
const draftOf = (c: PreflightCheck): CheckDraft => ({ id: c.id, name: c.name, description: c.description, grade: c.grade, type: c.rule.type, values: c.rule.type === 'link_host' ? c.rule.hosts.join(', ') : c.rule.type === 'heading' ? c.rule.texts.join(', ') : '', min: c.rule.type === 'link_host' ? (c.rule.min ?? 1) : 1, field: c.rule.type === 'book_field' ? c.rule.field : 'isbn' });
const ruleOf = (d: CheckDraft): CheckRule => (d.type === 'link_host' ? { type: 'link_host', hosts: wordsOf(d.values), ...(d.min > 1 ? { min: d.min } : {}) } : d.type === 'heading' ? { type: 'heading', texts: wordsOf(d.values) } : d.type === 'book_field' ? { type: 'book_field', field: d.field as never } : { type: 'manual' });

/** What every Preflight run also checks, beyond the store's rules: the ones Cadrel ships and the Studio's own. Anyone who may read Preflight sees them; managers change them. */
function ChecksPanel({ studio }: { studio: StudioState | null }) {
  const [view, setView] = useState<PreflightChecksView | null>(null);
  const [draft, setDraft] = useState<CheckDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => Promise.resolve(api.checks?.()).then((v) => v && setView(v), () => undefined), []);
  useEffect(() => void reload(), [reload, studio]);
  if (!view || !view.available) return null;
  const may = view.may.manage;
  const act = async (job: () => Promise<unknown>): Promise<boolean> => {
    setError(null);
    try {
      await job();
      await reload();
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    }
  };
  const save = async (d: CheckDraft) => {
    const body = { name: d.name, description: d.description, grade: d.grade, rule: ruleOf(d) };
    if (await act(() => (d.id ? api.checkCall('update', d.id, body) : api.checkCall('create', body)))) setDraft(null);
  };
  return (
    <section className="card" aria-label="Your checks">
      <h4>Your checks</h4>
      <p className="muted small">Added to every run, after the store’s rules. A check looks for a link or a heading in the book, or for a catalogue field; a check marked by hand stays open until someone says it is done (for this file, from then on). An error here keeps “Preflight clear” from being met on a launch plan.</p>
      {error && <div className="banner error" role="alert">{error}</div>}
      <ul className="plain work-list">
        {view.checks.map((c) => (
          <li key={c.id} className={c.enabled ? '' : 'muted'}>
            <strong>{c.name}</strong> <span className="chip">{GRADE_ONE[c.grade]}</span>{!c.enabled && <span className="chip">off</span>}{c.shipped && <span className="chip">shipped</span>}
            <div className="small muted">{rulePhrase(c.rule)}{c.description ? `. ${c.description}` : ''}</div>
            {may && (
              <div className="row">
                <button type="button" aria-label={`${c.enabled ? 'Switch off' : 'Switch on'} ${c.name}`} onClick={() => void act(() => api.checkCall('update', c.id, { enabled: !c.enabled }))}>{c.enabled ? 'Switch off' : 'Switch on'}</button>
                <button type="button" aria-label={`Edit ${c.name}`} onClick={() => setDraft(draftOf(c))}>Edit</button>
                <button type="button" aria-label={`Remove ${c.name}`} onClick={async () => { if ((await askConfirm({ title: 'Remove check', body: `Remove “${c.name}”? Runs already made keep what it found.`, action: 'Remove' }))) void act(() => api.checkCall('archive', c.id)); }}>Remove</button>
              </div>
            )}
          </li>
        ))}
        {view.checks.length === 0 && <li className="muted small">No checks of your own.</li>}
      </ul>
      {may && !draft && <button type="button" onClick={() => setDraft(blank())}>Add a check</button>}
      {may && draft && (
        <form className="card" aria-label="Check" onSubmit={(ev) => { ev.preventDefault(); void save(draft); }}>
          <div className="row">
            <input aria-label="Check name" placeholder="Name" value={draft.name} onChange={(ev) => setDraft({ ...draft, name: ev.target.value })} />
            <select aria-label="Check grade" value={draft.grade} onChange={(ev) => setDraft({ ...draft, grade: ev.target.value as PreflightCheck['grade'] })}>{(['error', 'warning', 'suggestion'] as const).map((g) => <option key={g} value={g}>{g}</option>)}</select>
          </div>
          <input aria-label="Check description" placeholder="What it asks for (shown with the result)" style={{ width: '100%' }} value={draft.description} onChange={(ev) => setDraft({ ...draft, description: ev.target.value })} />
          <div className="row">
            <select aria-label="Check kind" value={draft.type} onChange={(ev) => setDraft({ ...draft, type: ev.target.value as CheckRule['type'] })}>{(Object.keys(RULE_NAME) as CheckRule['type'][]).map((t) => <option key={t} value={t}>{RULE_NAME[t]}</option>)}</select>
            {(draft.type === 'link_host' || draft.type === 'heading') && <input aria-label={draft.type === 'link_host' ? 'Link addresses' : 'Heading words'} style={{ flex: 1 }} placeholder={draft.type === 'link_host' ? 'discord, patreon.com, facebook.com/groups' : 'also by, other books'} value={draft.values} onChange={(ev) => setDraft({ ...draft, values: ev.target.value })} />}
            {draft.type === 'link_host' && <label className="small">at least <input aria-label="Links needed" type="number" min={1} style={{ width: '4em' }} value={draft.min} onChange={(ev) => setDraft({ ...draft, min: Math.max(1, Math.round(Number(ev.target.value) || 1)) })} /></label>}
            {draft.type === 'book_field' && <select aria-label="Catalogue field" value={draft.field} onChange={(ev) => setDraft({ ...draft, field: ev.target.value })}>{Object.entries(FIELD_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}
          </div>
          <div className="row">
            <button type="submit" disabled={!draft.name.trim() || ((draft.type === 'link_host' || draft.type === 'heading') && wordsOf(draft.values).length === 0)}>{draft.id ? 'Save the check' : 'Add the check'}</button>
            <button type="button" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
