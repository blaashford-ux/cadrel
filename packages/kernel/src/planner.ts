/**
 * The Planner's records around a task (docs/OVERHAUL-PLAN.md section 7): comments (threaded one level, with @mentions), a checklist, watchers,
 * and each person's notifications. Like work.ts this decides what is valid, not who may do it (the service checks that first). Every change is
 * one batch with its audit row and the notifications it causes.
 */
import { newRecordId } from './ids';
import type { Ctx } from './catalogue';
import type { Db } from './vault';
import { getTask, WorkError, type TaskRecord } from './work';
import { notifyStmts, watchStmts, type NotificationKind } from './notify';

const fail = (code: 'invalid' | 'not-found' | 'conflict', m: string): never => {
  throw new WorkError(code, m);
};
const audit = (c: Ctx, action: string, target: string, detail: unknown) => ({
  sql: 'INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)',
  params: [c.now, c.actor, action, target, JSON.stringify(detail)]
});
const body = (v: unknown, what: string, max: number): string => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) fail('invalid', `${what} cannot be empty.`);
  return s.length > max ? fail('invalid', `${what} is too long (${max} characters at most).`) : s;
};
const mustTask = async (db: Db, c: Pick<Ctx, 'studioId'>, taskId: string): Promise<TaskRecord> => (await getTask(db, c, taskId)) ?? fail('not-found', 'That task is not there.');

// ---- mentions ------------------------------------------------------------------------------------------------------------------

/**
 * The people a text names with @: "@Ana", "@Ana Ruiz", matched against the Studio's active people, longest name first so "@Ana Ruiz" is not
 * read as "@Ana". A name is matched whole (not followed by a letter or digit), in any case.
 */
export function findMentions(text: string, people: { id: string; name: string }[]): string[] {
  const lower = text.toLowerCase();
  const byLength = [...people].filter((p) => p.name.trim()).sort((a, b) => b.name.length - a.name.length);
  const taken: [number, number][] = [];
  const out: string[] = [];
  for (const p of byLength) {
    const needle = `@${p.name.trim().toLowerCase()}`;
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + 1)) {
      const end = at + needle.length;
      if (/[\p{L}\p{N}]/u.test(lower.charAt(end))) continue;
      if (taken.some(([a, b]) => at < b && end > a)) continue;
      taken.push([at, end]);
      if (!out.includes(p.id)) out.push(p.id);
    }
  }
  return out;
}

// ---- comments ------------------------------------------------------------------------------------------------------------------

export interface TaskComment {
  id: string;
  taskId: string;
  /** The comment this answers, or null for a comment on the task. */
  parentId: string | null;
  authorId: string;
  /** Empty once removed. */
  body: string;
  mentions: string[];
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
}
interface CommentRow extends Omit<TaskComment, 'mentions'> { mentions: string }
const COMMENT_COLS = 'id, task_id AS taskId, parent_id AS parentId, author_id AS authorId, body, mentions, created_at AS createdAt, edited_at AS editedAt, deleted_at AS deletedAt';
const toComment = (r: CommentRow): TaskComment => ({ ...r, mentions: JSON.parse(r.mentions || '[]') as string[] });

/** Oldest first; a reply follows the comment it answers when shown, which the page does. */
export async function listComments(db: Db, c: Pick<Ctx, 'studioId'>, taskId: string): Promise<TaskComment[]> {
  return (await db.all<CommentRow>(`SELECT ${COMMENT_COLS} FROM task_comment WHERE task_id = ? AND studio_id = ? ORDER BY created_at, id`, [taskId, c.studioId])).map(toComment);
}
async function getComment(db: Db, c: Pick<Ctx, 'studioId'>, id: string): Promise<TaskComment | null> {
  const r = await db.first<CommentRow>(`SELECT ${COMMENT_COLS} FROM task_comment WHERE id = ? AND studio_id = ?`, [id, c.studioId]);
  return r ? toComment(r) : null;
}
const activePeople = (db: Db, c: Pick<Ctx, 'studioId'>) => db.all<{ id: string; name: string }>('SELECT id, name FROM person WHERE studio_id = ? AND deactivated_at IS NULL', [c.studioId]);

/**
 * Adds a comment, or a reply to one. The people it @mentions are told (and start watching); everyone else watching the task is told there is a
 * new comment. The author starts watching too.
 */
