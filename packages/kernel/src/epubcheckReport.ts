/**
 * EPUBCheck's JSON report as Preflight findings (docs/FORMAT-PLAN.md, F7). Pure: the process that runs EPUBCheck is in Write (the bundled one) and in
 * the Cadrel shell (an installed one); both turn its `--json` output into findings here, so a message reads the same wherever it was found.
 */
import type { Finding, Grade } from './preflight';

const GRADE: Record<string, Grade> = { FATAL: 'error', ERROR: 'error', WARNING: 'warning', USAGE: 'suggestion', INFO: 'suggestion' };

/** The report's messages, each with the rule it came from; the same message in the same place is listed once. */
export function epubcheckFindings(report: unknown): Finding[] {
  const msgs = ((report as { messages?: unknown[] })?.messages ?? []) as { ID?: string; severity?: string; message?: string; locations?: { path?: string; line?: number }[] }[];
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const m of msgs) {
    const grade = GRADE[String(m.severity).toUpperCase()];
    if (!grade || !m.message) continue;
    const loc = m.locations?.[0];
    const location = loc?.path ? `${loc.path}${loc.line && loc.line > 0 ? `:${loc.line}` : ''}` : '';
    const key = `${m.ID}|${location}|${m.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ruleId: `epubcheck.${m.ID ?? 'message'}`, grade, what: m.message, location, measured: m.ID ?? '', expected: 'no message from epubcheck' });
  }
  return out;
}

/** The version of EPUBCheck that made the report, or ''. */
export function epubcheckVersion(report: unknown): string {
  const v = (report as { checker?: { checkerVersion?: unknown } })?.checker?.checkerVersion;
  return typeof v === 'string' ? v : '';
}
