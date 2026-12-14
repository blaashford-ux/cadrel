/**
 * The assistant as a team member (docs/OVERHAUL-PLAN.md section 6, step 6). A task given to the assistant becomes a **job** in the assistant
 * queue, and the task stays with the person who gave it, who reviews what comes back. Records and rules over the kernel's async `Db`; who may do
 * what (and whether the assistant may be used at all, and never on a confidential Series) is the service's business.
 *
 *   - A job carries its **skill**, the Series or Book it works on (the task's project), the files it **reads** and may **write**, and once a computer
 *     that has those files has added them, their text (**inputs**), so a runner with no access to that computer can still do the work.
 *   - A job is **ready** when its task waits on nothing still open. Only a ready job can be claimed; a job given early simply waits its turn.
 *   - A runner (Cowork, Claude Duet through the remote connector, or Cadrel itself) **claims** a ready job, writes to its **log**, and **submits** a
 *     proposal: a summary and, for the files it may write, their proposed text. Submitting moves the task to *In review* with the person who gave
 *     it, and tells them. Nothing is written to their files until they **accept**; **send back** queues it again with their note.
 *   - An **editing** skill (developmental, line and copy edits, continuity and formatting checks) does not propose files: it leaves **notes** on the
 *     manuscript, each quoting the text it is about, which Cadrel puts in Write's notes panel beside everyone else's, for the author to work through.
 */
import { newRecordId } from './ids';
import type { Ctx } from './catalogue';
import type { Db } from './vault';
import { WorkError, getTask, setTaskStatus, type TaskRecord } from './work';
import { b64u, hex, sha256 } from './studioProtocol';

const fail = (code: ConstructorParameters<typeof WorkError>[0], m: string): never => {
  throw new WorkError(code, m);
};
const audit = (c: Ctx, action: string, target: string, detail: unknown) => ({
  sql: 'INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)',
  params: [c.now, c.actor, action, target, JSON.stringify(detail)]
});

// ---- skills -----------------------------------------------------------------------------------------------------------------------

/** The Book's manuscript (its chapters, in order), as a file a skill reads. */
export const MANUSCRIPT = '@manuscript';
/**
 * One manuscript file, as it is added to a job: `@manuscript/<its path in the Book's folder>`, holding the plain text of its chapters (the text a
 * note's quote must match).
 */
export const manuscriptInput = (file: string) => `${MANUSCRIPT}/${file}`;
export const isManuscriptInput = (p: string) => p === MANUSCRIPT || p.startsWith(`${MANUSCRIPT}/`);
/** Where a skill's notes go when it has no document of its own to write. */
export const ASSISTANT_FOLDER = 'Assistant/';

export interface AssistantSkill {
  id: string;
  name: string;
  /** What it does, for the person choosing it and for the runner. */
  does: string;
  /** The files it reads, relative to the Book's (or Series') Write folder; `@manuscript` is the chapters. The Series' own files are read too. */
  reads: string[];
  /** The files it may propose; anything under `Assistant/` is always allowed. */
  writes: string[];
  /** The skill to use where the runner has it (the Cadrel skills installed with the AI Kit). */
  uses: string;
  /**
   * An editing skill: what it finds goes on the manuscript as notes in Write (`required`: at least one; `allowed`: none is a fine answer, as when a
   * check finds nothing). `pass` is Write's editing pass the notes belong to, when it is one of them.
   */
  notes?: { need: 'required' | 'allowed'; pass?: 'developmental' | 'line' | 'copy' | 'proof' };
}

const S = (id: string, name: string, does: string, reads: string[], writes: string[], uses = `cadrel-${id}`, notes?: AssistantSkill['notes']): AssistantSkill => ({ id, name, does, reads, writes, uses, ...(notes ? { notes } : {}) });

