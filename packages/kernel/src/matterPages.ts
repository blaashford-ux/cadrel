// The pages of front and back matter, and the headings each is known by. One list (docs/UX-PLAN.md step 2): the Studio's checks, Preflight,
// Format's review and the Planner all ask here whether a book has a page.
export interface MatterPage {
  id: 'title' | 'copyright' | 'dedication' | 'about' | 'alsoBy' | 'links';
  label: string;
  headings: string[];
}
export const MATTER_PAGES: MatterPage[] = [
  { id: 'title', label: 'Title page', headings: ['title page'] },
  { id: 'copyright', label: 'Copyright page', headings: ['copyright'] },
  { id: 'dedication', label: 'Dedication', headings: ['dedication'] },
  { id: 'about', label: 'About the author', headings: ['about the author', 'about the authors', 'about the writer', 'about me', 'author bio'] },
  { id: 'alsoBy', label: 'Also by', headings: ['also by', 'other books', 'more books by', 'books by', 'by the same author'] },
  { id: 'links', label: 'Links', headings: ['links', 'follow me', 'find me online', 'stay in touch'] }
];
export const matterHeadings = (id: MatterPage['id']): string[] => MATTER_PAGES.find((p) => p.id === id)!.headings;
/** Whether a heading is the page's: it begins with one of its words. `extra` are the Studio's own. */
export function isMatterHeading(id: MatterPage['id'], heading: string, extra: string[] = []): boolean {
  const h = heading.trim().toLowerCase().replace(/[-_\s]+/g, ' ');
  return [...matterHeadings(id), ...extra.map((x) => x.toLowerCase())].some((w) => h === w || h.startsWith(`${w} `) || h.startsWith(`${w}:`));
}
/** Words a Studio adds to the headings its pages go by, on top of the built-in ones (docs/UX-PLAN.md step 2). */
export type HeadingWords = Partial<Record<MatterPage['id'], string[]>>;
export function sanitizeHeadingWords(raw: unknown): HeadingWords {
  if (!raw || typeof raw !== 'object') return {};
  const out: HeadingWords = {};
  for (const { id } of MATTER_PAGES) {
    const list = (raw as Record<string, unknown>)[id];
    const words = Array.isArray(list) ? [...new Set(list.filter((w): w is string => typeof w === 'string').map((w) => w.trim().toLowerCase().slice(0, 60)).filter(Boolean))].slice(0, 20) : [];
    if (words.length) out[id] = words;
  }
  return out;
}
/** The level-1 to 6 headings of a manuscript. */
export const headingsIn = (markdown: string): string[] => markdown.split('\n').flatMap((l) => /^#{1,6}\s+(.*)$/.exec(l)?.[1]?.trim() ?? []);
