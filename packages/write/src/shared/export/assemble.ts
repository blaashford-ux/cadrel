import { formatChapterHeading, type ChapterHeading } from './headings';
import { ornamentById, ornamentSrc } from './design';
import type { ImageProblem, ImageStore } from './images';
import { applySmartQuotes, parseManuscript, type Block, type Footnote, type Inline, type ManuscriptChapter, type ParseCache } from './manuscript';
import type { EditionTarget } from './editionDetails';
import { buildBackMatter, buildFrontMatter, type AuthorLinks, type MatterPage } from './matter';
import type { BookDetails, ExportSettings } from './model';
import { countWords } from '../words';

export interface BuiltChapter {
  /** Stable id used for file names and links: chapter1, chapter2… */
  id: string;
  title: string;
  heading: ChapterHeading;
  blocks: Block[];
  words: number;
  /** A part page: its own page, with no chapter number. */
  kind?: 'part';
  subtitle?: Inline[];
  epigraph?: ManuscriptChapter['epigraph'];
  footnotes?: Footnote[];
}

/** When the Contents is nested, a part page (a box set's book) is level 1 and what follows it level 2. */
function nestLevels(items: { id: string; label: string; kind?: string }[], nested: boolean): TocEntry[] {
  let underPart = false;
  return items.map((c) => {
    if (!nested) return { id: c.id, label: c.label };
    if (c.kind === 'part') {
      underPart = true;
      return { id: c.id, label: c.label, level: 1 as const };
    }
    return underPart ? { id: c.id, label: c.label, level: 2 as const } : { id: c.id, label: c.label, level: 1 as const };
  });
}

export interface TocEntry {
  id: string;
  label: string;
  /** 2 for an entry listed under the part before it (only when the Contents is nested). */
  level?: 1 | 2;
}

export interface BookBuild {
  meta: {
    series?: { name: string; number: number | null };
    id: string;
    title: string;
    subtitle: string;
    author: string;
    language: string;
    year: string;
    publisher: string;
    isbn: string;
    description: string;
    rights: string;
    modified: string;
  };
  front: MatterPage[];
  chapters: BuiltChapter[];
  back: MatterPage[];
  /** Real content only: chapters and back-matter pages. Never the title page, copyright page or Contents. */
  toc: TocEntry[];
  /** The pictures the book uses, by the `src` the manuscript gave them. */
  images: ImageStore;
  imageProblems: ImageProblem[];
  settings: ExportSettings;
  /** The edition this build is for (print tweaks can be limited to one). */
  edition?: string;
  /** The edition's kind and channel, which decide the store links, the large-print labels and the Kindle build. */
  target?: EditionTarget;
  totalWords: number;
  warnings: string[];
}

