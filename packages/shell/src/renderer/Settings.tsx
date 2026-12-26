import { Message, Gallery } from '@cadrel/ui';
import { Fold } from './Standing';
import { Communities } from './Communities';
import { Dictionary } from './Dictionary';
import { useEffect, useState } from 'react';
import { AppearanceForm } from '@cadrel/write/src/renderer/AppearanceForm';
import type { ThemeCustom } from '@cadrel/write/src/shared/theme';
import type { AppFolders, FolderKey, McpAccess, ShellInfo, ThemeState, UpdateStatus } from '../shared/api';
import type { ThemeSource } from '../shared/theme';
import { BackupImport } from './BackupImport';
import { StudioManager } from './StudioManager';

const api = window.cadrel;

const MODES: { id: ThemeSource; label: string }[] = [
  { id: 'system', label: 'Follow Windows' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' }
];

const FOLDER_ROWS: { key: FolderKey; label: string; hint: string }[] = [
  { key: 'cadrel', label: 'Cadrel folder', hint: 'Holds a folder for each Studio. Moving it moves every Studio’s folder, at the next start.' },
  { key: 'projects', label: 'Projects', hint: 'A folder for each project, made from a template under Manage series. Write opens them from here.' },
  { key: 'write', label: 'Write', hint: 'Write’s own folder.' },
  { key: 'market', label: 'Market', hint: 'Market’s library of books and research.' }
];

function locate(f: AppFolders, key: FolderKey): { path: string; isDefault: boolean } {
  switch (key) {
    case 'cadrel': return { path: f.cadrelFolder, isDefault: f.cadrelFolderIsDefault };
    case 'projects': return { path: f.projectsFolder, isDefault: !f.projectsIsCustom };
    case 'write': return { path: f.writeFolder, isDefault: !f.writeIsCustom };
    case 'market': return { path: f.marketLibrary ?? '…', isDefault: !f.marketIsCustom };
  }
}

const mb = (n: number) => `${(n / 1048576).toFixed(0)} MB`;

/**
 * Each Studio has its own Market library, so captures made in one are not in another. This copies another Studio's captures into this one's,
 * keeping what is already here and leaving the other library as it is.
 */
function CapturesFromStudios() {
  const [list, setList] = useState<{ id: string; name: string; library: string }[]>([]);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void api.prefs.marketStudios().then(setList, () => setList([]));
  }, []);
  if (list.length === 0) return null;
  const run = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await api.prefs.marketFromStudio(pick);
      setNote(`${r.added.toLocaleString()} ${r.added === 1 ? 'item' : 'items'} added${r.alreadyHad ? `; ${r.alreadyHad.toLocaleString()} were already here` : ''}${r.skipped ? `; ${r.skipped.toLocaleString()} could not be read` : ''}.`);
    } catch (e) {
      setNote(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, ''));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card" aria-labelledby="s-captures">
      <h3 id="s-captures">Market captures from another Studio</h3>
      <p className="muted small">Each Studio keeps its own Market library, so a capture made while another Studio was open is not in this one. Copy them across here. Pages already in this library are kept, and the other library is not changed.</p>
      <div className="row">
        <select aria-label="Studio to copy captures from" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Choose a Studio…</option>
          {list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button type="button" disabled={!pick || busy} onClick={() => void run()}>{busy ? 'Copying…' : 'Copy captures'}</button>
      </div>
      {note && <p role="status" className="muted">{note}</p>}
    </section>
  );
}

/** Where the Studio has a server, the people in it share the captures Market saves, so each does not have to capture the same pages. */
function SharedCaptures() {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    void api.studios.get().then((v) => setOn(!!v.studios.find((s) => s.id === v.activeId)?.recordsOnServer), () => setOn(false));
  }, []);
  if (!on) return null;
  const run = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await api.prefs.shareCaptures();
      setNote(r ? `Sent ${r.sent.toLocaleString()} file${r.sent === 1 ? '' : 's'}; fetched ${r.fetched.toLocaleString()}${r.fetched ? ` and read in ${r.added.toLocaleString()} new item${r.added === 1 ? '' : 's'}${r.skipped ? `, ${r.skipped.toLocaleString()} could not be read` : ''}` : ''}.` : 'This Studio has no server to share through.');
    } catch (e) {
      setNote(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, ''));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card" aria-labelledby="s-share">
      <h3 id="s-share">Captures shared with this Studio</h3>
      <p className="muted small">The pages Market saves are public page source, so the people in this Studio share them through its server: yours go up, theirs come down and are read into your own library. Nothing is changed or removed on either side. You need to be allowed to capture to send, and to see market research to fetch.</p>
      <div className="row"><button type="button" disabled={busy} onClick={() => void run()}>{busy ? 'Sharing…' : 'Share captures now'}</button></div>
      {note && <p role="status" className="muted">{note}</p>}
    </section>
  );
}

