import { askConfirm, Message } from '@cadrel/ui';
import { useEffect, useState } from 'react';
import { childrenOf, kindLabel } from '@cadrel/kernel';
import type { MineState, Overview, Page, StudioState, StudiosView } from '../shared/api';
import { captureState } from './capture';
import { ago, formatWords, greeting, percent } from './format';
import { factsFor } from './projectFacts';
import { LensPanel } from './LensPanel';
import { Glance, GlanceLine, StageTag, usePulse, useStages } from './Glance';
import { NotConnected } from './NotConnected';
import { StudioSwitcher } from './StudioSwitcher';
import { useScope } from './useScope';

interface Props {
  overview: Overview | null;
  studio: StudioState | null;
  onGo: (p: Page) => void;
  onProject: (id: string) => void;
  studios: StudiosView | null;
  /** Reads the modules' facts again (after Market's capture is reconnected or freed). */
  onRefresh?: () => void;
}

/**
 * Market's capture connection, put right from here: reconnect it, quit the app holding its port, or force a stuck connection off. (These were on the
 * Dashboard, which the Series list and Overview replaced.)
 */
function MarketConnection({ m, onRefresh }: { m: NonNullable<Overview['market']>; onRefresh?: () => void }) {
  const [busy, setBusy] = useState<'reconnect' | 'disconnect' | 'free' | null>(null);
  const run = (b: NonNullable<typeof busy>, f: () => Promise<unknown>) => {
    setBusy(b);
    void f().finally(() => (setBusy(null), onRefresh?.()));
  };
  const tone = captureState(m).tone;
  const h = m.portHolder;
  return (
    <>
      {tone === 'off' && m.libraryRoot && <button type="button" className="link" disabled={busy !== null} onClick={() => run('reconnect', () => window.cadrel.market.reconnect())}>{busy === 'reconnect' ? 'Reconnecting…' : 'Reconnect'}</button>}
      {tone === 'off' && h && (
        <button type="button" className="link" disabled={busy !== null} onClick={async () => (await askConfirm({ title: 'Quit the other program', body: `Quit ${h.name} (process ${h.pid})? It is holding the port Cadrel Market needs. Anything unsaved in it will be lost.`, action: 'Quit' })) && run('free', () => window.cadrel.market.freePort())}>
          {busy === 'free' ? 'Quitting…' : `Quit ${h.name} and reconnect`}
        </button>
      )}
      {tone === 'on' && <button type="button" className="link" disabled={busy !== null} onClick={() => run('disconnect', () => window.cadrel.market.forceDisconnect())}>{busy === 'disconnect' ? 'Stopping…' : 'Stop listening'}</button>}
    </>
  );
}