/** Chapter titles that are really back matter written into the manuscript under a Heading 1 (About the Author, Acknowledgements…). */
const BACK_MATTER_TITLE = /^\s*(about\s+the\s+authors?|also\s+by\b|other\s+books\b|books?\s+by\b|acknowledge?ments?|author[’']?s\s+note|a\s+note\s+from\s+the\s+author|afterword|(a\s+)?(sneak\s+peek|preview|excerpt)\b|newsletter|continue\s+the\s+story|join\s+the\s+community|support\s+me\s+on\s+patreon)/i;
export const isBackMatterTitle = (title: string): boolean => BACK_MATTER_TITLE.test(title);

export interface AssembleResult {
  build?: BookBuild;
  /** Problems that stop the export. */
  errors: string[];
}

/** The ornaments the design uses, added to the picture store as SVG files. */
function withOrnaments(store: ImageStore, ...ids: string[]): ImageStore {
  const out: ImageStore = new Map(store);
  for (const id of new Set(ids.filter(Boolean))) {
    const o = ornamentById(id);
    if (!o) continue;
    const vb = /viewBox="0 0 (\d+) (\d+)"/.exec(o.svg);
    out.set(ornamentSrc(id), { src: ornamentSrc(id), path: `images/orn-${id}.svg`, mime: 'image/svg+xml', bytes: new TextEncoder().encode(o.svg), width: Number(vb?.[1] ?? 100), height: Number(vb?.[2] ?? 24), version: null, approved: true });
  }
  return out;
}

/** An element with no title of its own takes its kind's usual one; `{none}` means none here. Copies: parsed blocks are cached. */
function withUsualTitles(blocks: Block[], usual: BookDetails['export']['design']['elements']['titles']): Block[] {
  return blocks.map((b) => {
    if (b.t !== 'stats' && b.t !== 'box' && b.t !== 'texts' && b.t !== 'letter') return b;
    const own = b.title ?? '';
    const kind = b.t === 'box' ? b.kind : b.t === 'letter' ? (b.hand ? 'handwritten' : 'letter') : b.t;
    const title = own === '{none}' ? '' : own || usual?.[kind] || '';
    return title === own ? b : { ...b, title };
  });
}

export function assembleBook(
  source: string,
  details: BookDetails,
  env: { edition?: string; target?: EditionTarget; now?: Date; uuid?: () => string; chapterLevel?: number; /** The author's profile links (Patreon), for the pages that use them. */ author?: Partial<AuthorLinks> | null; /** The pictures found for this book (see `resolveImages`). */ images?: { store: ImageStore; problems: ImageProblem[] }; /** Keeps parsed chapters between calls (the live preview), so only a changed chapter is parsed again. */ cache?: ParseCache } = {}
): AssembleResult {
  const errors: string[] = [];
  if (!details.title.trim()) errors.push('The book needs a title (Book Details → Title page).');
  if (!details.author.trim()) errors.push('The book needs an author or pen name (Book Details → Title page).');

  const parsed = parseManuscript(source, env.chapterLevel, env.cache);
  const warnings = [...parsed.warnings];
  const s = details.export;

  const excluded = new Set(s.excludedChapters);
  const kept = parsed.chapters.filter((c) => !excluded.has(c.title));
  if (excluded.size > 0) {
    const left = parsed.chapters.length - kept.length;
    if (left > 0) warnings.push(`${left} chapter${left === 1 ? ' was' : 's were'} excluded from this export.`);
  }
  if (kept.length === 0) {
    const lv = env.chapterLevel ?? 1;
    errors.push(`There are no chapters to export. Every chapter needs a Heading ${lv} (a line starting with “${'#'.repeat(lv)} ”).`);
  }
  if (errors.length) return { errors };

  const { manuscript, applied } = applySmartQuotes({ chapters: kept, warnings: [] }, s.smartQuotes);
  if (applied) warnings.push('Straight quotes were converted to typographic quotes.');

  let nChapter = 0;
  let nPart = 0;
  const chapters: BuiltChapter[] = manuscript.chapters.map((c) => {
    const part = c.kind === 'part';
    const heading = part ? { prefix: c.title, rest: null, plain: c.title } : formatChapterHeading(c.title, s.chapterHeading, s.design.heading.prefix);
    const built: BuiltChapter = { id: part ? `part${++nPart}` : `chapter${++nChapter}`, title: c.title, heading, blocks: withUsualTitles(c.blocks, s.design.elements.titles), words: c.words };
    if (part) built.kind = 'part';
    if (c.subtitle) built.subtitle = c.subtitle;
    if (c.epigraph) built.epigraph = c.epigraph;
    if (c.footnotes) built.footnotes = c.footnotes;
    return built;
  });
  const imageProblems = env.images?.problems ?? [];
  for (const p of imageProblems) if (p.kind !== 'noAlt') warnings.push(p.message);
  if (nChapter === 0) return { errors: [`There are no chapters to export (only part pages). Every chapter needs a Heading ${env.chapterLevel ?? 1}.`] };

  const front = buildFrontMatter(details, env.target);
  const back = buildBackMatter(details, warnings, env.author, env.target?.channel);
  const now = env.now ?? new Date();
  const year = details.copyright.year.trim() || String(now.getFullYear());

  const hidden = new Set(s.chapterOverrides.filter((o) => o.hideFromContents).map((o) => o.title));
  const toc: TocEntry[] = [
    ...nestLevels(chapters.filter((c) => !hidden.has(c.title)).map((c) => ({ id: c.id, label: c.heading.plain || '(untitled)', kind: c.kind })), details.export.contentsNested),
    ...back.filter((p) => p.heading).map((p) => ({ id: `back-${p.id}`, label: p.heading! }))
  ];

  return {
    errors: [],
    build: {
      meta: {
        id: `urn:uuid:${(env.uuid ?? (() => globalThis.crypto.randomUUID()))()}`,
        title: details.title,
        ...(details.series ? { series: details.series } : {}),
        subtitle: details.subtitle,
        author: details.author,
        language: s.epub.language,
        year,
        publisher: details.copyright.publisher,
        isbn: details.copyright.isbn,
        description: s.epub.description,
        rights: `Copyright © ${year} by ${details.author}`,
        modified: now.toISOString().replace(/\.\d+Z$/, 'Z')
      },
      front,
      chapters,
      back,
      toc,
      images: withOrnaments(env.images?.store ?? new Map(), s.design.heading.ornament, s.design.sceneOrnament),
      imageProblems,
      settings: s,
      ...(env.edition !== undefined ? { edition: env.edition } : {}),
      ...(env.target ? { target: env.target } : {}),
      totalWords: chapters.reduce((n, c) => n + c.words, 0) + countWords(front.map((p) => p.blocks.map((b) => ('text' in b ? b.text : '')).join(' ')).join(' ')),
      warnings
    }
  };
}
