// Which matter pages a book has: filled in on the Matter page (or from a set), or written as a chapter of the manuscript.
import { headingsIn, isMatterHeading, MATTER_PAGES, type HeadingWords } from '@cadrel/kernel';
import type { BookDetails } from './export/model';

export const isChapter = (headings: string[], title?: string): boolean => !!title?.trim() && headings.some((h) => h.toLowerCase() === title.trim().toLowerCase());

export function presentMatter(d: BookDetails, markdown: string, words: HeadingWords = {}): string[] {
  const headings = headingsIn(markdown);
  const filled: Record<string, boolean> = {
    title: !!d.title.trim(),
    copyright: !!(d.copyright.year.trim() || d.copyright.publisher.trim()),
    dedication: d.dedication.enabled && !!d.dedication.text.trim(),
    about: (d.back.about.enabled && !!d.back.about.text.trim()) || isChapter(headings, d.back.about.chapter),
    alsoBy: d.back.alsoBy.enabled && d.back.alsoBy.items.length > 0,
    links: d.back.links.enabled && d.back.links.items.length > 0
  };
  return MATTER_PAGES.filter((p) => filled[p.id] || headings.some((h) => isMatterHeading(p.id, h, words[p.id]))).map((p) => p.id);
}
