import { useMemo } from 'react';
import { extractAnalysis } from '../shared/analysis/embed';
import { renderReportHtml } from '../shared/analysis/html';

/** An analysis report drawn, wherever a file is read. It is for reading: nothing here edits the file. */
export function ReportFrame({ text }: { text: string }) {
  const html = useMemo(() => {
    const r = extractAnalysis(text);
    return r ? renderReportHtml(r.analysis, r.meta) : null;
  }, [text]);
  return html === null ? null : <iframe className="report-frame" title="Text analysis report" sandbox="allow-same-origin" srcDoc={html} style={{ width: '100%', minHeight: 420, border: 0 }} />;
}
