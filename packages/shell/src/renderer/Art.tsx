import { askConfirm, offerUndo, useKeptText, formatDateTime } from '@cadrel/ui';
import { FileSelect } from './FileSelect';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useScope } from './useScope';
import { ToolChecklist } from './PhaseTools';
import { CoverDesigner } from './cover/CoverDesigner';
import { CreateAssetMenu } from './cover/CreateAssetMenu';
import { moveFiles } from './moveFiles';
import { LayerMenu, type MenuEntry } from './cover/LayerMenu';
import './cover/cover.css';
import { clearDraft, draftsOf } from './cover/draft';
import type { CoverKind } from '../shared/cover/doc';
import type { AssetCopied, CoverContext, CoverDesignRow, ArtBriefRow, ArtCandidate, AssetRow, AssetView, BriefView, ConceptRow, FeedbackRow, PreviewView, ArtState, StudioState } from '../shared/api';

const art = window.cadrel.art;
type Ready = Extract<ArtState, { available: true }>;
type AssetReady = Extract<AssetView, { available: true }>;
type BriefReady = Extract<BriefView, { available: true }>;
type Region = { x: number; y: number; w: number; h: number };

const message = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const KIND_NAME: Record<string, string> = { cover: 'Cover', banner: 'Banner', ad: 'Ad', interior: 'Interior', character: 'Character art', map: 'Map', other: 'Other' };
const STATE_NAME: Record<string, string> = { draft: 'Draft', in_review: 'In review', approved: 'Approved', retired: 'Retired' };
const CONCEPT_STATE: Record<string, string> = { submitted: 'Submitted', shortlisted: 'Shortlisted', chosen: 'Chosen', rejected: 'Rejected' };
const USE_KINDS = [['listing', 'A listing'], ['ad', 'An ad'], ['banner', 'A banner'], ['release', 'A release'], ['edition', 'An edition'], ['other', 'Something else']] as const;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (iso: string) => iso.slice(0, 10);
const licenceText = (a: Pick<AssetRow, 'licenceDaysLeft' | 'licenceExpired' | 'licence'>) =>
  a.licence.expires ? (a.licenceExpired ? `Licence ran out ${a.licence.expires}` : a.licenceDaysLeft! <= 60 ? `Licence runs out in ${plural(a.licenceDaysLeft!, 'day')}` : `Licence to ${a.licence.expires}`) : a.licence.kind ? `${a.licence.kind} licence` : '';

interface Props {
  /** Changes elsewhere reload the page. */
  studio: StudioState | null;
}

