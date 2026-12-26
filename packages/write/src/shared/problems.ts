// Where the editor's text problems come from (docs/UX-PLAN.md step 24). A checker is plugged in here; the underlines and the right-click menu
// ask for "the problems at this word" and never learn who found them. With no checker plugged in, spelling is the computer's own.
export type ProblemKind = 'spelling' | 'grammar' | 'style' | 'consistency';

export interface Problem {
  /** Offsets into the paragraph that was checked. */
  from: number;
  to: number;
  kind: ProblemKind;
  message: string;
  suggestions: string[];
}
export interface CheckContext {
  language: string;
  /** The dictionary of the work: words that are spelt right. */
  words: ReadonlySet<string>;
}
export interface Checker {
  id: string;
  kinds: ProblemKind[];
  /** One paragraph at a time. Nothing is written into the manuscript. */
  check(text: string, context: CheckContext): Problem[] | Promise<Problem[]>;
}

const plugged = new Map<string, Checker>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export function plugIn(checker: Checker): () => void {
  plugged.set(checker.id, checker);
  changed();
  return () => void (plugged.delete(checker.id), changed());
}
export const checkers = (): Checker[] => [...plugged.values()];
/** While a checker covers spelling the computer's own is switched off, or every mistake is marked twice. */
export const ownsSpelling = (): boolean => checkers().some((c) => c.kinds.includes('spelling'));
export const onCheckers = (listener: () => void): (() => void) => (listeners.add(listener), () => void listeners.delete(listener));

export async function checkText(text: string, context: CheckContext): Promise<Problem[]> {
  const found = await Promise.all(checkers().map(async (c) => c.check(text, context)));
  return found.flat().filter((p) => p.from >= 0 && p.to > p.from && p.to <= text.length && !(p.kind === 'spelling' && context.words.has(text.slice(p.from, p.to))));
}
