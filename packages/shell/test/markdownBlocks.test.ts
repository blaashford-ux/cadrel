import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown, plainQuote } from '../src/shared/markdownBlocks';

describe('markdownBlocks', () => {
  it('reads headings, lists, rules and emphasis, and keeps a list together', () => {
    const b = parseMarkdown('# Outline\n\nA **bold** and *soft* line\ncontinues.\n\n## Act 1\n- one\n- two\n\n---\n1. first\n2. second');
    expect(b.map((x) => x.t)).toEqual(['h', 'p', 'h', 'ul', 'hr', 'ol']);
    expect(b[3]).toMatchObject({ t: 'ul', items: [[{ t: 'text', v: 'one' }], [{ t: 'text', v: 'two' }]] });
    expect(b[1]).toMatchObject({ t: 'p', v: [{ t: 'text', v: 'A ' }, { t: 'b' }, { t: 'text', v: ' and ' }, { t: 'i' }, { t: 'text', v: ' line continues.' }] });
  });
  it('never makes HTML out of a document', () => {
    expect(JSON.stringify(parseMarkdown('<script>alert(1)</script>'))).toContain('"t":"text"');
  });
  it('turns Markdown into the plain first line a note can be matched against', () => {
    expect(plainQuote('## **Act one** — see [the map](x.md)\n\nmore')).toBe('Act one — see the map');
    expect(plainQuote('\n---\n- a `bold` _move_')).toBe('a bold move');
    expect(plainQuote('x'.repeat(500)).length).toBe(200);
  });
});

describe('tables', () => {
  it('reads a table as a table, not as a run of pipes', () => {
    expect(parseMarkdown('| Stat | Value |\n|---|:--:|\n| Might | 4 |\n\nAfter')).toEqual([
      { t: 'table', head: [parseInline('Stat'), parseInline('Value')], rows: [[parseInline('Might'), parseInline('4')]] },
      { t: 'p', v: parseInline('After') }
    ]);
  });
});