export const ASSISTANT_SKILLS: Record<string, AssistantSkill> = {
  'series-developer': S('series-developer', 'Series developer', 'Develops the Series premise: hook, genre and tropes, reader, cast and the shape of the series.', ['Premise.md', 'Series Arc.md'], ['Premise.md']),
  'premise-to-outline': S('premise-to-outline', 'Premise to outline', 'Turns the premise into a chapter-by-chapter outline in three acts (for a Series: a book-by-book arc).', ['Premise.md', 'Outline.md'], ['Outline.md', 'Series Arc.md']),
  'beat-to-draft': S('beat-to-draft', 'Beat to draft', 'Turns the outline’s chapter entries into beat-by-beat summaries the author writes from.', ['Outline.md'], ['Assistant/Beats.md'], 'beat-to-draft'),
  'outline-to-blurb': S('outline-to-blurb', 'Outline to blurb', 'Writes a spoiler-free sales blurb from the outline and premise.', ['Outline.md', 'Premise.md'], ['Marketing/Blurb.md']),
  'outline-to-keywords': S('outline-to-keywords', 'Outline to keywords', 'Writes the seven KDP keyword fields (50 characters each), one per line.', ['Outline.md', 'Premise.md', 'Marketing/Blurb.md'], ['Marketing/Keywords.md']),
  'developmental-edit': S('developmental-edit', 'Developmental edit', 'A big-picture edit: structure, pacing, character and stakes, left as notes on the manuscript in Write, with a summary.', [MANUSCRIPT, 'Outline.md'], [], 'cadrel-developmental-edit', { need: 'required', pass: 'developmental' }),
  'line-edit': S('line-edit', 'Line edit', 'Sentence craft, rhythm, word choice and repetition, left as notes and suggested rewordings on the manuscript in Write.', [MANUSCRIPT], [], 'cadrel-line-edit', { need: 'required', pass: 'line' }),
  'copy-edit': S('copy-edit', 'Copy edit', 'Spelling, grammar, punctuation and consistency, left as suggested corrections on the manuscript in Write.', [MANUSCRIPT], [], 'cadrel-copy-edit', { need: 'required', pass: 'copy' }),
  'continuity-check': S('continuity-check', 'Continuity check', 'Checks the manuscript against the series bible and itself (names, dates, places, who knows what) and leaves a note at each slip.', [MANUSCRIPT, 'Outline.md'], [], 'cadrel-timeline-tracker', { need: 'allowed' }),
  'format-for-kdp': S('format-for-kdp', 'Format for KDP', 'Checks the manuscript is ready to format (headings, scene breaks, stray marks) and leaves a note at each thing to fix. Format’s own checks (format_cleanup) find the stat sheets, system messages, texts and letters written as plain lines.', [MANUSCRIPT], [], 'format-for-kdp', { need: 'allowed', pass: 'proof' }),
  'format-cleanup': S('format-cleanup', 'Pre-format cleanup', 'Reads an imported or plain manuscript for what Format can lay out as book elements: stat sheets, system messages, text messages and letters written as plain lines, scene breaks typed as glyphs, and chapter titles that are not headings. Call format_cleanup (Cadrel’s format tools) to get the candidates, check each against the text, and send them as notes: a suggestion with a “fence” for an element (accepting it wraps the lines in the fence), a comment for the rest. It never changes the manuscript itself.', [MANUSCRIPT], [], 'none', { need: 'allowed' }),
  'format-review': S('format-review', 'Format review', 'Reads how the laid-out print edition came out and leaves a note on each problem: widows and orphans, bad breaks, element styles used inconsistently (STR in one stat sheet, Strength in another), and missing matter. Call format_review (Cadrel’s format tools) for the facts, check them, and send them as notes with a summary of anything that is not tied to a passage (matter, editions).', [MANUSCRIPT], [], 'none', { need: 'allowed' }),
  'store-copy': S('store-copy', 'Store copy', 'Drafts the book’s description for each store it is sold in, inside that store’s limit, and fills the per-store links it can find in Market and Launch. Call format_store_copy (Cadrel’s format tools) for the stores, their limits and the links known; propose the copy as Marketing/Store Copy.md. The links are listed in the proposal for the author to apply. With no format tools, write each store’s description under a “## <Store name>” heading (Amazon, Apple Books, Kobo, Google Play Books, Barnes & Noble) in at most 4000 characters (5000 for Barnes & Noble; these limits are from memory, so say so).', ['Marketing/Blurb.md', 'Marketing/Keywords.md', 'Premise.md'], ['Marketing/Store Copy.md'], 'none'),
  'format-book': S('format-book', 'Format the book', 'Formats the Book with the profile the task names (else its Series’ default) and makes its files with the format tools (format_export), then proposes a summary: each file made and anything that needs the author. It never changes the manuscript text.', [], [], 'none'),
  'preflight-review': S('preflight-review', 'Preflight review', 'Reads the manuscript, blurb and keywords as a last check before upload and lists what still needs doing.', [MANUSCRIPT, 'Marketing/Blurb.md', 'Marketing/Keywords.md'], ['Assistant/Preflight review.md'], 'preflight-review'),
  general: S('general', 'Any task', 'Does what the task’s description asks, and proposes its result as a note.', ['Outline.md', 'Premise.md'], [], 'none')
};
export type AssistantSkillId = keyof typeof ASSISTANT_SKILLS;

/** The skill for a task planned from the production template, by its template key (docs/OVERHAUL-PLAN.md 5.1, "Assistant can do it"). */
export const TEMPLATE_SKILLS: Record<string, string> = {
  's.premise': 'series-developer',
  's.arc': 'premise-to-outline',
  's.keywords': 'outline-to-keywords',
  'b.outline': 'premise-to-outline',
  'b.blurb': 'outline-to-blurb',
  'b.keywords': 'outline-to-keywords',
  'b.dev': 'developmental-edit',
  'b.line': 'line-edit',
  'b.copy': 'copy-edit',
  'b.continuity': 'continuity-check',
  'b.print': 'format-book',
  'b.epub': 'preflight-review'
};
/** What the plan dialog gives the assistant when asked to: a Book's blurb, keywords and first edit pass. */
export const DEFAULT_ASSISTANT_KEYS = ['b.blurb', 'b.keywords', 'b.dev'];

export function skillFor(task: Pick<TaskRecord, 'templateKey'>, asked?: string | null): AssistantSkill {
  if (asked) return ASSISTANT_SKILLS[asked] ?? fail('invalid', `There is no assistant skill called “${asked}”.`);
  return ASSISTANT_SKILLS[(task.templateKey && TEMPLATE_SKILLS[task.templateKey]) || 'general']!;
}

// ---- jobs ---------------------------------------------------------------------------------------------------------------------------

