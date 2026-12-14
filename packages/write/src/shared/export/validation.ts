/**
 * How a validator's problem reads on the Export step, in Format's problem list and in a tool's answer (docs/FORMAT-PLAN.md, F7). Format's problem
 * fixes (`renderer/problemFixes.ts`) read these sentences, so the wording lives in one place.
 */
import type { ExportValidation, ValidationProblem } from '../api';

export const EPUBCHECK_NOT_RUN = 'EPUBCheck could not run';
export const SWITCHED_OFF_REASON = 'checking is switched off in this book’s settings';

/** What each problem reads as on the page and in a tool's answer; Format's problem fixes (`problemFixes.ts`) read these sentences. */
export function validationMessage(p: ValidationProblem): string {
  if (p.source === 'epubcheck') return p.chapter ? `EPUBCheck found a problem in “${p.chapter}”: ${p.what}` : `EPUBCheck found a problem${p.location ? ` in ${p.location}` : ''}: ${p.what}`;
  return p.location && p.source !== 'print' ? `${p.what} (${p.location})` : p.what;
}

/** The one line about EPUBCheck on an output: what it found, or that it did not run (which is never "passed"). */
export function epubcheckLine(v: ExportValidation): string | null {
  const e = v.epubcheck;
  if (e.status === 'not applicable') return null;
  if (e.status === 'not run' && e.reason === SWITCHED_OFF_REASON) return 'Checking is switched off in this book’s settings, so this file has not been checked.';
  if (e.status === 'not run') return `${EPUBCHECK_NOT_RUN}: ${e.reason}. The export is made, but it has not been checked.`;
  if (e.errors === 0 && e.warnings === 0) return `EPUBCheck ${e.version}: no errors or warnings.`;
  return `EPUBCheck ${e.version}: ${e.errors} error${e.errors === 1 ? '' : 's'}, ${e.warnings} warning${e.warnings === 1 ? '' : 's'}.`;
}
