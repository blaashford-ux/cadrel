/**
 * Store copy (docs/FORMAT-PLAN.md, F8): the facts the assistant needs to draft a book's description for each store it is sold in, a check that
 * each draft fits its store, and the per-store links that can be filled in. Pure.
 *
 * The limits are from memory, not read from the stores' pages, so every one is marked `verified: ''` and the check says so; an author should
 * confirm them in the store's own dashboard. The check can only tell a description is *over* a limit, never that it is acceptable to the store.
 */
import { isPrint, type Edition } from './editions';
import { STORE_KEYS, type BookDetails, type StoreKey } from './model';
import { STORE_NAMES, storeOfChannel } from './stores';

export interface StoreCopyLimit {
  name: string;
  /** Characters a description may hold. */
  descriptionMax: number;
  /** Where the limit was read; empty when it is from memory. */
  verified: string;
}
export const STORE_COPY_LIMITS: Record<StoreKey, StoreCopyLimit> = {
  amazon: { name: STORE_NAMES.amazon, descriptionMax: 4000, verified: '' },
  apple: { name: STORE_NAMES.apple, descriptionMax: 4000, verified: '' },
  kobo: { name: STORE_NAMES.kobo, descriptionMax: 4000, verified: '' },
  google: { name: STORE_NAMES.google, descriptionMax: 4000, verified: '' },
  bn: { name: STORE_NAMES.bn, descriptionMax: 5000, verified: '' }
};

/** A link found in another record (Market, Launch) for a title, to be applied to the Book's back matter. */
export interface KnownLink {
  /** The back-matter title it belongs to (a series book, a link label). */
  title: string;
  store: StoreKey;
  url: string;
  /** Where it was found, for the author ("Launch · release plan"). */
  from: string;
}

export interface StoreCopyFacts {
  stores: { key: StoreKey; name: string; editions: string[]; limit: number; limitVerified: boolean }[];
  /** The titles in the back matter, with the store links each has and lacks (for the stores the editions sell in). */
  titles: { title: string; has: StoreKey[]; missing: StoreKey[]; fill: { store: StoreKey; url: string; from: string }[] }[];
  /** `format_store_links` calls that would fill what is known. */
  plan: { title: string; links: Record<string, string> }[];
}

/** The stores a Book's editions are for: each ebook edition's store, and Amazon for any print edition (KDP). */
export function storesOf(editions: readonly Edition[]): StoreKey[] {
  const out = new Set<StoreKey>();
  for (const e of editions) {
    const s = storeOfChannel(e.channel);
    if (s) out.add(s);
    else if (isPrint(e.kind) && e.channel === 'kdp') out.add('amazon');
  }
  return STORE_KEYS.filter((k) => out.has(k));
}

export function storeCopyFacts(details: BookDetails, editions: readonly Edition[], known: readonly KnownLink[] = []): StoreCopyFacts {
  const keys = storesOf(editions);
  const stores = keys.map((key) => ({
    key,
    name: STORE_COPY_LIMITS[key].name,
    editions: editions.filter((e) => storeOfChannel(e.channel) === key || (key === 'amazon' && isPrint(e.kind) && e.channel === 'kdp')).map((e) => e.name),
    limit: STORE_COPY_LIMITS[key].descriptionMax,
    limitVerified: !!STORE_COPY_LIMITS[key].verified
  }));
  const items = [
    ...details.back.alsoBy.items.map((i) => ({ title: i.title, stores: i.stores })),
    ...details.back.links.items.map((i) => ({ title: i.label, stores: i.stores }))
  ].filter((i) => i.title.trim());
  const titles = items.map((it) => {
    const has = keys.filter((k) => it.stores?.[k]?.trim());
    const missing = keys.filter((k) => !has.includes(k));
    const fill = missing.flatMap((k) => {
      const hit = known.find((x) => x.store === k && x.title.trim().toLowerCase() === it.title.trim().toLowerCase() && /^https?:\/\//i.test(x.url));
      return hit ? [{ store: k, url: hit.url, from: hit.from }] : [];
    });
    return { title: it.title, has, missing, fill };
  });
  const plan = titles.filter((t) => t.fill.length).map((t) => ({ title: t.title, links: Object.fromEntries(t.fill.map((f) => [f.store, f.url])) }));
  return { stores, titles, plan };
}

export interface CopyCheck {
  store: StoreKey | null;
  heading: string;
  length: number;
  limit: number | null;
  verdict: 'fits' | 'too long' | 'not a store';
}

/**
 * Checks a drafted `Marketing/Store Copy.md`: each `## <Store name>` section is that store's description and must fit the store's limit.
 * A section that names no known store is reported so a typo is not silently skipped.
 */
export function checkStoreCopy(text: string): CopyCheck[] {
  const out: CopyCheck[] = [];
  const parts = text.split(/^##\s+/m).slice(1);
  for (const part of parts) {
    const nl = part.indexOf('\n');
    const heading = (nl < 0 ? part : part.slice(0, nl)).trim();
    const body = (nl < 0 ? '' : part.slice(nl + 1)).trim();
    const key = STORE_KEYS.find((k) => STORE_COPY_LIMITS[k].name.toLowerCase() === heading.toLowerCase() || k === heading.toLowerCase());
    if (!key) {
      out.push({ store: null, heading, length: body.length, limit: null, verdict: 'not a store' });
      continue;
    }
    const limit = STORE_COPY_LIMITS[key].descriptionMax;
    out.push({ store: key, heading, length: body.length, limit, verdict: body.length > limit ? 'too long' : 'fits' });
  }
  return out;
}
