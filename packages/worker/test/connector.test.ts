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
  const publishTree = async () => {
    const body = JSON.stringify({ projects: [{ id: 'pS', name: 'Dragon Rider', parentId: null, kind: 'Series' }, { id: 'pB1', name: 'Book 1', parentId: 'pS', kind: 'Book' }], links: [] });
    vi.setSystemTime(now);
    await worker.fetch(new Request('https://studio.test/v1/tree', { method: 'PUT', headers: await signRequest({ method: 'PUT', path: '/v1/tree', body, key: owner, now }), body }), env);
    now += 1;
  };
  /** A member who joined by invitation with a role, and the connector token they made. */
  const member = async (role: string, name: string) => {
    const key = await generateKeyPair();
    const invBody = JSON.stringify({ role, label: name });
    vi.setSystemTime(now);
    const inv = (await (await worker.fetch(new Request('https://studio.test/v1/invites', { method: 'POST', headers: await signRequest({ method: 'POST', path: '/v1/invites', body: invBody, key: owner, now }), body: invBody }), env)).json()) as { code: string };
    now += 1;
    const joinBody = JSON.stringify({ code: inv.code, name });
    vi.setSystemTime(now);
    await worker.fetch(new Request('https://studio.test/v1/join', { method: 'POST', headers: await signRequest({ method: 'POST', path: '/v1/join', body: joinBody, key, now }), body: joinBody }), env);
    now += 1;
    return { key, token: (await call(key, ['assistant', 'makeToken'], [name])).token as string };
  };
  return { owner, call, mcp, publishTree, member };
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
    expect(tools.body.result.tools.map((t: { name: string }) => t.name)).toEqual([
      'assistant_queue', 'assistant_claim', 'assistant_log', 'assistant_submit', 'assistant_fail',
      'finance_books', 'finance_royalties', 'finance_month_report', 'business_shares', 'business_credits',
      'marketing_figures', 'marketing_comp_sets', 'marketing_reports', 'marketing_report', 'marketing_decisions',
      'launch_plans', 'launch_outstanding', 'arc_status', 'launch_brief_read', 'launch_brief_draft',
      'launch_templates', 'launch_checklist_read', 'launch_template_save', 'launch_template_archive', 'launch_plan_item_add', 'launch_plan_add_checklist', 'launch_plan_item_update', 'launch_plan_item_remove',
      'preflight_checks', 'preflight_check_save', 'preflight_check_remove'
    ]);
    // beyond the queue, only the launch writing tools write, and the ones that retire something say so
    const writing = tools.body.result.tools.slice(5).filter((t: { annotations: { readOnlyHint: boolean } }) => !t.annotations.readOnlyHint).map((t: { name: string }) => t.name);
    expect(writing).toEqual(['launch_brief_draft', 'launch_template_save', 'launch_template_archive', 'launch_plan_item_add', 'launch_plan_add_checklist', 'launch_plan_item_update', 'launch_plan_item_remove', 'preflight_check_save', 'preflight_check_remove']);
    expect(tools.body.result.tools.filter((t: { annotations: { destructiveHint: boolean } }) => t.annotations.destructiveHint).map((t: { name: string }) => t.name)).toEqual(['launch_template_archive', 'launch_plan_item_remove', 'preflight_check_remove']);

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
    // anything but the queue's and the read tools is not there
    expect((await mcp(token, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'studio_projects', arguments: {} } })).body.error.code).toBe(-32602);
  });

  it('reads Finance and Marketing as the token’s person: royalties by book and month, shares, figures', async () => {
    const { owner, call, mcp } = await studio();
    const month = (m: string, usd: number, ebook: number, print: number, kenp: number, units: number) => ({
      month: m,
      report: { from: m, to: m, totals: { usd, ebook, print, kenp, units, freeUnits: 0, pages: 100, estimated: 0, pending: 0 }, months: [{ month: m, usd, ebook, print, kenp, units, freeUnits: 0, pages: 100, state: 'final' }], books: [{ asin: 'B000000001', title: 'Anthology One', usd }] }
    });
    await call(owner, ['finance', 'publish'], [{ asin: 'B000000001', title: 'Anthology One', months: [month('2026-01', 120.5, 100, 20.25, 0.25, 40), month('2026-03', 80, 60, 15, 5, 25)] }]);
    await call(owner, ['marketing', 'publish'], [[{ asin: 'B000000001', capturedAt: '2026-02-01T10:00:00Z', title: 'Anthology One', price: 4.99, rank: 1200, ratings: 30, ratingAvg: 4.5 }]]);
    const { token } = await call(owner, ['assistant', 'makeToken'], ['Duet']);
    const tool = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await mcp(token, { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } });
      return { isError: !!r.body.result.isError, text: r.body.result.content[0].text as string, json: () => JSON.parse(r.body.result.content[0].text) };
    };

    expect((await tool('finance_books')).json().books).toEqual([expect.objectContaining({ asin: 'B000000001', title: 'Anthology One', months: ['2026-01', '2026-03'] })]);
    const roy = (await tool('finance_royalties', { from: '2026-01', to: '2026-03' })).json();
    expect(roy.rows.map((r: { month: string; royalties_usd: number; ebook_usd: number; print_usd: number }) => [r.month, r.royalties_usd, r.ebook_usd, r.print_usd])).toEqual([['2026-01', 120.5, 100, 20.25], ['2026-03', 80, 60, 15]]);
    expect(roy.totals_by_book.B000000001.royalties_usd).toBe(200.5);
    expect(roy.months_not_published).toEqual({ B000000001: ['2026-02'] });
    expect((await tool('finance_royalties', { asin: 'b000000001', from: '2026-03' })).json().rows).toHaveLength(1);
    expect((await tool('finance_month_report', { asin: 'B000000001', month: '2026-03' })).json().totals.usd).toBe(80);
    expect((await tool('finance_month_report', { asin: 'B000000001', month: '2026-02' })).isError).toBe(true);
    expect((await tool('finance_royalties', { from: 'January' })).isError).toBe(true);
    // royalty reads are logged, as they are in the app
    const reads = await call(owner, ['people', 'audit'], [{ action: 'read.royalties' }]);
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every((r: { target: string }) => r.target === 'B000000001')).toBe(true);

    const figs = (await tool('marketing_figures', { asin: 'B000000001' })).json().figures;
    expect(figs).toEqual([expect.objectContaining({ price: 4.99, rank: 1200 })]);
    expect((await tool('business_shares')).json().shares).toEqual([]);
    expect((await tool('business_shares', { subject_kind: 'book' })).isError).toBe(true);
    expect((await tool('marketing_comp_sets')).json().comp_sets).toEqual([]);
    expect((await tool('marketing_reports')).json().reports).toEqual([]);
    expect((await tool('marketing_report', { id: 'nope' })).isError).toBe(true);
    expect((await tool('marketing_decisions')).json().decisions).toEqual([]);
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

  it('serves the launch tools as the person: briefs are drafted as versions, and a role without launch.manage is refused', async () => {
    const { owner, call, mcp, publishTree, member } = await studio();
    await publishTree();
    const tool = async (token: string, name: string, args: Record<string, unknown> = {}) => {
      const r = await mcp(token, { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } });
      return { isError: !!r.body.result?.isError, text: (r.body.result?.content?.[0]?.text ?? '') as string, json: () => JSON.parse(r.body.result.content[0].text) };
    };
    const { token } = await call(owner, ['assistant', 'makeToken'], ['Duet']);
    expect((await tool(token, 'launch_plans')).json()).toEqual([]);
    const draft = (await tool(token, 'launch_brief_draft', { project: 'Dragon Rider / Book 1', title: 'Launch brief', body: 'Lead with the storm.' })).json();
    expect(draft).toMatchObject({ version: 1, comps: 0 });
    expect((await tool(token, 'launch_brief_draft', { project: 'Dragon Rider / Book 1', brief: draft.brief, body: 'Lead with the sea.', note: 'new angle' })).json().version).toBe(2);
    const read = (await tool(token, 'launch_brief_read', { brief: draft.brief })).json();
    expect([read.version, read.brief, read.earlier.map((v: { version: number }) => v.version)]).toEqual([2, 'Lead with the sea.', [1]]);
    // the call is audited as the assistant's
    const audit = (await call(owner, ['people', 'audit'], [{}])) as { action: string }[];
    expect(audit.filter((r) => r.action === 'assistant').length).toBeGreaterThanOrEqual(3);

    // an Author may use the assistant but not write a launch brief (launch.manage), and an unknown project is not found
    const ann = await member('author', 'Ann Author');
    expect((await tool(ann.token, 'launch_brief_draft', { project: 'pB1', title: 'T', body: 'B' })).isError).toBe(true);
    expect((await tool(token, 'launch_outstanding', { plan: 'nope' })).text).toContain('There is no plan');
  });

  it('shapes templates, checklists and Preflight checks as the person, and refuses a role that may not manage launches', async () => {
    const { owner, call, mcp, member, publishTree } = await studio();
    const tool = async (token: string, name: string, args: Record<string, unknown> = {}) => {
      const r = await mcp(token, { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } });
      return { isError: !!r.body.result?.isError, text: (r.body.result?.content?.[0]?.text ?? '') as string, json: () => JSON.parse(r.body.result.content[0].text) };
    };
    const { token } = await call(owner, ['assistant', 'makeToken'], ['Duet']);
    const CHECKLIST = '2 weeks before launch\n- Schedule preorder posts\n- Send the newsletter (optional)\nlaunch day\n- Post in the reader group';

    // a pasted checklist is read without saving, then saved as a new template and added to
    const read = (await tool(token, 'launch_checklist_read', { checklist: CHECKLIST })).json();
    expect(read.items.map((i: { title: string; daysFromRelease: number }) => [i.title, i.daysFromRelease])).toEqual([['Schedule preorder posts', -14], ['Send the newsletter', -14], ['Post in the reader group', 0]]);
    const made = (await tool(token, 'launch_template_save', { name: 'My launch', checklist: CHECKLIST })).json();
    expect([made.name, made.version, made.items.length]).toEqual(['My launch', 1, 3]);
    const added = (await tool(token, 'launch_template_save', { template: 'My launch', items: [{ title: 'Thank the readers', daysFromRelease: 3 }, { title: 'Post in the reader group', daysFromRelease: 0 }] })).json();
    expect([added.version, added.items.length, added.skippedBecauseTheyWereThere]).toEqual([2, 4, ['Post in the reader group']]);
    expect((await tool(token, 'launch_templates')).json().map((t: { name: string }) => t.name)).toEqual(expect.arrayContaining(['My launch']));
    expect((await tool(token, 'launch_template_archive', { template: 'My launch' })).json()).toEqual({ archived: 'My launch' });
    expect((await tool(token, 'launch_template_save', { template: 'My launch', items: [{ title: 'x', daysFromRelease: 0, needs: 'magic' }] })).isError).toBe(true);

    // a plan that exists takes new items, a changed one, a pasted checklist, and loses one
    await publishTree();
    const templates = (await tool(token, 'launch_templates')).json();
    const plan = await call(owner, ['launch', 'create'], [{ projectId: 'pB1', templateId: templates.find((t: { name: string }) => t.name === 'Ebook launch').id, releaseDate: '2027-03-01' }]);
    const item = (await tool(token, 'launch_plan_item_add', { plan: plan.plan.id, item: { title: 'Ask for blurbs', daysFromRelease: -30, key: 'blurbs' } })).json();
    expect(item.added).toMatchObject({ key: 'blurbs', daysFromRelease: -30, needs: 'nothing' });
    expect((await tool(token, 'launch_plan_item_update', { plan: plan.plan.id, item: 'blurbs', daysFromRelease: -21, needs: 'sign_off', signOff: 'Blurbs in' })).json().item).toMatchObject({ daysFromRelease: -21, needs: 'sign_off (Blurbs in)' });
    const more = (await tool(token, 'launch_plan_add_checklist', { plan: plan.plan.id, checklist: '2 weeks before launch\n- Ask for blurbs\n- Book the newsletter slot' })).json();
    expect([more.added, more.skippedBecauseThePlanHadThem]).toEqual([['Book the newsletter slot'], ['Ask for blurbs']]);
    expect((await tool(token, 'launch_plan_item_remove', { plan: plan.plan.id, item: 'blurbs' })).json().removed).toBe('blurbs');

    // Preflight: the shipped checks are there, one is changed in place, a new one is added and then removed
    const checks = (await tool(token, 'preflight_checks')).json();
    expect(checks.length).toBeGreaterThan(0);
    const shipped = checks.find((c: { kind: string }) => c.kind === 'link');
    const off = (await tool(token, 'preflight_check_save', { check: shipped.key, on: false })).json();
    expect([off.id, off.on]).toEqual([shipped.id, false]);
    const mine = (await tool(token, 'preflight_check_save', { name: 'Has a blurb', kind: 'catalogue_field', field: 'blurb', grade: 'warning' })).json();
    expect([mine.kind, mine.field, mine.grade]).toEqual(['catalogue_field', 'blurb', 'warning']);
    expect((await tool(token, 'preflight_check_save', { name: 'No kind' })).isError).toBe(true);
    expect((await tool(token, 'preflight_check_remove', { check: 'Has a blurb' })).json()).toEqual({ removed: 'Has a blurb' });
    expect((await tool(token, 'preflight_check_remove', { check: 'Has a blurb' })).isError).toBe(true);

    // an Author may use the assistant and read the checks, but changing them needs launch.manage
    const ann = await member('author', 'Ann Author');
    expect((await tool(ann.token, 'preflight_checks')).isError).toBe(false);
    expect((await tool(ann.token, 'preflight_check_save', { check: shipped.key, on: true })).isError).toBe(true);
    expect((await tool(ann.token, 'launch_template_save', { name: 'Hers', checklist: CHECKLIST })).isError).toBe(true);
    expect((await tool(ann.token, 'launch_template_archive', { template: 'Ebook launch' })).isError).toBe(true);
  });
});
