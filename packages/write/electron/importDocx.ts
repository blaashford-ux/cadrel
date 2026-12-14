import { promises as fsp } from 'node:fs';
import path from 'node:path';
import type { DocxReview, DocxReviewResult, ImportDocxResult, ImportProgress } from '../src/shared/api';
import { importDocxAsync, type DocxImport } from '../src/shared/importDocx';
import { renderImportReport } from '../src/shared/importReport';
import { createFile } from './fsops';

/** How long a read may take before its progress is worth showing (the app's rule is 300 ms). */
const SHOW_AFTER_MS = 250;

type Report = (p: ImportProgress) => void;

/** Reads a file, reporting progress only when the read is slow. */
async function read(src: string, index: number, total: number, onProgress: Report | undefined, imageDir?: string, decisions?: Record<string, boolean>): Promise<DocxImport> {
  const started = Date.now();
  const name = path.basename(src);
  const bytes = new Uint8Array(await fsp.readFile(src));
  return importDocxAsync(bytes, { imageDir, decisions }, (fraction) => {
    if (onProgress && (Date.now() - started > SHOW_AFTER_MS || fraction === 1)) onProgress({ name, index, total, fraction });
  });
}

const exists = (p: string) => fsp.access(p).then(() => true, () => false);

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Reads each Word file without writing anything and says what needs a decision. */
export async function reviewDocxFiles(sources: string[], onProgress?: Report): Promise<DocxReviewResult> {
  const result: DocxReviewResult = { files: [], failed: [] };
  for (const [i, src] of sources.entries()) {
    try {
      const { report } = await read(src, i + 1, sources.length, onProgress);
      const needs = (it: (typeof report.items)[number]) => !it.byStyle && (it.confidence !== 'high' || it.kind === 'demote');
      const review: DocxReview = {
        file: src,
        name: path.basename(src),
        chapters: report.chapters,
        sceneBreaks: report.sceneBreaks,
        sure: report.items.filter((it) => !needs(it)).length,
        ask: report.items.filter(needs),
        words: report.words,
        carried: report.carried,
        skipped: report.skipped
      };
      result.files.push(review);
    } catch (e) {
      result.failed.push(`${path.basename(src)}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return result;
}

/**
 * Converts each .docx to a Markdown file of the same name in `dir` (a taken name gets " (2)", " (3)" …), with its pictures in a folder
 * beside it and an import report. `decisions` (source path → item id → use it) settles the doubtful items; an item not listed uses its default.
 */
export async function importDocxFiles(dir: string, sources: string[], decisions: Record<string, Record<string, boolean>> = {}, onProgress?: Report): Promise<ImportDocxResult> {
  const result: ImportDocxResult = { created: [], failed: [], reports: [], summaries: [] };
  for (const [i, src] of sources.entries()) {
    const base = path.basename(src, path.extname(src));
    try {
      let stem = base;
      for (let n = 2; n < 50 && ((await exists(path.join(dir, `${stem}.md`))) || (await exists(path.join(dir, `${stem} images`)))); n++) stem = `${base} (${n})`;
      const imageDir = `${stem} images`;
      const imp = await read(src, i + 1, sources.length, onProgress, imageDir, decisions[src]);
      if (imp.media.length) {
        await fsp.mkdir(path.join(dir, imageDir), { recursive: true });
        for (const m of imp.media) await fsp.writeFile(path.join(dir, imageDir, m.name), m.bytes);
      }
      const created = await createUnique(dir, stem, imp.markdown);
      result.created.push(created);
      const reportText = renderImportReport(imp.report, { source: path.basename(src), generated: today(), decisions: decisions[src] });
      result.reports!.push(await createUnique(dir, `${path.basename(created, '.md')} - Import report`, reportText));
      const w = imp.report.words;
      result.summaries!.push(`${path.basename(src)}: ${imp.report.chapters} chapters, ${imp.report.sceneBreaks} scene breaks${w.match ? '' : `; the word counts differ (${w.source} in the Word file, ${w.imported} imported)`}`);
    } catch (e) {
      result.failed.push(`${path.basename(src)}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return result;
}

async function createUnique(dir: string, name: string, content: string): Promise<string> {
  for (let n = 1; ; n++) {
    try {
      return await createFile(dir, n === 1 ? name : `${name} (${n})`, content);
    } catch (e) {
      if (n < 50 && /already exists/.test(String(e instanceof Error ? e.message : e))) continue;
      throw e;
    }
  }
}