export async function addComment(db: Db, c: Ctx, input: { taskId: string; body: string; parentId?: string | null }): Promise<TaskComment> {
  const t = await mustTask(db, c, input?.taskId);
  const text = body(input?.body, 'A comment', 10000);
  let parentId: string | null = null;
  if (input?.parentId) {
    const p = (await getComment(db, c, input.parentId)) ?? fail('not-found', 'The comment this answers is not there.');
    if (p.taskId !== t.id) fail('invalid', 'A reply goes on the same task.');
    parentId = p.parentId ?? p.id; // one level: a reply to a reply answers the same comment
  }
  const mentions = findMentions(text, await activePeople(db, c));
  const watchers = (await db.all<{ personId: string }>('SELECT person_id AS personId FROM task_watcher WHERE task_id = ?', [t.id])).map((w) => w.personId).filter((p) => !mentions.includes(p));
  const id = newRecordId();
  const short = text.length > 120 ? `${text.slice(0, 117)}…` : text;
  await db.batch([
    { sql: 'INSERT INTO task_comment (id, studio_id, task_id, parent_id, author_id, body, mentions, created_at) VALUES (?,?,?,?,?,?,?,?)', params: [id, c.studioId, t.id, parentId, c.actor, text, JSON.stringify(mentions), c.now] },
    ...watchStmts(t.id, [c.actor, ...mentions]),
    ...notifyStmts(c, mentions, 'mentioned', t.id, `mentioned you on “${t.title}”: ${short}`),
    ...notifyStmts(c, watchers, 'comment', t.id, `commented on “${t.title}”: ${short}`),
    audit(c, 'task.comment', t.id, { commentId: id, parentId, mentions })
  ]);
  return (await getComment(db, c, id))!;
}

/** Changes a comment's text (the service lets only its author). New @mentions are told; ones already in it are not told again. */
export async function editComment(db: Db, c: Ctx, id: string, text: unknown): Promise<TaskComment> {
  const cm = (await getComment(db, c, id)) ?? fail('not-found', 'That comment is not there.');
  if (cm.deletedAt) fail('conflict', 'That comment was removed.');
  const t = await mustTask(db, c, cm.taskId);
  const next = body(text, 'A comment', 10000);
  const mentions = findMentions(next, await activePeople(db, c));
  const added = mentions.filter((m) => !cm.mentions.includes(m));
  await db.batch([
    { sql: 'UPDATE task_comment SET body = ?, mentions = ?, edited_at = ? WHERE id = ?', params: [next, JSON.stringify(mentions), c.now, id] },
    ...watchStmts(t.id, added),
    ...notifyStmts(c, added, 'mentioned', t.id, `mentioned you on “${t.title}”`),
    audit(c, 'task.comment_edit', t.id, { commentId: id })
  ]);
  return (await getComment(db, c, id))!;
}

/** Removes a comment's text, keeping its place so its replies still read in order. */
export async function deleteComment(db: Db, c: Ctx, id: string): Promise<void> {
  const cm = (await getComment(db, c, id)) ?? fail('not-found', 'That comment is not there.');
  if (cm.deletedAt) return;
  await db.batch([{ sql: "UPDATE task_comment SET body = '', mentions = '[]', deleted_at = ? WHERE id = ?", params: [c.now, id] }, audit(c, 'task.comment_delete', cm.taskId, { commentId: id })]);
}

/** Whose comment it is, for the service's "only its author" check. */
export async function commentAuthor(db: Db, c: Pick<Ctx, 'studioId'>, id: string): Promise<{ authorId: string; taskId: string } | null> {
  const cm = await getComment(db, c, id);
  return cm ? { authorId: cm.authorId, taskId: cm.taskId } : null;
}

// ---- checklist -----------------------------------------------------------------------------------------------------------------

export interface CheckItem { id: string; taskId: string; text: string; done: boolean; position: number }
export async function listChecklist(db: Db, taskId: string): Promise<CheckItem[]> {
  return (await db.all<{ id: string; taskId: string; text: string; done: number; position: number }>('SELECT id, task_id AS taskId, text, done, position FROM task_check WHERE task_id = ? ORDER BY position', [taskId])).map((r) => ({ ...r, done: !!r.done }));
}
/** Checklists of many tasks at once, as done/total, for the Board's cards. */
export async function checklistCounts(db: Db, taskIds: string[]): Promise<Record<string, { done: number; total: number }>> {
  if (!taskIds.length) return {};
  const rows = await db.all<{ taskId: string; done: number; total: number }>(`SELECT task_id AS taskId, SUM(done) AS done, COUNT(*) AS total FROM task_check WHERE task_id IN (${taskIds.map(() => '?').join(',')}) GROUP BY task_id`, taskIds);
  return Object.fromEntries(rows.map((r) => [r.taskId, { done: Number(r.done) || 0, total: Number(r.total) }]));
}
export async function addCheckItem(db: Db, c: Ctx, taskId: string, text: unknown): Promise<CheckItem> {
  const t = await mustTask(db, c, taskId);
  if (t.state !== 'open') fail('conflict', 'Only an open task can be changed. Reopen it first.');
  const items = await listChecklist(db, taskId);
  if (items.length >= 100) fail('invalid', 'A checklist has 100 items at most.');
  const id = newRecordId();
  await db.batch([{ sql: 'INSERT INTO task_check (id, task_id, text, done, position) VALUES (?,?,?,0,?)', params: [id, taskId, body(text, 'A checklist item', 300), (items.at(-1)?.position ?? 0) + 1] }, audit(c, 'task.check_add', taskId, { id })]);
  return (await listChecklist(db, taskId)).find((i) => i.id === id)!;
}
export async function setCheckItem(db: Db, c: Ctx, id: string, patch: { text?: string; done?: boolean }): Promise<CheckItem> {
  const item = await db.first<{ taskId: string }>('SELECT task_id AS taskId FROM task_check WHERE id = ?', [id]);
  if (!item) return fail('not-found', 'That checklist item is not there.');
  await mustTask(db, c, item.taskId);
  const sets: string[] = [];
  const params: unknown[] = [];
  if (patch?.text !== undefined) (sets.push('text = ?'), params.push(body(patch.text, 'A checklist item', 300)));
  if (patch?.done !== undefined) (sets.push('done = ?'), params.push(patch.done ? 1 : 0));
  if (sets.length) await db.batch([{ sql: `UPDATE task_check SET ${sets.join(', ')} WHERE id = ?`, params: [...params, id] }, audit(c, 'task.check_set', item.taskId, { id, ...patch })]);
  return (await listChecklist(db, item.taskId)).find((i) => i.id === id)!;
}
export async function removeCheckItem(db: Db, c: Ctx, id: string): Promise<void> {
  const item = await db.first<{ taskId: string }>('SELECT task_id AS taskId FROM task_check WHERE id = ?', [id]);
  if (!item) return;
  await db.batch([{ sql: 'DELETE FROM task_check WHERE id = ?', params: [id] }, audit(c, 'task.check_remove', item.taskId, { id })]);
}
/** Whose task a checklist item is on, for the service's check. */
export async function checkItemTask(db: Db, id: string): Promise<string | null> {
  return (await db.first<{ taskId: string }>('SELECT task_id AS taskId FROM task_check WHERE id = ?', [id]))?.taskId ?? null;
}

