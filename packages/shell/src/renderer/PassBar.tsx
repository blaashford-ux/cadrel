import { useCallback, useEffect, useState } from 'react';
import type { EditingPassRow, ScopeView } from '../shared/api';

const api = window.cadrel.editing;
const KINDS = [['developmental', 'Developmental'], ['line', 'Line'], ['copy', 'Copy']] as const;
type Kind = (typeof KINDS)[number][0];

/**
 * The editing pass of the manuscript on the desk (docs/UX-PLAN.md step 9): started and closed here, over the notes already there. Closing it is
 * what the Planner counts. Nothing shows where passes are not this person's to run.
 */
export function PassBar({ scope, project, file, onError }: { scope: ScopeView | null; project: string; file: string; onError: (m: string | null) => void }) {
  const scopeId = scope?.book ?? scope?.project ?? null;
  const [found, setFound] = useState<{ fileId: string; me: string; open: EditingPassRow[] } | null>(null);
  const [kind, setKind] = useState<Kind>('developmental');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!scopeId) return setFound(null);
    const [plan, state] = await Promise.all([api.planning(scopeId), api.state()]);
    if (!plan.available || !state.available) return setFound(null);
    const want = `${project}/${file}`.toLowerCase();
    const vault = plan.files.find((f) => f.path.toLowerCase() === want || f.path.toLowerCase().endsWith(`/${want}`));
    setFound(vault ? { fileId: vault.fileId, me: state.me, open: state.passes.filter((p) => p.fileId === vault.fileId && p.state !== 'closed') } : null);
  }, [scopeId, project, file]);
  useEffect(() => void load().catch(() => setFound(null)), [load]);

  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await job();
      onError(null);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    }
    await load().catch(() => undefined);
    setBusy(false);
  };
  const start = () =>
    run(async () => {
      const { id } = await api.plan({ projectId: scopeId!, kind, fileId: found!.fileId, editorId: found!.me });
      await api.start(id);
    });
  /** Takes the pass through the steps it has left. */
  const close = (p: EditingPassRow) =>
    run(async () => {
      if (p.state === 'planned') await api.start(p.id);
      if (p.state === 'planned' || p.state === 'in_progress') await api.deliver(p.id);
      if (p.state !== 'responded') await api.respond(p.id);
      await api.close(p.id);
    });

  if (!found) return null;
  return (
    <div className="row pass-bar" aria-label="Editing pass">
      {found.open.map((p) => (
        <span key={p.id}>
          <b>{KINDS.find(([k]) => k === p.kind)?.[1] ?? p.kind} edit</b> <span className="muted small">in progress with {p.editorName}</span>{' '}
          <button type="button" disabled={busy} onClick={() => void close(p)}>Close this edit</button>
        </span>
      ))}
      {found.open.length === 0 && (
        <span>
          <select aria-label="Kind of edit" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            {KINDS.map(([k, name]) => <option key={k} value={k}>{name} edit</option>)}
          </select>{' '}
          <button type="button" disabled={busy} onClick={() => void start()}>Start</button>
        </span>
      )}
    </div>
  );
}
