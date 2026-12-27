import { describe, expect, it } from 'vitest';
import { assembleBook } from './assemble';
import { sanitizeDesign } from './design';
import { defaultBookDetails } from './model';

const source = '# One\n\n::: texts\nMara: hi\n:::\n\n::: texts Later\nMara: hi\n:::\n\n::: texts {none}\nMara: hi\n:::\n';
const titles = (usual?: string) => {
  const d = defaultBookDetails({ title: 'T', author: 'A', year: 2031 });
  if (usual) d.export.design = sanitizeDesign({ ...d.export.design, elements: { ...d.export.design.elements, titles: { texts: usual } } });
  return assembleBook(source, d, {}).build!.chapters[0]!.blocks.flatMap((b) => (b.t === 'texts' ? [b.title ?? ''] : []));
};

describe('the usual title of a kind of element', () => {
  it('is used where an element has none, gives way to its own, and can be left off', () => {
    expect(titles('Messages')).toEqual(['Messages', 'Later', '']);
    expect(titles()).toEqual(['', 'Later', '']);
  });
});
