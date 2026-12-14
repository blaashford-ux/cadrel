import type { DocxReport, ImportItem } from './importDocx';

/**
 * The import report (TYPESETTING-SPEC-PLAN.md, T4): what the importer found in a Word file, what it did about each doubtful thing, what it
 * carried over in another form, what it left out, and the word check. Saved beside the imported file so the choices can be looked at later.
 */
export function renderImportReport(report: DocxReport, meta: { source: string; generated: string; decisions?: Record<string, boolean> }): string {
  const use = (i: ImportItem) => meta.decisions?.[i.id] ?? i.accept;
  const q = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const row = (i: ImportItem) => {
    const done = i.byStyle ? 'by the style' : use(i) ? (i.kind === 'demote' ? 'made ordinary text' : i.kind === 'chapter' ? 'made a chapter' : 'made a scene break') : 'left as text';
    return `| ${i.para} | ${i.confidence} | ${q(i.text)} | ${q(i.evidence)} | ${done} |`;
  };
  const table = (items: ImportItem[]) => (items.length ? ['| Paragraph | Confidence | Text | Evidence | What was done |', '| --- | --- | --- | --- | --- |', ...items.map(row)].join('\n') : '_None found._');
  const w = report.words;
  const lines: string[] = [
    `# Import report: ${meta.source}`,
    '',
    `Imported ${meta.generated}. ${report.chapters} chapter${report.chapters === 1 ? '' : 's'}, ${report.sceneBreaks} scene break${report.sceneBreaks === 1 ? '' : 's'}, from ${report.paragraphs.toLocaleString()} paragraphs and tables.`,
    '',
    '## Word check',
    '',
    w.match
      ? `The Word file has ${w.source.toLocaleString()} words and the imported text has ${w.imported.toLocaleString()}. Nothing was lost.`
      : `**The counts differ.** The Word file has ${w.source.toLocaleString()} words and the imported text has ${w.imported.toLocaleString()} (${w.imported > w.source ? 'more' : 'fewer'} by ${Math.abs(w.imported - w.source).toLocaleString()}). Look for text that did not come across.`,
    '',
    '## Chapters',
    '',
    table(report.items.filter((i) => i.kind === 'chapter')),
    '',
    '## Scene breaks',
    '',
    table(report.items.filter((i) => i.kind === 'scene')),
    ''
  ];
  const demotes = report.items.filter((i) => i.kind === 'demote');
  if (demotes.length) lines.push('## Headings that look misused', '', table(demotes), '');
  if (report.carried.length) lines.push('## Carried over', '', ...report.carried.map((n) => `- **${n.what}** (${n.count}): ${n.detail}`), '');
  if (report.skipped.length) lines.push('## Not imported', '', ...report.skipped.map((n) => `- **${n.what}** (${n.count}): ${n.detail}`), '');
  if (report.blank) lines.push(`${report.blank.toLocaleString()} blank paragraph${report.blank === 1 ? ' was' : 's were'} spacing only and were dropped.`, '');
  return lines.join('\n');
}