/** The art of the project in view: assets with approved versions, licences and uses, and the cover and art briefs with their concepts. */
export function ArtPage({ studio }: Props) {
  // like Canon, the page follows the project (and book) the app is showing; there is nothing to choose
  const scope = useScope();
  const project = scope?.book ?? scope?.project ?? undefined;
  const [state, setState] = useState<ArtState | null>(null);
  const [tab, setTab] = useState<'assets' | 'briefs'>('assets');
  const [open, setOpen] = useState<{ kind: 'asset' | 'brief'; id: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What the Cover Designer is offered for this project, and the designer itself when it is open. */
  const [cover, setCover] = useState<CoverContext | null>(null);
  /** The open designer keeps the context it was opened with, so a reload of this page (the Studio refreshing, a moment offline) can never close it or restart it empty. */
  const [designer, setDesigner] = useState<{ kind: CoverKind; openPath: string | null; startPicture?: string; fromBook?: 'first' | 'blank' | { bookKey: string; editionId: string }; ctx: Extract<CoverContext, { available: true }> } | null>(null);
  const [, setDrafts] = useState(0); // redraws the list of kept drafts after one is discarded
  const reload = useCallback(() => {
    // a context that cannot be read this time leaves the last one in place
    void Promise.resolve(window.cadrel.cover?.context(project)).then((c) => c && setCover(c), () => undefined);
    return art.state(project).then((s) => (setState(s), setError(null)), (e) => setError(message(e)));
  }, [project]);
  useEffect(() => {
    setState(null);
    setOpen(null);
  }, [project]);
  useEffect(() => {
    if (scope) void reload();
  }, [reload, studio, scope]);

  // a cover asked for from Format opens as soon as the page knows what it may offer
  useEffect(() => {
    if (!cover?.available) return;
    void Promise.resolve(window.cadrel.cover?.pending?.()).then((p) => p && setDesigner({ kind: 'paperback', openPath: p.path, ctx: cover, ...(p.path ? {} : { fromBook: { bookKey: p.bookKey, editionId: p.editionId } }) }), () => undefined);
  }, [cover]);

  // an open designer is never replaced by the page's own loading or error states
  if (designer) {
    return (
      <CoverDesigner
        projectId={designer.ctx.project.id}
        projectName={designer.ctx.project.name}
        kind={designer.kind}
        openPath={designer.openPath}
        fromBook={designer.fromBook}
        startPicture={designer.startPicture ?? null}
        fields={designer.ctx.fields}
        pictures={designer.ctx.pictures}
        editions={designer.ctx.editions}
        own={designer.ctx.own}
        editionsError={designer.ctx.editionsError}
        may={designer.ctx.may}
        onClose={(saved) => { setDesigner(null); if (saved) void reload(); }}
      />
    );
  }
  if (error && !state) return <div className="banner error" role="alert">{error}</div>;
  if (!scope || !state) return <p className="muted">Loading…</p>;
  if (!state.available) return <section className="card"><p className="muted">{state.reason}</p></section>;
  /** Runs a change, then shows the Studio as it is now. A refusal is shown in the Studio's own words. */
  const act = async (job: () => Promise<unknown>) => {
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
  /** Makes a separate asset from this one and opens it, so it is plain which of the two is being worked on. */
  const duplicate = async (id: string, name: string) => {
    let made: AssetCopied | null = null;
    if (!(await act(async () => { made = await window.cadrel.cover.duplicateAsset(id, name); })) || !made) return false;
    const { assetId, licenceCopied } = made as AssetCopied;
    setOpen({ kind: 'asset', id: assetId });
    if (!licenceCopied) setError('The copy was made without the licence: your role may not record one. Ask someone who manages art to add it.');
    return true;
  };
  const designFor = (assetPath: string): CoverDesignRow | undefined => (cover?.available ? cover.designs.find((d) => d.imagePath === assetPath) : undefined);
  const canStart = (p: string) => !!cover?.available && cover.pictures.some((x) => x.path === p);
  const startFrom = (p: string) => cover?.available && setDesigner({ kind: 'ebook', openPath: null, startPicture: p, ctx: cover });
  return (
    <div className="art">
      <div className="row">
        <h2 style={{ margin: 0 }}>Art</h2>
        <span className="chip" title="The project in view">{state.project.name}</span>
        {state.licencesDue.length > 0 && <span className="chip warn" title="Licences that have run out or will within 60 days">{plural(state.licencesDue.length, 'licence')} to renew</span>}
      </div>
      <details className="rules"><summary>How this page works</summary><p className="muted small">Covers and other art as the Studio keeps them: which version is approved, under what licence, and where it is used. It follows the project you are in. Approving names one exact version; a new version is not approved until someone approves it.</p></details>
      {error && <div className="banner error" role="alert">{error}</div>}
      {!open && <ToolChecklist scope={scope} heading={scope?.book ? 'Cover checklist' : 'Series look checklist'} book={{ tracks: ['cover'] }} series={{ phases: ['look'] }} intro="The cover track starts at the outline: the brief closes when it is written, the eBook cover when a version is approved." />}
      {cover?.available && !open && draftsOf(cover.project.id).map(({ key, draft }) => (
        <div key={key} className="banner info" role="status">
          Unsaved cover work from {formatDateTime(draft.at)}{draft.name ? ` (“${draft.name}”)` : ''} is kept.{' '}
          <button type="button" onClick={() => setDesigner({ kind: draft.kind, openPath: draft.designPath, ctx: cover })}>Resume</button>
          <button type="button" onClick={() => (clearDraft(key), setDrafts((n) => n + 1))}>Discard</button>
        </div>
      ))}
      {open?.kind === 'asset' ? (
        <AssetDetail key={open.id} id={open.id} onDuplicate={duplicate} onBack={() => (setOpen(null), void reload())} act={act} designFor={designFor} onEditDesign={(p) => cover?.available && setDesigner({ kind: 'ebook', openPath: p, ctx: cover })} canStart={canStart} onStartFrom={startFrom} />
      ) : open?.kind === 'brief' ? (
        <BriefDetail id={open.id} onBack={() => (setOpen(null), void reload())} act={act} />
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="Art">
            {([['assets', `Assets (${state.assets.length})`], ['briefs', `Briefs and concepts (${state.briefs.length})`]] as const).map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>
          {tab === 'assets' && <AssetsTab s={state} act={act} onDuplicate={duplicate} onOpen={(id) => setOpen({ kind: 'asset', id })} canDesign={!!cover?.available && cover.may.write} canStart={canStart} onStartFrom={startFrom} onCreate={(kind, from) => cover?.available && setDesigner({ kind, openPath: null, ctx: cover, ...(from ? { fromBook: from } : {}) })} designFor={designFor} onEditDesign={(p) => cover?.available && setDesigner({ kind: 'ebook', openPath: p, ctx: cover })} />}
          {tab === 'briefs' && <BriefsTab s={state} act={act} onOpen={(id) => setOpen({ kind: 'brief', id })} />}
        </>
      )}
    </div>
  );
}

// ---- assets ---------------------------------------------------------------------------------------------------------------------

type Duplicate = (id: string, name: string) => Promise<boolean>;

function AssetsTab({ s, act, onDuplicate, onOpen, canDesign, canStart, onStartFrom, onCreate, designFor, onEditDesign }: { s: Ready; act: (j: () => Promise<unknown>) => Promise<boolean>; onOpen: (id: string) => void; onDuplicate: Duplicate; canDesign: boolean; canStart: (path: string) => boolean; onStartFrom: (path: string) => void; onCreate: (kind: CoverKind, from?: 'first' | 'blank') => void; designFor: (assetPath: string) => CoverDesignRow | undefined; onEditDesign: (path: string) => void }) {
  const [picked, setChosen] = useState<string[]>([]);
  const last = useRef<string | null>(null);
  const setPicked = (ids: string[]) => setChosen(ids);
  /** Ticks one, or with Shift everything from the one ticked before. */
  const tick = (id: string, on: boolean, range: boolean) => {
    const order = s.assets.map((a) => a.id);
    const from = range && last.current ? order.indexOf(last.current) : -1;
    const ids = from < 0 ? [id] : order.slice(Math.min(from, order.indexOf(id)), Math.max(from, order.indexOf(id)) + 1);
    setChosen((c) => (on ? [...new Set([...c, ...ids])] : c.filter((x) => !ids.includes(x))));
    last.current = id;
  };
  /** Each one is saved where the person says, the newest version of it. */
  const exportPicked = async () => {
    for (const a of s.assets.filter((x) => picked.includes(x.id))) await art.exportVersion(a.fileId, a.latestVersion);
  };
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const menuEntries = (): MenuEntry[] => {
    const a = s.assets.find((x) => x.id === menu!.id)!;
    const design = designFor(a.path);
    const several = picked.length > 1 && picked.includes(a.id);
    return [
      { label: 'Open', onPick: () => onOpen(a.id) },
      ...(canDesign && design ? [{ label: 'Edit design', onPick: () => onEditDesign(design.path) }] : []),
      { label: 'Export…', onPick: () => void act(() => art.exportVersion(a.fileId, a.latestVersion)) },
      ...(s.may.manage ? [
        { gap: true, label: picked.includes(a.id) ? 'Unselect' : 'Select', onPick: () => tick(a.id, !picked.includes(a.id), false) },
        { label: several ? `Delete ${picked.length} assets` : 'Delete', onPick: () => void remove(several ? picked : [a.id]) }
      ] : [])
    ];
  };
  /** Moves their files (and a cover's design) to another Book or Series. */
  const [places, setPlaces] = useState<{ id: string; name: string; folder: string }[]>([]);
  useEffect(() => void Promise.resolve(window.cadrel.studio?.state?.()).then((st) => {
    if (!st) return;
    const folder = new Map(st.tree.links.filter((l) => l.module === 'write').map((l) => [l.projectId, l.ref]));
    setPlaces(st.tree.projects.filter((p) => p.status !== 'archived' && p.id !== s.project.id && folder.has(p.id)).map((p) => ({ id: p.id, name: p.name, folder: folder.get(p.id)! })));
  }, () => undefined), [s.project.id]);
  const movePicked = async (to: string) => {
    const wanted = s.assets.filter((a) => picked.includes(a.id)).flatMap((a) => [a.path, designFor(a.path)?.path, designFor(a.path)?.imagePath.replace(/\.png$/, '-front.png')]).filter((p): p is string => !!p);
    // a cover without a front picture has none to move
    const vault = await window.cadrel.vault.state();
    const there = new Set(vault.available ? vault.entries.map((e) => e.path) : []);
    const place = places.find((p) => p.id === to)!;
    const moved = await moveFiles([...new Set(wanted)].filter((p) => !there.size || there.has(p)), { folder: place.folder, name: place.name }, async (job) => {
      let value: Awaited<ReturnType<typeof job>> | undefined;
      return (await act(async () => void (value = await job()))) ? { ok: true, value: value! } : { ok: false };
    });
    if (moved) setChosen([]);
  };
  /** Puts deleted assets and their files back. */
  const restore = async (gone: { id: string; fileId: string }[]) => {
    for (const a of gone) await art.call('restore', a.id);
    const vault = await window.cadrel.vault.state();
    const files = vault.available ? vault.removed.filter((f) => gone.some((a) => a.fileId === f.id)).map((f) => f.id) : [];
    if (files.length) await window.cadrel.vault.restore(files);
  };
  const remove = async (ids: string[] = picked) => {
    const rows = s.assets.filter((a) => ids.includes(a.id));
    // asked about only when something would be missed
    const matter = rows.filter((a) => a.holds?.length);
    if (matter.length && !(await askConfirm({ title: `Delete ${plural(rows.length, 'asset')}?`, body: 'Some of these would be missed. They can be restored.', items: matter.map((a) => `${a.name}: ${a.holds!.join(', ')}`), action: 'Delete' }))) return;
    const gone: typeof rows = [];
    const left: string[] = [];
    const done = await act(async () => {
      for (const a of rows) {
        try {
          await art.call('delete', a.id);
        } catch (e) {
          left.push(`${a.name} (${message(e)})`);
          continue;
        }
        gone.push(a);
        const design = designFor(a.path);
        // a cover goes with its design and the front picture saved beside it
        const front = design?.imagePath.replace(/\.png$/, '-front.png');
        for (const file of [a.path, design?.path, front]) if (file) await window.cadrel.vault.remove(file).catch(() => undefined);
      }
      if (left.length) throw new Error(`Left out: ${left.join('; ')}.`);
    });
    setChosen([]);
    if (gone.length && (done || left.length)) offerUndo(gone.length === 1 ? `Deleted ${gone[0]!.name}` : `Deleted ${gone.length} assets`, () => void act(() => restore(gone)));
  };
  return (
    <>
      {menu && s.assets.some((x) => x.id === menu.id) && <LayerMenu label="Asset menu" x={menu.x} y={menu.y} entries={menuEntries()} onClose={() => setMenu(null)} />}
      {s.licencesDue.length > 0 && (
        <section className="card" aria-label="Licences to renew">
          <h3>Licences to renew</h3>
          <ul className="plain">
            {s.licencesDue.map((d) => (
              <li key={d.assetId}><button type="button" className="link" onClick={() => onOpen(d.assetId)}>{d.name}</button> <span className={`chip ${d.days < 0 ? 'warn' : ''}`}>{d.days < 0 ? `ran out ${plural(-d.days, 'day')} ago` : d.days === 0 ? 'runs out today' : `${plural(d.days, 'day')} left`}</span></li>
            ))}
          </ul>
        </section>
      )}
      {s.may.write && (
        <div className="row" aria-label="Make an asset">
          {canDesign && <CreateAssetMenu onCreate={onCreate} />}
          <AddAsset s={s} act={act} />
        </div>
      )}
      {s.assets.length === 0 ? (
        <section className="card"><p className="muted">No assets in {s.project.name} yet.{s.may.write && s.candidates.length > 0 ? ' Add one from the files above.' : ''}</p></section>
      ) : (
        <section className="card" aria-label="Assets">
          {s.may.manage && (
            <div className="row">
              <label className="small"><input type="checkbox" aria-label="Select all assets" checked={picked.length === s.assets.length} onChange={(e) => setPicked(e.target.checked ? s.assets.map((a) => a.id) : [])} /> Select all</label>
              {picked.length > 0 && <button type="button" onClick={() => void remove()}>Delete {plural(picked.length, 'asset')}</button>}
              {picked.length > 0 && <button type="button" onClick={() => void exportPicked()}>Export {plural(picked.length, 'asset')}…</button>}
              {picked.length > 0 && places.length > 0 && (
                <select aria-label="Move to" value="" onChange={(e) => e.target.value && void movePicked(e.target.value)}>
                  <option value="">Move to…</option>
                  {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
            </div>
          )}
          <ul className="plain work-list">
            {s.assets.map((a) => (
              <li key={a.id} onContextMenu={(e) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY, id: a.id }))}>
                {s.may.manage && <input type="checkbox" aria-label={`Select ${a.name}`} checked={picked.includes(a.id)} onClick={(e) => tick(a.id, (e.target as HTMLInputElement).checked, e.shiftKey)} readOnly />}{' '}
                <button type="button" className="link" onClick={() => onOpen(a.id)}>{a.name}</button>{' '}
                <span className="chip">{KIND_NAME[a.kind]}</span> <span className={`chip ${a.state === 'approved' ? 'ok' : ''}`}>{STATE_NAME[a.state]}</span>
                {a.approvedNow !== null && <span className="muted small"> version {a.approvedNow} approved</span>}
                {a.newerThanApproved && <span className="chip warn" title={`Version ${a.latestVersion} is newer than the approved one`}>newer version not approved</span>}
                {a.needUpdate > 0 && <span className="chip warn">{plural(a.needUpdate, 'use')} to update</span>}
                {a.openFeedback > 0 && <span className="chip">{plural(a.openFeedback, 'open comment')}</span>}
                {licenceText(a) && <span className={`chip ${a.licenceExpired || (a.licenceDaysLeft ?? 999) <= 60 ? 'warn' : ''}`}>{licenceText(a)}</span>}
                <button type="button" title={`Save version ${a.latestVersion} as a file wherever you choose`} onClick={() => void act(() => art.exportVersion(a.fileId, a.latestVersion))}>Export…</button>
                {s.may.write && <DuplicateButton name={a.name} onDuplicate={(name) => onDuplicate(a.id, name)} />}
                {canDesign && designFor(a.path) && <button type="button" onClick={() => onEditDesign(designFor(a.path)!.path)}>Edit design</button>}
                {designFor(a.path)?.stale?.length ? <span className="chip warn" title={designFor(a.path)!.stale!.join(' ')}>Cover is stale: the book changed</span> : null}
                {canDesign && !designFor(a.path) && a.kind === 'cover' && canStart(a.path) && <button type="button" onClick={() => onStartFrom(a.path)}>Design from this picture</button>}
                <span className="muted small"> {a.projectName !== '' ? `· ${a.projectName}` : ''} · {a.path}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {s.retired.length > 0 && (
        <details className="card">
          <summary>Retired ({s.retired.length})</summary>
          <ul className="plain">
            {s.retired.map((r) => (
              <li key={r.id}>{r.name}{' '}{s.may.manage && <button type="button" onClick={() => void act(() => art.call('unretire', r.id))}>Use again</button>}</li>
            ))}
          </ul>
        </details>
      )}
      {s.deleted.length > 0 && (
        <details className="card">
          <summary>Deleted ({s.deleted.length})</summary>
          <ul className="plain">
            {s.deleted.map((d) => (
              <li key={d.id}>{d.name} <span className="muted small">deleted {d.deletedAt.slice(0, 10)}</span>{' '}
                {s.may.manage && <button type="button" onClick={() => void act(() => restore([d]))}>Restore</button>}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function AddAsset({ s, act }: { s: Ready; act: (j: () => Promise<unknown>) => Promise<boolean> }) {
  const [file, setFile] = useState('');
  const [kind, setKind] = useState('cover');
  // only this project's own design files are offered; with one, it is the one
  const chosen = s.candidates.some((c) => c.fileId === file) ? file : s.candidates.length === 1 ? s.candidates[0]!.fileId : '';
  if (s.candidates.length === 0) return null;
  return (
    <form className="row" aria-label="Add an asset" onSubmit={(ev) => { ev.preventDefault(); void act(() => window.cadrel.art.call('create', { projectId: s.project.id, fileId: chosen, kind })); }}>
      {s.candidates.length === 1 ? <span className="muted small">{s.candidates[0]!.path}</span> : (
        <FileSelect aria-label="File" placeholder="File…" value={chosen} onPick={setFile} items={s.candidates.map((c) => ({ value: c.fileId, path: c.path }))} />
      )}
      <select aria-label="Kind" value={kind} onChange={(ev) => setKind(ev.target.value)}>{Object.entries(KIND_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <button type="submit" disabled={!chosen}>Add as an asset</button>
    </form>
  );
}

function AssetDetail({ id, onBack, act, onDuplicate, designFor, onEditDesign, canStart, onStartFrom }: { onDuplicate: Duplicate; canStart: (path: string) => boolean; onStartFrom: (path: string) => void; id: string; onBack: () => void; act: (j: () => Promise<unknown>) => Promise<boolean>; designFor: (assetPath: string) => CoverDesignRow | undefined; onEditDesign: (path: string) => void }) {
  const [v, setV] = useState<AssetView | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const [pin, setPin] = useState<Region | null>(null);
  const reload = useCallback(() => art.asset(id).then(setV, () => undefined), [id]);
  useEffect(() => void reload(), [reload]);
  if (!v) return <p className="muted">Loading…</p>;
  if (!v.available) return <section className="card"><button type="button" className="link" onClick={onBack}>Back</button><p className="muted">{v.reason}</p></section>;
  const run = async (job: () => Promise<unknown>) => {
    if (await act(job)) await reload();
  };
  return <AssetBody v={v} onDuplicate={onDuplicate} onBack={onBack} run={run} shown={shown} setShown={setShown} pin={pin} setPin={setPin} design={designFor(v.asset.path)} onEditDesign={onEditDesign} canStart={canStart(v.asset.path)} onStartFrom={onStartFrom} />;
}

function AssetBody({ v, onDuplicate, onBack, run, shown, setShown, pin, setPin, design, onEditDesign, canStart, onStartFrom }: { onDuplicate: Duplicate; canStart: boolean; onStartFrom: (path: string) => void; design?: CoverDesignRow; onEditDesign: (path: string) => void; v: AssetReady; onBack: () => void; run: (j: () => Promise<unknown>) => Promise<void>; shown: number | null; setShown: (n: number) => void; pin: Region | null; setPin: (r: Region | null) => void }) {
  const a = v.asset;
  const version = shown ?? v.versions[0]?.n ?? a.latestVersion;
  const standing = a.approved.map((r) => r.version);
  return (
    <div className="asset">
      <button type="button" className="link" onClick={onBack}>← All assets</button>
      <div className="row">
        <h3 style={{ margin: 0 }}>{a.name}</h3> <span className="chip">{KIND_NAME[a.kind]}</span> <span className={`chip ${a.state === 'approved' ? 'ok' : ''}`}>{STATE_NAME[a.state]}</span>
        {licenceText(a) && <span className={`chip ${a.licenceExpired || (a.licenceDaysLeft ?? 999) <= 60 ? 'warn' : ''}`}>{licenceText(a)}</span>}
      </div>
      <p className="muted small">{a.path}</p>
      {v.may.write && <p><DuplicateButton name={a.name} onDuplicate={(name) => onDuplicate(a.id, name)} /> <span className="muted small">Makes a separate {design ? 'cover with its own design' : 'asset with its own file'}, as a draft. This one is not changed.</span></p>}
      {design && v.may.write && <p><button type="button" onClick={() => onEditDesign(design.path)}>Edit design</button> <span className="muted small">Opens the cover's design. Saving makes a new version of this asset; it is not approved until someone approves it.</span></p>}
      {!design && canStart && v.may.write && a.kind === 'cover' && <p><button type="button" onClick={() => onStartFrom(a.path)}>Design from this picture</button> <span className="muted small">Starts a new cover design with this picture laid on the canvas. Saving makes a separate asset; this one is not changed.</span></p>}
      <div className="grid-2">
        <section className="card" aria-label="Picture">
          <div className="row"><label className="small">Version <select aria-label="Version" value={version} onChange={(ev) => setShown(Number(ev.target.value))}>{v.versions.map((x) => <option key={x.n} value={x.n}>{x.n}{x.approved ? ' (approved)' : ''}</option>)}</select></label> <button type="button" title="Save this version as a file wherever you choose" onClick={() => void run(() => art.exportVersion(a.fileId, version))}>Export version {version}…</button></div>
          <Picture fileId={a.fileId} version={version} marks={v.feedback.filter((f) => f.fileVersion === version && f.region && f.state === 'open')} onPin={v.may.comment ? setPin : undefined} pin={pin} />
          {v.may.comment && <CommentForm target={{ targetKind: 'asset', targetId: a.id }} version={version} pin={pin} onDone={() => setPin(null)} run={run} />}
        </section>
        <section className="card" aria-label="Versions">
          <h4>Versions</h4>
          <ul className="plain">
            {v.versions.map((x) => (
              <li key={x.n}>
                Version {x.n} <span className="muted small">{day(x.at)}, {x.byName}{x.comment ? `: ${x.comment}` : ''}</span> {x.approved && <span className="chip ok">approved</span>}
                {v.may.approve && !x.approved && a.state !== 'retired' && <button type="button" onClick={() => void run(() => window.cadrel.art.call('approve', a.id, x.n))}>Approve version {x.n}</button>}
                {v.may.approve && x.approved && <RevokeButton onRevoke={(reason) => run(() => window.cadrel.art.call('revoke', a.id, x.n, reason))} version={x.n} />}
              </li>
            ))}
          </ul>
          {standing.length === 0 && <p className="muted small">No version is approved yet.</p>}
        </section>
      </div>
      {v.may.manage && <LicenceForm a={a} run={run} />}
      <UsesSection v={v} run={run} />
      <ReplacementsSection v={v} run={run} />
      <FeedbackList items={v.feedback} canResolve={v.may.comment} run={run} />
      {v.may.manage && a.state !== 'retired' && <RetireButton onRetire={(reason) => run(() => window.cadrel.art.call('retire', a.id, reason))} />}
    </div>
  );
}

function DuplicateButton({ name, onDuplicate }: { name: string; onDuplicate: (name: string) => Promise<boolean> }) {
  const [to, setTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (to === null) return <button type="button" aria-label={`Duplicate ${name}`} onClick={() => setTo(`${name} copy`)}>Duplicate…</button>;
  return (
    <form className="row" style={{ display: 'inline-flex' }} aria-label={`Duplicate ${name}`} onKeyDown={(ev) => { if (ev.key === 'Escape') setTo(null); }} onSubmit={(ev) => { ev.preventDefault(); if (busy || !to.trim()) return; setBusy(true); void onDuplicate(to.trim()).then((ok) => { setBusy(false); if (ok) setTo(null); }); }}>
      <input autoFocus aria-label="Name of the copy" value={to} onFocus={(ev) => ev.target.select()} onChange={(ev) => setTo(ev.target.value)} />
      <button type="submit" className="primary" disabled={busy || !to.trim()}>{busy ? 'Duplicating…' : 'Duplicate'}</button>
      <button type="button" disabled={busy} onClick={() => setTo(null)}>Cancel</button>
    </form>
  );
}
function RevokeButton({ onRevoke, version }: { onRevoke: (reason: string) => Promise<void>; version: number }) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  if (!asking) return <button type="button" onClick={() => setAsking(true)}>Take back approval of version {version}</button>;
  return (
    <span className="row">
      <input aria-label="Why" placeholder="Why" value={reason} onChange={(ev) => setReason(ev.target.value)} />
      <button type="button" disabled={!reason.trim()} onClick={() => void onRevoke(reason)}>Take it back</button>
    </span>
  );
}
function RetireButton({ onRetire }: { onRetire: (reason: string) => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  if (!asking) return <button type="button" onClick={() => setAsking(true)}>Retire this asset…</button>;
  return (
    <span className="row">
      <input aria-label="Reason to retire" placeholder="Why it is retired" value={reason} onChange={(ev) => setReason(ev.target.value)} />
      <button type="button" disabled={!reason.trim()} onClick={() => void onRetire(reason)}>Retire</button>
    </span>
  );
}

function LicenceForm({ a, run }: { a: AssetRow; run: (j: () => Promise<unknown>) => Promise<void> }) {
  const [l, setL] = useState({ kind: a.licence.kind, licensor: a.licence.licensor, ref: a.licence.ref, expires: a.licence.expires ?? '', territory: a.licence.territory, creditLine: a.licence.creditLine });
  const set = (k: keyof typeof l) => (ev: React.ChangeEvent<HTMLInputElement>) => setL({ ...l, [k]: ev.target.value });
  return (
    <section className="card" aria-label="Licence">
      <h4>Licence</h4>
      <form className="row" onSubmit={(ev) => { ev.preventDefault(); void run(() => window.cadrel.art.call('update', a.id, { licence: { ...l, expires: l.expires || null } })); }}>
        <input aria-label="Licence kind" placeholder="Kind (stock, commissioned…)" value={l.kind} onChange={set('kind')} />
        <input aria-label="Licensor" placeholder="Licensor" value={l.licensor} onChange={set('licensor')} />
        <input aria-label="Licence reference" placeholder="Reference" value={l.ref} onChange={set('ref')} />
        <input aria-label="Runs to" type="date" value={l.expires} onChange={set('expires')} />
        <input aria-label="Territory" placeholder="Territory" value={l.territory} onChange={set('territory')} />
        <input aria-label="Credit line" placeholder="Credit line" value={l.creditLine} onChange={set('creditLine')} />
        <button type="submit">Save licence</button>
      </form>
      <p className="muted small">An expired licence stops a new version being approved; what is approved stays, flagged.</p>
    </section>
  );
}

function UsesSection({ v, run }: { v: AssetReady; run: (j: () => Promise<unknown>) => Promise<void> }) {
  const [kind, setKind] = useState<string>('listing');
  const [label, setLabel] = useState('');
  return (
    <section className="card" aria-label="Where used">
      <h4>Where it is used</h4>
      {v.uses.length === 0 && v.fileUses.length === 0 && <p className="muted small">Nothing yet.</p>}
      <ul className="plain">
        {v.uses.map((u) => (
          <li key={u.id}>
            {u.label} <span className="chip">{USE_KINDS.find(([k]) => k === u.userKind)?.[1] ?? u.userKind}</span>{u.version !== null && <span className="muted small"> version {u.version}</span>}{' '}
            {u.state === 'needs_update' && <span className="chip warn">needs update</span>}{u.state === 'done' && <span className="chip ok">updated</span>}
            {v.may.write && u.state === 'needs_update' && <button type="button" onClick={() => void run(() => window.cadrel.art.call('setUseState', u.id, 'done'))}>Mark updated</button>}
          </li>
        ))}
        {v.fileUses.map((f) => <li key={f.fileId}>{f.path} <span className="chip">a file</span>{f.version !== null && <span className="muted small"> version {f.version}</span>}</li>)}
      </ul>
      {v.may.write && v.asset.state !== 'retired' && (
        <form className="row" aria-label="Add a use" onSubmit={(ev) => { ev.preventDefault(); void run(() => window.cadrel.art.call('addUse', v.asset.id, { kind, label })).then(() => setLabel('')); }}>
          <select aria-label="Kind of use" value={kind} onChange={(ev) => setKind(ev.target.value)}>{USE_KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          <input aria-label="Where" placeholder="Amazon US listing, spring ad…" value={label} onChange={(ev) => setLabel(ev.target.value)} />
          <button type="submit" disabled={!label.trim()}>Add a use</button>
        </form>
      )}
    </section>
  );
}

function ReplacementsSection({ v, run }: { v: AssetReady; run: (j: () => Promise<unknown>) => Promise<void> }) {
  const standing = v.asset.approved.map((r) => r.version);
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(0);
  const [reason, setReason] = useState('');
  const open = v.replacements.filter((r) => r.state === 'open');
  const f = standing.includes(from) ? from : standing[0] ?? 0;
  const t = standing.includes(to) && to !== f ? to : standing.find((n) => n !== f) ?? 0;
  if (standing.length < 2 && open.length === 0 && v.replacements.length === 0) return null;
  return (
    <section className="card" aria-label="Replacements">
      <h4>Replacing a version</h4>
      <p className="muted small">A replacement is a proposal. Approving it changes nothing by itself: each use is marked "needs update" and its owner marks it done.</p>
      <ul className="plain">
        {v.replacements.map((r) => (
          <li key={r.id}>
            Version {r.fromVersion} to {r.toVersion}: {r.reason} <span className="muted small">({r.proposerName})</span> <span className="chip">{r.state}</span>
            {r.state === 'open' && v.may.approve && (
              <>
                <button type="button" onClick={() => void run(() => window.cadrel.art.call('decideReplacement', r.id, { approve: true }))}>Approve</button>
                <button type="button" onClick={() => void run(() => window.cadrel.art.call('decideReplacement', r.id, { approve: false, reason: 'Not now.' }))}>Reject</button>
              </>
            )}
            {r.state === 'open' && v.may.write && <button type="button" onClick={() => void run(() => window.cadrel.art.call('withdrawReplacement', r.id))}>Withdraw</button>}
          </li>
        ))}
      </ul>
      {v.may.write && standing.length >= 2 && open.length === 0 && (
        <form className="row" aria-label="Propose a replacement" onSubmit={(ev) => { ev.preventDefault(); void run(() => window.cadrel.art.call('proposeReplacement', v.asset.id, { fromVersion: f, toVersion: t, reason })).then(() => setReason('')); }}>
          <label className="small">Replace <select aria-label="Replace version" value={f} onChange={(ev) => setFrom(Number(ev.target.value))}>{standing.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label className="small">with <select aria-label="With version" value={t} onChange={(ev) => setTo(Number(ev.target.value))}>{standing.filter((n) => n !== f).map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <input aria-label="Reason" placeholder="Why" value={reason} onChange={(ev) => setReason(ev.target.value)} />
          <button type="submit" disabled={!reason.trim()}>Propose</button>
        </form>
      )}
    </section>
  );
}

// ---- pictures, with a region drawn on them for feedback ------------------------------------------------------------------------------

function Picture({ fileId, version, marks = [], onPin, pin }: { fileId: string; version: number; marks?: FeedbackRow[]; onPin?: (r: Region | null) => void; pin?: Region | null }) {
  const [p, setP] = useState<PreviewView | null>(null);
  useEffect(() => {
    setP(null);
    let live = true;
    art.preview(fileId, version).then((x) => live && setP(x), () => live && setP({ kind: 'none', reason: 'The picture could not be read.' }));
    return () => void (live = false);
  }, [fileId, version]);
  const box = useRef<HTMLDivElement>(null);
  const from = useRef<{ x: number; y: number } | null>(null);
  if (!p) return <p className="muted small">Loading the picture…</p>;
  if (p.kind === 'none') return <p className="muted small">{p.reason}{p.width && p.height ? ` (${p.width} × ${p.height} pixels)` : ''}</p>;
  const at = (ev: React.MouseEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) };
  };
  const pct = (r: Region) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
  return (
    <div>
      <div
        ref={box}
        className="pinned"
        style={{ position: 'relative', display: 'inline-block', maxWidth: '100%', cursor: onPin ? 'crosshair' : 'default', userSelect: 'none' }}
        onMouseDown={(ev) => { if (onPin) from.current = at(ev); }}
        onMouseUp={(ev) => {
          if (!onPin || !from.current) return;
          const a = from.current;
          const b = at(ev);
          from.current = null;
          const r = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
          onPin(r.w < 0.01 || r.h < 0.01 ? null : r);
        }}
      >
        <img src={p.dataUrl} alt={`Version ${version}`} draggable={false} style={{ maxWidth: '100%', maxHeight: 520, display: 'block' }} />
        {marks.map((m, i) => <div key={m.id} className="pin" title={m.body} style={{ position: 'absolute', border: '2px solid var(--warn, #c60)', ...pct(m.region!) }}><span className="chip">{i + 1}</span></div>)}
        {pin && <div className="pin new" style={{ position: 'absolute', border: '2px dashed var(--accent, #36c)', ...pct(pin) }} />}
      </div>
      <p className="muted small">{p.format.toUpperCase()}{p.width && p.height ? `, ${p.width} × ${p.height} pixels` : ''}{p.note ? `. ${p.note}` : ''}{onPin ? ' Drag on the picture to point at something.' : ''}</p>
    </div>
  );
}

function CommentForm({ target, version, pin, onDone, run }: { target: { targetKind: 'asset' | 'concept'; targetId: string }; version: number; pin: Region | null; onDone: () => void; run: (j: () => Promise<unknown>) => Promise<void> }) {
  const [body, setBody] = useKeptText(`artcomment:${target.targetId}:${version}`);
  return (
    <form className="row" aria-label="Comment" onSubmit={(ev) => { ev.preventDefault(); void run(() => window.cadrel.art.call('comment', { ...target, fileVersion: version, region: pin, body })).then(() => (setBody(''), onDone())); }}>
      <input aria-label="Comment" placeholder={pin ? 'About the marked part' : 'About the whole picture'} value={body} onChange={(ev) => setBody(ev.target.value)} />
      <button type="submit" disabled={!body.trim()}>{pin ? 'Comment on the marked part' : 'Comment'}</button>
    </form>
  );
}

function FeedbackList({ items, canResolve, run }: { items: FeedbackRow[]; canResolve: boolean; run: (j: () => Promise<unknown>) => Promise<void> }) {
  if (items.length === 0) return null;
  return (
    <section className="card" aria-label="Comments">
      <h4>Comments</h4>
      <ul className="plain">
        {items.map((f) => (
          <li key={f.id}>
            {f.body} <span className="muted small">{f.byName}, on version {f.fileVersion}{f.region ? ', marked' : ''}</span> {f.state === 'resolved' && <span className="chip ok">resolved</span>}
            {canResolve && f.state === 'open' && <button type="button" onClick={() => void run(() => window.cadrel.art.call('resolveFeedback', f.id))}>Resolve</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- briefs and concepts -----------------------------------------------------------------------------------------------------------

function BriefsTab({ s, act, onOpen }: { s: Ready; act: (j: () => Promise<unknown>) => Promise<boolean>; onOpen: (id: string) => void }) {
  const [kind, setKind] = useState<'cover' | 'art'>('cover');
  const [title, setTitle] = useKeptText('artbrief:new:title');
  const [body, setBody] = useKeptText('artbrief:new');
  return (
    <>
      {s.may.brief && (
        <form className="card" aria-label="New brief" onSubmit={(ev) => { ev.preventDefault(); void act(() => window.cadrel.art.call('createBrief', { projectId: s.project.id, kind, title, body })).then((ok) => ok && (setTitle(''), setBody(''))); }}>
          <h4>A new brief</h4>
          <div className="row">
            <select aria-label="Brief kind" value={kind} onChange={(ev) => setKind(ev.target.value as 'cover' | 'art')}><option value="cover">Cover brief</option><option value="art">Art brief</option></select>
            <input aria-label="Brief title" placeholder="Cover for Book Four" value={title} onChange={(ev) => setTitle(ev.target.value)} />
          </div>
          <textarea aria-label="Brief" rows={4} placeholder="What it must show, the feel, comparable covers, what to avoid" value={body} onChange={(ev) => setBody(ev.target.value)} style={{ width: '100%' }} />
          <button type="submit" disabled={!title.trim() || !body.trim()}>Write the brief</button>
        </form>
      )}
      {s.briefs.length === 0 ? (
        <section className="card"><p className="muted">No briefs for {s.project.name} yet.</p></section>
      ) : (
        <section className="card" aria-label="Briefs">
          <ul className="plain work-list">
            {s.briefs.map((b: ArtBriefRow) => (
              <li key={b.id}>
                <button type="button" className="link" onClick={() => onOpen(b.id)}>{b.title}</button> <span className="chip">{b.kind === 'cover' ? 'Cover brief' : 'Art brief'}</span>
                <span className="muted small"> version {b.version} · {plural(b.concepts, 'concept')}</span> {b.chosen && <span className="chip ok">concept chosen</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function BriefDetail({ id, onBack, act }: { id: string; onBack: () => void; act: (j: () => Promise<unknown>) => Promise<boolean> }) {
  const [v, setV] = useState<BriefView | null>(null);
  const reload = useCallback(() => art.brief(id).then(setV, () => undefined), [id]);
  useEffect(() => void reload(), [reload]);
  if (!v) return <p className="muted">Loading…</p>;
  if (!v.available) return <section className="card"><button type="button" className="link" onClick={onBack}>Back</button><p className="muted">{v.reason}</p></section>;
  const run = async (job: () => Promise<unknown>) => {
    if (await act(job)) await reload();
  };
  return <BriefBody v={v} onBack={onBack} run={run} />;
}

function BriefBody({ v, onBack, run }: { v: BriefReady; onBack: () => void; run: (j: () => Promise<unknown>) => Promise<void> }) {
  const [body, setBody] = useKeptText(`artbrief:${v.brief.id}`, v.brief.body);
  const [note, setNote] = useState('');
  const [file, setFile] = useState('');
  const chosenFile = v.candidates.some((c) => c.fileId === file) ? file : v.candidates.length === 1 ? v.candidates[0]!.fileId : '';
  return (
    <div className="brief">
      <button type="button" className="link" onClick={onBack}>← All briefs</button>
      <div className="row"><h3 style={{ margin: 0 }}>{v.brief.title}</h3> <span className="chip">{v.brief.kind === 'cover' ? 'Cover brief' : 'Art brief'}</span> <span className="muted small">version {v.brief.version}, {v.brief.writtenByName}, {day(v.brief.writtenAt)}</span></div>
      {v.may.brief ? (
        <form aria-label="Revise the brief" onSubmit={(ev) => { ev.preventDefault(); void run(() => window.cadrel.art.call('reviseBrief', v.brief.id, { body, note, basedOn: v.brief.version })).then(() => setNote('')); }}>
          <textarea aria-label="Brief" rows={6} value={body} onChange={(ev) => setBody(ev.target.value)} style={{ width: '100%' }} />
          <div className="row"><input aria-label="What changed" placeholder="What changed" value={note} onChange={(ev) => setNote(ev.target.value)} /><button type="submit" disabled={body.trim() === v.brief.body.trim()}>Save as version {v.brief.version + 1}</button></div>
        </form>
      ) : <p style={{ whiteSpace: 'pre-wrap' }}>{v.brief.body}</p>}
      {v.versions.length > 1 && <details><summary>Earlier versions ({v.versions.length - 1})</summary>{v.versions.slice(1).map((x) => <div key={x.n}><p className="muted small">Version {x.n}, {x.writtenByName}, {day(x.writtenAt)}{x.note ? `: ${x.note}` : ''}</p><p style={{ whiteSpace: 'pre-wrap' }}>{x.body}</p></div>)}</details>}
      <h4>Concepts</h4>
      {v.may.write && v.candidates.length > 0 && (
        <form className="row" aria-label="Offer a concept" onSubmit={(ev) => { ev.preventDefault(); void run(() => window.cadrel.art.call('submitConcept', { briefId: v.brief.id, fileId: chosenFile })); }}>
          {v.candidates.length === 1 ? <span className="muted small">{v.candidates[0]!.path} (version {v.candidates[0]!.version})</span> : (
            <FileSelect aria-label="Concept file" placeholder="File…" value={chosenFile} onPick={setFile} items={v.candidates.map((c: ArtCandidate) => ({ value: c.fileId, path: c.path, label: `${c.path} (version ${c.version})` }))} />
          )}
          <button type="submit" disabled={!chosenFile}>Offer as a concept</button>
        </form>
      )}
      {v.concepts.length === 0 && <p className="muted small">No concepts yet.</p>}
      <div className="grid-2">
        {v.concepts.map((c) => <ConceptCard key={c.id} c={c} may={v.may} run={run} />)}
      </div>
    </div>
  );
}

function ConceptCard({ c, may, run }: { c: ConceptRow; may: BriefReady['may']; run: (j: () => Promise<unknown>) => Promise<void> }) {
  const [pin, setPin] = useState<Region | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [why, setWhy] = useState('');
  return (
    <section className="card" aria-label={`Concept ${c.path}`}>
      <div className="row"><strong>{c.path}</strong> <span className="muted small">version {c.fileVersion}, {c.byName}</span> <span className={`chip ${c.state === 'chosen' ? 'ok' : ''}`}>{CONCEPT_STATE[c.state]}</span></div>
      <Picture fileId={c.fileId} version={c.fileVersion} marks={c.feedback.filter((f) => f.region && f.state === 'open')} onPin={may.comment ? setPin : undefined} pin={pin} />
      {c.note && <p className="muted small">{c.note}</p>}
      {may.comment && <CommentForm target={{ targetKind: 'concept', targetId: c.id }} version={c.fileVersion} pin={pin} onDone={() => setPin(null)} run={run} />}
      <FeedbackList items={c.feedback} canResolve={may.comment} run={run} />
      {may.approve && c.state !== 'chosen' && c.state !== 'rejected' && (
        <div className="row">
          {c.state !== 'shortlisted' && <button type="button" onClick={() => void run(() => window.cadrel.art.call('decideConcept', c.id, 'shortlisted'))}>Shortlist</button>}
          <button type="button" onClick={() => void run(() => window.cadrel.art.call('chooseConcept', c.id))}>Choose this concept</button>
          {rejecting ? (
            <>
              <input aria-label="Why not" placeholder="Why not" value={why} onChange={(ev) => setWhy(ev.target.value)} />
              <button type="button" disabled={!why.trim()} onClick={() => void run(() => window.cadrel.art.call('decideConcept', c.id, 'rejected', why))}>Reject</button>
            </>
          ) : <button type="button" onClick={() => setRejecting(true)}>Reject…</button>}
        </div>
      )}
      {c.state === 'chosen' && <p className="muted small">Chosen. It is an asset in review now; approve a version of it on the Assets tab.</p>}
    </section>
  );
}