// ---- watchers ------------------------------------------------------------------------------------------------------------------

export async function listWatchers(db: Db, taskId: string): Promise<string[]> {
  return (await db.all<{ personId: string }>('SELECT person_id AS personId FROM task_watcher WHERE task_id = ? ORDER BY person_id', [taskId])).map((w) => w.personId);
}
export async function setWatching(db: Db, c: Ctx, taskId: string, personId: string, on: boolean): Promise<string[]> {
  await mustTask(db, c, taskId);
  await db.batch([on ? watchStmts(taskId, [personId])[0]! : { sql: 'DELETE FROM task_watcher WHERE task_id = ? AND person_id = ?', params: [taskId, personId] }]);
  return listWatchers(db, taskId);
}

// ---- notifications -------------------------------------------------------------------------------------------------------------

export interface NotificationRecord { id: string; kind: NotificationKind; taskId: string | null; actor: string; text: string; createdAt: string; readAt: string | null }
export async function listNotifications(db: Db, c: Pick<Ctx, 'studioId'>, personId: string, f: { unread?: boolean; limit?: number } = {}): Promise<NotificationRecord[]> {
  const limit = Math.min(Math.max(1, Math.floor(Number(f.limit) || 50)), 200);
  return db.all<NotificationRecord>(
    `SELECT id, kind, task_id AS taskId, actor, text, created_at AS createdAt, read_at AS readAt FROM notification WHERE studio_id = ? AND person_id = ?${f.unread ? ' AND read_at IS NULL' : ''} ORDER BY created_at DESC, id DESC LIMIT ?`,
    [c.studioId, personId, limit]
  );
}
export async function unreadCount(db: Db, c: Pick<Ctx, 'studioId'>, personId: string): Promise<number> {
  return Number((await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM notification WHERE studio_id = ? AND person_id = ? AND read_at IS NULL', [c.studioId, personId]))?.n ?? 0);
}
/** Marks the person's own notifications read: these ones, or all of them. */
export async function markNotificationsRead(db: Db, c: Ctx, personId: string, ids?: string[] | null): Promise<void> {
  if (ids && !ids.length) return;
  const only = ids ? ` AND id IN (${ids.map(() => '?').join(',')})` : '';
  await db.batch([{ sql: `UPDATE notification SET read_at = ? WHERE studio_id = ? AND person_id = ? AND read_at IS NULL${only}`, params: [c.now, c.studioId, personId, ...(ids ?? [])] }]);
}

// ---- activity ------------------------------------------------------------------------------------------------------------------

export interface TaskActivity { at: string; actor: string; action: string; detail: unknown }
/** What happened to a task, newest first, from the audit log. */
export async function taskActivity(db: Db, taskId: string, limit = 100): Promise<TaskActivity[]> {
  const rows = await db.all<{ at: string; actor: string; action: string; detail: string }>("SELECT at, actor, action, detail FROM audit WHERE target = ? AND substr(action, 1, 5) = 'task.' ORDER BY id DESC LIMIT ?", [taskId, limit]);
  return rows.map((r) => {
    let detail: unknown = null;
    try {
      detail = r.detail ? JSON.parse(r.detail) : null;
    } catch {
      detail = r.detail;
    }
    return { at: r.at, actor: r.actor, action: r.action, detail };
  });
}
