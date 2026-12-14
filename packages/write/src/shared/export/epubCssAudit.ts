/**
 * The EPUB stylesheet audit (typesetting plan T5; spec section 8). A reflowable book is read on screens of every size with the reader's own font size,
 * colours and margins, so its CSS must leave those to the reader: no `!important`, no fixed sizes or positions, relative units for type and spacing,
 * nothing borrowed from the print layout. This reads CSS text and lists what breaks those rules; a test runs it over every edition's stylesheet.
 *
 * What is allowed on purpose: `px` for borders and rules (a hairline should not scale with the text), `vh` on a full-page picture (the only way to fit a
 * picture to a reflowable page), and `pt`/`px` inside no other property. A Kindle build is held to more: no flex, grid, `url()`, viewport units.
 */
export interface CssFinding {
  rule: 'important' | 'position' | 'fixed-size' | 'absolute-type' | 'absolute-spacing' | 'print-leak' | 'kindle-unsafe';
  selector: string;
  declaration: string;
  why: string;
}

const ABS = /(-?\d*\.?\d+)\s*(px|pt|pc|in|cm|mm)\b/i;
const SPACING = /^(margin|padding)(-(top|right|bottom|left|inline|block)(-(start|end))?)?$|^text-indent$|^letter-spacing$|^word-spacing$|^(top|right|bottom|left)$/;
const SIZE = /^(min-|max-)?(width|height)$/;

export function auditEpubCss(css: string, opts: { kindle?: boolean } = {}): CssFinding[] {
  const out: CssFinding[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const at of text.matchAll(/@(page|top-|bottom-|left-|right-)[^{;]*/g)) out.push({ rule: 'print-leak', selector: at[0].trim(), declaration: '', why: 'a print page box (@page and its margin boxes) belongs to the print layout, not an EPUB' });
  if (/@media\s+print\b/.test(text)) out.push({ rule: 'print-leak', selector: '@media print', declaration: '', why: 'print rules in an EPUB stylesheet' });
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1]!.trim().replace(/\s+/g, ' ');
    for (const d of m[2]!.split(';')) {
      const i = d.indexOf(':');
      if (i < 0) continue;
      const prop = d.slice(0, i).trim().toLowerCase();
      const value = d.slice(i + 1).trim();
      if (!prop) continue;
      const declaration = `${prop}: ${value}`;
      const add = (rule: CssFinding['rule'], why: string) => out.push({ rule, selector, declaration, why });
      if (/!\s*important/i.test(value)) add('important', 'the reader cannot override it (a reader’s own settings lose to !important)');
      if (prop === 'position' && /^(absolute|fixed)$/i.test(value)) add('position', 'fixed or absolute positions break when the text reflows');
      if (SIZE.test(prop) && ABS.test(value)) add('fixed-size', 'a fixed size does not follow the reader’s text size or screen; use em, % or auto');
      if ((prop === 'font-size' || prop === 'line-height') && ABS.test(value)) add('absolute-type', 'type set in points or pixels ignores the reader’s text-size setting; use em, rem or %');
      if (SPACING.test(prop) && ABS.test(value) && !/^border/.test(prop)) add('absolute-spacing', 'spacing in points or pixels does not scale with the text; use em');
      if (/\b(in|cm|mm|pc)\b/i.test(value) && /\d(in|cm|mm|pc)\b/i.test(value)) add('print-leak', 'a physical unit (inches, centimetres, millimetres) is a print measure');
      if (/^(string-set|running|size|marks|bleed)$/.test(prop) || /target-counter|counter\(page|running\(/.test(value)) add('print-leak', 'a print-only property or function (Paged.js)');
      if (opts.kindle) {
        if (prop === 'display' && /^(flex|grid|inline-flex|inline-grid)$/i.test(value)) add('kindle-unsafe', 'Kindle’s renderer ignores flex and grid');
        if (/url\(/i.test(value)) add('kindle-unsafe', 'Kindle ignores background pictures and linked resources in CSS');
        if (/\d(vh|vw|vmin|vmax)\b/i.test(value)) add('kindle-unsafe', 'Kindle does not support viewport units');
      }
    }
  }
  return out;
}
