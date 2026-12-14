import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '../src/shared/markdownBlocks';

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
});
