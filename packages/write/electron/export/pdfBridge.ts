/**
 * Makes the print PDF for a process that has no Chromium (the AI server). The layout code stays in the Cadrel app: the server sends the
 * assembled book as JSON and gets the PDF back, so the Format page and the assistant get the same file from the same code.
 *
 * Two ways in, tried in this order:
 *   1. the app is running: it listens on a local socket (named pipe on Windows) that only this user can open, so only one layout runs at a time;
 *   2. the app is closed: it is started with `--format-export <request.json>`, no window, and writes `<request>.result.json` next to the request.
 */
import { createHash } from 'node:crypto';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BookBuild } from '../../src/shared/export/assemble';

export interface PdfOut {
  bytes: Uint8Array;
  pages: number;
  gutter: number;
  warnings: string[];
}
export type BuildFn = (book: BookBuild, say: (m: string) => void) => Promise<PdfOut>;
export interface PreviewOut {
  images: Uint8Array[];
  pages: number;
}
export type PreviewFn = (book: BookBuild, pages: number[]) => Promise<PreviewOut>;
/** What the app can be asked to lay out. */
export interface Handlers {
  pdf: BuildFn;
  preview?: PreviewFn;
}
type Request = { op: 'pdf'; book: BookBuild } | { op: 'preview'; book: BookBuild; pages: number[] };
export interface Launch {
  command: string;
  args: string[];
}

interface Wire {
  ok: boolean;
  error?: string;
  images?: string[];
  bytes?: string;
  pages?: number;
  gutter?: number;
  warnings?: string[];
}
const toWire = (r: PdfOut): Wire => ({ ok: true, bytes: Buffer.from(r.bytes).toString('base64'), pages: r.pages, gutter: r.gutter, warnings: r.warnings });
const fromWire = (w: Wire): PdfOut => {
  if (!w.ok) throw new Error(w.error || 'The print PDF was not made.');
  return { bytes: new Uint8Array(Buffer.from(w.bytes ?? '', 'base64')), pages: w.pages ?? 0, gutter: w.gutter ?? 0, warnings: w.warnings ?? [] };
};
const previewToWire = (r: PreviewOut): Wire => ({ ok: true, images: r.images.map((i) => Buffer.from(i).toString('base64')), pages: r.pages });
const previewFromWire = (w: Wire): PreviewOut => {
  if (!w.ok) throw new Error(w.error || 'The preview was not made.');
  return { images: (w.images ?? []).map((i) => new Uint8Array(Buffer.from(i, 'base64'))), pages: w.pages ?? 0 };
};
async function answer(h: Handlers, text: string): Promise<Wire> {
  try {
    const req = JSON.parse(text) as Request;
    if (req.op === 'preview') {
      if (!h.preview) throw new Error('This version of Cadrel cannot make page previews.');
      return previewToWire(await h.preview(req.book, req.pages));
    }
    return toWire(await h.pdf(req.book, () => undefined));
  } catch (e) {
    return fail(e);
  }
}
const fail = (e: unknown): Wire => ({ ok: false, error: e instanceof Error ? e.message : String(e) });

/** Where the running app listens: a named pipe on Windows, else a socket file in a private folder. */
export function socketPathFor(dataDir: string): string {
  const id = createHash('sha256').update(path.resolve(dataDir)).digest('hex').slice(0, 16);
  if (process.platform === 'win32') return `\\\\.\\pipe\\cadrel-pdf-${id}`;
  return path.join(os.tmpdir(), `cadrel-pdf-${id}.sock`); // short: a socket path is limited to about 100 characters
}

