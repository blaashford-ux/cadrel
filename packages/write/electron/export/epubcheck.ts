/**
 * EPUBCheck, the standard EPUB validator, bundled with the app (docs/FORMAT-PLAN.md, F7). It is a Java program, so the installer carries a jlink-trimmed
 * Java runtime beside the jar (`assets/jre`, `assets/epubcheck`; built by `npm run build:epubcheck`). It runs in a child process with a time limit and
 * its `--json` report becomes findings. Nothing here throws: when EPUBCheck is missing, or does not finish, the outcome says why and the export still
 * succeeds; nothing downstream may read "did not run" as "passed".
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { epubcheckFindings, epubcheckVersion, type Finding } from '@cadrel/kernel';

export type EpubCheckOutcome =
  | { status: 'ran'; version: string; findings: Finding[] }
  | { status: 'not run'; reason: string };

export interface EpubCheckInstall {
  java: string;
  jar: string;
  /** Where it was found, for the message when it fails: 'bundled' or 'on this computer'. */
  source: 'bundled' | 'installed';
}

const exe = process.platform === 'win32' ? 'java.exe' : 'java';

/**
 * Where EPUBCheck is: the bundled copy under one of `roots` (each holds `epubcheck/epubcheck.jar` and `jre/bin/java`), else a jar named by
 * EPUBCHECK_JAR with the Java on the path. Null, with the reason, when neither is there.
 */
export function locateEpubCheck(roots: string[], env: NodeJS.ProcessEnv = process.env, exists: (p: string) => boolean = existsSync): { found: EpubCheckInstall } | { reason: string } {
  for (const r of roots) {
    const jar = path.join(r, 'epubcheck', 'epubcheck.jar');
    const java = path.join(r, 'jre', 'bin', exe);
    if (exists(jar) && exists(java)) return { found: { java, jar, source: 'bundled' } };
  }
  if (env.EPUBCHECK_JAR && exists(env.EPUBCHECK_JAR)) return { found: { java: 'java', jar: env.EPUBCHECK_JAR, source: 'installed' } };
  const partial = roots.find((r) => exists(path.join(r, 'epubcheck', 'epubcheck.jar')));
  return { reason: partial ? 'the bundled Java runtime is missing' : 'EPUBCheck is not bundled with this build (run npm run build:epubcheck) and EPUBCHECK_JAR is not set' };
}

export interface RunOptions {
  timeoutMs?: number;
  /** For tests. */
  spawnFn?: typeof spawn;
}

/** Runs EPUBCheck over an EPUB's bytes. */
export async function runEpubCheck(bytes: Uint8Array, install: EpubCheckInstall, opts: RunOptions = {}): Promise<EpubCheckOutcome> {
  const dir = mkdtempSync(path.join(tmpdir(), 'cadrel-epubcheck-'));
  try {
    const file = path.join(dir, 'book.epub');
    const json = path.join(dir, 'report.json');
    writeFileSync(file, bytes);
    const result = await new Promise<{ code: number | null; error?: string; timedOut?: boolean; stderr: string }>((resolve) => {
      let stderr = '';
      let done = false;
      const finish = (r: { code: number | null; error?: string; timedOut?: boolean }) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve({ ...r, stderr });
      };
      const p = (opts.spawnFn ?? spawn)(install.java, ['-jar', install.jar, file, '--json', json], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      const timer = setTimeout(() => {
        p.kill();
        finish({ code: null, timedOut: true });
      }, opts.timeoutMs ?? 120_000);
      p.stderr?.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-600)));
      p.on('error', (e) => finish({ code: null, error: e.message }));
      p.on('exit', (code) => finish({ code }));
    });
    if (result.timedOut) return { status: 'not run', reason: `it did not finish in ${Math.round((opts.timeoutMs ?? 120_000) / 1000)} seconds` };
    if (result.error) return { status: 'not run', reason: `it could not be started (${result.error})` };
    if (!existsSync(json)) return { status: 'not run', reason: `it stopped with code ${result.code ?? '?'} and no report${result.stderr.trim() ? `: ${result.stderr.trim().split('\n').pop()}` : ''}` };
    const report = JSON.parse(readFileSync(json, 'utf8')) as unknown;
    return { status: 'ran', version: epubcheckVersion(report), findings: epubcheckFindings(report) };
  } catch (e) {
    return { status: 'not run', reason: e instanceof Error ? e.message : String(e) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
