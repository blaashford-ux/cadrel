/**
 * Small live samples for the Design step: a few lines of made-up story rendered through the real ebook pipeline with the Book's current
 * settings, so each control's sample is what the preview and the EPUB will show, not a drawing of it.
 */
import { assembleBook } from './assemble';
import type { BookDetails } from './model';
import { buildEpubPreview } from './preview';
import { HEADING_DESIGNS, designCss } from './design';
import { fontStack } from './fonts';

export type SampleKind = 'heading' | 'first' | 'scene' | 'elements';

const STORY = 'The door had been shut for a hundred years, and Mira did not mean to be the one who opened it. Rain ticked on the slates behind her.';

export const SAMPLES: Record<SampleKind, string> = {
  heading: `# Chapter 7: The Quiet Door\n\n${STORY}\n`,
  first: `# Chapter 7: The Quiet Door\n\n${STORY} She counted to ten, then to ten again.\n\nThe second paragraph sits as every later one will.\n`,
  scene: `# Chapter 7: The Quiet Door\n\n${STORY}\n\n* * *\n\nMorning came grey and slow.\n`,
  elements: `# Chapter 7: The Quiet Door\n\n::: stats Hero Sheet\nName: Kael\nLevel: 12\n---\nSTR: 18\n:::\n\n::: system\n**Quest updated:** Find the key.\n:::\n\n::: notice\nServer maintenance at dawn.\n:::\n\n::: texts\nMira: where are you\nKael: on my way\n:::\n\n::: letter\nDear Kael, come home.\n:::\n\n::: handwritten\nDon’t trust him.\n:::\n\n::: verse\nRoses are red\n  Violets are blue\n:::\n`
};

export interface DesignSample {
  css: string;
  html: string;
  fonts: string[];
}

/** A sample of one part of the design under the Book's settings (its title and author do not matter). */
export function designSample(details: BookDetails, kind: SampleKind): DesignSample | null {
  const d = structuredClone(details);
  d.title = 'Sample';
  d.author = 'Sample';
  const built = assembleBook(SAMPLES[kind], d, { uuid: () => 'sample', now: new Date('2031-01-01T00:00:00Z') });
  if (!built.build) return null;
  const p = buildEpubPreview(built.build);
  const page = p.pages.find((x) => x.kind === 'chapter');
  return page ? { css: p.css, html: page.html, fonts: p.fonts } : null;
}

/** One chapter heading per design, each drawn in its own design under the Book's other heading settings, for a gallery. */
export function headingGallery(details: BookDetails): { css: string; items: { id: string; label: string; html: string }[]; fonts: string[] } | null {
  const first = designSample(details, 'heading');
  if (!first) return null;
  const stack = (f: string) => fontStack(f);
  const items: { id: string; label: string; html: string }[] = [];
  let css = first.css;
  for (const h of HEADING_DESIGNS) {
    const d = structuredClone(details);
    d.export.design.heading.design = h.id;
    const s = designSample(d, 'heading');
    if (!s) continue;
    css += '\n' + designCss(d.export.design, 'ebook', stack);
    items.push({ id: h.id, label: h.label, html: s.html });
  }
  return { css, items, fonts: first.fonts };
}

