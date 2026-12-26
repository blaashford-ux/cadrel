import type { Analysis } from './analyze';

export interface ReportMeta {
  source: string;
  generated: string;
  /** A mark of the manuscript's text as it was read, to say later whether it has changed. */
  of?: string;
}

/** A short mark of a text: the same text always gives the same one. */
export function textMark(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return `${text.length}:${(h >>> 0).toString(36)}`;
}

const MARK = 'cadrel-analysis v1';
// across lines too: an editor that wraps long lines must not turn the report back into plain text
const RE = /<!--\s*cadrel-analysis v1\s+(\{[\s\S]*?\})\s*-->/;

/**
 * The analysis results as a one-line HTML comment for the end of the Markdown report. The report viewer reads it back,
 * so the Markdown stays the only file (it syncs and edits like any other). `<`, `>` and `--` are escaped so the
 * comment is always well formed, and being a single tag-shaped line it adds nothing to the word count.
 */
export function embedAnalysis(a: Analysis, meta: ReportMeta): string {
  const json = JSON.stringify({ meta, analysis: a })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/--/g, '-\\u002d');
  return `\n<!-- ${MARK} ${json} -->\n`;
}

/** The analysis stored in a report, or null for any other text. */
export function extractAnalysis(text: string): { meta: ReportMeta; analysis: Analysis } | null {
  if (!text.includes(MARK)) return null;
  const m = RE.exec(text);
  if (!m) return null;
  try {
    // the data is written on one line, so any line break in it was added by wrapping
    const data = JSON.parse(m[1]!.replace(/\r?\n/g, ' '));
    const a = data?.analysis;
    if (!a || !Array.isArray(a.chapters) || !a.totals || typeof a.totals.words !== 'number' || !a.readability || !a.sentenceLengths) return null;
    return { meta: { source: String(data.meta?.source ?? ''), generated: String(data.meta?.generated ?? ''), ...(typeof data.meta?.of === 'string' ? { of: data.meta.of } : {}) }, analysis: a as Analysis };
  } catch {
    return null;
  }
}
