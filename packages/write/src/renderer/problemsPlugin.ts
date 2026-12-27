import type { Node as PmNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { checkText, checkers, onCheckers, ownsSpelling, type CheckContext, type Problem } from '../shared/problems';

export interface Marked extends Problem {
  word: string;
}
export const problemsKey = new PluginKey<DecorationSet>('cadrel-problems');

const context: CheckContext & { words: Set<string> } = { language: 'en', words: new Set() };
/** Kinds left out of view, and whether the open book is checked at all. */
const show: { hidden: Set<string>; off: boolean } = { hidden: new Set(), off: false };
/** Left alone for this sitting. */
const ignored = new Set<string>();
const views = new Set<EditorView>();
const recheck = () => views.forEach((v) => void run(v));
export const checkingBook = () => !show.off;
export const checkContext = (): CheckContext => context;

export function setCheckContext(next: { language?: string; words?: string[]; hidden?: string[]; off?: boolean }): void {
  if (next.hidden) show.hidden = new Set(next.hidden);
  if (next.off !== undefined) show.off = next.off;
  if (next.language) context.language = next.language;
  if (next.words) context.words = new Set(next.words);
  recheck();
}
export function ignoreWord(word: string): void {
  ignored.add(word);
  recheck();
}
export function learnWord(word: string): void {
  context.words.add(word);
  recheck();
}

/** A paragraph that has not changed is not checked again. */
let cache = new WeakMap<PmNode, Promise<Problem[]>>();

export async function findProblems(doc: PmNode): Promise<Decoration[]> {
  const blocks: { node: PmNode; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    blocks.push({ node, pos });
    return false;
  });
  const out = await Promise.all(
    blocks.map(async ({ node, pos }) => {
      const text = node.textBetween(0, node.content.size, '\n', '￼');
      let found = cache.get(node);
      if (!found) cache.set(node, (found = checkText(text, context)));
      return (await found).flatMap((p) => {
        const word = text.slice(p.from, p.to);
        if (show.hidden.has(p.kind) || ignored.has(word) || (p.kind === 'spelling' && context.words.has(word))) return [];
        return [Decoration.inline(pos + 1 + p.from, pos + 1 + p.to, { class: `problem problem-${p.kind}`, title: p.message }, { problem: { ...p, word } satisfies Marked })];
      });
    })
  );
  return out.flat();
}

async function run(view: EditorView): Promise<void> {
  view.dom.setAttribute('spellcheck', String(!show.off && !show.hidden.has('spelling') && !ownsSpelling()));
  const doc = view.state.doc;
  const marks = checkers().length && !show.off ? await findProblems(doc) : [];
  // typed on while it was checking: the next pass has it
  if (view.isDestroyed || view.state.doc !== doc) return;
  view.dispatch(view.state.tr.setMeta(problemsKey, DecorationSet.create(doc, marks)));
}

/** The problem under a place on screen, with where it is in the document. */
export function problemAt(view: EditorView, pos: number): (Marked & { start: number; end: number }) | null {
  const hit = problemsKey.getState(view.state)?.find(pos, pos)[0];
  return hit ? { ...(hit.spec as { problem: Marked }).problem, start: hit.from, end: hit.to } : null;
}

export const problemsPlugin = new Plugin<DecorationSet>({
  key: problemsKey,
  state: {
    init: () => DecorationSet.empty,
    apply: (tr, prev) => (tr.getMeta(problemsKey) as DecorationSet | undefined) ?? (tr.docChanged ? prev.map(tr.mapping, tr.doc) : prev)
  },
  props: { decorations: (state) => problemsKey.getState(state) },
  view(view) {
    views.add(view);
    let timer: ReturnType<typeof setTimeout> | undefined;
    // after typing stops, so checking never slows it
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void run(view), 400);
    };
    const off = onCheckers(() => {
      cache = new WeakMap();
      soon();
    });
    soon();
    return {
      update: (v, prev) => void (v.state.doc !== prev.doc && checkers().length && soon()),
      destroy: () => {
        clearTimeout(timer);
        off();
        views.delete(view);
      }
    };
  }
});