/** Serves PDF requests until closed. One at a time: a second waits for the first. */
export async function servePdf(socketPath: string, handlers: BuildFn | Handlers): Promise<{ close(): void }> {
  if (process.platform !== 'win32') await fsp.rm(socketPath, { force: true });
  const h: Handlers = typeof handlers === 'function' ? { pdf: handlers } : handlers;
  let tail: Promise<unknown> = Promise.resolve();
  const server = net.createServer({ allowHalfOpen: true }, (sock) => {
    let text = '';
    sock.setEncoding('utf8');
    sock.on('data', (d) => (text += d));
    sock.on('end', () => {
      tail = tail.then(async () => {
        sock.end(JSON.stringify(await answer(h, text)));
      });
    });
    sock.on('error', () => undefined);
  });
  await new Promise<void>((res, rej) => (server.once('error', rej), server.listen(socketPath, res)));
  if (process.platform !== 'win32') await fsp.chmod(socketPath, 0o600).catch(() => undefined);
  return { close: () => void server.close() };
}

/** Asks the running app. Rejects with code 'unreachable' when nothing is listening (the app is closed). */
function ask(socketPath: string, req: Request): Promise<Wire> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(socketPath);
    let text = '';
    sock.setEncoding('utf8');
    sock.on('connect', () => sock.end(JSON.stringify(req)));
    sock.on('data', (d) => (text += d));
    sock.on('end', () => {
      try {
        resolve(JSON.parse(text) as Wire);
      } catch (e) {
        reject(e);
      }
    });
    sock.on('error', (e) => reject(Object.assign(new Error('The Cadrel app is not running.'), { code: 'unreachable', cause: e })));
  });
}
export const requestViaSocket = async (socketPath: string, book: BookBuild): Promise<PdfOut> => fromWire(await ask(socketPath, { op: 'pdf', book }));

/** Runs the app headless for one request. `timeoutMs` stops a hung start. */
async function launchAsk(launch: Launch, request: Request, timeoutMs = 10 * 60_000): Promise<Wire> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cadrel-pdf-'));
  const file = path.join(dir, 'request.json');
  const res = `${file}.result.json`;
  try {
    await fsp.writeFile(file, JSON.stringify(request));
    await new Promise<void>((resolve, reject) => {
      const child = spawn(launch.command, [...launch.args, '--format-export', file], { stdio: 'ignore', windowsHide: true });
      const timer = setTimeout(() => (child.kill(), reject(new Error('The Cadrel app took too long to make the PDF.'))), timeoutMs);
      child.on('error', (e) => (clearTimeout(timer), reject(new Error(`The Cadrel app could not be started to make the PDF (${e.message}).`))));
      child.on('exit', () => (clearTimeout(timer), resolve()));
    });
    try {
      return JSON.parse(await fsp.readFile(res, 'utf8')) as Wire;
    } catch {
      throw new Error('The Cadrel app started but did not return a result.');
    }
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export const requestViaLaunch = async (launch: Launch, book: BookBuild, timeoutMs?: number): Promise<PdfOut> => fromWire(await launchAsk(launch, { op: 'pdf', book }, timeoutMs));

/** The headless side: reads the request, builds, writes the result next to it. */
export async function runHeadlessRequest(requestFile: string, handlers: BuildFn | Handlers): Promise<void> {
  const h: Handlers = typeof handlers === 'function' ? { pdf: handlers } : handlers;
  let wire: Wire;
  try {
    wire = await answer(h, await fsp.readFile(requestFile, 'utf8'));
  } catch (e) {
    wire = fail(e);
  }
  await fsp.writeFile(`${requestFile}.result.json`, JSON.stringify(wire));
}

/** What the AI server uses to reach the app's layout: the running app if there is one, else a headless start. */
export function appLayout(o: { socketPath: string; launch?: Launch }): { pdf: BuildFn; preview: PreviewFn } {
  const run = async (req: Request): Promise<Wire> => {
    try {
      return await ask(o.socketPath, req);
    } catch (e) {
      if ((e as { code?: string }).code !== 'unreachable') throw e;
      if (!o.launch) throw new Error('The Cadrel app is closed and cannot be started from here. Open Cadrel, or make the print PDF from its Format page.');
      return launchAsk(o.launch, req);
    }
  };
  return { pdf: async (book) => fromWire(await run({ op: 'pdf', book })), preview: async (book, pages) => previewFromWire(await run({ op: 'preview', book, pages })) };
}
export const pdfClient = (o: { socketPath: string; launch?: Launch }): BuildFn => appLayout(o).pdf;