export const JOB_STATUSES = ['queued', 'claimed', 'submitted', 'accepted', 'failed', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
/** A job that is still the assistant's business (or waiting for its review). */
export const LIVE_JOB = ['queued', 'claimed', 'submitted', 'failed'] as const;
/** Who ran it: Cowork, Claude Duet (the remote connector), Cadrel itself, or another MCP client. */
export const RUNNERS = ['cowork', 'duet', 'here', 'mcp'] as const;
export type Runner = (typeof RUNNERS)[number];
export const RUNNER_NAMES: Record<Runner, string> = { cowork: 'Cowork', duet: 'Claude Duet', here: 'Cadrel', mcp: 'an AI app' };

export interface JobFile { path: string; text: string; truncated?: boolean }
/**
 * A note on the manuscript, as an editing skill leaves it: the exact text it is about (`quote`, as the job's manuscript text has it), and either the
 * point (`comment`) or a rewording to replace the quote with (`suggestion`). `before`, `after` and `chapter` pick one of several places the quote
 * appears. Cadrel places it in Write's notes panel, where the same checks apply.
 */
export interface JobNote {
  /** The manuscript file, as named in the job's files (without `@manuscript/`). */
  file: string;
  kind: 'comment' | 'suggestion';
  quote: string;
  body?: string;
  replacement?: string;
  category?: string;
  before?: string;
  after?: string;
  chapter?: number;
  /**
   * A suggestion that turns the quoted lines (which may run over several paragraphs) into a book element: when the author accepts it, Write wraps
   * them in the `::: name arg` fence, with `replacement` as the element's text. The pre-format cleanup leaves these (FORMAT-PLAN.md, F8).
   */
  fence?: { name: string; arg?: string };
}
/** The book elements a suggestion may turn lines into (the ones with a body written as plain lines). */
export const FENCE_NOTE_ELEMENTS = ['stats', 'system', 'notice', 'texts', 'letter', 'handwritten', 'verse'] as const;
export interface JobResult { summary: string; files: JobFile[]; notes?: JobNote[] }
export interface JobLogLine { at: string; text: string }

export interface AssistantJob {
  id: string;
  taskId: string;
  taskTitle: string;
  projectId: string;
  skill: string;
  status: JobStatus;
  /** Who gave it the task: they review what comes back. */
  requestedBy: string;
  requestedAt: string;
  /** What the person asked, beyond the task's own description, and their notes when they sent it back. */
  brief: string;
  reads: string[];
  writes: string[];
  /** Whether the files' text has been added (`getJob` with inputs returns it). */
  hasInputs: boolean;
  inputs?: JobFile[];
  runner: Runner | null;
  claimedBy: string | null;
  claimedAt: string | null;
  log: JobLogLine[];
  result: JobResult | null;
  submittedAt: string | null;
  closedAt: string | null;
  closedBy: string | null;
  attempts: number;
  updatedAt: string;
  /** Its task waits on nothing still open, so it may be claimed. */
  ready: boolean;
  /** What it waits on, by title, when it is not ready. */
  waitingOn: string[];
  /** Since when it has been ready to claim (its request, or the last thing it waited on finishing). */
  readySince: string | null;
}

interface JobRow {
  id: string; taskId: string; projectId: string; skill: string; status: JobStatus; requestedBy: string; requestedAt: string; brief: string; reads: string; writes: string;
  hasInputs: number; runner: Runner | null; claimedBy: string | null; claimedAt: string | null; log: string; result: string | null; submittedAt: string | null;
  closedAt: string | null; closedBy: string | null; attempts: number; updatedAt: string; taskTitle: string | null;
}
const JCOLS = `j.id, j.task_id AS taskId, j.project_id AS projectId, j.skill, j.status, j.requested_by AS requestedBy, j.requested_at AS requestedAt, j.brief, j.reads, j.writes,
  (j.inputs IS NOT NULL) AS hasInputs, j.runner, j.claimed_by AS claimedBy, j.claimed_at AS claimedAt, j.log, j.result, j.submitted_at AS submittedAt, j.closed_at AS closedAt,
  j.closed_by AS closedBy, j.attempts, j.updated_at AS updatedAt, t.title AS taskTitle`;

const parse = <T>(s: string | null, d: T): T => {
  if (!s) return d;
  try {
    return JSON.parse(s) as T;
  } catch {
    return d;
  }
};

async function withReadiness(db: Db, rows: JobRow[]): Promise<AssistantJob[]> {
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((r) => r.taskId))];
  const deps = await db.all<{ taskId: string; title: string; state: string; doneAt: string | null }>(
    `SELECT d.task_id AS taskId, t.title, t.state, t.done_at AS doneAt FROM task_dependency d JOIN task t ON t.id = d.depends_on_id WHERE d.task_id IN (${ids.map(() => '?').join(',')})`,
    ids
  );
  return rows.map((r) => {
    const mine = deps.filter((d) => d.taskId === r.taskId);
    const waitingOn = mine.filter((d) => d.state === 'open').map((d) => d.title);
    const lastDone = mine.map((d) => d.doneAt ?? '').sort().pop() || '';
    return {
      id: r.id, taskId: r.taskId, taskTitle: r.taskTitle ?? '(removed task)', projectId: r.projectId, skill: r.skill, status: r.status, requestedBy: r.requestedBy, requestedAt: r.requestedAt,
      brief: r.brief, reads: parse<string[]>(r.reads, []), writes: parse<string[]>(r.writes, []), hasInputs: !!r.hasInputs, runner: r.runner, claimedBy: r.claimedBy, claimedAt: r.claimedAt,
      log: parse<JobLogLine[]>(r.log, []), result: parse<JobResult | null>(r.result, null), submittedAt: r.submittedAt, closedAt: r.closedAt, closedBy: r.closedBy, attempts: r.attempts,
      updatedAt: r.updatedAt, ready: !waitingOn.length, waitingOn, readySince: waitingOn.length ? null : [r.requestedAt, lastDone].sort().pop()!
    };
  });
}

export interface JobFilter {
  status?: JobStatus | JobStatus[];
  projectIds?: string[];
  taskId?: string;
  requestedBy?: string;
  /** Only jobs that may be claimed now (queued and ready). */
  ready?: boolean;
  limit?: number;
}

