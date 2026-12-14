import type { CommunityLink } from '../community';
import type { BookDetails } from './model';
import type { Channel } from './editions';
import { resolveStoreUrl, storeOfChannel, STORE_NAMES } from './stores';

/** Format-neutral content for the pages around the chapters. Each builder renders these its own way. */
export type PageBlock =
  | { t: 'title' | 'subtitle' | 'author'; text: string }
  | { t: 'heading'; text: string }
  | { t: 'line'; text: string; bold?: boolean }
  | { t: 'para'; text: string; bold?: boolean; italic?: boolean; align?: 'left' | 'center' | 'right' }
  | { t: 'link'; label: string; url: string }
  /** A smaller heading inside a page (a book's title on the Also By page). */
  | { t: 'subheading'; text: string }
  /** A picture from an embedded data URL (a book cover). Only the PDF shows it. */
  | { t: 'image'; src: string; alt: string }
  /** A web address as clickable text, wherever links can be clicked. */
  | { t: 'weblink'; url: string }
  /** A name and its web address spelled out, the address a hyperlink in ebooks and Word (a community link). */
  | { t: 'address'; name: string; url: string };

export interface MatterPage {
  id: 'title' | 'copyright' | 'dedication' | 'epigraph' | 'links' | 'alsoBy' | 'patreon' | 'community' | 'about' | 'custom';
  /** Back-matter pages appear in the table of contents under this heading. */
  heading?: string;
  blocks: PageBlock[];
}

/** Only web and mail links are ever emitted. Anything else is dropped (and reported). */
export function safeUrl(url: string): string {
  const u = url.trim();
  return /^(https?:\/\/|mailto:)\S+$/i.test(u) ? u : '';
}

const paragraphs = (text: string) =>
  text
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.replace(/\s*\r?\n\s*/g, ' ').trim())
    .filter(Boolean);

/** Back-matter fields keep the line breaks the user typed: blank line = new paragraph, single newline = line break. */
const paragraphsKeepBreaks = (text: string) =>
  text
    .split(/\r?\n\s*\r?\n/)
    .map((p) =>
      p
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .join('\n')
    )
    .filter(Boolean);

export function buildFrontMatter(d: BookDetails, target?: { largePrint: boolean }): MatterPage[] {
  const pages: MatterPage[] = [];
  const c = d.copyright;

  const title: PageBlock[] = [{ t: 'title', text: d.title }];
  if (d.subtitle.trim()) title.push({ t: 'subtitle', text: d.subtitle });
  if (target?.largePrint) title.push({ t: 'subtitle', text: 'Large Print Edition' });
  title.push({ t: 'author', text: d.author });
  pages.push({ id: 'title', blocks: title });

  // Copyright page — the order is fixed (see the format-for-kdp skill).
  const cr: PageBlock[] = [
    { t: 'line', text: d.title },
    { t: 'line', text: `Copyright © ${c.year.trim()} by ${d.author}`.replace('©  by', '© by') },
    { t: 'line', text: 'All rights reserved.' }
  ];
  if (c.fictionDisclaimer && c.fictionText.trim()) cr.push({ t: 'para', text: c.fictionText.trim() });
  if (c.reproductionText.trim()) cr.push({ t: 'para', text: c.reproductionText.trim() });
  if (c.matureNotice && c.matureText.trim()) cr.push({ t: 'para', text: c.matureText.trim(), bold: true });
  if (c.contentWarning && c.contentWarningText.trim()) cr.push({ t: 'para', text: c.contentWarningText.trim() });
  if (c.publisher.trim()) cr.push({ t: 'line', text: `Published by ${c.publisher.trim()}` });
  if (c.isbn.trim()) cr.push({ t: 'line', text: `ISBN: ${c.isbn.trim()}` });
  for (const l of c.extraLines) if (l.trim()) cr.push({ t: 'line', text: l.trim() });
  if (c.edition.trim()) cr.push({ t: 'line', text: c.edition.trim() });
  if (target?.largePrint) cr.push({ t: 'line', text: 'Large Print Edition' });
  pages.push({ id: 'copyright', blocks: cr });

  if (d.dedication.enabled && d.dedication.text.trim()) {
    pages.push({
      id: 'dedication',
      blocks: paragraphs(d.dedication.text).map((text) => ({ t: 'para' as const, text, italic: true, align: 'center' as const }))
    });
  }
  if (d.epigraph.enabled && d.epigraph.text.trim()) {
    const blocks: PageBlock[] = paragraphs(d.epigraph.text).map((text) => ({ t: 'para' as const, text, italic: true, align: 'center' as const }));
    if (d.epigraph.attribution.trim()) blocks.push({ t: 'para', text: `— ${d.epigraph.attribution.trim()}`, align: 'center' });
    pages.push({ id: 'epigraph', blocks });
  }
  return pages;
}

/** What the author's profile supplies to a book: today, their Patreon. */
export interface AuthorLinks {
  patreonUrl: string;
  patreonCta: string;
  /** The Studio's community links, for the Community page. */
  communities: CommunityLink[];
}

