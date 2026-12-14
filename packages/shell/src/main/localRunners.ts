/**
 * Assistant skills that need no model: Format's pre-format cleanup is a deterministic scan of the manuscript source (FORMAT-PLAN.md, F8), so
 * Cadrel runs it itself, with no API key. It reads the Markdown as written (not the plain text a job carries, which has lost the headings) and
 * sends what it finds as notes, exactly as an AI runner would through `assistant_submit`.
 */
import { cleanupNotes, cleanupSummary, scanCleanup } from '@cadrel/write/src/shared/export/cleanup';
import type { AssistantFiles, RunHere } from './assistantRunner';

/** The skills Cadrel can run without a model. */
export const LOCAL_SKILLS = ['format-cleanup'] as const;
export const isLocalSkill = (skill: string): boolean => (LOCAL_SKILLS as readonly string[]).includes(skill);

export function localRunners(files: Pick<AssistantFiles, 'folders' | 'markdown'>): Record<string, RunHere> {
  return {
    'format-cleanup': async (job, _brief, tools) => {
      const [folder] = await files.folders(job.projectId);
      if (!folder || !files.markdown) return tools.fail('This has no Write folder with a manuscript to read.');
      const sources = await files.markdown(folder);
      if (!sources.length) return tools.fail('There is no manuscript to clean up: add the book’s Markdown files to its Write folder first.');
      await tools.log(`Reading ${sources.length} manuscript file${sources.length === 1 ? '' : 's'}.`);
      const found = sources.flatMap((s) => scanCleanup(s.file, s.text, s.level));
      await tools.log(found.length ? `Found ${found.length} thing${found.length === 1 ? '' : 's'} to clean up.` : 'Found nothing to clean up.');
      await tools.submit({ summary: cleanupSummary(found), files: [], notes: cleanupNotes(found) });
    }
  };
}