/** Folders in the Projects folder that belong to no series yet (docs/UX-PLAN.md section 4): each can be made one, and its files moved. */
function Unfiled({ studio, onProject, onGo, onRefresh }: { studio: StudioState | null; onProject: (id: string) => void; onGo: (p: Page) => void; onRefresh?: () => void }) {
  const [found, setFound] = useState<{ name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void window.cadrel.manage.unfiled().then((u) => setFound([...u.projects, ...u.folders]), () => setFound([]));
  }, [studio]);
  if (!found.length) return null;
  return (
    <section className="card" aria-labelledby="h-unfiled">
      <div className="card-head">
        <h3 id="h-unfiled">Unfiled</h3>
        <button type="button" className="link" onClick={() => onGo('files')}>Open Files</button>
      </div>
      <p className="muted">Manuscripts and folders in your Projects folder that belong to no series yet. Make one a series, or move its files into a book from Files.</p>
      {error && <Message tone="error" role="alert">{error}</Message>}
      <ul className="project-list">
        {found.map((f) => (
          <li key={f.name}>
            <span>{f.name}</span>
            <button type="button" onClick={() => void window.cadrel.manage.adopt(f.name, null).then((id) => (onRefresh?.(), onProject(id)), (e) => setError((e as Error).message))}>Make it a series</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Work that waits on the person using the app: sign-offs they are asked for, then their open tasks, late ones first. */
function Mine({ studio, onProject }: { studio: StudioState | null; onProject: (id: string) => void }) {
  const [m, setM] = useState<MineState | null>(null);
  useEffect(() => {
    void window.cadrel.work.mine().then(setM, () => setM(null));
  }, [studio]);
  if (!m || !m.available || (m.tasks.length === 0 && m.approvals.length === 0 && (m.reviews ?? []).length === 0)) return null;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section className="card" aria-labelledby="h-mine">
      <h3 id="h-mine">Waiting on you</h3>
      <ul className="plain work-list">
        {m.approvals.map((a) => (
          <li key={a.id}><span className="chip">sign-off</span> <button type="button" className="link" onClick={() => onProject(a.projectId)}>{a.label}</button> <span className="muted small">on {a.projectName}</span></li>
        ))}
        {(m.reviews ?? []).map((t) => (
          <li key={`r-${t.id}`}><span className="chip">review</span> <button type="button" className="link" onClick={() => onProject(t.projectId)}>{t.title}</button> <span className="muted small">on {t.projectName}</span></li>
        ))}
        {m.tasks.map((t) => (
          <li key={t.id}>
            <span className="chip">{t.kind}</span> <button type="button" className="link" onClick={() => onProject(t.projectId)}>{t.title}</button> <span className="muted small">on {t.projectName}</span>
            {t.due && <span className={t.due < today ? 'warn small' : 'muted small'}> · {t.due < today ? 'late: ' : 'due '}{t.due}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Home({ overview, studio, onGo, onProject, studios, onRefresh }: Props) {
  const now = Date.now();
  const current = useScope();
  const pulse = usePulse(studio);
  const stageOf = useStages(studio);
  const recent = overview?.write.projects.find((p) => !p.archived);
  const pct = recent ? percent(recent.words, recent.goalWords) : null;
  const m = overview?.market;
  // The project Cadrel is showing comes first, so Home starts where you are working.
  const top = (studio ? childrenOf(studio.tree, null).filter((p) => p.status !== 'archived') : []).sort((a, b) => Number(b.id === current?.project) - Number(a.id === current?.project));

  return (
    <div className="home">
      {studios && <StudioSwitcher studios={studios} />}
      {studios && !studios.connected && <NotConnected studio={studios.studios.find((s) => s.id === studios.activeId)!} />}
      {(!studios || studios.connected) && renderBody()}
    </div>
  );

  function renderBody() {
    return (
    <>
      <h2 className="hello">{greeting(new Date().getHours())}</h2>
      <p className="muted">Here is where your studio stands.</p>
      <GlanceLine pulse={pulse} onGo={onGo} />
      <LensPanel onGo={onGo} onProject={onProject} studioKey={studio} />

      <section className="card" aria-labelledby="h-projects">
        <div className="card-head">
          <h3 id="h-projects">Your series</h3>
          <button type="button" className="link" onClick={() => onGo('projects')} title="Create, rename, move, archive or delete series and books">Manage series</button>
        </div>
        {!studio && <p className="muted">Loading…</p>}
        {studio && top.length === 0 && (
          <>
            <p className="muted">A series is where the work happens: its premise, characters and market research, and each of its books from outline to launch. A standalone novel is a series of one.</p>
            <button type="button" className="primary" onClick={() => onGo('projects')}>Start your first series</button>
          </>
        )}
        {studio && top.length > 0 && (
          <ul className="project-list">
            {top.map((p) => {
              const f = factsFor(studio.tree, overview, p.id);
              const subs = childrenOf(studio.tree, p.id).filter((s) => s.status !== 'archived');
              const open = studio.openByProject[p.id] ?? 0;
              return (
                <li key={p.id}>
                  <button type="button" className="link" onClick={() => onProject(p.id)}>{p.name}</button>
                  <span className="chip">{kindLabel(studio.tree, p)}</span>{p.id === current?.project && <span className="chip" title="The series you were last in">last open</span>} <StageTag view={stageOf[p.id]} />
                  <span className="muted small">
                    {subs.length ? `${subs.length} book${subs.length === 1 ? '' : 's'} · ` : ''}
                    {formatWords(f.words)} words{open ? ` · ${open} open note${open === 1 ? '' : 's'}` : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Unfiled studio={studio} onProject={onProject} onGo={onGo} onRefresh={onRefresh} />

      <Mine studio={studio} onProject={onProject} />

      <details className="studio-glance">
        <summary><h3>The studio at a glance</h3></summary>
        <Glance pulse={pulse} onGo={onGo} onProject={onProject} />
      </details>

      {current?.project && current.projectName && (
        <section className="card" aria-labelledby="h-continue">
          <h3 id="h-continue">Pick up where you left off</h3>
          <p className="muted">{current.bookName ? `${current.projectName}: ${current.bookName}` : current.projectName}{recent ? ` · last writing ${ago(recent.lastEdited, now)}` : ''}</p>
          {pct !== null && recent && (
            <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${recent.name} progress toward its word goal`}>
              <span style={{ width: `${pct}%` }} />
            </div>
          )}
          <button type="button" className="primary" onClick={() => onProject(current.book ?? current.project!)}>Open {current.projectName}</button>
        </section>
      )}

      <section className="card" aria-labelledby="h-market">
        <h3 id="h-market">Market research</h3>
        {!m && <p className="muted">Loading…</p>}
        {m && !m.ok && <p className="warn">Market could not be read: {m.error}</p>}
        {m?.ok && (
          <>
            <p>
              <span className={`dot ${captureState(m).tone}`} aria-hidden /> {captureState(m).text} <MarketConnection m={m} onRefresh={onRefresh} />
            </p>
            {m.libraryRoot ? (
              <p className="muted">
                {m.categories.length} categor{m.categories.length === 1 ? 'y' : 'ies'} tracked · {m.queued} book{m.queued === 1 ? '' : 's'} waiting to be captured
              </p>
            ) : (
              <p className="muted">No library chosen yet. Choose a folder in Market to start keeping what you capture.</p>
            )}
            <button type="button" className="primary" onClick={() => onGo('market')}>Open Market</button>
          </>
        )}
      </section>

    </>
    );
  }
}
