// The format tools served by the composed server: they register beside the writing tools without a name clash, name unknown profiles with
// the candidates, refuse IngramSpark with the in-app wording, and make an EPUB from a real project in one call.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nodeFs } from '@cadrel/write/electron/nodeFs';
import { createProject, updateMeta } from '@cadrel/write/electron/projects';
import { defaultTemplates } from '@cadrel/write/src/shared/projects';
import { createCadrelServer, writeModule } from '../src/index.js';
import { vi } from 'vitest';

vi.setConfig({ testTimeout: 60_000 }); // the export now runs the real EPUBCheck (a JVM start per EPUB)
import { formatModule } from '../src/modules/format.js';

const FONTS = path.resolve(__dirname, '../../write/assets/fonts');
let dir: string;
let root: string;
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadrel-format-mcp-'));
  root = path.join(dir, 'root');
  fs.mkdirSync(root);
  fs.mkdirSync(path.join(dir, 'data'));
  const p = await createProject(root, 'Saga Book 1', defaultTemplates().find((t) => t.id === 'blank')!, {});
  fs.writeFileSync(path.join(p.path, 'The Lost King.md'), '# Chapter 1: One\n\n"Hi," she said.\n\n# Chapter 2: Two\n\nBye.\n');
  await updateMeta(p.path, { manuscripts: ['The Lost King.md'] });
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

async function connect() {
  const server = createCadrelServer({ version: '9.9.9', modules: [writeModule({ fs: nodeFs, root }), formatModule({ root, dataDir: path.join(dir, 'data'), fontsDir: FONTS })] });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'claude-ai', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { type: string; text?: string }[] };
    const text = r.content.find((c) => c.type === 'text')?.text ?? '';
    return { isError: !!r.isError, text, json: () => JSON.parse(text) };
  };
  return { client, call };
}

describe('the format tools', () => {
  it('sit beside the writing tools, each name once, with instructions that say how to read a request', async () => {
    const { client } = await connect();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of ['format_options', 'format_status', 'format_apply', 'format_set', 'format_preview', 'format_export', 'format_store_links', 'format_boxset', 'format_boxset_export', 'format_undo', 'format_cleanup', 'format_review', 'format_store_copy', 'format_lorem']) expect(names).toContain(n);
    expect(client.getInstructions()).toContain('using the LitRPG profile');
  });
  it('lists the profiles and refuses an unknown one with the real ones', async () => {
    const { call } = await connect();
    expect((await call('format_options')).json().profiles.map((p: { name: string }) => p.name)).toEqual(['LitRPG', 'Romance', 'Pulp', 'Classic']);
    const r = await call('format_apply', { book: 'The Lost King', profile: 'Nonesuch' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/There is no format profile “Nonesuch”.*LitRPG/);
  });
  it('makes an EPUB in one call that also applies a profile, says the print PDF needs the app, refuses IngramSpark, and undoes', async () => {
    const { call } = await connect();
    expect((await call('format_set', { book: 'The Lost King', fields: { title: 'The Lost King', author: 'A. Writer' } })).isError).toBe(false);
    // an override is for an edition's files: the Book's own pages are not touched, and only matter can be overridden
    expect((await call('format_override', { book: 'The Lost King', fields: { title: 'No' } })).isError).toBe(true);
    const r = (await call('format_export', { book: 'The Lost King', profile: 'litrpg', editions: ['kindle', 'pb-6x9', 'ingramspark'] })).json();
    const by = (k: string) => r.results.find((x: { kind: string }) => x.kind === k);
    expect(by('ebook').status).toMatch(/^made/);
    expect(fs.statSync(by('ebook').file).size).toBeGreaterThan(1000);
    expect(by('paperback').status).toBe('not made');
    expect(JSON.stringify(r.results)).toContain('IngramSpark');
    const applied = (await call('format_apply', { book: 'The Lost King', profile: 'Pulp' })).json();
    expect(applied.undo).toBeTruthy();
    expect((await call('format_undo', { book: 'The Lost King', undo: applied.undo })).isError).toBe(false);
    expect((await call('format_undo', { book: 'The Lost King', undo: 'nope' })).isError).toBe(true);
  });
  it('says plainly that page previews need the app when it is not reachable', async () => {
    const { call } = await connect();
    const r = await call('format_preview', { book: 'The Lost King' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/need the Cadrel app/);
  });
  it('says plainly that a Lorem Ipsum page count needs the app when the layout is not reachable, and keeps to the word limits', async () => {
    const { call } = await connect();
    const r = await call('format_lorem', { book: 'The Lost King', words: 80000 });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/page layout/);
    expect((await call('format_lorem', { book: 'The Lost King', words: 100 })).isError).toBe(true);
  });
  it('F8: cleanup finds the plain-line elements and changes nothing; the review needs the app; store copy lists the stores and checks a draft', async () => {
    const { call } = await connect();
    const file = path.join(root, 'Saga Book 1', 'The Lost King.md');
    const original = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, '# Chapter 1\n\n[Quest started: Find the key.]\n\nText.\n');
    const c = (await call('format_cleanup', { book: 'The Lost King' })).json();
    expect(c.found).toBe(1);
    expect(c.notes[0]).toMatchObject({ kind: 'suggestion', fence: { name: 'system' }, replacement: 'Quest started: Find the key.' });
    expect(fs.readFileSync(file, 'utf8')).toContain('[Quest started');
    const r = await call('format_review', { book: 'The Lost King' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/Cadrel app/);
    const sc = (await call('format_store_copy', { book: 'The Lost King', draft: '## Kobo\nShort.\n\n## Bookshop\nHi\n' })).json();
    expect(sc.limits_note).toMatch(/from memory/);
    expect(sc.check.map((x: { verdict: string }) => x.verdict)).toEqual(['fits', 'not a store']);
    fs.writeFileSync(file, original);
  });
});