export async function listJobs(db: Db, c: Pick<Ctx, 'studioId'>, f: JobFilter = {}): Promise<AssistantJob[]> {
  const where = ['j.studio_id = ?'];
  const params: unknown[] = [c.studioId];
  const statuses = f.ready ? ['queued'] : f.status === undefined ? [] : Array.isArray(f.status) ? f.status : [f.status];
  if (statuses.length) (where.push(`j.status IN (${statuses.map(() => '?').join(',')})`), params.push(...statuses));
  if (f.projectIds) {
    if (!f.projectIds.length) return [];
    where.push(`j.project_id IN (${f.projectIds.map(() => '?').join(',')})`);
    params.push(...f.projectIds);
  }
  if (f.taskId) (where.push('j.task_id = ?'), params.push(f.taskId));
  if (f.requestedBy) (where.push('j.requested_by = ?'), params.push(f.requestedBy));
  const limit = Math.min(Math.max(1, Math.floor(f.limit ?? 200)), 500);
  const rows = await db.all<JobRow>(`SELECT ${JCOLS} FROM assistant_job j LEFT JOIN task t ON t.id = j.task_id WHERE ${where.join(' AND ')} ORDER BY j.requested_at DESC LIMIT ${limit}`, params);
  const jobs = await withReadiness(db, rows);
  return f.ready ? jobs.filter((j) => j.ready).reverse() : jobs;
}

export async function getJob(db: Db, c: Pick<Ctx, 'studioId'>, id: string, withInputs = false): Promise<AssistantJob | null> {
  const r = await db.first<JobRow & { inputs?: string | null }>(`SELECT ${JCOLS}${withInputs ? ', j.inputs' : ''} FROM assistant_job j LEFT JOIN task t ON t.id = j.task_id WHERE j.id = ? AND j.studio_id = ?`, [String(id), c.studioId]);
  if (!r) return null;
  const [job] = await withReadiness(db, [r]);
  return withInputs ? { ...job!, inputs: parse<JobFile[]>(r.inputs ?? null, []) } : job!;
}
const mustGet = async (db: Db, c: Ctx, id: string) => (await getJob(db, c, id)) ?? fail('not-found', 'That assistant job is not there.');

/** The live job on a task (queued, claimed, submitted for review, or failed), if any. */
export async function liveJobOf(db: Db, c: Pick<Ctx, 'studioId'>, taskId: string): Promise<AssistantJob | null> {
  return (await listJobs(db, c, { taskId, status: [...LIVE_JOB], limit: 1 }))[0] ?? null;
}

/** What the person tells the assistant, through the Inbox: written as from the assistant, so it reaches the person even when they ran it. */
const tellStmt = (c: Ctx, personId: string, kind: 'proposal' | 'status', taskId: string, text: string) => ({
  sql: 'INSERT INTO notification (id, studio_id, person_id, kind, task_id, actor, text, created_at) VALUES (?,?,?,?,?,?,?,?)',
  params: [newRecordId(), c.studioId, personId, kind, taskId, ASSISTANT_ACTOR, text.slice(0, 300), c.now]
});
/** The actor the assistant's notifications and comments are written as. */
export const ASSISTANT_ACTOR = 'assistant';

const cleanPath = (p: unknown): string => {
  const s = typeof p === 'string' ? p.trim().replace(/\\/g, '/').replace(/^\/+/, '') : '';
  if (!s || s.length > 200 || s.split('/').some((x) => x === '..' || x === '.' || !x)) return fail('invalid', `“${String(p).slice(0, 80)}” is not a file in the Book’s folder.`);
  return s;
};
const cleanPaths = (v: unknown, d: string[]): string[] => (v === undefined || v === null ? d : Array.isArray(v) ? [...new Set(v.slice(0, 30).map((p) => (p === MANUSCRIPT ? MANUSCRIPT : cleanPath(p))))] : fail('invalid', 'Files are a list.'));

/** Limits that keep a job inside one database row everywhere (D1's largest value is 2 MB). */
export const JOB_LIMITS = { inputs: 1_500_000, file: 400_000, result: 600_000, summary: 20_000, log: 200, logLine: 500, brief: 4000, notes: 500, quote: 600, noteBody: 4000, replacement: 2000 } as const;

export interface NewJob {
  taskId: string;
  /** A skill from ASSISTANT_SKILLS; by default the one for the task's template key, else `general`. */
  skill?: string | null;
  brief?: string;
  reads?: string[];
  writes?: string[];
}

/**
 * Gives a task to the assistant. The task stays with (or comes to) the person giving it, who will review what comes back, and goes to *To do*; the
 * job is queued and is claimed as soon as the task waits on nothing. A task has one live job at a time.
 */
export async function queueJob(db: Db, c: Ctx, i: NewJob): Promise<AssistantJob> {
  const t = (await getTask(db, c, String(i?.taskId ?? ''))) ?? fail('not-found', 'That task is not there.');
  if (t.state !== 'open') fail('conflict', 'Only an open task can be given to the assistant.');
  if (t.kind === 'deadline') fail('invalid', 'A deadline is a date, not work the assistant can do.');
  if (await liveJobOf(db, c, t.id)) fail('exists', 'The assistant already has this task.');
  const skill = skillFor(t, i?.skill);
  const brief = typeof i?.brief === 'string' ? i.brief.trim().slice(0, JOB_LIMITS.brief) : '';
  const reads = cleanPaths(i?.reads, skill.reads);
  const writes = cleanPaths(i?.writes, skill.writes).filter((p) => p !== MANUSCRIPT);
  const id = newRecordId();
  await db.batch([
    { sql: 'INSERT INTO assistant_job (id, studio_id, task_id, project_id, skill, status, requested_by, requested_at, brief, reads, writes, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', params: [id, c.studioId, t.id, t.projectId, skill.id, 'queued', c.actor, c.now, brief, JSON.stringify(reads), JSON.stringify(writes), c.now] },
    { sql: "UPDATE task SET assignee_id = ?, reviewer_id = COALESCE(reviewer_id, ?), status = 'todo', updated_at = ?, updated_by = ? WHERE id = ? AND studio_id = ?", params: [c.actor, c.actor, c.now, c.actor, t.id, c.studioId] },
    { sql: 'INSERT OR IGNORE INTO task_watcher (task_id, person_id) VALUES (?, ?)', params: [t.id, c.actor] },
    audit(c, 'assistant.queue', t.id, { job: id, skill: skill.id })
  ]);
  return mustGet(db, c, id);
}

