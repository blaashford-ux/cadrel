import { describe, expect, it } from 'vitest';
import { EDITION_TEMPLATES, editionFromTemplate, type Edition } from './editions';
import { defaultBookDetails } from './model';
import { checkStoreCopy, storeCopyFacts, storesOf } from './storeCopy';

const ed = (kind: string, channel?: string): Edition => {
  const t = EDITION_TEMPLATES.find((x) => x.kind === kind && (!channel || x.channel === channel));
  if (!t) throw new Error(`no template ${kind}/${channel}`);
  return editionFromTemplate(t, []);
};

describe('store copy', () => {
  it('works out the stores from the editions: an ebook’s own store, and Amazon for KDP print', () => {
    expect(storesOf([ed('ebook', 'kobo'), ed('paperback')])).toEqual(['amazon', 'kobo']);
  });

  it('lists, per back-matter title, the links it has and lacks, and what Market or Launch can fill', () => {
    const d = defaultBookDetails({ title: 'T', author: 'A' });
    d.back.alsoBy.items = [{ title: 'Book Two', url: '', blurb: '', stores: { amazon: 'https://www.amazon.com/dp/B0X' } }];
    const f = storeCopyFacts(d, [ed('ebook', 'kobo'), ed('paperback')], [
      { title: 'book two', store: 'kobo', url: 'https://www.kobo.com/ebook/two', from: 'Launch · release plan' },
      { title: 'Book Two', store: 'apple', url: 'https://books.apple.com/x', from: 'Market' }
    ]);
    expect(f.stores.map((s) => [s.key, s.limit, s.limitVerified])).toEqual([['amazon', 4000, false], ['kobo', 4000, false]]);
    expect(f.titles).toEqual([{ title: 'Book Two', has: ['amazon'], missing: ['kobo'], fill: [{ store: 'kobo', url: 'https://www.kobo.com/ebook/two', from: 'Launch · release plan' }] }]);
    expect(f.plan).toEqual([{ title: 'Book Two', links: { kobo: 'https://www.kobo.com/ebook/two' } }]);
  });

  it('checks each drafted section against its store’s limit and names a heading that is no store', () => {
    const c = checkStoreCopy(`# Store copy\n\n## Amazon\n${'a'.repeat(4001)}\n\n## Kobo\nShort.\n\n## Bookshop\nHi\n`);
    expect(c.map((x) => [x.heading, x.verdict])).toEqual([['Amazon', 'too long'], ['Kobo', 'fits'], ['Bookshop', 'not a store']]);
  });
});
