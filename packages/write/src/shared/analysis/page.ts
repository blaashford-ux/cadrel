import { extractAnalysis } from './embed';
import { renderReportHtml } from './html';

/** A report file drawn as its page, for every place that shows one; null for any other text. */
export function reportPage(text: string): string | null {
  const report = extractAnalysis(text);
  return report ? renderReportHtml(report.analysis, report.meta) : null;
}
