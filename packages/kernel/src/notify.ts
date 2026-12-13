/**
 * Notifications (docs/OVERHAUL-PLAN.md section 7.3): one row per person per thing they should know about, written in the same batch as the change
 * that caused it, and never for what the person did themselves. Reading and marking read are in planner.ts.
 */
import { newRecordId } from './ids';
import type { Ctx } from './catalogue';

export const NOTIFICATION_KINDS = ['assigned', 'mentioned', 'review', 'comment', 'done', 'unblocked', 'status', 'proposal', 'digest'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** The statements that tell each of `people` (once each, never the actor) about something. */
export function notifyStmts(c: Ctx, people: (string | null | undefined)[], kind: NotificationKind, taskId: string | null, text: string): { sql: string; params: unknown[] }[] {
  const to = [...new Set(people.filter((p): p is string => !!p && p !== c.actor))];
  return to.map((personId) => ({
    sql: 'INSERT INTO notification (id, studio_id, person_id, kind, task_id, actor, text, created_at) VALUES (?,?,?,?,?,?,?,?)',
    params: [newRecordId(), c.studioId, personId, kind, taskId, c.actor, text.slice(0, 300), c.now]
  }));
}
/** Watching a task: the statements that add these people as watchers (nothing for one already watching). */
export function watchStmts(taskId: string, people: (string | null | undefined)[]): { sql: string; params: unknown[] }[] {
  return [...new Set(people.filter((p): p is string => !!p))].map((p) => ({ sql: 'INSERT OR IGNORE INTO task_watcher (task_id, person_id) VALUES (?, ?)', params: [taskId, p] }));
}
