// The assistant queue as a remote MCP connector on the Studio's Worker (Claude Duet): a per-person token made in Cadrel, JSON-RPC over POST, only the
// queue's tools, every call as that person; a revoked token or a web page is refused.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPair, signRequest, type KeyPair } from '@cadrel/kernel';
import worker, { type Env } from '../src/index';
import { fakeD1 } from './d1fake';

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

async function studio() {
  const owner = await generateKeyPair();
  const env: Env = { ENVIRONMENT: 'studio', DB: fakeD1(), FILES: { head: async () => null } as unknown as R2Bucket, STUDIO_ID: 'st1', OWNER_KEY: owner.publicKey };
  let now = 1_700_000_000_000;
  const call = async (key: KeyPair, path: string[], args: unknown[]) => {
    vi.setSystemTime(now);
    const text = JSON.stringify({ path, args });
    const headers = await signRequest({ method: 'POST', path: '/v1/call', body: text, key, now });
    now += 1;
    const r = await worker.fetch(new Request('https://studio.test/v1/call', { method: 'POST', headers, body: text }), env);
    return ((await r.json()) as { result: any }).result;
  };
  const mcp = async (token: string | null, body: unknown, headers: Record<string, string> = {}) => {
    vi.setSystemTime(now);
    now += 1;
    const r = await worker.fetch(new Request('https://studio.test/mcp', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify(body) }), env);
    return { status: r.status, body: r.status === 202 ? null : ((await r.json()) as any) };
  };
  return { owner, call, mcp };
}

describe('the assistant connector', () => {
  it('serves the queue to a token holder: initialize, list the tools, claim and submit as that person', async () => {
    const { owner, call, mcp } = await studio();
    const task = await call(owner, ['work', 'createTask'], [{ projectId: 'p1', title: 'Blurb' }]);
    const job = await call(owner, ['assistant', 'queue'], [{ taskId: task.id, skill: 'outline-to-blurb' }]);
    await call(owner, ['assistant', 'attachInputs'], [job.id, [{ path: 'Outline.md', text: 'The storm.' }]]);
    const { token } = await call(owner, ['assistant', 'makeToken'], ['Duet']);

    const init = await mcp(token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'duet', version: '1' } } });
    expect([init.status, init.body.result.protocolVersion, init.body.result.serverInfo.name]).toEqual([200, '2025-06-18', 'cadrel-assistant']);
    expect((await mcp(token, { jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    const tools = await mcp(token, { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(tools.body.result.tools.map((t: { name: string }) => t.name)).toEqual(['assistant_queue', 'assistant_claim', 'assistant_log', 'assistant_submit', 'assistant_fail']);

    const tool = async (name: string, args: Record<string, unknown>) => {
      const r = await mcp(token, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } });
      return { isError: !!r.body.result.isError, json: () => JSON.parse(r.body.result.content[0].text), text: r.body.result.content[0].text as string };
    };
    expect((await tool('assistant_queue', {})).json().ready.map((j: { task: string }) => j.task)).toEqual(['Blurb']);
    const claimed = (await tool('assistant_claim', { job: job.id })).json();
    expect(claimed.files).toEqual([{ path: 'Outline.md', text: 'The storm.' }]);
    expect((await call(owner, ['assistant', 'job'], [job.id])).runner).toBe('duet');
    expect((await tool('assistant_submit', { job: job.id, summary: 'A blurb.', files: [{ path: 'Marketing/Blurb.md', text: 'Storm.' }] })).json().status).toBe('submitted');
    expect((await call(owner, ['work', 'task'], [task.id])).status).toBe('in_review');
    // anything but the queue's tools is not there
    expect((await mcp(token, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'studio_projects', arguments: {} } })).body.error.code).toBe(-32602);
  });

  it('refuses no token, a wrong or revoked one, a web page, and a GET', async () => {
    const { owner, call, mcp } = await studio();
    const { token, record } = await call(owner, ['assistant', 'makeToken'], ['Duet']);
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
    expect((await mcp(null, ping)).status).toBe(401);
    expect((await mcp('cadrel_nope', ping)).status).toBe(401);
    expect((await mcp(token, ping, { origin: 'https://evil.test' })).status).toBe(403);
    expect((await mcp(token, ping)).status).toBe(200);
    await call(owner, ['assistant', 'revokeToken'], [record.id]);
    expect((await mcp(token, ping)).status).toBe(401);
    const get = await worker.fetch(new Request('https://studio.test/mcp'), { ENVIRONMENT: 'studio', DB: fakeD1(), FILES: {} as R2Bucket, STUDIO_ID: 'st1', OWNER_KEY: (await generateKeyPair()).publicKey });
    expect(get.status).toBe(405);
  });
});
