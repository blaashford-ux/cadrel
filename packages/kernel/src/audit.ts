/**
 * Reading the audit log (People & access → Audit, docs/OVERHAUL-PLAN.md step 2). The log is append-only and every change in the Studio writes a row in
 * the same batch as the change; nothing here writes to it. One database is one Studio, so the table has no studio column. Who may read it is the
 * service's question (`audit.read`); this only decides what a valid filter is.
 */
import type { Db } from './vault';

export interface AuditRow {
  /** Rising with every row: the newest has the largest. Pass the smallest one seen as `before` for the next page. */
  id: number;
  at: string;
  /** The person (or `system`) who did it. */
  actor: string;
  /** What was done, `area.thing.verb` (`people.person.create`, `task.create`, `read.royalties`). */
  action: string;
  /** What it was done to: a record id, or `kind:id`. */
  target: string;
  /** What changed, as the JSON the change wrote (often `{ from, to }`); an empty object when nothing more was kept. */
  detail: unknown;
}

export interface AuditFilter {
  /** Only rows older than this id (the next page). */
  before?: number;
  /** At most this many, newest first. 50 when not given; never more than 200. */
  limit?: number;
  /** Only what this person did. */
  actor?: string;
  /** Only actions starting with this (`people.` for everything about people and roles, `read.` for the logged reads of money). */
  action?: string;
  /** Only what was done to this record. */
  target?: string;
  /** Only on or after this day, written 2026-11-30. */
  since?: string;
}

export const AUDIT_PAGE = 50;
export const AUDIT_PAGE_MAX = 200;

const parse = (s: string): unknown => {
  if (!s) return {};
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
};
const word = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** The newest rows first, narrowed by the filter. Values that are not what they should be are ignored rather than refused, so a stale filter still shows something. */
export async function listAudit(db: Db, f: AuditFilter = {}): Promise<AuditRow[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (Number.isInteger(f.before) && (f.before as number) > 0) (where.push('id < ?'), params.push(f.before));
  const actor = word(f.actor);
  if (actor) (where.push('actor = ?'), params.push(actor));
  const action = word(f.action, 80);
  // A prefix match without LIKE's wildcards meaning anything: compare the start of the text.
  if (action) (where.push('substr(action, 1, ?) = ?'), params.push(action.length, action));
  const target = word(f.target);
  if (target) (where.push('target = ?'), params.push(target));
  const since = typeof f.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f.since) ? f.since : null;
  if (since) (where.push('at >= ?'), params.push(`${since}T00:00:00`));
  const limit = Math.min(AUDIT_PAGE_MAX, Math.max(1, Number.isInteger(f.limit) ? (f.limit as number) : AUDIT_PAGE));
  const rows = await db.all<{ id: number; at: string; actor: string; action: string; target: string; detail: string }>(
    `SELECT id, at, actor, action, target, detail FROM audit${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`,
    [...params, limit]
  );
  return rows.map((r) => ({ id: Number(r.id), at: r.at, actor: r.actor, action: r.action, target: r.target, detail: parse(r.detail) }));
}
