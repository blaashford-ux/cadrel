import { askConfirm, offerUndo } from '@cadrel/ui';

/**
 * Moving files to another project or book (docs/UX-PLAN.md step 8): what will move is shown first, a name clash offers to keep both, and Undo
 * puts everything back. Never overwrites.
 */
export async function moveFiles(paths: string[], to: { folder: string; name: string }, run: <T>(job: () => Promise<T>) => Promise<{ ok: true; value: T } | { ok: false }>): Promise<boolean> {
  if (!paths.length) return false;
  if (!(await askConfirm({ title: `Move to ${to.name}?`, body: 'Their history, review notes and export settings go with them. Everyone who can see the new project or book can see them there.', items: paths, action: 'Move' }))) return false;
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
