import { askConfirm, offerUndo } from '@cadrel/ui';
import { movePreview } from '../shared/movePreview';

async function preview(paths: string[], toFolder: string): Promise<string[]> {
  const api = window.cadrel;
  const [studio, people, vault] = await Promise.all([api.studio.state().catch(() => null), api.people?.state().catch(() => null) ?? null, api.vault.state().catch(() => null)]);
  return movePreview({ tree: studio?.tree ?? null, people, vault, paths, toFolder });
}

/**
 * Moving files to another project or book (docs/UX-PLAN.md step 8): what will move is shown first, a name clash offers to keep both, and Undo
 * puts everything back. Never overwrites.
 */
export async function moveFiles(paths: string[], to: { folder: string; name: string }, run: <T>(job: () => Promise<T>) => Promise<{ ok: true; value: T } | { ok: false }>): Promise<boolean> {
  if (!paths.length) return false;
  if (!(await askConfirm({ title: `Move to ${to.name}?`, body: 'Their history, review notes, export settings, goals and manuscript marks go with them.', items: [...paths, ...(await preview(paths, to.folder))], action: 'Move' }))) return false;
  const vault = window.cadrel.vault;
  const r = await run(async () => {
    try {
      return await vault.move(paths, to.folder);
    } catch (e) {
      if (!/already a “/.test(String((e as Error).message))) throw e;
      if (!(await askConfirm({ title: 'A file of that name is already there', body: 'Keep both? The one you are moving gets a number after its name.', action: 'Keep both' }))) throw e;
      return vault.move(paths, to.folder, true);
    }
  });
  if (!r.ok) return false;
  offerUndo(`Moved ${r.value.length === 1 ? r.value[0]!.from : `${r.value.length} files`} to ${to.name}`, () => void run(async () => {
    for (const m of [...r.value].reverse()) await vault.move([m.to], m.from.slice(0, m.from.indexOf('/')));
  }));
  return true;
}
/** The type a dragged file row carries, so a book tab can take it. */
export const DRAGGED_FILES = 'application/x-cadrel-files';
