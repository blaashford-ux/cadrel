/**
 * Renames and deletes of anything inside the Studio's Projects folder go through the vault, so they stick: a file keeps its history under its new
 * name, a deleted one can be restored, and neither comes back at the next sync (docs/UX-PLAN.md step 3).
 */
import path from 'node:path';
import { cleanVaultPath } from '@cadrel/kernel';
import type { LocalVault } from '@cadrel/store';

export function createTracked(o: { dir: () => string; vault: () => LocalVault | null }) {
  const inside = (abs: string): string | null => {
    const r = path.relative(o.dir(), abs).split(path.sep).join('/');
    return r && !r.startsWith('..') && !path.isAbsolute(r) && cleanVaultPath(r).ok ? r : null;
  };
  return {
    /** False when the path is not the vault's concern: the caller renames it itself. */
    async rename(from: string, to: string): Promise<boolean> {
      const a = inside(from);
      const b = inside(to);
      const v = a && b ? o.vault() : null;
      if (!v) return false;
      await v.move(a!, b!);
      return true;
    },
    async remove(abs: string, discard: (abs: string) => Promise<void>): Promise<boolean> {
      const rel = inside(abs);
      const v = rel ? o.vault() : null;
      if (!v) return false;
      await v.remove(rel!, { discard });
      return true;
    }
  };
}
export type Tracked = ReturnType<typeof createTracked>;
