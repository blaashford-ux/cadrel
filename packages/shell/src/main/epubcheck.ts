/**
 * EPUBCheck, the standard EPUB validator, for Preflight. It is the copy that ships with the app (a jar and a trimmed Java runtime in the app's
 * resources, the same one Write runs on export); failing that, a jar named by EPUBCHECK_JAR with the Java on the path. When there is none Preflight
 * still runs its own checks and says EPUBCheck did not run, and why: that is never the same as it having found nothing.
 */
import { epubcheckFindings, type Finding } from '@cadrel/kernel';
import { locateEpubCheck, runEpubCheck } from '@cadrel/write/electron/export/epubcheck';

export type EpubcheckOutcome = { status: 'used'; findings: Finding[]; version?: string } | { status: 'not installed'; why?: string } | { status: 'failed'; why: string };
export type EpubcheckRunner = (bytes: Uint8Array) => Promise<EpubcheckOutcome>;

export { epubcheckFindings };

let roots: string[] = [];
/** Where the app's resources are (the folder that holds `epubcheck/` and `jre/`). Set once at start-up. */
export function setEpubcheckRoots(dirs: string[]): void {
  roots = dirs;
}

/** Whether EPUBCheck can be started on this computer. */
export const epubcheckInstalled = (): boolean => 'found' in locateEpubCheck(roots);

export const runEpubcheck: EpubcheckRunner = async (bytes) => {
  const at = locateEpubCheck(roots);
  if (!('found' in at)) return { status: 'not installed', why: at.reason };
  const r = await runEpubCheck(bytes, at.found);
  return r.status === 'ran' ? { status: 'used', findings: r.findings, version: r.version } : { status: 'failed', why: `EPUBCheck could not run: ${r.reason}` };
};
