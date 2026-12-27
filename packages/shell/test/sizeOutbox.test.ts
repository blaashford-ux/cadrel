import { describe, expect, it } from 'vitest';
import { SizeOutbox } from '../src/main/editionSpecs';

const made = (pages: number) => [{ editionId: 'pb', name: 'Paperback', pages, spec: { title: 'One', kind: 'paperback' as const, channel: 'kdp', trim: '6x9', paper: 'cream', bleed: false, isbn: '' }, madeAt: '2026-12-01T00:00:00Z' }];

describe('sizes that could not be sent (step 21)', () => {
  it('keeps them, says why, and sends the newest once the Studio can be reached', async () => {
    let kept: string | null = null;
    let fails: Error | null = new Error('fetch failed');
    const sent: number[] = [];
    const service = { as: () => ({ editionSpecs: { publish: async (l: { pages: number }[]) => { if (fails) throw fails; sent.push(...l.map((x) => x.pages)); return { published: l.length }; } } }) } as never;
    const box = new SizeOutbox({ read: async () => kept, write: async (t) => void (kept = t) }, () => ({ service, me: 'me' }));
    expect(await box.publish('Saga/One.md', made(200))).toBe('the Studio could not be reached');
    expect(await box.publish('Saga/One.md', made(220))).toBe('the Studio could not be reached');
    fails = null;
    await box.flush();
    expect(sent).toEqual([220]);
    expect(JSON.parse(kept!)).toEqual([]);
    fails = Object.assign(new Error('no'), { name: 'PermissionDenied' });
    expect(await box.publish('Saga/One.md', made(230))).toBe('your role may not publish book sizes');
    expect(JSON.parse(kept!)).toEqual([]);
  });
});