/** Adds the text of the files the job reads, from a computer that has them. Only while it is queued; replaces what was there. */
export async function attachInputs(db: Db, c: Ctx, id: string, inputs: unknown): Promise<AssistantJob> {
  const j = await mustGet(db, c, id);
  if (j.status !== 'queued') fail('conflict', 'The files are added only while the job is waiting to be claimed.');
  if (!Array.isArray(inputs)) fail('invalid', 'The files are a list.');
  let room: number = JOB_LIMITS.inputs;
  const files: JobFile[] = [];
  for (const x of (inputs as unknown[]).slice(0, 40)) {
    const f = x as Partial<JobFile>;
    const path = f?.path === MANUSCRIPT ? MANUSCRIPT : typeof f?.path === 'string' && f.path.startsWith(`${MANUSCRIPT}/`) ? manuscriptInput(cleanPath(f.path.slice(MANUSCRIPT.length + 1))) : cleanPath(f?.path);
    const text = typeof f?.text === 'string' ? f.text : '';
    const keep = Math.max(0, Math.min(text.length, room));
    room -= keep;
    files.push({ path, text: text.slice(0, keep), ...(keep < text.length || f?.truncated ? { truncated: true } : {}) });
  }
  await db.batch([{ sql: 'UPDATE assistant_job SET inputs = ?, updated_at = ? WHERE id = ? AND studio_id = ?', params: [JSON.stringify(files), c.now, j.id, c.studioId] }]);
  return mustGet(db, c, id);
}

/**
 * A runner takes a ready job. Only one can: the job is taken only if it is still queued, and the task moves to *In progress*. Returns the job with
 * its files' text, when they have been added.
 */
export async function claimJob(db: Db, c: Ctx, id: string, runner: Runner): Promise<AssistantJob> {
  if (!(RUNNERS as readonly string[]).includes(runner)) fail('invalid', `A runner is one of: ${RUNNERS.join(', ')}.`);
  const j = await mustGet(db, c, id);
  if (j.status !== 'queued') fail('conflict', j.status === 'claimed' ? `${RUNNER_NAMES[j.runner ?? 'mcp']} is already doing this.` : 'That job is not waiting to be done.');
  if (!j.ready) fail('blocked', `It waits on: ${j.waitingOn.join(', ')}.`);
  const r = await db.run("UPDATE assistant_job SET status = 'claimed', runner = ?, claimed_by = ?, claimed_at = ?, log = ?, updated_at = ? WHERE id = ? AND studio_id = ? AND status = 'queued'", [runner, c.actor, c.now, JSON.stringify([{ at: c.now, text: `Started (${RUNNER_NAMES[runner]}).` }]), c.now, j.id, c.studioId]);
  if (r.changes !== 1) fail('conflict', 'Another runner took it first.');
  await db.batch([
    { sql: "UPDATE task SET status = 'in_progress', updated_at = ?, updated_by = ? WHERE id = ? AND studio_id = ? AND state = 'open'", params: [c.now, c.actor, j.taskId, c.studioId] },
    audit(c, 'assistant.claim', j.taskId, { job: j.id, runner })
  ]);
  return (await getJob(db, c, id, true))!;
}

/** A line for the job's live log. Only while it is being done, and only by whoever claimed it. */
export async function logJob(db: Db, c: Ctx, id: string, text: unknown): Promise<AssistantJob> {
  const j = await mustGet(db, c, id);
  if (j.status !== 'claimed') fail('conflict', 'That job is not being done.');
  if (j.claimedBy !== c.actor) fail('conflict', 'Someone else’s runner is doing that job.');
  const line = String(text ?? '').trim().replace(/\s+/g, ' ').slice(0, JOB_LIMITS.logLine);
  if (!line) return j;
  const log = [...j.log, { at: c.now, text: line }].slice(-JOB_LIMITS.log);
  await db.run('UPDATE assistant_job SET log = ?, updated_at = ? WHERE id = ? AND studio_id = ?', [JSON.stringify(log), c.now, j.id, c.studioId]);
  return { ...j, log, updatedAt: c.now };
}

/** May this job propose this file? Its own writes, and anything under Assistant/. */
export const mayWrite = (job: Pick<AssistantJob, 'writes'>, path: string): boolean => path.startsWith(ASSISTANT_FOLDER) || job.writes.includes(path);

/**
 * The proposal: a summary, and the proposed text of the files it may write. The task goes to *In review* with the person who gave it, and they are
 * told. Nothing is written to their files here.
 */
