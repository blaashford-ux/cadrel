// What the checker shows on this computer (docs/UX-PLAN.md step 24): which kinds of problem, and which books are left unchecked.
import type { ProblemKind } from '../shared/problems';

export const KINDS: { kind: ProblemKind; label: string }[] = [
  { kind: 'spelling', label: 'Spelling' },
  { kind: 'grammar', label: 'Grammar' },
  { kind: 'style', label: 'Style' },
  { kind: 'consistency', label: 'Consistency' }
];
const KEY = 'cadrel-write:checking';

interface Prefs { hidden: ProblemKind[]; off: string[] }

export function checkPrefs(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    return { hidden: Array.isArray(v.hidden) ? v.hidden : [], off: Array.isArray(v.off) ? v.off : [] };
  } catch {
    return { hidden: [], off: [] };
  }
}

const listeners = new Set<() => void>();
export const onCheckPrefs = (l: () => void): (() => void) => (listeners.add(l), () => void listeners.delete(l));
function save(next: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // no storage: it lasts as long as the window
  }
  listeners.forEach((l) => l());
}
export function showKind(kind: ProblemKind, shown: boolean): void {
  const p = checkPrefs();
  save({ ...p, hidden: shown ? p.hidden.filter((k) => k !== kind) : [...new Set([...p.hidden, kind])] });
}
export function checkBook(file: string, checked: boolean): void {
  const p = checkPrefs();
  save({ ...p, off: checked ? p.off.filter((f) => f !== file) : [...new Set([...p.off, file])] });
}
