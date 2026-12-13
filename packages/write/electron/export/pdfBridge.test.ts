import { describe, expect, it } from 'vitest';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appLayout, pdfClient, requestViaSocket, runHeadlessRequest, servePdf } from './pdfBridge';
import type { BookBuild } from '../../src/shared/export/assemble';

const book = { meta: { title: 'T' } } as unknown as BookBuild;
const out = { bytes: new Uint8Array([37, 80, 68, 70, 0, 255]), pages: 12, gutter: 0.4, warnings: ['w'] };

describe('print PDF bridge', () => {
  it('serves a running app and returns the same bytes', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pdfb-'));
    const sock = process.platform === 'win32' ? `\\\\.\\pipe\\pdfb-${Date.now()}` : path.join(dir, 's.sock');
    let seen = '';
    const s = await servePdf(sock, async (b) => ((seen = b.meta.title), out));
    try {
      const r = await pdfClient({ socketPath: sock })(book, () => undefined);
      expect(seen).toBe('T');
      expect([...r.bytes]).toEqual([...out.bytes]);
      expect(r.pages).toBe(12);
      expect(r.warnings).toEqual(['w']);
    } finally {
      s.close();
    }
  });
  it('reports a build failure as an error', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pdfb-'));
    const sock = process.platform === 'win32' ? `\\\\.\\pipe\\pdfb2-${Date.now()}` : path.join(dir, 's.sock');
    const s = await servePdf(sock, async () => { throw new Error('no fonts'); });
    try {
      await expect(requestViaSocket(sock, book)).rejects.toThrow('no fonts');
    } finally {
      s.close();
    }
  });
  it('asks the running app for page images', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pdfb-'));
    const sock = process.platform === 'win32' ? `\\\\.\\pipe\\pdfb3-${Date.now()}` : path.join(dir, 's.sock');
    let asked: number[] = [];
    const s = await servePdf(sock, { pdf: async () => out, preview: async (_b, pages) => ((asked = pages), { images: [new Uint8Array([137, 80]), new Uint8Array([1])], pages: 40 }) });
    try {
      const r = await appLayout({ socketPath: sock }).preview(book, [1, 5]);
      expect(asked).toEqual([1, 5]);
      expect(r.pages).toBe(40);
      expect([...r.images[0]!]).toEqual([137, 80]);
    } finally {
      s.close();
    }
  });
  it('says so when the app is closed and cannot be started', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pdfb-'));
    await expect(pdfClient({ socketPath: path.join(dir, 'none.sock') })(book, () => undefined)).rejects.toThrow(/closed/);
  });
  it('starts the app headless when it is closed, and reads its result', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pdfb-'));
    // a stand-in "app": node running the headless handler
    const script = path.join(dir, 'fake.mjs');
    await fsp.writeFile(script, `import fs from 'node:fs';const f=process.argv[process.argv.indexOf('--format-export')+1];const b=JSON.parse(fs.readFileSync(f,'utf8'));fs.writeFileSync(f+'.result.json',JSON.stringify({ok:true,bytes:Buffer.from(b.book.meta.title).toString('base64'),pages:3,gutter:0.1,warnings:[]}));`);
    const r = await pdfClient({ socketPath: path.join(dir, 'none.sock'), launch: { command: process.execPath, args: [script] } })(book, () => undefined);
    expect(Buffer.from(r.bytes).toString()).toBe('T');
    expect(r.pages).toBe(3);
  });
  it('the headless handler writes an error result when the build fails', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'pdfb-'));
    const f = path.join(dir, 'request.json');
    await fsp.writeFile(f, JSON.stringify(book));
    await runHeadlessRequest(f, async () => { throw new Error('boom'); });
    expect(JSON.parse(await fsp.readFile(`${f}.result.json`, 'utf8'))).toEqual({ ok: false, error: 'boom' });
  });
});