export async function submitJob(db: Db, c: Ctx, id: string, result: unknown): Promise<AssistantJob> {
  const j = await mustGet(db, c, id);
  if (j.status !== 'claimed') fail('conflict', 'That job is not being done.');
  if (j.claimedBy !== c.actor) fail('conflict', 'Someone else’s runner is doing that job.');
  const r = (result ?? {}) as Partial<JobResult>;
  const summary = typeof r.summary === 'string' ? r.summary.trim().slice(0, JOB_LIMITS.summary) : '';
  if (!summary) fail('invalid', 'Say what was done: a proposal needs a summary.');
  const files: JobFile[] = [];
  let size = summary.length;
  for (const x of Array.isArray(r.files) ? r.files.slice(0, 20) : []) {
    const path = cleanPath((x as JobFile)?.path);
    if (!mayWrite(j, path)) fail('invalid', `This job may not propose “${path}”. It may write ${[...j.writes, `anything under ${ASSISTANT_FOLDER}`].join(', ')}.`);
    const text = typeof (x as JobFile)?.text === 'string' ? (x as JobFile).text : '';
    if (text.length > JOB_LIMITS.file) fail('invalid', `“${path}” is too long to propose (${JOB_LIMITS.file} characters at most).`);
    size += text.length;
    if (files.some((f) => f.path === path)) fail('invalid', `“${path}” is proposed twice.`);
    files.push({ path, text });
  }
  const notes = cleanNotes(j, r.notes);
  size += notes.reduce((n, x) => n + x.quote.length + (x.body?.length ?? 0) + (x.replacement?.length ?? 0) + 200, 0);
  if (size > JOB_LIMITS.result) fail('invalid', 'The proposal is too large.');
  const log = [...j.log, { at: c.now, text: notes.length ? `Sent for review, with ${notes.length} note${notes.length === 1 ? '' : 's'} on the manuscript.` : 'Sent for review.' }].slice(-JOB_LIMITS.log);
  const r2 = await db.run("UPDATE assistant_job SET status = 'submitted', result = ?, submitted_at = ?, log = ?, updated_at = ? WHERE id = ? AND studio_id = ? AND status = 'claimed'", [JSON.stringify({ summary, files, ...(notes.length ? { notes } : {}) }), c.now, JSON.stringify(log), c.now, j.id, c.studioId]);
  if (r2.changes !== 1) fail('conflict', 'That job changed meanwhile.');
  await db.batch([
    { sql: "UPDATE task SET status = 'in_review', assignee_id = ?, reviewer_id = ?, updated_at = ?, updated_by = ? WHERE id = ? AND studio_id = ? AND state = 'open'", params: [j.requestedBy, j.requestedBy, c.now, c.actor, j.taskId, c.studioId] },
    tellStmt(c, j.requestedBy, 'proposal', j.taskId, `proposes “${j.taskTitle}” for your review`),
    audit(c, 'assistant.submit', j.taskId, { job: j.id, files: files.map((f) => f.path), notes: notes.length })
  ]);
  return mustGet(db, c, id);
}

const noteText = (v: unknown, max: number, what: string, at: string): string | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string') return fail('invalid', `${at}: ${what} is text.`);
  if (v.length > max) fail('invalid', `${at}: ${what} is too long (${max} characters at most).`);
  return v;
};

/** The notes of a proposal, checked: only an editing skill leaves them, and an edit must leave some. Where each goes is checked when it is placed. */
function cleanNotes(j: AssistantJob, raw: unknown): JobNote[] {
  const skill = ASSISTANT_SKILLS[j.skill];
  const list: unknown[] = raw === undefined || raw === null ? [] : Array.isArray(raw) ? raw : fail('invalid', 'Notes are a list.');
  if (!skill?.notes) {
    if (list.length) fail('invalid', `${skill?.name ?? 'This skill'} does not leave notes on the manuscript; propose files instead.`);
    return [];
  }
  if (!list.length && skill.notes.need === 'required') fail('invalid', `A ${skill.name.toLowerCase()} is left as notes on the manuscript: send them in “notes”, each quoting the exact text it is about.`);
  if (list.length > JOB_LIMITS.notes) fail('invalid', `At most ${JOB_LIMITS.notes} notes in one proposal.`);
  return list.map((x, i) => {
    const n = (x ?? {}) as Partial<JobNote>;
    const at = `Note ${i + 1}`;
    const file = typeof n.file === 'string' && n.file.trim() ? cleanPath(n.file.startsWith(`${MANUSCRIPT}/`) ? n.file.slice(MANUSCRIPT.length + 1) : n.file) : fail('invalid', `${at} needs the manuscript file it is on.`);
    const kind = n.kind === 'comment' || n.kind === 'suggestion' ? n.kind : fail('invalid', `${at}: kind is “comment” or “suggestion”.`);
    const quote = noteText(n.quote, JOB_LIMITS.quote, 'the quote', at) ?? fail('invalid', `${at} needs a quote: the exact text it is about.`);
    const body = noteText(n.body, JOB_LIMITS.noteBody, 'the body', at)?.trim();
    if (kind === 'comment' && !body) fail('invalid', `${at} is a comment with nothing to say.`);
    const replacement = kind === 'suggestion' ? (typeof n.replacement === 'string' ? (noteText(n.replacement, JOB_LIMITS.replacement, 'the replacement', at) ?? '') : fail('invalid', `${at} is a suggestion with no replacement.`)) : undefined;
    const chapter = n.chapter === undefined || n.chapter === null ? undefined : Number.isInteger(n.chapter) && (n.chapter as number) >= 0 ? (n.chapter as number) : fail('invalid', `${at}: chapter is a chapter number.`);
    let fence: JobNote['fence'];
    if (n.fence !== undefined && n.fence !== null) {
      const f = n.fence as { name?: unknown; arg?: unknown };
      if (kind !== 'suggestion') fail('invalid', `${at}: only a suggestion can turn lines into a book element.`);
      if (typeof f.name !== 'string' || !(FENCE_NOTE_ELEMENTS as readonly string[]).includes(f.name)) fail('invalid', `${at}: a book element is one of ${FENCE_NOTE_ELEMENTS.join(', ')}.`);
      const arg = noteText(f.arg, 80, 'the element’s title', at);
      if (arg && /[\r\n]/.test(arg)) fail('invalid', `${at}: the element’s title is one line.`);
      fence = { name: f.name as string, ...(arg ? { arg } : {}) };
    }
    const out: JobNote = { file, kind, quote };
    if (fence) out.fence = fence;
    if (body) out.body = body;
    if (replacement !== undefined) out.replacement = replacement;
    const category = noteText(n.category, 60, 'the category', at);
    const before = noteText(n.before, 200, '“before”', at);
    const after = noteText(n.after, 200, '“after”', at);
    if (category) out.category = category;
    if (before) out.before = before;
    if (after) out.after = after;
    if (chapter !== undefined) out.chapter = chapter;
    return out;
  });
}

