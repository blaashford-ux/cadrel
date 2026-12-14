/**
 * Which of an export's files are print editions the Studio should hear about, and under what key (docs/FORMAT-PLAN.md, F7). The key is the book's
 * project folder and the manuscript's path inside it ("Dragon Rider/Book Four.md"), so it is the same whichever computer exported it.
 */
import path from 'node:path';
import type { ExportOutput } from '../src/shared/api';

export interface MadePrintEdition {
  editionId: string;
  name: string;
  pages: number;
  spec: NonNullable<ExportOutput['spec']>;
  madeAt: string;
}

export function printEditionsToPublish(file: string, projectDir: string | null, outputs: ExportOutput[], madeAt: string): { bookKey: string; made: MadePrintEdition[] } | null {
  if (!projectDir) return null;
  const made = outputs.filter((o): o is ExportOutput & { spec: NonNullable<ExportOutput['spec']>; pages: number } => !!o.spec && !!o.pages);
  if (made.length === 0) return null;
  const bookKey = `${path.basename(projectDir)}/${path.relative(projectDir, file).split(path.sep).join('/')}`;
  return { bookKey, made: made.map((o) => ({ editionId: o.editionId ?? 'pdf', name: o.edition ?? 'Print PDF', pages: o.pages, spec: o.spec, madeAt })) };
}
