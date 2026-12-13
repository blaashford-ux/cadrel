/**
 * The assistant queue's tools (docs/OVERHAUL-PLAN.md section 6, step 6), defined once and served twice: by Cadrel's MCP server on the person's
 * computer (Cowork, Claude Desktop, Claude Code, any MCP client) and by the Studio's own Worker as a remote MCP connector (Claude Duet). Plain JSON
 * schemas and handlers over the service's `assistant` calls, so neither side needs the other's libraries.
 */
import { ASSISTANT_SKILLS, MANUSCRIPT, RUNNERS, type AssistantJob, type Runner } from './assistant';
import type { TaskRecord } from './work';

/** What the tools need of the service, acting as the person. */
export interface AssistantToolApi {
  jobs(f: { ready?: boolean; status?: AssistantJob['status'][] }): Promise<AssistantJob[]>;
  job(id: string, inputs?: boolean): Promise<AssistantJob | null>;
  claim(id: string, runner: Runner): Promise<AssistantJob>;
  log(id: string, text: string): Promise<AssistantJob>;
  submit(id: string, result: unknown): Promise<AssistantJob>;
  fail(id: string, reason: string): Promise<AssistantJob>;
  task(id: string): Promise<TaskRecord | null>;
  /** A project's name and its Series' name, where known. */
  projectName?(id: string): Promise<string | null>;
}

export interface AssistantToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  readOnly: boolean;
}

export const ASSISTANT_INSTRUCTIONS =
  'Cadrel gives the assistant tasks the way it gives them to a person. assistant_queue lists the tasks waiting for the assistant; take one with assistant_claim, ' +
  'which returns everything to do it: the skill to use, the task and what the person asked, the Series or Book, the files to read (their text when the computer ' +
  'that holds them has added it) and the files you may propose. Write progress to assistant_log as you go. When done, assistant_submit a short summary and the ' +
  'full proposed text of each file; nothing is written to the person’s files until they accept it in Cadrel. If you cannot finish, assistant_fail with the reason. ' +
  'Work one task at a time and never claim a task you will not finish now.';

const job = { type: 'string', description: 'The job id from assistant_queue.' };
export const ASSISTANT_TOOLS: AssistantToolDef[] = [
  {
    name: 'assistant_queue', title: 'Tasks waiting for the assistant', readOnly: true,
    description: 'Lists the tasks given to the assistant that are ready to start (they wait on nothing), oldest first, each with its skill and Series or Book. Also lists those under way and waiting for review.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'assistant_claim', title: 'Take a task', readOnly: false,
    description: 'Takes a ready task so no other runner does it, and returns how to do it: skill, brief, files to read with their text where available, and files you may propose. The task shows as In progress in Cadrel.',
    inputSchema: { type: 'object', properties: { job, runner: { type: 'string', enum: [...RUNNERS], description: 'Who is running it: cowork, duet, here (Cadrel) or mcp (any other AI app).' } }, required: ['job'], additionalProperties: false }
  },
  {
    name: 'assistant_log', title: 'Write to the task’s log', readOnly: false,
    description: 'Adds a short line to the live log the person sees on the task (what you are reading, what you found). Only for a task you claimed.',
    inputSchema: { type: 'object', properties: { job, text: { type: 'string', maxLength: 500 } }, required: ['job', 'text'], additionalProperties: false }
  },
  {
    name: 'assistant_submit', title: 'Send the result for review', readOnly: false,
    description: 'Sends the result back as a proposal: a summary for the person and the full proposed text of each file (only the files the job may write, or anything under Assistant/). The task moves to In review with the person; nothing is applied until they accept it.',
    inputSchema: {
      type: 'object',
      properties: {
        job,
        summary: { type: 'string', description: 'What you did and what the person should look at.' },
        files: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, text: { type: 'string' } }, required: ['path', 'text'], additionalProperties: false } }
      },
      required: ['job', 'summary'], additionalProperties: false
    }
  },
  {
    name: 'assistant_fail', title: 'Give the task back', readOnly: false,
    description: 'Gives a claimed task back when it cannot be finished (say why: a missing outline, too little text). The person is told and can queue it again.',
    inputSchema: { type: 'object', properties: { job, reason: { type: 'string', maxLength: 500 } }, required: ['job', 'reason'], additionalProperties: false }
  }
];

const brief = (j: AssistantJob) => ({ job: j.id, task: j.taskTitle, skill: j.skill, project_id: j.projectId, status: j.status, ...(j.ready ? {} : { waiting_on: j.waitingOn }), requested_at: j.requestedAt });

/** How to do one job: everything a runner needs, in one answer. */
export async function jobBrief(api: AssistantToolApi, j: AssistantJob): Promise<Record<string, unknown>> {
  const skill = ASSISTANT_SKILLS[j.skill] ?? ASSISTANT_SKILLS.general!;
  const task = await api.task(j.taskId).catch(() => null);
  const project = (await api.projectName?.(j.projectId).catch(() => null)) ?? null;
  const inputs = j.inputs ?? [];
  return {
    job: j.id,
    task: { title: j.taskTitle, description: task?.notes ?? '', due: task?.due ?? null },
    project: { id: j.projectId, name: project },
    skill: { id: skill.id, name: skill.name, does: skill.does, use: skill.uses === 'none' ? null : `Use the “${skill.uses}” skill if you have it.` },
    brief: j.brief || null,
    reads: j.reads.map((p) => ({ path: p === MANUSCRIPT ? 'the manuscript (its chapters, in order)' : p, ...(inputs.some((i) => i.path === p) ? {} : { text_available: false }) })),
    files: inputs.map((i) => ({ path: i.path === MANUSCRIPT ? 'manuscript' : i.path, text: i.text, ...(i.truncated ? { truncated: true } : {}) })),
    may_write: [...j.writes, 'anything under Assistant/'],
    how: inputs.length
      ? 'The text of the files is here. Do the work, then assistant_submit the summary and each proposed file in full.'
      : 'The files’ text has not been added yet. If you have Cadrel’s writing tools, read them there (the Book’s folder); otherwise assistant_fail saying the files are not available.',
    attempts: j.attempts
  };
}

/** Runs one tool. Returns the JSON answer, or throws an Error whose message is meant for the AI. */
export async function runAssistantTool(api: AssistantToolApi, name: string, args: Record<string, unknown>, defaultRunner: Runner): Promise<unknown> {
  const id = typeof args.job === 'string' ? args.job : '';
  switch (name) {
    case 'assistant_queue': {
      const [ready, live] = await Promise.all([api.jobs({ ready: true }), api.jobs({ status: ['claimed', 'submitted'] })]);
      return { ready: ready.map(brief), under_way: live.filter((j) => j.status === 'claimed').map((j) => ({ ...brief(j), runner: j.runner })), waiting_for_review: live.filter((j) => j.status === 'submitted').length };
    }
    case 'assistant_claim': {
      const runner = (RUNNERS as readonly string[]).includes(String(args.runner)) ? (args.runner as Runner) : defaultRunner;
      return jobBrief(api, await api.claim(id, runner));
    }
    case 'assistant_log':
      return { ok: true, lines: (await api.log(id, String(args.text ?? ''))).log.length };
    case 'assistant_submit': {
      const j = await api.submit(id, { summary: args.summary, files: args.files ?? [] });
      return { ok: true, status: j.status, message: 'Sent for review. The person sees it in Cadrel as In review.' };
    }
    case 'assistant_fail':
      return { ok: true, status: (await api.fail(id, String(args.reason ?? ''))).status };
    default:
      throw new Error(`There is no tool called ${name}.`);
  }
}
