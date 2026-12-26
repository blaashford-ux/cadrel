import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CHECKS, WorkError, archivePreflightCheck, cleanCheckRule, createPreflightCheck, ensureDefaultPreflightChecks, evaluateChecks, getPreflightCheck, listPreflightChecks, updatePreflightCheck, type BookFacts, type Ctx, type Db, type EpubFacts, type PreflightCheck } from '../src';
import { memoryDb } from './sqlite';

let db: Db;
let n = 0;
const at = (): Ctx => ({ studioId: 's1', actor: 'ana', now: `2026-11-20T10:00:${String(n++ % 60).padStart(2, '0')}Z` });
const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof WorkError ? e.code : `other:${(e as Error).message}`));
beforeEach(() => {
  db = memoryDb();
});

const book = (o: Partial<BookFacts> = {}): BookFacts => ({ title: 'T', subtitle: '', author: 'A', series: null, seriesNumber: null, isbn: null, asin: null, language: 'en', price: null, publishedOn: null, blurb: null, keywords: null, ...o });
const epub = (links: string[] = [], headings: string[] = [], withExtra = true): EpubFacts =>
  ({
    nav: { path: 'nav.xhtml', hasToc: true, entries: headings.map((label) => ({ label, href: '', target: null, resolved: true })), landmarks: [] },
    documents: [],
    ...(withExtra ? { extra: { metaProperties: {}, documents: [{ path: 'b.xhtml', lang: 'en', imagesWithoutAlt: 0, imageCount: 0, externalLinks: links }], images: [] } } : {})
  }) as unknown as EpubFacts;
const find = (checks: PreflightCheck[], e: EpubFacts, b = book()) => evaluateChecks(checks, { epub: e, book: b });

describe('the Studio’s own Preflight checks', () => {
  it('ships the defaults once, however often they are ensured, and leaves ones changed or taken away alone', async () => {
    await ensureDefaultPreflightChecks(db, at());
    await ensureDefaultPreflightChecks(db, at());
    const all = await listPreflightChecks(db, at());
    expect(all.map((c) => c.key)).toEqual(DEFAULT_CHECKS.map((d) => d.key));
    expect(all.every((c) => c.shipped && c.enabled)).toBe(true);
    await updatePreflightCheck(db, at(), all[0]!.id, { grade: 'error', name: 'Links to the community' });
    await archivePreflightCheck(db, at(), all[1]!.id);
    await ensureDefaultPreflightChecks(db, at());
    const after = await listPreflightChecks(db, at());
    expect(after).toHaveLength(all.length - 1);
    expect(after[0]).toMatchObject({ grade: 'error', name: 'Links to the community' });
    expect((await listPreflightChecks(db, at(), { archived: true })).find((c) => c.id === all[1]!.id)!.archived).toBe(true);
  });

  it('adds a check of the Studio’s own, with a made key, and refuses what makes no sense', async () => {
    const c = await createPreflightCheck(db, at(), { name: 'Has a Discord link', rule: { type: 'link_host', hosts: ['Discord.gg', ' discord.com '] }, grade: 'error' });
    expect(c).toMatchObject({ key: 'has_a_discord_link', shipped: false, enabled: true, grade: 'error', rule: { type: 'link_host', hosts: ['discord.gg', 'discord.com'] } });
    const again = await createPreflightCheck(db, at(), { name: 'Has a Discord link', rule: { type: 'manual' } });
    expect(again.key).toBe('has_a_discord_link_2');
    expect(await code(createPreflightCheck(db, at(), { name: '', rule: { type: 'manual' } }))).toBe('invalid');
    expect(await code(createPreflightCheck(db, at(), { name: 'x', rule: { type: 'link_host', hosts: [] } }))).toBe('invalid');
    expect(await code(createPreflightCheck(db, at(), { name: 'x', rule: { type: 'book_field', field: 'nope' as never } }))).toBe('invalid');
    expect(await code(createPreflightCheck(db, at(), { name: 'x', rule: { type: 'manual' }, grade: 'fatal' as never }))).toBe('invalid');
    expect(await code(updatePreflightCheck(db, at(), 'ghost', { enabled: false }))).toBe('not-found');
    expect(() => cleanCheckRule({ type: 'link_host', hosts: ['a'], min: 0 })).toThrow();
  });

  it('judges a link check by the links in the book', async () => {
    const c = await createPreflightCheck(db, at(), { name: 'Community', description: 'Link the community.', rule: { type: 'link_host', hosts: ['discord', 'patreon.com'], min: 2 }, grade: 'warning' });
    expect(find([c], epub(['https://example.com', 'https://discord.gg/x']))).toEqual([{ ruleId: 'custom.community', grade: 'warning', what: 'Link the community.', location: '', measured: '1 such link', expected: '2 or more links to discord, patreon.com' }]);
    expect(find([c], epub(['https://discord.gg/x', 'https://www.patreon.com/me']))).toEqual([]);
    expect(find([c], epub([], [], false))[0]).toMatchObject({ ruleId: 'custom.community', grade: 'suggestion', measured: 'links not read' });
  });

  it('judges a heading check by the contents and the chapters, and a field check by the catalogue', async () => {
    const h = await createPreflightCheck(db, at(), { name: 'Also by', rule: { type: 'heading', texts: ['also by'] } });
    expect(find([h], epub([], ['Chapter 1', 'Also By Ash Wilder']))).toEqual([]);
    expect(find([h], epub([], ['Chapter 1']))[0]).toMatchObject({ ruleId: 'custom.also_by', measured: 'no such heading' });
    const f = await createPreflightCheck(db, at(), { name: 'Has a blurb', rule: { type: 'book_field', field: 'blurb' } });
    expect(find([f], epub(), book({ blurb: '  ' }))).toHaveLength(1);
    expect(find([f], epub(), book({ blurb: 'A dragon.' }))).toEqual([]);
    const k = await createPreflightCheck(db, at(), { name: 'Has keywords', rule: { type: 'book_field', field: 'keywords' } });
    expect(find([k], epub(), book({ keywords: [] }))).toHaveLength(1);
    expect(find([k], epub(), book({ keywords: ['a'] }))).toEqual([]);
  });

  it('a manual check always raises one result until someone clears it; a switched-off or removed check raises none', async () => {
    const m = await createPreflightCheck(db, at(), { name: 'Preorder posts are scheduled', description: 'Mark done when they are.', rule: { type: 'manual' }, grade: 'warning' });
    expect(find([m], epub())).toEqual([{ ruleId: 'custom.preorder_posts_are_scheduled', grade: 'warning', what: 'Preorder posts are scheduled. Mark done when they are.', location: '', measured: 'not confirmed yet', expected: 'someone marks it done' }]);
    const off = await updatePreflightCheck(db, at(), m.id, { enabled: false });
    expect(find([off], epub())).toEqual([]);
    expect((await getPreflightCheck(db, at(), m.id))!.enabled).toBe(false);
    await archivePreflightCheck(db, at(), m.id);
    expect(await code(archivePreflightCheck(db, at(), m.id))).toBe('not-found');
  });

  it('the shipped community check passes a book that links to a reader group and fails one that does not', async () => {
    await ensureDefaultPreflightChecks(db, at());
    const checks = (await listPreflightChecks(db, at())).filter((c) => c.key === 'community_links');
    expect(find(checks, epub(['https://www.facebook.com/groups/dragons']))).toEqual([]);
    expect(find(checks, epub(['https://amazon.com/dp/x']))).toHaveLength(1);
  });
});
