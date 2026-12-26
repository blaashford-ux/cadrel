// Moving a file to another Book or Series from inside Write (docs/UX-PLAN.md step 8). Cadrel does the move; Write on its own has no such thing.
import { askConfirm, offerUndo } from '@cadrel/ui';

export interface MoveBridge {
  moveHere?(file: string, folder: string, keepBoth?: boolean): Promise<void>;
  movePreview?(file: string, folder: string): Promise<string[]>;
}
export const moveBridge = (): MoveBridge | undefined => (window as unknown as { cadrelScope?: MoveBridge }).cadrelScope;

const base = (p: string) => p.split(/[\\/]/).pop()!;

/** Shows what will happen, moves, offers to keep both on a clash and to undo after. True when it moved. */
export async function moveOut(file: string, fromDir: string, to: { name: string; path: string }, after: () => unknown): Promise<boolean> {
  const bridge = moveBridge();
  if (!bridge?.moveHere) return false;
  const items = (await bridge.movePreview?.(file, to.path).catch(() => [])) ?? [];
  if (!(await askConfirm({ title: `Move “${base(file)}” to ${to.name}?`, body: 'Its history, review notes, export settings, goal and manuscript mark go with it.', items, action: 'Move' }))) return false;
  try {
    await bridge.moveHere(file, to.path);
  } catch (e) {
    if (!/already a “/.test(String((e as Error).message))) throw e;
    if (!(await askConfirm({ title: 'A file of that name is already there', body: 'Keep both? The one you are moving gets a number after its name.', action: 'Keep both' }))) return false;
    await bridge.moveHere(file, to.path, true);
  }
  await after();
  const moved = `${to.path}${file.slice(fromDir.length)}`;
  offerUndo(`Moved ${base(file)} to ${to.name}`, () => void bridge.moveHere!(moved, fromDir).then(() => after()));
  return true;
}
