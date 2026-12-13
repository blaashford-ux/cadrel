/**
 * The assistant queue (docs/OVERHAUL-PLAN.md section 6, step 6) on Cadrel's MCP server: the tools a runner uses to take a task, log, and send the
 * result back for review (defined once in the kernel, `assistantTools.ts`, and served the same by the Studio's Worker for Claude Duet), a
 * `cadrel://assistant/queue` resource that the server says has changed whenever new work is ready (the ping a Cowork session or any subscribed client
 * hears), and a prompt that runs the queue.
 */
import { McpServer, type RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ASSISTANT_INSTRUCTIONS, ASSISTANT_TOOLS, JOB_LIMITS, NOTE_SCHEMA, RUNNERS, WorkError, getProject, runAssistantTool, type AssistantToolApi, type Runner } from '@cadrel/kernel';
import { PermissionDenied, type StudioService } from '@cadrel/service';
import type { Studio } from '@cadrel/studio';
import type { McpModule } from '../server.js';

export { ASSISTANT_INSTRUCTIONS };
export const QUEUE_URI = 'cadrel://assistant/queue';

export interface AssistantToolOptions {
  service: StudioService;
  personId: string;
  studio: Studio;
  /** How often to look for newly ready work, to ping the client (ms). 0 turns the ping off. */
  pollMs?: number;
}

const reply = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] });
const failure = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });

/** The same input shapes as ASSISTANT_TOOLS' schemas, for the SDK. */
const SHAPES: Record<string, z.ZodRawShape> = {
  assistant_queue: {},
  assistant_claim: { job: z.string(), runner: z.enum(RUNNERS).optional() },
  assistant_log: { job: z.string(), text: z.string().max(500) },
  assistant_submit: {
    job: z.string(),
    summary: z.string(),
    files: z.array(z.object({ path: z.string(), text: z.string() })).optional(),
    notes: z
      .array(
        z.object({
          file: z.string().describe(NOTE_SCHEMA.properties.file.description),
          kind: z.enum(['comment', 'suggestion']).describe(NOTE_SCHEMA.properties.kind.description),
          quote: z.string().max(JOB_LIMITS.quote).describe(NOTE_SCHEMA.properties.quote.description),
          body: z.string().max(JOB_LIMITS.noteBody).optional().describe(NOTE_SCHEMA.properties.body.description),
          replacement: z.string().max(JOB_LIMITS.replacement).optional().describe(NOTE_SCHEMA.properties.replacement.description),
          category: z.string().optional(),
          chapter: z.number().int().min(0).optional(),
          before: z.string().optional(),
          after: z.string().optional()
        })
      )
      .max(JOB_LIMITS.notes)
      .optional()
      .describe('For an editing task: the notes on the manuscript, which Cadrel puts in Write’s notes panel.')
  },
  assistant_fail: { job: z.string(), reason: z.string().max(500) }
};

/** Which runner a client is, from its name: Cowork says so; anything else is an AI app. */
export function runnerOf(clientName: string | undefined): Runner {
  const n = (clientName ?? '').toLowerCase();
  return n.includes('cowork') ? 'cowork' : n.includes('duet') ? 'duet' : 'mcp';
}

export function toolApi(service: StudioService, personId: string, studio: Studio): AssistantToolApi {
  const as = () => service.as(personId);
  return {
    jobs: (f) => as().assistant.jobs(f),
    job: (id, inputs) => as().assistant.job(id, inputs),
    claim: (id, runner) => as().assistant.claim(id, runner),
    log: (id, text) => as().assistant.log(id, text),
    submit: (id, result) => as().assistant.submit(id, result),
    fail: (id, reason) => as().assistant.fail(id, reason),
    task: (id) => as().work.task(id),
    projectName: async (id) => {
      const { tree } = await studio.read();
      const p = getProject(tree, id);
      if (!p) return null;
      const parent = p.parentId ? getProject(tree, p.parentId) : null;
      return parent ? `${parent.name} › ${p.name}` : p.name;
    }
  };
}

export function assistantModule(o: AssistantToolOptions): McpModule {
  return { id: 'assistant', title: 'The assistant queue (tasks given to the assistant)', instructions: ASSISTANT_INSTRUCTIONS, prompts: true, register: (server) => registerAssistantTools(server, o) };
}

export function registerAssistantTools(server: McpServer, o: AssistantToolOptions): RegisteredTool[] {
  const api = toolApi(o.service, o.personId, o.studio);
  const runner = () => runnerOf(server.server.getClientVersion()?.name);
  const tools: RegisteredTool[] = [];
  for (const def of ASSISTANT_TOOLS) {
    tools.push(
      server.registerTool(
        def.name,
        { title: def.title, description: def.description, inputSchema: SHAPES[def.name]!, annotations: def.readOnly ? { readOnlyHint: true, openWorldHint: false } : { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
        async (args: Record<string, unknown>) => {
          try {
            return reply(await runAssistantTool(api, def.name, args ?? {}, runner()));
          } catch (e) {
            if (e instanceof PermissionDenied || e instanceof WorkError) return failure(e.message);
            if (e instanceof Error && /^(That |There is|Only |Say |The |Another |Someone|This |A )/.test(e.message)) return failure(e.message);
            throw e;
          }
        }
      )
    );
  }

  server.registerResource('assistant-queue', QUEUE_URI, { title: 'Tasks waiting for the assistant', description: 'The tasks ready for the assistant to take. Cadrel says this has changed when new work is ready.', mimeType: 'application/json' }, async () => {
    const ready = await api.jobs({ ready: true }).catch(() => []);
    return { contents: [{ uri: QUEUE_URI, mimeType: 'application/json', text: JSON.stringify({ ready: ready.map((j) => ({ job: j.id, task: j.taskTitle, skill: j.skill })) }, null, 2) }] };
  });

  server.registerPrompt('run_assistant_queue', { title: 'Do the tasks Cadrel gave the assistant', description: 'Takes each ready task in turn, does it with its skill, and sends the result back for review.' }, () => ({
    messages: [{
      role: 'user' as const,
      content: {
        type: 'text' as const,
        text: 'Run Cadrel’s assistant queue. Call assistant_queue. For each ready task, oldest first: assistant_claim it, do it with the skill it names (read the files it gives, or read them with Cadrel’s writing tools), write short progress lines with assistant_log, and assistant_submit a summary with the full text of each proposed file. If a task cannot be done, assistant_fail it with the reason. Stop when the queue is empty and say what you sent for review.'
      }
    }]
  }));

  // The ping: when work becomes ready that was not ready before, tell the client the queue changed.
  const every = o.pollMs ?? 30_000;
  if (every > 0) {
    let seen = new Set<string>();
    let first = true;
    const look = async () => {
      if (!server.isConnected()) return;
      const ready = await api.jobs({ ready: true }).catch(() => null);
      if (!ready) return;
      const now = new Set(ready.map((j) => j.id));
      const fresh = [...now].some((id) => !seen.has(id));
      seen = now;
      if (fresh && !first) await server.server.sendResourceUpdated({ uri: QUEUE_URI }).catch(() => undefined);
      first = false;
    };
    const timer = setInterval(() => void look(), every);
    timer.unref?.();
    void look();
    const before = server.server.onclose;
    server.server.onclose = () => {
      clearInterval(timer);
      before?.();
    };
  }
  return tools;
}
