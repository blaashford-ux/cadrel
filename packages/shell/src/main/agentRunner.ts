/**
 * The built-in assistant runner (docs/OVERHAUL-PLAN.md section 6, step 6): the Claude Agent SDK on this computer, with the person's own Anthropic
 * API key, for a job nobody else picked up. It is given no tools of its own (no files, no shell, no web): only the job's brief, which carries the
 * text of the files it reads, and three tools of Cadrel's that log, submit the proposal, or say why it could not. The model is the SDK's default
 * unless the person chose one on the Assistants page.
 *
 * The SDK is loaded only when a job runs, so the app starts without it.
 */
import { z } from 'zod';
import { ASSISTANT_SKILLS, JOB_LIMITS, MANUSCRIPT, type JobNote } from '@cadrel/kernel';
import type { RunHere } from './assistantRunner';

export interface AgentRunnerOptions {
  apiKey: string;
  /** The person's choice of model; empty for the SDK's default. */
  model?: string;
  /** Identifies the app to the API (User-Agent). */
  clientApp: string;
  /** Turns before it gives up. */
  maxTurns?: number;
}

const SYSTEM = [
  'You are the assistant on a book-production team in Cadrel. You have been given one task. Everything you need is in the brief: the task, the',
  'skill to use, and the text of the files it reads. Do the work to the standard of a professional in that role.',
  'Report progress now and then with cadrel_log (one short line each). When you are done, call cadrel_submit once with a summary for the person',
  'who will review it and, for each file you propose, its full text (only the paths in may_write, or a path under Assistant/). If the work cannot',
  'be done from what you have (a file it needs is missing or empty), call cadrel_fail and say what is missing. Do not ask questions: nobody is',
  'there to answer them.',
  'An editing task (the brief has leave_notes) is not a document: put what you find in cadrel_submit’s notes, where each note names its manuscript',
  'file and quotes the exact words it is about, copied from that file’s text in the brief (never a “## Chapter” heading line). Cadrel puts them',
  'in the author’s notes panel in Write, beside the text. Use a comment for a point and a suggestion (inside one paragraph) for a rewording. If',
  'some notes are refused, fix their quotes and submit again.'
].join(' ');

