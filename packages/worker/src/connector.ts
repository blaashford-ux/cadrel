/**
 * The assistant queue as a remote MCP connector (docs/OVERHAUL-PLAN.md section 6, step 6), for Claude Duet and any other remote MCP client.
 *
 *   POST /mcp   JSON-RPC 2.0 (MCP's streamable HTTP, stateless, JSON answers), with  Authorization: Bearer cadrel_…
 *
 * The token is one a person made in Cadrel (Assistants → Claude Duet); only its hash is kept here (decision 12: a per-person token, not OAuth, for
 * now). Every call runs as that person through the same service as the app, so their role, the Studio's assistant policy and confidential Series all
 * apply. Served: the assistant queue's tools, and read-only tools for Finance and Marketing (royalties by book and month, revenue shares, store
 * figures, comps, saved reports). Nothing can be changed through the read tools, and nothing else of the Studio is reachable.
 */
import { ASSISTANT_INSTRUCTIONS, ASSISTANT_TOOLS, STUDIO_READ_INSTRUCTIONS, STUDIO_READ_TOOLS, STUDIO_READ_TOOL_NAMES, STUDIO_WORKER_REVISION, WorkError, getPerson, getProject, personForToken, runAssistantTool, runStudioReadTool, type AssistantToolApi, type StudioReadApi } from '@cadrel/kernel';
import { PermissionDenied } from '@cadrel/service';
import { ensureRecords, readTree, serviceFor, type RecordsEnv } from './records';
import { STUDIO_INSTRUCTIONS, STUDIO_TOOLS, isStudioTool, runStudioTool } from './studioTools';

export const CONNECTOR_PATH = '/mcp';
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_BODY = 1_000_000;

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });

type RpcRequest = { jsonrpc?: string; id?: string | number | null; method?: unknown; params?: unknown };
const result = (id: RpcRequest['id'], value: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result: value });
const error = (id: RpcRequest['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

export async function connectorRoute(request: Request, env: RecordsEnv, now = Date.now()): Promise<Response> {
  if (request.method !== 'POST') return json(error(null, -32000, 'This connector answers POST only.'), 405, { allow: 'POST' });
  // A page in a browser must not be able to use a token it has seen.
  if (request.headers.get('origin')) return json(error(null, -32000, 'Requests from web pages are not accepted.'), 403);
  const auth = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  const challenge = { 'www-authenticate': 'Bearer realm="Cadrel assistant", error="invalid_token"' };
  if (!auth) return json(error(null, -32001, 'A connector token from Cadrel is needed (Assistants → Claude Duet).'), 401, challenge);

  await ensureRecords(env, now);
  const { service, db } = serviceFor(env, now);
  const iso = new Date(now).toISOString();
  const personId = await personForToken(db, { studioId: env.STUDIO_ID, now: iso }, auth);
  const person = personId ? await getPerson(db, { studioId: env.STUDIO_ID }, personId).catch(() => null) : null;
  if (!personId || !person || person.deactivatedAt) return json(error(null, -32001, 'That token is not valid any more. Make a new one in Cadrel.'), 401, challenge);

  const text = await request.text();
  if (text.length > MAX_BODY) return json(error(null, -32600, 'The request is too large.'), 413);
  let body: RpcRequest | RpcRequest[];
  try {
    body = JSON.parse(text) as RpcRequest | RpcRequest[];
  } catch {
    return json(error(null, -32700, 'The request was not JSON.'), 400);
  }

  const as = service.as(personId);
  const api: AssistantToolApi = {
    jobs: (f) => as.assistant.jobs(f),
    job: (id, inputs) => as.assistant.job(id, inputs),
    claim: (id, runner) => as.assistant.claim(id, runner),
    log: (id, t) => as.assistant.log(id, t),
    submit: (id, r) => as.assistant.submit(id, r),
    fail: (id, r) => as.assistant.fail(id, r),
    task: (id) => as.work.task(id),
    projectName: async (id) => {
      const tree = await readTree(db);
      const p = getProject(tree, id);
      const parent = p?.parentId ? getProject(tree, p.parentId) : null;
      return p ? (parent ? `${parent.name} › ${p.name}` : p.name) : null;
    }
  };

  const read: StudioReadApi = {
    check: () => as.assistant.check(),
    financeBooks: () => as.finance.books(),
    financeBook: (asin) => as.finance.book(asin),
    shares: (f) => as.business.shares(f),
    credits: (f) => as.business.credits(f),
    figures: (f) => as.marketing.figures(f),
    compSets: () => as.marketing.compSets(),
    reports: (f) => as.marketing.reports(f),
    report: (id) => as.marketing.report(id),
    decisions: (f) => as.marketing.decisions(f)
  };

  const one = async (r: RpcRequest): Promise<object | null> => {
    const notification = r.id === undefined;
    const method = typeof r.method === 'string' ? r.method : '';
    const params = (r.params && typeof r.params === 'object' ? r.params : {}) as Record<string, unknown>;
    try {
      switch (method) {
        case 'initialize': {
          const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : PROTOCOLS[0]!;
          return result(r.id, {
            protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'cadrel-assistant', version: String(STUDIO_WORKER_REVISION) },
            instructions: `${ASSISTANT_INSTRUCTIONS} ${STUDIO_READ_INSTRUCTIONS} ${STUDIO_INSTRUCTIONS}`
          });
        }
        case 'ping':
          return notification ? null : result(r.id, {});
        case 'tools/list':
          return result(r.id, { tools: [...ASSISTANT_TOOLS, ...STUDIO_READ_TOOLS, ...STUDIO_TOOLS].map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: { readOnlyHint: t.readOnly, destructiveHint: !!(t as { destructive?: boolean }).destructive, openWorldHint: false } })) });
        case 'tools/call': {
          const name = typeof params.name === 'string' ? params.name : '';
          if (!ASSISTANT_TOOLS.some((t) => t.name === name) && !STUDIO_READ_TOOL_NAMES.has(name) && !isStudioTool(name)) return error(r.id, -32602, `There is no tool called ${name}.`);
          const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>;
          try {
            const value = isStudioTool(name) ? await runStudioTool({ as, personId, tree: () => readTree(db), agent: 'Claude Duet' }, name, args) : STUDIO_READ_TOOL_NAMES.has(name) ? await runStudioReadTool(read, name, args) : await runAssistantTool(api, name, args, 'duet');
            return result(r.id, { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
          } catch (e) {
            // A refusal or a mistake the AI can correct is a tool result it reads; anything else is a fault.
            if (e instanceof PermissionDenied || e instanceof WorkError || e instanceof Error) return result(r.id, { isError: true, content: [{ type: 'text', text: e.message }] });
            throw e;
          }
        }
        default:
          if (notification) return null; // notifications/initialized and the like need no answer
          return error(r.id, -32601, `This connector does not do ${method || 'that'}.`);
      }
    } catch {
      return notification ? null : error(r.id, -32603, 'The Studio could not do that.');
    }
  };

  if (Array.isArray(body)) {
    const out = (await Promise.all(body.slice(0, 20).map(one))).filter((x): x is object => !!x);
    return out.length ? json(out) : new Response(null, { status: 202 });
  }
  const out = await one(body);
  return out ? json(out) : new Response(null, { status: 202 });
}