/** The runner could not do it. The task goes back to *To do* with the person, who is told why; they can queue it again. */
export async function failJob(db: Db, c: Ctx, id: string, reason: unknown): Promise<AssistantJob> {
  const j = await mustGet(db, c, id);
  if (j.status !== 'claimed') fail('conflict', 'That job is not being done.');
  if (j.claimedBy !== c.actor) fail('conflict', 'Someone else’s runner is doing that job.');
  const why = String(reason ?? '').trim().slice(0, JOB_LIMITS.logLine) || 'No reason given.';
  const log = [...j.log, { at: c.now, text: `Could not finish: ${why}` }].slice(-JOB_LIMITS.log);
  await db.batch([
    { sql: "UPDATE assistant_job SET status = 'failed', log = ?, updated_at = ? WHERE id = ? AND studio_id = ?", params: [JSON.stringify(log), c.now, j.id, c.studioId] },
    { sql: "UPDATE task SET status = 'todo', updated_at = ?, updated_by = ? WHERE id = ? AND studio_id = ? AND state = 'open'", params: [c.now, c.actor, j.taskId, c.studioId] },
    tellStmt(c, j.requestedBy, 'status', j.taskId, `could not finish “${j.taskTitle}”: ${why}`),
    audit(c, 'assistant.fail', j.taskId, { job: j.id, reason: why })
  ]);
  return mustGet(db, c, id);
}

/**
 * Queues the job again: a proposal sent back with a note, a failed job tried again, or a claimed one that stalled taken back. The note is added to its
 * brief so the next run sees it.
 */
export async function requeueJob(db: Db, c: Ctx, id: string, note?: unknown): Promise<AssistantJob> {
  const j = await mustGet(db, c, id);
  if (!['submitted', 'failed', 'claimed'].includes(j.status)) fail('conflict', 'Only a job that was sent for review, failed or is under way can be queued again.');
  const n = String(note ?? '').trim().slice(0, 1000);
  const brief = n ? `${j.brief}${j.brief ? '\n\n' : ''}Sent back (${c.now.slice(0, 10)}): ${n}`.slice(-JOB_LIMITS.brief) : j.brief;
  const log = [...j.log, { at: c.now, text: n ? `Sent back: ${n}` : 'Queued again.' }].slice(-JOB_LIMITS.log);
  await db.batch([
    { sql: "UPDATE assistant_job SET status = 'queued', brief = ?, log = ?, runner = NULL, claimed_by = NULL, claimed_at = NULL, requested_at = ?, attempts = attempts + 1, updated_at = ? WHERE id = ? AND studio_id = ?", params: [brief, JSON.stringify(log), c.now, c.now, j.id, c.studioId] },
    { sql: "UPDATE task SET status = 'todo', updated_at = ?, updated_by = ? WHERE id = ? AND studio_id = ? AND state = 'open'", params: [c.now, c.actor, j.taskId, c.studioId] },
    audit(c, 'assistant.requeue', j.taskId, { job: j.id, note: n })
  ]);
  return mustGet(db, c, id);
}

/**
 * The person takes the proposal: the job is closed as accepted and its task is done. The caller writes the proposed files first (they are on the
 * person's computer), so a task is never done while its files are not.
 */
export async function acceptJob(db: Db, c: Ctx, id: string): Promise<{ job: AssistantJob; task: TaskRecord }> {
  const j = await mustGet(db, c, id);
  if (j.status !== 'submitted') fail('conflict', 'Only a proposal waiting for review can be accepted.');
  const r = await db.run("UPDATE assistant_job SET status = 'accepted', closed_at = ?, closed_by = ?, updated_at = ? WHERE id = ? AND studio_id = ? AND status = 'submitted'", [c.now, c.actor, c.now, j.id, c.studioId]);
  if (r.changes !== 1) fail('conflict', 'That proposal changed meanwhile.');
  await db.run('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)', [c.now, c.actor, 'assistant.accept', j.taskId, JSON.stringify({ job: j.id })]);
  const t = await getTask(db, c, j.taskId);
  const task = t && t.state === 'open' ? await setTaskStatus(db, c, j.taskId, 'done') : t!;
  return { job: await mustGet(db, c, id), task };
}

/** Takes the task back from the assistant: a job not yet sent for review is cancelled (one under way stops at its next step). */
export async function cancelJob(db: Db, c: Ctx, id: string): Promise<AssistantJob> {
  const j = await mustGet(db, c, id);
  if (!(LIVE_JOB as readonly string[]).includes(j.status)) return j;
  await db.batch([
    { sql: "UPDATE assistant_job SET status = 'cancelled', closed_at = ?, closed_by = ?, updated_at = ? WHERE id = ? AND studio_id = ?", params: [c.now, c.actor, c.now, j.id, c.studioId] },
    { sql: "UPDATE task SET status = 'todo', updated_at = ?, updated_by = ? WHERE id = ? AND studio_id = ? AND state = 'open' AND status IN ('in_progress', 'in_review')", params: [c.now, c.actor, j.taskId, c.studioId] },
    audit(c, 'assistant.cancel', j.taskId, { job: j.id })
  ]);
  return mustGet(db, c, id);
}

