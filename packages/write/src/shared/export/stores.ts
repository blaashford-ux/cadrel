import type { Channel } from './editions';
import { STORE_KEYS, type StoreKey, type StoreUrls } from './model';

export const STORE_NAMES: Record<StoreKey, string> = { amazon: 'Amazon', apple: 'Apple Books', kobo: 'Kobo', google: 'Google Play Books', bn: 'Barnes & Noble' };

/** The store a sales channel is, or null for a channel that isn't one store (a wide EPUB for Draft2Digital, say). */
export function storeOfChannel(channel: Channel): StoreKey | null {
  switch (channel) {
    case 'kdp': return 'amazon';
    case 'apple': return 'apple';
    case 'kobo': return 'kobo';
    case 'google': return 'google';
    case 'bn': return 'bn';
    default: return null;
  }
}

const HOSTS: [RegExp, StoreKey][] = [
  [/(^|\.)amazon\.[a-z.]+$|(^|\.)amzn\.(to|com|eu|asia)$|^a\.co$|(^|\.)audible\.[a-z.]+$/, 'amazon'],
  [/(^|\.)books\.apple\.com$|(^|\.)itunes\.apple\.com$|^apple\.co$/, 'apple'],
  [/(^|\.)kobo\.com$|(^|\.)rakuten\.co\.jp$/, 'kobo'],
  [/^play\.google\.com$|^books\.google\.[a-z.]+$|^g\.co$/, 'google'],
  [/(^|\.)barnesandnoble\.com$/, 'bn']
];

/** Which store a web address belongs to, or null when it is no store Cadrel knows (a Books2Read page, an author's own site). */
export function storeOfUrl(url: string): StoreKey | null {
  let host: string;
  try {
    host = new URL(url.trim()).hostname.toLowerCase();
  } catch {
    return null;
  }
  for (const [re, store] of HOSTS) if (re.test(host)) return store;
  return null;
}

export interface ResolvedUrl {
  /** The address to use ('' for none). */
  url: string;
  /** A link left out because it belongs to another store than this edition's. */
  rejected?: { url: string; store: StoreKey };
}

/**
 * The link a title gets in an edition for `channel`: that store's own link, else the universal one. A link that belongs to a different
 * store is never used in an edition for a store (Amazon, Apple, Kobo, Google and B&N each forbid links to their competitors), and is reported.
 * A channel that is no one store (`universal`, `d2d`) takes the universal link only.
 */
export function resolveStoreUrl(item: { url: string; stores?: StoreUrls }, channel: Channel): ResolvedUrl {
  const own = storeOfChannel(channel);
  if (!own) return { url: item.url.trim() };
  const specific = item.stores?.[own]?.trim();
  if (specific) return { url: specific };
  const universal = item.url.trim();
  if (!universal) return { url: '' };
  const owner = storeOfUrl(universal);
  if (owner && owner !== own) return { url: '', rejected: { url: universal, store: owner } };
  return { url: universal };
}

/** The stores that have a link on an item (for display). */
export const storesWithLinks = (stores?: StoreUrls): StoreKey[] => STORE_KEYS.filter((k) => !!stores?.[k]?.trim());

/**
 * Fills the stores an item has no link for from `known` (found by title in Market or Launch records), never replacing a link the author
 * wrote. Returns the new item and which stores were filled.
 */
export function fillStoreUrls<T extends { title?: string; label?: string; stores?: StoreUrls }>(item: T, known: StoreUrls): { item: T; filled: StoreKey[] } {
  const stores: StoreUrls = { ...(item.stores ?? {}) };
  const filled: StoreKey[] = [];
  for (const k of STORE_KEYS) {
    const v = known[k]?.trim();
    if (v && !stores[k]?.trim()) {
      stores[k] = v;
      filled.push(k);
    }
  }
  return { item: filled.length ? { ...item, stores } : item, filled };
}