/** Looks for a newer version of Cadrel and installs it. A development build follows development releases only. */
function UpdateCard({ info }: { info: ShellInfo | null }) {
  const [st, setSt] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ received: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.update.last().then((s) => s && setSt(s));
    const a = api.update.onAvailable(setSt);
    const b = api.update.onProgress(setProgress);
    return () => (a(), b());
  }, []);

  const check = async () => {
    setBusy(true);
    setError(null);
    try {
      setSt(await api.update.check());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const install = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.update.install();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="s-update">
      <h3 id="s-update">Updates</h3>
      <p>
        You have <strong>{info?.version ?? '…'}</strong> <span className="muted small">· {(st?.channel ?? (info?.version.includes('-dev') ? 'dev' : 'stable')) === 'dev' ? 'development build: updates come from development releases only' : 'stable build: updates come from stable releases'}</span>
      </p>
      <div className="row">
        <button type="button" disabled={busy} onClick={() => void check()}>Check for updates</button>
        {st?.available && st.canInstall && <button type="button" className="primary" disabled={busy} onClick={() => void install()}>Update to {st.latest}</button>}
      </div>
      {st?.available && (
        <Message tone="info" role="status">
          <strong>Version {st.latest} is available.</strong>{' '}
          {st.canInstall ? 'Updating closes Cadrel (after asking about unsaved changes), installs, and you start it again.' : <>Download it from <code>{st.pageUrl}</code>.</>}
          {st.notes && <details><summary>What changed</summary><pre className="snippet">{st.notes}</pre></details>}
        </Message>
      )}
      {st && !st.available && !st.error && <p className="muted" role="status">Cadrel is up to date{st.latest ? ` (latest: ${st.latest})` : ''}.</p>}
      {st?.error && <p className="muted" role="status">Could not check: {st.error}</p>}
      {busy && progress && progress.total > 0 && <p role="status" className="muted">Downloading {mb(progress.received)} of {mb(progress.total)}…</p>}
      {error && <Message tone="error" role="alert">{error}</Message>}
    </section>
  );
}

const MCP_ROWS: { key: keyof McpAccess; label: string; hint: string }[] = [
  { key: 'createFiles', label: 'Create files', hint: 'AI tools may add new files to your projects, such as a new chapter. They can never replace a file that already exists.' },
  { key: 'editFiles', label: 'Edit files', hint: 'AI tools may change the text of files already in your projects. Keep a backup or version history if you turn this on.' },
  { key: 'suggestKeywords', label: 'Suggest keywords', hint: 'AI tools may send keyword suggestions to Market’s Keywords tab, after reading your outline and the category. They appear in their own list for you to use or dismiss; nothing is searched or published for you.' }
];

