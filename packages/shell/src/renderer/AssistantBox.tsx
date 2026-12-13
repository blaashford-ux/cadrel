import { useCallback, useEffect, useState } from 'react';
import { ASSISTANT_SKILLS, RUNNER_NAMES, type AssistantJob } from '@cadrel/kernel';

const api = window.cadrel.assistant;
const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** Whether a ready job has waited longer than the person's "not picked up" time. */
export function notPickedUp(job: Pick<AssistantJob, 'status' | 'ready' | 'readySince'>, minutes: number, now = Date.now()): boolean {
  return job.status === 'queued' && job.ready && !!job.readySince && now - Date.parse(job.readySince) >= minutes * 60_000;
}

/** What the task's badge says while the assistant has it. */
export function assistantBadge(a: { status: string; runner: string | null } | null): string | null {
  if (!a) return null;
  if (a.status === 'claimed') return `Assistant${a.runner ? ` (${RUNNER_NAMES[a.runner as keyof typeof RUNNER_NAMES] ?? a.runner})` : ''}`;
  if (a.status === 'queued') return 'Assistant · queued';
  if (a.status === 'submitted') return 'Assistant · to review';
  if (a.status === 'failed') return 'Assistant · stuck';
  return null;
}

/**
 * The assistant's part of a task (docs/OVERHAUL-PLAN.md section 6, step 6): where its job is (waiting on other work, queued, in progress with its
 * runner and live log), and, when it is done, its proposal to accept or send back. A job nobody picked up in time says so and offers *Run here*.
 */
export function AssistantBox({ taskId, onChanged }: { taskId: string; onChanged: () => void }) {
  const [job, setJob] = useState<AssistantJob | null>(null);
  const [minutes, setMinutes] = useState(3);
  const [canRunHere, setCanRunHere] = useState(false);
  const [running, setRunning] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [sendingBack, setSendingBack] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [, tick] = useState(0);

  const load = useCallback(() => {
    void api.jobs({ taskId }).then((js) => setJob(js.find((j) => j.status !== 'accepted' && j.status !== 'cancelled') ?? null), (e) => setError(clean(e)));
    void api.state().then((s) => (setMinutes(s.settings.unclaimedMinutes), setCanRunHere(s.canRunHere), setRunning(s.running)), () => undefined);
  }, [taskId]);
  useEffect(load, [load]);
  useEffect(() => api.onChanged(load), [load]);
  // the log, and "not picked up", move on while the panel is open
  useEffect(() => {
    const t = setInterval(() => (job?.status === 'claimed' ? load() : tick((n) => n + 1)), 5000);
    return () => clearInterval(t);
  }, [job?.status, load]);

  if (!job) return error ? <div className="banner error" role="alert">{error}</div> : null;
  const act = async (f: () => Promise<unknown>) => {
    setError(null);
    try {
      await f();
      load();
      onChanged();
    } catch (e) {
      setError(clean(e));
    }
  };
  const skill = ASSISTANT_SKILLS[job.skill]?.name ?? job.skill;
  const late = notPickedUp(job, minutes);
  const here = running.includes(job.id);
  const lastLine = job.log[job.log.length - 1]?.text;

  return (
    <section className="assistant-box" aria-label="Assistant">
      <h4>Assistant <span className="muted small">· {skill}</span></h4>
      {error && <div className="banner error" role="alert">{error} <button type="button" className="link" onClick={() => setError(null)}>Dismiss</button></div>}

      {job.status === 'queued' && !job.ready && <p className="small">Waiting on {job.waitingOn.join(', ')}. The assistant starts as soon as {job.waitingOn.length > 1 ? 'they are' : 'it is'} done.</p>}
      {job.status === 'queued' && job.ready && !late && <p className="small">Queued: Cowork, Claude Duet or Cadrel will pick it up.</p>}
      {late && (
        <div className="banner" role="status">
          Nobody has picked this up yet.{' '}
          {canRunHere ? <button type="button" onClick={() => void act(() => api.runHere(job.id))}>Run here</button> : <span className="small">Add an Anthropic API key on the Assistants page to run it on this computer.</span>}
        </div>
      )}
      {job.status === 'claimed' && (
        <>
          <p className="small"><strong>In progress — Assistant ({job.runner ? RUNNER_NAMES[job.runner] : 'an AI app'})</strong></p>
          <ol className="plain assistant-log" aria-label="Assistant log">
            {job.log.slice(-12).map((l, i) => <li key={i} className="small"><span className="muted">{new Date(l.at).toLocaleTimeString()}</span> {l.text}</li>)}
          </ol>
          {here && <button type="button" onClick={() => void act(() => api.stop(job.id))}>Stop</button>}
        </>
      )}
      {job.status === 'failed' && (
        <div className="banner error" role="status">
          The assistant could not finish{lastLine ? `: ${lastLine}` : '.'}{' '}
          <button type="button" onClick={() => void act(() => api.sendBack(job.id))}>Try again</button>{' '}
          <button type="button" className="link" onClick={() => void act(() => api.cancel(job.id))}>Take it back</button>
        </div>
      )}
      {job.status === 'submitted' && job.result && (
        <div className="assistant-proposal">
          <p className="small muted">Proposed by the assistant{job.runner ? ` (${RUNNER_NAMES[job.runner]})` : ''}. Nothing is written until you accept.</p>
          <p className="tk-body">{job.result.summary}</p>
          {job.result.files.length > 0 && (
            <ul className="plain">
              {job.result.files.map((f) => (
                <li key={f.path}>
                  <button type="button" className="link" aria-expanded={open === f.path} onClick={() => setOpen(open === f.path ? null : f.path)}>{f.path}</button>
                  {open === f.path && <pre className="assistant-file" aria-label={`Proposed ${f.path}`}>{f.text}</pre>}
                </li>
              ))}
            </ul>
          )}
          {sendingBack ? (
            <form onSubmit={(e) => (e.preventDefault(), void act(() => api.sendBack(job.id, note)).then(() => (setSendingBack(false), setNote(''))))}>
              <textarea aria-label="What to change" rows={3} value={note} placeholder="What should be different?" onChange={(e) => setNote(e.target.value)} />
              <div className="row"><button type="submit">Send back</button><button type="button" className="link" onClick={() => setSendingBack(false)}>Cancel</button></div>
            </form>
          ) : (
            <div className="row">
              <button type="button" className="primary" onClick={() => void act(() => api.accept(job.id))}>Accept{job.result.files.length ? ` and save ${job.result.files.length === 1 ? 'the file' : `${job.result.files.length} files`}` : ''}</button>
              <button type="button" onClick={() => setSendingBack(true)}>Send back…</button>
            </div>
          )}
        </div>
      )}
      {job.status === 'queued' && <button type="button" className="link small" onClick={() => void act(() => api.cancel(job.id))}>Take it back from the assistant</button>}
    </section>
  );
}