/** Makes the built-in runner. Throws when the SDK cannot be loaded. */
export function agentRunner(o: AgentRunnerOptions): RunHere {
  return async (_job, brief, tools, signal) => {
    const sdk = await import('@anthropic-ai/claude-agent-sdk');
    const text = (s: string) => ({ content: [{ type: 'text' as const, text: s }] });
    let done = false;
    const server = sdk.createSdkMcpServer({
      name: 'cadrel',
      tools: [
        sdk.tool('cadrel_log', 'A short line of progress for the person watching the task.', { text: z.string().max(480) }, async ({ text: t }) => (await tools.log(t), text('Logged.'))),
        sdk.tool(
          'cadrel_submit',
          'Submit the result for review: a summary, and the full text of each proposed file, or for an editing task the notes on the manuscript.',
          {
            summary: z.string(),
            files: z.array(z.object({ path: z.string(), text: z.string() })).optional(),
            notes: z
              .array(
                z.object({
                  file: z.string().describe('The manuscript file, as named in the brief (after “manuscript: ”).'),
                  kind: z.enum(['comment', 'suggestion']),
                  quote: z.string().max(JOB_LIMITS.quote).describe('The exact words the note is about, copied from the manuscript text.'),
                  body: z.string().max(JOB_LIMITS.noteBody).optional().describe('The point (comments), or why (suggestions).'),
                  replacement: z.string().max(JOB_LIMITS.replacement).optional().describe('Suggestions: the text that replaces the quote.'),
                  fence: z.object({ name: z.enum(['stats', 'system', 'notice', 'texts', 'letter', 'handwritten', 'verse']), arg: z.string().optional() }).optional().describe('A suggestion that turns the quoted paragraphs into a book element (replacement is its text).'),
                  category: z.string().optional(),
                  chapter: z.number().int().min(0).optional(),
                  before: z.string().optional(),
                  after: z.string().optional()
                })
              )
              .max(JOB_LIMITS.notes)
              .optional()
          },
          async ({ summary, files, notes }) => {
            try {
              await tools.submit({ summary, files: files ?? [], ...(notes ? { notes: notes as JobNote[] } : {}) });
              done = true;
              return text('Submitted for review. You are done.');
            } catch (e) {
              return { isError: true, content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }] };
            }
          }
        ),
        sdk.tool('cadrel_fail', 'Say the task cannot be done, and why.', { reason: z.string().max(480) }, async ({ reason }) => {
          await tools.fail(reason);
          done = true;
          return text('Recorded. You are done.');
        })
      ]
    });
    const abort = new AbortController();
    signal.addEventListener('abort', () => abort.abort(), { once: true });
    const q = sdk.query({
      prompt: `Here is the task.\n\n${JSON.stringify(brief, null, 2)}`,
      options: {
        systemPrompt: SYSTEM,
        tools: [],
        mcpServers: { cadrel: server },
        allowedTools: ['mcp__cadrel__cadrel_log', 'mcp__cadrel__cadrel_submit', 'mcp__cadrel__cadrel_fail'],
        permissionMode: 'dontAsk',
        settingSources: [],
        persistSession: false,
        maxTurns: o.maxTurns ?? 30,
        abortController: abort,
        ...(o.model ? { model: o.model } : {}),
        env: { ...process.env, ANTHROPIC_API_KEY: o.apiKey, CLAUDE_AGENT_SDK_CLIENT_APP: o.clientApp }
      }
    });
    let said = 0;
    for await (const m of q) {
      if (done) continue;
      if (m.type === 'assistant' && said < 20) {
        for (const b of m.message.content) {
          if (b.type === 'text' && b.text.trim()) {
            said++;
            await tools.log(b.text.trim().split('\n')[0]!.slice(0, 200));
          }
        }
      } else if (m.type === 'result' && m.subtype !== 'success' && !done) {
        await tools.fail(`The assistant here stopped (${m.subtype.replace(/_/g, ' ')}).`);
        done = true;
      }
    }
  };
}

/**
 * A stand-in for tests (CADREL_FAKE_ASSISTANT), calling no model: proposes a short file for each path the job may write, or for an editing skill
 * leaves a comment on the opening words of each chapter.
 */
export const fakeRunner: RunHere = async (job, _brief, tools) => {
  await tools.log('Reading the files.');
  if (ASSISTANT_SKILLS[job.skill]?.notes) {
    const notes: JobNote[] = [];
    for (const i of job.inputs ?? []) {
      if (!i.path.startsWith(`${MANUSCRIPT}/`)) continue;
      const file = i.path.slice(MANUSCRIPT.length + 1);
      let chapter = -1;
      let noted = -1;
      for (const line of i.text.split('\n')) {
        const h = /^## Chapter (\d+): /.exec(line);
        if (h) chapter = Number(h[1]);
        else if (line.trim() && chapter !== noted) {
          noted = chapter;
          notes.push({ file, kind: 'comment', quote: line.trim().split(/\s+/).slice(0, 5).join(' '), body: `The test assistant’s note on chapter ${chapter}.`, category: 'test', chapter });
        }
      }
    }
    await tools.submit({ summary: `Done: ${job.taskTitle}. ${notes.length} notes in Write.`, files: [], notes });
    return;
  }
  const files = job.writes.map((path) => ({ path, text: `# ${job.taskTitle}\n\nProposed by the test assistant from ${(job.inputs ?? []).map((i) => i.path).join(', ') || 'no files'}.\n` }));
  await tools.submit({ summary: `Done: ${job.taskTitle}.`, files });
};
