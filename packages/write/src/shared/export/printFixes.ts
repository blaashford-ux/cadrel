import type { BookDetails, PrintTweak } from './model';
import type { ProblemFix } from './printProblems';

/** Sets a dotted path in the Book's details (`export.pdf.hyphenate`), only along objects that exist. */
function setPath(d: BookDetails, path: string, value: unknown): boolean {
  const parts = path.split('.');
  let at: Record<string, unknown> = d as unknown as Record<string, unknown>;
  for (const p of parts.slice(0, -1)) {
    const next = at[p];
    if (!next || typeof next !== 'object') return false;
    at = next as Record<string, unknown>;
  }
  const last = parts[parts.length - 1]!;
  if (!(last in at)) return false;
  at[last] = value;
  return true;
}

/** Makes a problem's fix: adds the tweak to the Book, or changes the setting. Returns false when it could not. */
export function applyProblemFix(d: BookDetails, fix: ProblemFix, edition: string, id: () => string): boolean {
  if (fix.tweak) {
    const t = fix.tweak;
    const same = (x: PrintTweak) => x.hash === t.anchor.hash && x.chapter === t.anchor.chapter && x.kind === t.kind && x.edition === edition;
    if (!d.export.printTweaks.some(same)) d.export.printTweaks.push({ id: id(), kind: t.kind, edition, ...t.anchor });
    return true;
  }
  if (fix.set) return setPath(d, fix.set.path, fix.set.value);
  return false;
}

/** Removes one tweak. */
export function removeTweak(d: BookDetails, id: string): void {
  d.export.printTweaks = d.export.printTweaks.filter((t) => t.id !== id);
}

/** Sets or clears one chapter's overrides; an override with nothing in it is dropped. */
export function setChapterOverride(d: BookDetails, title: string, patch: Partial<Omit<BookDetails['export']['chapterOverrides'][number], 'title'>>): void {
  const list = d.export.chapterOverrides;
  const at = list.findIndex((o) => o.title === title);
  const next = { ...(at >= 0 ? list[at]! : { title }), ...patch, title };
  for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] === undefined || next[k] === false || next[k] === '') delete next[k];
  const empty = Object.keys(next).length === 1;
  if (empty) d.export.chapterOverrides = list.filter((o) => o.title !== title);
  else if (at >= 0) list[at] = next;
  else list.push(next);
}
