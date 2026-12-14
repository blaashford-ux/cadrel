// Write tells the app which print editions an export made; the app publishes them to the Studio, where the Cover Designer and Preflight read them.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { publishPrintEditions, readPrintEditions, type MadeEdition } from '../src/main/editionSpecs';
import { fixture, type Fixture } from './artFixture';

let f: Fixture;
beforeEach(async () => (f = await fixture()));
afterEach(() => f.close());
const made = (o: Partial<MadeEdition> = {}): MadeEdition => ({ editionId: 'pb-6x9', name: 'Paperback 6 × 9', pages: 312, madeAt: '2026-12-14T00:00:00Z', spec: { title: 'Dragon Rider', kind: 'paperback', channel: 'kdp', trim: '6x9', paper: 'cream', bleed: true, isbn: '978-1-23456-789-7' }, ...o });

describe('publishing the print editions an export made', () => {
  it('keeps each edition’s final pages, trim, paper, bleed and ISBN in the Studio, and replaces them when the book is laid out again', async () => {
    expect(await publishPrintEditions(f.host.service, f.host.me, 'Saga/One.md', [made(), made({ editionId: 'hc-6x9', name: 'Hardcover', pages: 330, spec: { ...made().spec, kind: 'hardcover' } })])).toEqual({ published: 2 });
    const first = await readPrintEditions(f.host.service, f.host.me);
    expect(first.map((e) => [e.editionId, e.pages, e.trim, e.paper, e.bleed, e.isbn, e.kind])).toEqual([['hc-6x9', 330, '6x9', 'cream', true, '978-1-23456-789-7', 'hardcover'], ['pb-6x9', 312, '6x9', 'cream', true, '978-1-23456-789-7', 'paperback']]);
    await publishPrintEditions(f.host.service, f.host.me, 'Saga/One.md', [made({ pages: 340, spec: { ...made().spec, trim: '5.5x8.5' } })]);
    const again = (await readPrintEditions(f.host.service, f.host.me)).find((e) => e.editionId === 'pb-6x9')!;
    expect(again).toMatchObject({ pages: 340, trim: '5.5x8.5' });
  });
  it('is silent when there is no Studio, nothing was made, or the Studio refuses: the files were made all the same', async () => {
    expect(await publishPrintEditions(null, 'me', 'Saga/One.md', [made()])).toBeNull();
    expect(await publishPrintEditions(f.host.service, f.host.me, 'Saga/One.md', [])).toBeNull();
    expect(await publishPrintEditions(f.host.service, 'someone-who-is-not-here', 'Saga/One.md', [made()])).toBeNull();
    expect(await publishPrintEditions(f.host.service, f.host.me, 'Saga/One.md', [made({ pages: -3 })])).toBeNull();
    expect(await readPrintEditions(null, 'me')).toEqual([]);
    expect(await readPrintEditions(f.host.service, 'someone-who-is-not-here')).toEqual([]);
  });
});
