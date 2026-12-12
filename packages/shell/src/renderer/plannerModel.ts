/**
 * What the Planner's views do with the tasks they are given (docs/OVERHAUL-PLAN.md section 7.2): filter, group into columns and swimlanes, sort.
 * Pure, so the Board and the List agree and both can be tested without a window.
 */
import { TASK_PRIORITIES, TASK_STATUSES, TASK_STATUS_NAMES, type TaskPriority, type TaskRecord, type TaskStatus } from '@cadrel/kernel';

export type PlannerTask = TaskRecord & { projectName: string };

export interface PlannerFilter {
  /** Free text, matched in the title, description and labels. */
  text: string;
  /** 'me', 'none' (unassigned), a person's id, or '' for anyone. */
  who: string;
  label: string;
  priority: TaskPriority | '';
  /** Done and Cancelled tasks are shown when true. */
  closed: boolean;
  /** Subtasks are shown on their own cards when true; otherwise only under their task. */
  subtasks: boolean;
}
export const NO_FILTER: PlannerFilter = { text: '', who: '', label: '', priority: '', closed: false, subtasks: false };

export function filterTasks(tasks: PlannerTask[], f: PlannerFilter, me: string): PlannerTask[] {
  const text = f.text.trim().toLowerCase();
  return tasks.filter(
    (t) =>
      (f.closed || t.state === 'open') &&
      (f.subtasks || !t.parentId) &&
      (!f.who || (f.who === 'me' ? t.assigneeId === me : f.who === 'none' ? !t.assigneeId : t.assigneeId === f.who)) &&
      (!f.label || t.labels.includes(f.label)) &&
      (!f.priority || t.priority === f.priority) &&
      (!text || t.title.toLowerCase().includes(text) || t.notes.toLowerCase().includes(text) || t.labels.some((l) => l.includes(text)))
  );
}

/** The Board's columns, in order. Cancelled has none: it is closed without being done, and is shown in the List. */
export const BOARD_COLUMNS: TaskStatus[] = ['todo', 'in_progress', 'in_review', 'blocked', 'done'];
export const statusName = (s: TaskStatus) => TASK_STATUS_NAMES[s];

const PRIORITY_RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
/** Most urgent first, then the earliest due, then the oldest. */
export function byUrgency(a: PlannerTask, b: PlannerTask): number {
  return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.createdAt.localeCompare(b.createdAt);
}

export type Swimlane = 'none' | 'book' | 'assignee' | 'phase' | 'track';
export interface Lane { key: string; name: string; tasks: PlannerTask[] }
/** Splits tasks into swimlanes, named, in a steady order (the Series before its Books; unassigned and "no phase" last). */
export function lanes(tasks: PlannerTask[], by: Swimlane, nameOf: (personId: string) => string): Lane[] {
  if (by === 'none') return [{ key: '', name: '', tasks }];
  const keyOf = (t: PlannerTask): [string, string] =>
    by === 'book' ? [t.projectId, t.projectName]
    : by === 'assignee' ? (t.assigneeId ? [t.assigneeId, nameOf(t.assigneeId)] : ['', 'Unassigned'])
    : by === 'phase' ? (t.phase ? [t.phase, t.phase] : ['', 'No phase'])
    : t.track ? [t.track, t.track.charAt(0).toUpperCase() + t.track.slice(1)] : ['', 'No track'];
  const out = new Map<string, Lane>();
  for (const t of tasks) {
    const [key, name] = keyOf(t);
    if (!out.has(key)) out.set(key, { key, name, tasks: [] });
    out.get(key)!.tasks.push(t);
  }
  return [...out.values()].sort((a, b) => Number(a.key === '') - Number(b.key === '') || a.name.localeCompare(b.name));
}

export type SortKey = 'title' | 'status' | 'assignee' | 'priority' | 'due' | 'book';
export function sortTasks(tasks: PlannerTask[], key: SortKey, asc: boolean, nameOf: (personId: string) => string): PlannerTask[] {
  const cmp: Record<SortKey, (a: PlannerTask, b: PlannerTask) => number> = {
    title: (a, b) => a.title.localeCompare(b.title),
    status: (a, b) => TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status),
    assignee: (a, b) => (a.assigneeId ? nameOf(a.assigneeId) : '￿').localeCompare(b.assigneeId ? nameOf(b.assigneeId) : '￿'),
    priority: (a, b) => TASK_PRIORITIES.indexOf(a.priority) - TASK_PRIORITIES.indexOf(b.priority),
    due: (a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'),
    book: (a, b) => a.projectName.localeCompare(b.projectName)
  };
  return [...tasks].sort((a, b) => (asc ? 1 : -1) * (cmp[key](a, b) || byUrgency(a, b)));
}

/** Every label in use, for the filter. */
export const labelsIn = (tasks: PlannerTask[]) => [...new Set(tasks.flatMap((t) => t.labels))].sort();

/** "@Ana" suggestions for the person typing after an @: the word being typed, and the people whose names start with it. */
export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([\p{L}\p{N}' -]{0,30})$/u.exec(before);
  if (!m) return null;
  return { start: before.length - m[2]!.length - 1, query: m[2]! };
}
export function insertMention(text: string, start: number, caret: number, name: string): { text: string; caret: number } {
  const next = `${text.slice(0, start)}@${name} ${text.slice(caret)}`;
  return { text: next, caret: start + name.length + 2 };
}

/** Saved views: a name and a filter, kept on this computer per Studio. */
export interface SavedView { name: string; filter: PlannerFilter; lane: Swimlane }
const viewsKey = (studioId: string) => `cadrel.planner.views.${studioId}`;
export function loadViews(studioId: string, store: Pick<Storage, 'getItem'> = localStorage): SavedView[] {
  try {
    const v = JSON.parse(store.getItem(viewsKey(studioId)) ?? '[]') as SavedView[];
    return Array.isArray(v) ? v.filter((x) => x && typeof x.name === 'string').map((x) => ({ ...x, filter: { ...NO_FILTER, ...x.filter } })) : [];
  } catch {
    return [];
  }
}
export function saveViews(studioId: string, views: SavedView[], store: Pick<Storage, 'setItem'> = localStorage): void {
  store.setItem(viewsKey(studioId), JSON.stringify(views.slice(0, 30)));
}