export function buildBackMatter(d: BookDetails, warnings: string[], author?: Partial<AuthorLinks> | null, channel: Channel = 'universal'): MatterPage[] {
  const pages: MatterPage[] = [];
  /** The title's link for this edition's store; a link that belongs to another store is left out and said so. */
  const forStore = (it: { url: string; stores?: Record<string, string | undefined> }, what: string): string => {
    const r = resolveStoreUrl(it, channel);
    if (r.rejected) warnings.push(`The link for “${what}” goes to ${STORE_NAMES[r.rejected.store]}, so it was left out of the ${STORE_NAMES[storeOfChannel(channel) ?? 'amazon']} edition (a store's edition can't link to another store). Add a link for this store to the title.`);
    return r.url;
  };
  const checked = (url: string, what: string): string => {
    if (!url.trim()) return '';
    const ok = safeUrl(url);
    if (!ok) warnings.push(`The link for “${what}” (${url.trim().slice(0, 60)}) isn’t a web or email address, so it was left out.`);
    return ok;
  };

  const links = d.back.links;
  if (links.enabled) {
    const heading = links.heading.trim() || 'CONTINUE THE STORY';
    const blocks: PageBlock[] = [{ t: 'heading', text: heading }];
    for (const p of paragraphsKeepBreaks(links.intro)) blocks.push({ t: 'para', text: p });
    for (const it of links.items) {
      const raw = forStore(it, it.label || '(unlabelled)');
      const url = checked(raw, it.label || '(unlabelled)');
      if (it.label.trim() && url) blocks.push({ t: 'link', label: it.label.trim(), url });
      else if (it.label.trim() && !raw.trim() && !it.url.trim()) blocks.push({ t: 'line', text: it.label.trim() });
    }
    pages.push({ id: 'links', heading, blocks });
  }

  const also = d.back.alsoBy;
  if (also.enabled && also.items.some((i) => i.title.trim())) {
    const heading = also.heading.trim() || `ALSO BY ${d.author.toUpperCase()}`;
    const blocks: PageBlock[] = [{ t: 'heading', text: heading }];
    for (const it of also.items) {
      if (!it.title.trim()) continue;
      const url = checked(forStore(it, it.title), it.title);
      blocks.push({ t: 'subheading', text: it.title.trim() });
      if (it.cover) blocks.push({ t: 'image', src: it.cover, alt: `Cover of ${it.title.trim()}` });
      if (url) blocks.push({ t: 'weblink', url });
      for (const p of paragraphsKeepBreaks(it.blurb ?? '')) blocks.push({ t: 'para', text: p });
    }
    pages.push({ id: 'alsoBy', heading, blocks });
  }

  const patreon = d.back.patreon;
  if (patreon.enabled) {
    const url = checked(author?.patreonUrl ?? '', 'Patreon');
    if (!url) {
      // a link that is not a web address was already reported by `checked`
      if (!author?.patreonUrl?.trim()) warnings.push('The Patreon page is switched on, but your profile has no Patreon link, so it was left out. Add one in your Profile.');
    } else {
      const heading = patreon.heading.trim() || 'SUPPORT ME ON PATREON';
      const blocks: PageBlock[] = [{ t: 'heading', text: heading }];
      for (const p of paragraphsKeepBreaks(author?.patreonCta ?? '')) blocks.push({ t: 'para', text: p });
      blocks.push({ t: 'link', label: 'Patreon', url });
      pages.push({ id: 'patreon', heading, blocks });
    }
  }

  const community = d.back.community;
  if (community.enabled) {
    const chosen = (author?.communities ?? []).filter((c) => !community.off.includes(c.id));
    const blocks: PageBlock[] = [];
    for (const c of chosen) {
      const url = checked(c.url, c.name);
      if (url) blocks.push({ t: 'address', name: c.name, url });
    }
    if (blocks.length) {
      const heading = community.heading.trim() || 'JOIN THE COMMUNITY';
      pages.push({ id: 'community', heading, blocks: [{ t: 'heading', text: heading }, ...blocks] });
    }
  }

  const about = d.back.about;
  if (about.enabled && about.text.trim()) {
    const heading = about.heading.trim() || 'ABOUT THE AUTHOR';
    pages.push({
      id: 'about',
      heading,
      blocks: [{ t: 'heading', text: heading }, ...paragraphsKeepBreaks(about.text).map((text) => ({ t: 'para' as const, text }))]
    });
  }

  const custom = d.back.custom;
  if (custom.enabled && custom.text.trim()) {
    const heading = custom.heading.trim();
    pages.push({
      id: 'custom',
      heading: heading || undefined,
      blocks: [...(heading ? [{ t: 'heading' as const, text: heading }] : []), ...paragraphsKeepBreaks(custom.text).map((text) => ({ t: 'para' as const, text }))]
    });
  }
  return pages;
}
