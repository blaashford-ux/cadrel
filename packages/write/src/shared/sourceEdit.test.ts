import { describe, expect, it } from 'vitest';
import { alignSelection, changeAt, elementIn, footnoteAt, insertAfter, linkSelection, prefixLines, toggleInline, unwrapAt, wrapAsElement } from './sourceEdit';

const sel = (text: string, part: string) => ({ text, from: text.indexOf(part), to: text.indexOf(part) + part.length });

describe('the Source view’s menu actions', () => {
  it('marks and unmarks words, keeping them selected', () => {
    const b = toggleInline(sel('a word here', 'word'), '**');
    expect(b.text).toBe('a **word** here');
    expect(toggleInline(b, '**').text).toBe('a word here');
    expect(toggleInline(b, '*').text).toBe('a ***word*** here');
    expect(linkSelection(sel('see it', 'it'), 'http://x').text).toBe('see [it](http://x)');
  });
  it('makes an element of whole paragraphs and gives the words back', () => {
    const made = wrapAsElement(sel('Before.\n\nMara: hi\n\nMe: yo\n\nAfter.', 'hi\n\nMe'), 'texts')!;
    expect(made.text).toBe('Before.\n\n::: texts\nMara: hi\nMe: yo\n:::\n\nAfter.');
    const el = elementIn(made.text, made.text.indexOf('Me:'))!;
    expect(el).toMatchObject({ name: 'texts', body: 'Mara: hi\nMe: yo', line: 1 });
    expect(unwrapAt(made, el.pos).text).toBe('Before.\n\nMara: hi\n\nMe: yo\n\nAfter.');
    expect(changeAt(made, el.pos, { arg: 'Night' }, () => true).text).toContain('::: texts Night\n');
    expect(wrapAsElement(made, 'letter')).toBeNull();
  });
  it('heads, aligns, inserts and footnotes', () => {
    expect(prefixLines(sel('Title', 'Title'), '## ').text).toBe('## Title');
    const c = alignSelection(sel('one\n\ntwo', 'two'), 'center');
    expect(c.text).toBe('one\n\n::: center\ntwo\n:::');
    expect(alignSelection(c, 'center').text).toBe('one\n\ntwo');
    expect(insertAfter(sel('one\n\ntwo', 'one'), '* * *').text).toBe('one\n\n* * *\n\ntwo');
    expect(footnoteAt(sel('A claim.', 'claim')).text).toBe('A claim[^1].\n\n[^1]: \n');
  });
});