/** Lets the person decide whether AI tools connected through MCP may change their documents. Both are off until switched on here. */
function McpCard() {
  const [access, setAccess] = useState<McpAccess | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.mcp.get().then(setAccess, (e: Error) => setError(e.message));
  }, []);

  const change = (key: keyof McpAccess, on: boolean) => {
    setError(null);
    void api.mcp.set({ [key]: on }).then(setAccess, (e: Error) => setError(e.message));
  };

  return (
    <section className="card" aria-labelledby="s-mcp">
      <h3 id="s-mcp">MCP</h3>
      <p className="muted small">AI tools connected to Cadrel (Claude, GPT and others, set up on the Extensions page) can always read your projects and leave review notes. These switches decide what else they may do: change your documents, or send suggestions into the app. All are off unless you turn them on, and they take effect straight away: no need to restart the AI app.</p>
      {error && <Message tone="error" role="alert">{error}</Message>}
      <dl className="kv">
        {MCP_ROWS.map(({ key, label, hint }) => (
          <div key={key} style={{ display: 'contents' }}>
            <dt>{label}</dt>
            <dd>
              <label className="row">
                <input type="checkbox" role="switch" checked={access?.[key] ?? false} disabled={!access} onChange={(e) => change(key, e.target.checked)} />{' '}
                <span>{access?.[key] ? 'Allowed' : 'Not allowed'}</span>
              </label>
              <div className="muted small">{hint}</div>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** What belongs to the whole app rather than to Write or Market: how it looks, where things are kept, and (for administrators) the Studio's server. */
export function Settings() {
  const [isAdmin, setIsAdmin] = useState(false);
  const [theme, setTheme] = useState<ThemeState | null>(null);
  const [folders, setFolders] = useState<AppFolders | null>(null);
  const [info, setInfo] = useState<ShellInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);

  /** Runs a folder change, shows a refusal as text, and refreshes what is shown. */
  const act = async (job: () => Promise<AppFolders | null>) => {
    setError(null);
    setMoving(true);
    try {
      const r = await job();
      if (r) setFolders(r);
    } catch (e) {
      setError(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      setMoving(false);
    }
  };

  useEffect(() => {
    void api.theme.get().then(setTheme);
    void api.prefs.folders().then(setFolders);
    void api.info().then(setInfo);
    void api.admin.get().then((v) => setIsAdmin(v.isAdmin), () => setIsAdmin(false));
    return api.theme.onChange(setTheme);
  }, []);

  const changeColours = (next: ThemeCustom | undefined) => void api.theme.set({ custom: next ?? null }).then(setTheme);

  return (
    <div className="settings settings-split">
      <nav className="settings-nav" aria-label="Settings sections">
        {[['s-look', 'Appearance'], ['s-where', 'Files and folders'], ...(isAdmin ? [['s-server', 'Server']] : []), ['s-about', 'About'], ['s-advanced', 'Advanced']].map(([id, label]) => (
          <button key={id} type="button" className="quiet" onClick={() => document.getElementById(id!)?.scrollIntoView?.({ behavior: 'smooth' })}>{label}</button>
        ))}
      </nav>
      <div className="settings-body">
      <section className="card" aria-labelledby="s-look">
        <h3 id="s-look">Appearance</h3>
        <p className="muted small">One setting for the whole app: Home, Projects, Write and Market change together.</p>
        <div className="subtabs" role="radiogroup" aria-label="Light or dark">
          {MODES.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={theme?.source === m.id} className={theme?.source === m.id ? 'active' : ''} onClick={() => void api.theme.set({ source: m.id }).then(setTheme)}>
              {m.label}
            </button>
          ))}
        </div>
        {theme && <AppearanceForm custom={theme.custom} onChange={changeColours} />}
      </section>

      <Dictionary />
      <section className="card" aria-labelledby="s-where">
        <h3 id="s-where">Where things are kept</h3>
        <p className="muted small">Everything you work with lives in one Cadrel folder, in your home folder unless you move it. Each part is ready to use inside it: nothing to set up. Move any of them wherever suits you; moving the Cadrel folder takes along every part you have not placed yourself.</p>
        {error && <Message tone="error" role="alert">{error}</Message>}
        {folders?.moveError && <Message tone="error" role="alert">{folders.moveError}</Message>}
        {folders?.pendingCadrelMove && (
          <Message tone="info" role="status">
            The Cadrel folder will move to <code className="path">{folders.pendingCadrelMove}</code> when Cadrel restarts, because nothing can be open while it moves.{' '}
            <button type="button" className="primary" onClick={() => void api.prefs.restart()}>Restart now</button>
          </Message>
        )}
        <dl className="kv">
          <dt>This Studio</dt>
          <dd><strong>{folders?.studioName}</strong> <code className="path">{folders?.studioFolder}</code><div className="muted small">Each Studio keeps its own Projects, Write and Market folders in a folder named for it. Nothing is shared between Studios.</div></dd>
          {FOLDER_ROWS.map(({ key, label, hint }) => {
            const f = folders && locate(folders, key);
            return (
              <div key={key} style={{ display: 'contents' }}>
                <dt>{label}</dt>
                <dd>
                  <code className="path" title={hint}>{f?.path ?? '…'}</code> {f && !f.isDefault && <span className="chip">{key === 'cadrel' ? 'moved' : 'chosen separately'}</span>}
                  <div className="muted small">{hint}</div>
                  <div className="row">
                    <button type="button" disabled={moving} aria-label={`Change ${label}`} onClick={() => void act(() => api.prefs.choose(key))}>Change…</button>
                    {f && !f.isDefault && <button type="button" disabled={moving} aria-label={`Use the default for ${label}`} onClick={() => void act(() => api.prefs.reset(key))}>Use the default</button>}
                  </div>
                </dd>
              </div>
            );
          })}
          <dt>Projects and notes data</dt>
          <dd>{folders?.studioFile}</dd>
          <dt>App settings</dt>
          <dd>{folders?.settingsFolder}</dd>
        </dl>
        {moving && <p role="status" className="muted">Moving…</p>}
      </section>

      <Communities />

      <UpdateCard info={info} />

      <BackupImport />

      {isAdmin && (
        <>
          <h2 className="settings-group" id="s-server">Server</h2>
          <StudioManager />
        </>
      )}

      <section className="card" aria-labelledby="s-about">
        <h3 id="s-about">About</h3>
        <p>Cadrel {info?.version} <span className="muted small">· Electron {info?.electron}</span></p>
        <p className="muted small">Connecting an AI app or the browser extension, and everything to download for them, is on the Extensions page.</p>
      </section>

      <div id="s-advanced">
        <Fold id="advanced" title="Advanced: the assistant, captures and connections">
          <McpCard />
          <CapturesFromStudios />
          <SharedCaptures />
        </Fold>
        <Fold id="design" title="The app's controls, all on one page">
          <section className="card"><Gallery /></section>
        </Fold>
      </div>
      </div>
    </div>
  );
}
