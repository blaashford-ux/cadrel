/**
 * Writing footnotes in the formatted editor. The editor already reads and keeps `[^1]` notes that are in the file; this is what lets them be
 * typed or inserted. Without it, typed brackets are saved escaped (`\[^1]`) and the book prints them as ordinary text.
 */
import { footnoteDefinitionSchema, footnoteReferenceSchema } from '@milkdown/kit/preset/gfm';
import { InputRule } from '@milkdown/kit/prose/inputrules';
import type { Node } from '@milkdown/kit/prose/model';
import { TextSelection, type EditorState, type Transaction } from '@milkdown/kit/prose/state';
import { $command, $inputRule } from '@milkdown/kit/utils';

/** One more than the highest numbered note in the text on screen. */
function nextLabel(doc: Node): string {
  let max = 0;
  doc.descendants((n) => {
    if (n.type.name === 'footnote_reference' || n.type.name === 'footnote_definition') max = Math.max(max, Number(n.attrs.label) || 0);
  });
  return String(max + 1);
}

/** Puts a note's number at the cursor and its (empty) text at the end, with the cursor there ready to type it. */
export const insertFootnoteCommand = $command('InsertFootnote', (ctx) => () => (state: EditorState, dispatch?: (tr: Transaction) => void) => {
  const { $to } = state.selection;
  const ref = footnoteReferenceSchema.type(ctx);
  if (!$to.parent.inlineContent || !$to.parent.type.contentMatch.matchType(ref)) return false;
  if (!dispatch) return true;
  const label = nextLabel(state.doc);
  const tr = state.tr.insert($to.pos, ref.create({ label }));
  // over the empty line the editor keeps at the end, which would otherwise be saved between the notes
  const last = tr.doc.lastChild!;
  const spare = last.type.name === 'paragraph' && !last.content.size ? last.nodeSize : 0;
  const at = tr.doc.content.size - spare;
  tr.replaceWith(at, tr.doc.content.size, footnoteDefinitionSchema.type(ctx).create({ label }, state.schema.nodes.paragraph!.create()));
  dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 2)).scrollIntoView());
  return true;
});

/** Typing `[^1]` makes the note's number. */
export const footnoteReferenceRule = $inputRule(
  (ctx) =>
    new InputRule(/\[\^([^\][\s\uFFFC]+)\]$/, (state, match, start, end) => {
      const ref = footnoteReferenceSchema.type(ctx);
      const $start = state.doc.resolve(start);
      if ($start.parent.type.spec.code || !$start.parent.type.contentMatch.matchType(ref)) return null;
      return state.tr.replaceWith(start, end, ref.create({ label: match[1]! }));
    })
);

/** Typing `[^1]: ` at the start of a line makes that line the note's text. */
export const footnoteDefinitionRule = $inputRule(
  (ctx) =>
    new InputRule(/^\uFFFC: $/, (state, _match, start, end) => {
      const $start = state.doc.resolve(start);
      const first = $start.parent.firstChild;
      if ($start.depth !== 1 || first?.type !== footnoteReferenceSchema.type(ctx)) return null;
      const rest = $start.parent.content.cut(first.nodeSize + (end - start - first.nodeSize));
      const from = $start.before();
      const def = footnoteDefinitionSchema.type(ctx).create({ label: first.attrs.label }, state.schema.nodes.paragraph!.create(null, rest));
      const tr = state.tr.replaceWith(from, $start.after(), def);
      return tr.setSelection(TextSelection.create(tr.doc, from + 2));
    })
);

export const footnotePlugins = [insertFootnoteCommand, footnoteReferenceRule, footnoteDefinitionRule];
