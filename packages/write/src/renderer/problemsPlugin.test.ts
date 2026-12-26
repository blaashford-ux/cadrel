// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Schema } from '@milkdown/kit/prose/model';
import { EditorState } from '@milkdown/kit/prose/state';
import { EditorView } from '@milkdown/kit/prose/view';
import { plugIn, type Checker } from '../shared/problems';
import { ignoreWord, learnWord, problemAt, problemsPlugin } from './problemsPlugin';

/** A second checker, for this test only. */
const fixer: Checker = {
  id: 'test',
  kinds: ['spelling'],
  check: (text) => [...text.matchAll(/teh|Kaelith|Brannoc/g)].map((m) => ({ from: m.index, to: m.index + m[0].length, kind: 'spelling' as const, message: 'Not a word', suggestions: ['the'] }))
};
const schema = new Schema({ nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*', toDOM: () => ['p', 0] }, text: {} } });
const wait = () => new Promise((r) => setTimeout(r, 500));

describe('a plugged-in checker', () => {
  it('has its problems marked, corrected, ignored and learnt like spelling, and takes over from the computer’s', async () => {
    const off = plugIn(fixer);
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text('teh Kaelith and Brannoc')])]);
    const view = new EditorView(document.createElement('div'), { state: EditorState.create({ doc, plugins: [problemsPlugin] }) });
    await wait();
    expect(view.dom.getAttribute('spellcheck')).toBe('false');
    expect(problemAt(view, 2)).toMatchObject({ word: 'teh', suggestions: ['the'], start: 1, end: 4 });
    ignoreWord('Kaelith');
    learnWord('Brannoc');
    await wait();
    expect(problemAt(view, 7)).toBeNull();
    expect(problemAt(view, 19)).toBeNull();
    view.dispatch(view.state.tr.insertText('the', 1, 4));
    await wait();
    expect(problemAt(view, 2)).toBeNull();
    off();
    await wait();
    expect(view.dom.getAttribute('spellcheck')).toBe('true');
    view.destroy();
  });
});
