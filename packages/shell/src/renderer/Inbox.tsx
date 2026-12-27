import { formatDateTime } from '@cadrel/ui';
import { useCallback, useEffect, useState } from 'react';
import type { NotificationRecord } from '@cadrel/kernel';
import type { MineState } from '../shared/api';
import { openTask } from './Planner';

const api = window.cadrel.work;
const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
/** Tells the rail to count again (a notification read here). */
export const INBOX_CHANGED = 'cadrel:inbox-changed';

const KIND: Record<string, string> = { assigned: 'Assigned', mentioned: 'Mentioned', review: 'Review', comment: 'Comment', done: 'Done', unblocked: 'Ready to start', status: 'Status', proposal: 'Proposal', digest: 'This week' };
/** Who a notification is from: a person, or the assistant (its proposals and the weekly digest). */
const ASSISTANT_ACTOR = 'assistant';

/** Due tomorrow, or late: worked out from one's open tasks each time, so it is never stale and never piles up. */
export function dueSoon(tasks: MineState['tasks'], today: string): { late: MineState['tasks']; tomorrow: MineState['tasks'] } {
  const t = new Date(`${today}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  const next = t.toISOString().slice(0, 10);
  const open = tasks.filter((x) => x.state === 'open' && x.due);
  return { late: open.filter((x) => x.due! < today), tomorrow: open.filter((x) => x.due === next || x.due === today) };
}

/**
 * The Inbox (docs/OVERHAUL-PLAN.md section 7.3): what one should know about, newest first. Assigned to you, mentioned, asked to review, a task
 * you watch finished or commented on, a task you were waiting on finished. Late and due-soon work is worked out from your tasks and shown at the
 * top. Opening one opens its task in the Planner and marks it read.
 */
export function Inbox({ onUnread }: { onUnread?: (n: number) => void }) {
  const [list, setList] = useState<NotificationRecord[] | null>(null);
  const [mine, setMine] = useState<MineState | null>(null);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    void api.notifications({ unread: onlyUnread, limit: 200 }).then(setList, (e) => setError(clean(e)));
    void api.unreadCount().then((n) => onUnread?.(n), () => undefined);
  }, [onlyUnread, onUnread]);
  useEffect(load, [load]);
  useEffect(() => {
    void api.mine().then(setMine, () => undefined);
    void api.plan().then((p) => p.available && setPeople(Object.fromEntries(p.people.map((x) => [x.id, x.name]))), () => undefined);
  }, []);

  const read = async (ids: string[] | null) => {
    await api.markRead(ids).catch((e) => setError(clean(e)));
    window.dispatchEvent(new Event(INBOX_CHANGED));
    load();
  };
  const open = (n: NotificationRecord) => {
    if (!n.readAt) void read([n.id]);
    if (n.taskId) openTask(n.taskId);
  };
  const today = new Date().toISOString().slice(0, 10);
  const soon = mine?.available ? dueSoon(mine.tasks, today) : { late: [], tomorrow: [] };
  const unread = (list ?? []).filter((n) => !n.readAt).length;

  return (
    <div className="inbox">
      {(soon.late.length > 0 || soon.tomorrow.length > 0) && (
        <section className="card" aria-labelledby="ib-due">
          <h3 id="ib-due">Due</h3>
          <ul className="plain work-list">
            {soon.late.map((t) => <li key={t.id}><span className="chip warn">late</span> <button type="button" className="link" onClick={() => openTask(t.id)}>{t.title}</button> <span className="muted small">{t.projectName} · was due {t.due}</span></li>)}
            {soon.tomorrow.map((t) => <li key={t.id}><span className="chip">{t.due === today ? 'today' : 'tomorrow'}</span> <button type="button" className="link" onClick={() => openTask(t.id)}>{t.title}</button> <span className="muted small">{t.projectName}</span></li>)}
          </ul>
        </section>
      )}
      <section className="card" aria-labelledby="ib-h">
        <div className="card-head row">
          <h3 id="ib-h">Inbox</h3>
          <span className="grow" />
          <label className="inline small muted"><input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} /> Unread only</label>
          <button type="button" disabled={unread === 0} onClick={() => void read(null)}>Mark all read</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {list && list.length === 0 && <p className="muted">Nothing here. When someone assigns you a task, mentions you, or asks for your review, it shows up here.</p>}
        <ul className="plain inbox-list" aria-label="Notifications">
          {list?.map((n) => (
            <li key={n.id} className={n.readAt ? 'read' : 'unread'}>
              <span className="chip">{KIND[n.kind] ?? n.kind}</span>{' '}
              {n.kind === 'digest' ? (
                <button type="button" className="link digest" onClick={() => open(n)}><strong>Your week</strong><span className="digest-text">{n.text}</span></button>
              ) : (
                <button type="button" className="link" onClick={() => open(n)}><strong>{n.actor === ASSISTANT_ACTOR ? 'Assistant' : people[n.actor] ?? 'Someone'}</strong> {n.text}</button>
              )}{' '}
              <span className="muted small">{formatDateTime(n.createdAt)}</span>
              {!n.readAt && <button type="button" className="link small" aria-label="Mark read" onClick={() => void read([n.id])}>✓</button>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
