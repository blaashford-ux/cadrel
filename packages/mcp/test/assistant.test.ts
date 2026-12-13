// The assistant queue on the MCP server: a runner lists, claims (getting the brief and the files' text), logs and submits; the task arrives In
// review; the client is told when new work is ready; and the tools refuse what the person may not do.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ResourceUpdatedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { bootstrapStudio, type Ctx } from '@cadrel/kernel';
import { StudioService, dbAccess } from '@cadrel/service';
import { memoryStudioDb, type StudioDb } from '@cadrel/store';
import { Studio } from '@cadrel/studio';
import { assistantModule, capabilitiesOf, createCadrelServer, QUEUE_URI, runnerOf } from '../src/index.js';

const S = 'studio1';
const NOW = () => new Date('2026-11-20T10:00:00.000Z');
let db: StudioDb, svc: StudioService, studio: Studio, ana: ReturnType<StudioService['as']>, b1: string;

beforeEach(async () => {
  db = memoryStudioDb();
  await bootstrapStudio(db, { studioId: S, actor: 'ana', now: NOW().toISOString() } as Ctx, { id: 'ana', name: 'Ana' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadrel-assistant-mcp-'));
  studio = new Studio(path.join(dir, 'studio.json'));
  const series = (await studio.createProject({ name: 'Ember', kind: 'Series' })).id;
  b1 = (await studio.createProject({ name: 'Book One', kind: 'Book', parentId: series })).id;
  svc = new StudioService({ db, studioId: S, access: dbAccess(db, S), now: NOW, projects: async () => (await studio.read()).tree });
  ana = svc.as('ana');
});

async function connect(clientName = 'claude-cowork', pollMs = 0) {
  const server = createCadrelServer({ modules: [assistantModule({ service: svc, personId: 'ana', studio, pollMs })] });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: clientName, version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text?: string }[] };
    const text = r.content[0]?.text ?? '';
    return { isError: !!r.isError, text, json: () => JSON.parse(text) };
  };
  return { client, call, server };
}

describe('the assistant queue tools', () => {
  it('lists, claims with the brief and the files, logs, and submits: the task arrives In review', async () => {
    const t = await ana.work.createTask({ projectId: b1, title: 'Blurb', notes: 'Keep it under 150 words.' });
    const job = await ana.assistant.queue({ taskId: t.id, skill: 'outline-to-blurb' });
    await ana.assistant.attachInputs(job.id, [{ path: 'Outline.md', text: 'Act one: the storm.' }]);
    const { call } = await connect();
    const q = (await call('assistant_queue')).json();
    expect(q.ready.map((r: { task: string }) => r.task)).toEqual(['Blurb']);

    const claim = (await call('assistant_claim', { job: job.id })).json();
    expect(claim.task).toEqual({ title: 'Blurb', description: 'Keep it under 150 words.', due: null });
    expect(claim.project.name).toBe('Ember › Book One');
    expect(claim.skill.use).toMatch(/cadrel-outline-to-blurb/);
    expect(claim.files).toEqual([{ path: 'Outline.md', text: 'Act one: the storm.' }]);
    expect((await ana.assistant.job(job.id))!.runner).toBe('cowork');

    expect((await call('assistant_log', { job: job.id, text: 'Reading the outline.' })).isError).toBe(false);
    const wrong = await call('assistant_submit', { job: job.id, summary: 'x', files: [{ path: 'Chapters/01.md', text: 'no' }] });
    expect([wrong.isError, wrong.text]).toEqual([true, expect.stringMatching(/may not propose/)]);
    const sent = (await call('assistant_submit', { job: job.id, summary: 'A three-paragraph blurb.', files: [{ path: 'Marketing/Blurb.md', text: 'The storm came.' }] })).json();
    expect(sent.status).toBe('submitted');
    expect((await ana.work.task(t.id))!.status).toBe('in_review');
  });

  it('refuses to claim what waits on something, and a second claim', async () => {
    const draft = await ana.work.createTask({ projectId: b1, title: 'Draft' });
    const dev = await ana.work.createTask({ projectId: b1, title: 'Dev pass' });
    await ana.work.addDependency(dev.id, draft.id);
    const job = await ana.assistant.queue({ taskId: dev.id });
    const { call } = await connect('some-app');
    expect((await call('assistant_queue')).json().ready).toEqual([]);
    expect((await call('assistant_claim', { job: job.id })).text).toMatch(/waits on: Draft/);
    await ana.work.setStatus(draft.id, 'done');
    expect((await call('assistant_claim', { job: job.id })).isError).toBe(false);
    expect((await ana.assistant.job(job.id))!.runner).toBe('mcp');
    expect((await call('assistant_claim', { job: job.id })).isError).toBe(true);
    expect((await call('assistant_fail', { job: job.id, reason: 'No chapters yet.' })).json().status).toBe('failed');
  });

  it('tells the client when new work is ready, and advertises the queue as a resource with a prompt to run it', async () => {
    const { client } = await connect('claude-cowork', 20);
    const pinged = new Promise<string>((resolve) => client.setNotificationHandler(ResourceUpdatedNotificationSchema, (n) => resolve(n.params.uri)));
    await new Promise((r) => setTimeout(r, 40));
    const t = await ana.work.createTask({ projectId: b1, title: 'Keywords' });
    await ana.assistant.queue({ taskId: t.id });
    expect(await pinged).toBe(QUEUE_URI);
    const res = await client.readResource({ uri: QUEUE_URI });
    expect(JSON.parse((res.contents[0] as { text: string }).text).ready).toHaveLength(1);
    expect((await client.listPrompts()).prompts.map((p) => p.name)).toContain('run_assistant_queue');
    expect(capabilitiesOf([assistantModule({ service: svc, personId: 'ana', studio })])).toMatchObject({ resources: {}, prompts: {} });
  });

  it('names the runner from the client', () => {
    expect([runnerOf('Claude Cowork'), runnerOf('claude-duet'), runnerOf('claude-ai'), runnerOf(undefined)]).toEqual(['cowork', 'duet', 'mcp', 'mcp']);
  });
});