// ---- tokens for the remote connector ------------------------------------------------------------------------------------------------

export interface AssistantToken { id: string; label: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }
export const TOKEN_PREFIX = 'cadrel_';
const tokenHash = async (token: string) => hex(await sha256(token));

/** A new token for the remote assistant connector. The token itself is returned once; only its hash is kept. At most 10 live per person. */
export async function makeToken(db: Db, c: Ctx, label: unknown): Promise<{ token: string; record: AssistantToken }> {
  const name = String(label ?? '').trim().slice(0, 60) || 'Claude Duet';
  const live = await db.first<{ n: number }>('SELECT COUNT(*) AS n FROM assistant_token WHERE studio_id = ? AND person_id = ? AND revoked_at IS NULL', [c.studioId, c.actor]);
  if ((live?.n ?? 0) >= 10) fail('invalid', 'You have 10 connector tokens already. Revoke one you no longer use.');
  const token = `${TOKEN_PREFIX}${b64u(crypto.getRandomValues(new Uint8Array(32)))}`;
  const id = newRecordId();
  await db.batch([
    { sql: 'INSERT INTO assistant_token (id, studio_id, person_id, label, hash, created_at) VALUES (?,?,?,?,?,?)', params: [id, c.studioId, c.actor, name, await tokenHash(token), c.now] },
    audit(c, 'assistant.token', id, { label: name })
  ]);
  return { token, record: { id, label: name, createdAt: c.now, lastUsedAt: null, revokedAt: null } };
}
export async function listTokens(db: Db, c: Pick<Ctx, 'studioId'>, personId: string): Promise<AssistantToken[]> {
  return db.all<AssistantToken>('SELECT id, label, created_at AS createdAt, last_used_at AS lastUsedAt, revoked_at AS revokedAt FROM assistant_token WHERE studio_id = ? AND person_id = ? ORDER BY created_at DESC', [c.studioId, personId]);
}
/** One's own tokens only. */
export async function revokeToken(db: Db, c: Ctx, id: string): Promise<void> {
  await db.batch([
    { sql: 'UPDATE assistant_token SET revoked_at = ? WHERE id = ? AND studio_id = ? AND person_id = ? AND revoked_at IS NULL', params: [c.now, String(id), c.studioId, c.actor] },
    audit(c, 'assistant.token_revoke', String(id), {})
  ]);
}
/** Whose token this is, or null (unknown or revoked). Notes when it was last used, at most once a minute. */
export async function personForToken(db: Db, c: Pick<Ctx, 'studioId' | 'now'>, token: string): Promise<string | null> {
  if (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
  const r = await db.first<{ id: string; personId: string; lastUsedAt: string | null }>('SELECT id, person_id AS personId, last_used_at AS lastUsedAt FROM assistant_token WHERE hash = ? AND studio_id = ? AND revoked_at IS NULL', [await tokenHash(token), c.studioId]);
  if (!r) return null;
  if (!r.lastUsedAt || Date.parse(c.now) - Date.parse(r.lastUsedAt) > 60_000) await db.run('UPDATE assistant_token SET last_used_at = ? WHERE id = ?', [c.now, r.id]);
  return r.personId;
}

// ---- the weekly digest ---------------------------------------------------------------------------------------------------------------

export interface Digest { since: string; done: number; proposals: number; late: number; dueSoon: number; text: string }

/** What a person's week looked like, for the Inbox digest: what was done, what the assistant proposes, what is late and what is due. */
export async function digestFor(db: Db, c: Pick<Ctx, 'studioId' | 'now'>, personId: string, projectIds: string[] | null): Promise<Digest> {
  const today = c.now.slice(0, 10);
  const since = new Date(Date.parse(c.now) - 7 * 86_400_000).toISOString();
  const week = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const inScope = projectIds ? (projectIds.length ? ` AND project_id IN (${projectIds.map(() => '?').join(',')})` : ' AND 0') : '';
  const scope = projectIds ?? [];
  const count = async (sql: string, params: unknown[]) => (await db.first<{ n: number }>(sql, params))?.n ?? 0;
  const [done, proposals, late, dueSoon] = await Promise.all([
    count(`SELECT COUNT(*) AS n FROM task WHERE studio_id = ? AND state = 'done' AND done_at >= ?${inScope}`, [c.studioId, since, ...scope]),
    count(`SELECT COUNT(*) AS n FROM assistant_job WHERE studio_id = ? AND status = 'submitted' AND requested_by = ?${inScope}`, [c.studioId, personId, ...scope]),
    count(`SELECT COUNT(*) AS n FROM task WHERE studio_id = ? AND state = 'open' AND assignee_id = ? AND due IS NOT NULL AND due < ?${inScope}`, [c.studioId, personId, today, ...scope]),
    count(`SELECT COUNT(*) AS n FROM task WHERE studio_id = ? AND state = 'open' AND assignee_id = ? AND due IS NOT NULL AND due >= ? AND due <= ?${inScope}`, [c.studioId, personId, today, week, ...scope])
  ]);
  const p = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const text = `Your week: ${p(done, 'task')} done, ${p(proposals, 'proposal')} from the assistant to review, ${p(late, 'task')} of yours late, ${p(dueSoon, 'task')} due in the next 7 days.`;
  return { since, done, proposals, late, dueSoon, text };
}
