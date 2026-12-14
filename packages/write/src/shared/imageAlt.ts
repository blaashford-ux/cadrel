/**
 * A picture's description in the manuscript (typesetting plan T5). A picture is `![description](source "title")`; a title of `decorative`
 * marks a picture that is only decoration (it needs no description, and a screen reader skips it). Pure, so the editor field and the tests share it.
 */
export interface ImageMd {
  alt: string;
  src: string;
  title: string;
  start: number;
  end: number;
}

const IMAGE = /!\[((?:[^\]\\]|\\.)*)\]\(\s*([^\s)]+)(?:\s+"([^"]*)")?\s*\)/;
const unescapeAlt = (s: string) => s.replace(/\\([[\]\\])/g, '$1');
const escapeAlt = (s: string) => s.replace(/([[\]\\])/g, '\\$1').replace(/\s*\n\s*/g, ' ');

/** The first picture in a piece of text. */
export function findImage(body: string): ImageMd | null {
  const m = IMAGE.exec(body);
  return m ? { alt: unescapeAlt(m[1]!), src: m[2]!, title: m[3] ?? '', start: m.index, end: m.index + m[0].length } : null;
}

export const isDecorative = (img: Pick<ImageMd, 'alt' | 'title'>): boolean => !img.alt.trim() && /^decorative$/i.test(img.title.trim());

/** Does this picture still need a description? */
export const needsAlt = (img: Pick<ImageMd, 'alt' | 'title'>): boolean => !img.alt.trim() && !isDecorative(img);

/** The text with its first picture described (or marked as decoration). Everything else in the text is untouched. */
export function withAlt(body: string, alt: string, decorative = false): string {
  const img = findImage(body);
  if (!img) return body;
  const text = decorative ? '' : alt.trim();
  const title = decorative ? 'decorative' : /^decorative$/i.test(img.title) ? '' : img.title;
  return body.slice(0, img.start) + `![${escapeAlt(text)}](${img.src}${title ? ` "${title}"` : ''})` + body.slice(img.end);
}
