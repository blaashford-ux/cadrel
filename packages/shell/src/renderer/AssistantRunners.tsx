import { formatDate, formatDateTime } from '@cadrel/ui';
import { useCallback, useEffect, useState } from 'react';
import { RUNNER_NAMES } from '@cadrel/kernel';
import type { AssistantPageState } from '../shared/api';
import { openTask } from './Planner';

const api = window.cadrel.assistant;
const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** What a Cowork scheduled task runs: the queue, through Cadrel's MCP server (the AI Kit installs it). */
export const COWORK_PROMPT =
  'Use the Cadrel connector. Run the assistant queue: call assistant_queue, and for each job claim it, do it with the skill it names, log as you go, and submit the result for review. If a file it needs is missing, fail the job and say what is missing. Stop when the queue is empty.';

const STATUS: Record<string, string> = { queued: 'Queued', claimed: 'In progress', submitted: 'To review', failed: 'Stuck' };

/**
 * The assistant as a team member (docs/OVERHAUL-PLAN.md section 6, step 6), on the Assistants page: what it has of yours now, and the three ways
 * its work gets done (Cowork, Claude Duet through the Studio's connector, or this computer), with the confidential Series it never touches and
 * the weekly digest.
 */
export function AssistantRunners() {
  const [s, setS] = useState<AssistantPageState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [key, setKey] = useState('');
  const [label, setLabel] = useState('Claude Duet');
  const [made, setMade] = useState<string | null>(null);

  const load = useCallback(() => void api.state().then(setS, (e) => setError(clean(e))), []);
  useEffect(load, [load]);
  useEffect(() => api.onChanged(load), [load]);

  const run = async (f: () => Promise<unknown>, done?: string) => {
    setError(null);
    setNote(null);
    try {
      const r = await f();
      if (r && typeof r === 'object' && 'available' in (r as object)) setS(r as AssistantPageState);
      else load();
      if (done) setNote(done);
    } catch (e) {
      setError(clean(e));
    }
  };
  const copy = (text: string, what: string) => void navigator.clipboard.writeText(text).then(() => setNote(`${what} copied.`), () => setError('Could not copy to the clipboard.'));

  if (!s) return null;
  return (
    <>
      {note && <div className="banner info" role="status">{note}</div>}
      {error && <div className="banner error" role="alert">{error}</div>}

      <section className="card" aria-labelledby="ar-team">
        <h3 id="ar-team">The assistant on your team</h3>
        {!s.available ? (
          <p className="muted">{s.reason}</p>
        ) : (
          <>
            <p className="muted small">
              Give a task to the Assistant in the Planner (or when you plan a Book) and it starts as soon as what it waits on is done. What it makes comes back to you as a task to review; nothing is written to your files until you accept.
            </p>
            {s.jobs.length === 0 ? <p className="muted small">The assistant has nothing of yours right now.</p> : (
              <ul className="plain work-list" aria-label="The assistant’s work">
                {s.jobs.map((j) => (
                  <li key={j.id}>
                    <span className="chip">{STATUS[j.status] ?? j.status}</span> <button type="button" className="link" onClick={() => openTask(j.taskId)}>{j.taskTitle}</button>
                    <span className="muted small"> {j.status === 'claimed' && j.runner ? `· ${RUNNER_NAMES[j.runner]}` : j.status === 'queued' && !j.ready ? `· waits on ${j.waitingOn.join(', ')}` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      {s.available && (
        <>
          <section className="card" aria-labelledby="ar-cowork">
            <h3 id="ar-cowork">Cowork</h3>
            <p className="muted small">With the AI Kit installed, a Cowork session connected to Cadrel picks up the assistant’s work. Make a scheduled task in Cowork (every 15 minutes is plenty) with this prompt, or run the <code>run_assistant_queue</code> prompt from Cadrel’s connector whenever you like. Cowork also hears Cadrel when new work is ready.</p>
            <pre className="snippet cowork-prompt" aria-label="Prompt for Cowork">{COWORK_PROMPT}</pre>
            <button type="button" onClick={() => copy(COWORK_PROMPT, 'The Cowork prompt')}>Copy the prompt</button>
          </section>

          <section className="card" aria-labelledby="ar-duet">
            <h3 id="ar-duet">Claude Duet</h3>
            {!s.connector ? (
              <p className="muted small">Claude Duet reaches the assistant’s work through the Studio’s server. This Studio’s records are on this computer, so use Cowork or this computer instead, or move the Studio to a server.</p>
            ) : (
              <>
                <p className="muted small">In Claude, add a custom connector with this address and a token made here. Claude Duet then picks up the assistant’s work while you are away. Each token is yours: it can do only what you can, and you can revoke it here.</p>
                <div className="row"><code className="grow">{s.connector}</code><button type="button" onClick={() => copy(s.connector!, 'The connector address')}>Copy</button></div>
                <form className="row" onSubmit={(e) => (e.preventDefault(), void run(async () => setMade((await api.makeToken(label)).token)))}>
                  <input aria-label="Token name" value={label} onChange={(e) => setLabel(e.target.value)} />
                  <button type="submit" disabled={!label.trim()}>Make a token</button>
                </form>
                {made && (
                  <div className="banner" role="status">
                    Copy this token now; it is not shown again. <code>{made}</code> <button type="button" onClick={() => copy(made, 'The token')}>Copy</button> <button type="button" className="link" onClick={() => setMade(null)}>Done</button>
                  </div>
                )}
                <ul className="plain" aria-label="Tokens">
                  {s.tokens.filter((t) => !t.revokedAt).map((t) => (
                    <li key={t.id} className="small">
                      {t.label} <span className="muted">· made {formatDate(t.createdAt)}{t.lastUsedAt ? ` · last used ${formatDateTime(t.lastUsedAt)}` : ' · not used yet'}</span>{' '}
                      <button type="button" className="link" onClick={() => void run(() => api.revokeToken(t.id), 'Revoked.')}>Revoke</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className="card" aria-labelledby="ar-here">
            <h3 id="ar-here">On this computer</h3>
            <p className="muted small">When nobody else picks a job up, Cadrel can do it here with your own Anthropic API key (billed to your Anthropic account). The key is kept in Windows’ secure store on this computer.</p>
            <form className="row" onSubmit={(e) => (e.preventDefault(), void run(() => api.setApiKey(key), key ? 'Key saved.' : 'Key removed.').then(() => setKey('')))}>
              <input type="password" aria-label="Anthropic API key" placeholder={s.hasKey ? 'A key is saved' : 'sk-ant-…'} value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
              <button type="submit" disabled={!key.trim()}>Save key</button>
              {s.hasKey && <button type="button" className="link" onClick={() => void run(() => api.setApiKey(''), 'Key removed.')}>Remove the key</button>}
            </form>
            <label className="inline">
              <input type="checkbox" checked={s.settings.autoRun} disabled={!s.canRunHere} onChange={(e) => void run(() => api.setSettings({ autoRun: e.target.checked }))} /> Run it here on its own when nobody has picked it up after{' '}
              <input type="number" min={0} max={1440} aria-label="Minutes before running here" style={{ width: '4em' }} defaultValue={s.settings.unclaimedMinutes} key={s.settings.unclaimedMinutes} onBlur={(e) => Number(e.target.value) !== s.settings.unclaimedMinutes && void run(() => api.setSettings({ unclaimedMinutes: Number(e.target.value) }))} /> minutes
            </label>
            <label className="field">
              <span className="field-label">Model</span>
              <input aria-label="Model" placeholder="The default" defaultValue={s.settings.model} key={s.settings.model} onBlur={(e) => e.target.value.trim() !== s.settings.model && void run(() => api.setSettings({ model: e.target.value.trim() }))} />
              <span className="field-hint">Leave empty for the Agent SDK’s default.</span>
            </label>
          </section>

          <section className="card" aria-labelledby="ar-conf">
            <h3 id="ar-conf">Confidential Series</h3>
            <p className="muted small">The assistant never works on a confidential Series or its Books, by any route. Marking one takes back what the assistant has of it.</p>
            <ul className="plain">
              {s.series.map((x) => (
                <li key={x.id}>
                  <label className="inline"><input type="checkbox" checked={x.confidential} disabled={!x.may} onChange={(e) => void run(() => api.setConfidential(x.id, e.target.checked))} /> {x.name}</label>
                </li>
              ))}
            </ul>
          </section>

          <section className="card" aria-labelledby="ar-digest">
            <h3 id="ar-digest">Weekly digest</h3>
            <label className="inline"><input type="checkbox" checked={s.settings.digest} onChange={(e) => void run(() => api.setSettings({ digest: e.target.checked }))} /> Put a summary of the week in my Inbox: what was done, what the assistant proposes, what of mine is late or due.</label>
            <button type="button" onClick={() => void run(async () => setNote((await api.digest()).text))}>Show this week’s now</button>
          </section>
        </>
      )}
    </>
  );
}
