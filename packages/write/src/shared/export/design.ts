/**
 * The look of a book beyond fonts and sizes (FORMAT-PLAN.md, F3): the chapter heading design and its controls, ornaments, how the first
 * paragraph opens, and how each book element is boxed. These settings live under `export.design` so they are part of a design set, and are
 * turned into CSS here, once, for the ebook, the preview and the print layout.
 */

export const HEADING_CASES = ['asWritten', 'upper', 'smallCaps'] as const;
export type HeadingCase = (typeof HEADING_CASES)[number];
export const HEADING_ALIGNS = ['center', 'left', 'right'] as const;
export type HeadingAlign = (typeof HEADING_ALIGNS)[number];
export const LEAD_INS = ['none', 'words', 'line'] as const;
export type LeadIn = (typeof LEAD_INS)[number];
export const FIGURES = ['default', 'oldstyle', 'lining'] as const;
export type Figures = (typeof FIGURES)[number];
export const BOX_BORDERS = ['solid', 'double', 'dashed', 'none'] as const;
export type BoxBorder = (typeof BOX_BORDERS)[number];

export interface DesignSettings {
  heading: {
    /** One of HEADING_DESIGNS. */
    design: string;
    case: HeadingCase;
    /** Letter spacing in thousandths of an em. */
    tracking: number;
    align: HeadingAlign;
    /** Size as a multiple of the body text. */
    size: number;
    /** The word before a chapter number ("Chapter", "Book"); empty keeps what the manuscript says. */
    prefix: string;
    /** An ornament id (ORNAMENTS) shown by designs that have a slot for one; empty for none. */
    ornament: string;
    /** A picture from Art (`art:<id>`) shown above each chapter heading; empty for none. */
    image: string;
    /** Extra space above and below the heading, in ems of the heading's own size (0 keeps the design's own). */
    spaceBefore: number;
    spaceAfter: number;
  };
  firstParagraph: {
    /** Height of the drop cap in lines (2 to 5). */
    dropLines: number;
    leadIn: LeadIn;
    /** How many words are set in small capitals when `leadIn` is `words`. */
    leadInWords: number;
    noIndent: boolean;
    /** The drop cap's own look: a family (empty = the heading font if set, else the body), a size scale, a colour (empty = the text colour), the gap to the text in ems, and bold. */
    dropFont: string;
    dropSize: number;
    dropColour: string;
    dropGap: number;
    dropBold: boolean;
  };
  /** OpenType choices for the body text; each applies only where the font has the feature. */
  type: { figures: Figures; ligatures: boolean; kerning: boolean };
  /** An ornament id for scene breaks; empty keeps the glyph text. */
  sceneOrnament: string;
  elements: {
    stats: { border: BoxBorder; fill: string; titleBar: boolean };
    system: { border: BoxBorder; fill: string };
    notice: { border: BoxBorder; fill: string };
    texts: { left: string; right: string };
    /** Fonts for letters and handwritten notes: a bundled family, or empty for the book's own. */
    letterFont: string;
    handwrittenFont: string;
    /** Fonts for system boxes and stat sheets (a monospace face) and for text-message bubbles (a sans face); empty keeps the generic family. */
    systemFont: string;
    textFont: string;
    /** Indent per step in verse, in tenths of an em. */
    verseIndent: number;
    /** The usual title of each titled element, used where an element has none of its own. Absent means none. */
    titles?: Partial<Record<'stats' | 'system' | 'notice' | 'texts' | 'letter' | 'handwritten', string>>;
    /** Print in greys only (a black-and-white interior). */
    bwSafe: boolean;
  };
}

export const defaultDesign = (): DesignSettings => ({
  heading: { design: 'classic', case: 'asWritten', tracking: 0, align: 'center', size: 1.6, prefix: '', ornament: '', image: '', spaceBefore: 0, spaceAfter: 0 },
  firstParagraph: { dropLines: 3, leadIn: 'none', leadInWords: 3, noIndent: true, dropFont: '', dropSize: 1, dropColour: '', dropGap: 0.08, dropBold: true },
  type: { figures: 'default', ligatures: true, kerning: true },
  sceneOrnament: '',
  elements: {
    stats: { border: 'solid', fill: '#e8e8e8', titleBar: true },
    system: { border: 'solid', fill: '#f0f0f0' },
    notice: { border: 'double', fill: '#e0e0e0' },
    texts: { left: '#e6e6e6', right: '#c4c4c4' },
    letterFont: '',
    handwrittenFont: '',
    systemFont: '',
    textFont: '',
    verseIndent: 15,
    bwSafe: true
  }
});

// ---- ornaments -----------------------------------------------------------------------------------------------------------

export interface Ornament {
  id: string;
  label: string;
  /** What stands in for it where a picture cannot go (Word). */
  glyph: string;
  /** A small SVG, black on transparent. */
  svg: string;
}

const svg = (w: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} 24" width="${w}" height="24" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ORNAMENTS: readonly Ornament[] = [
  { id: 'rule', label: 'Plain rule', glyph: '—————', svg: svg(120, '<path d="M4 12h112"/>') },
  { id: 'double-rule', label: 'Double rule', glyph: '═════', svg: svg(120, '<path d="M4 9h112M4 15h112"/>') },
  { id: 'diamond-rule', label: 'Rule with diamond', glyph: '——◆——', svg: svg(120, '<path d="M4 12h48M68 12h48"/><path d="M60 5l7 7-7 7-7-7z" fill="#000"/>') },
  { id: 'dots', label: 'Three dots', glyph: '•  •  •', svg: svg(60, '<circle cx="14" cy="12" r="2.2" fill="#000"/><circle cx="30" cy="12" r="2.2" fill="#000"/><circle cx="46" cy="12" r="2.2" fill="#000"/>') },
  { id: 'stars', label: 'Three stars', glyph: '✦ ✦ ✦', svg: svg(80, '<path d="M16 5l2 5 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1z M40 5l2 5 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1z M64 5l2 5 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1z" fill="#000" stroke="none"/>') },
  { id: 'asterism', label: 'Asterism', glyph: '⁂', svg: svg(40, '<path d="M20 4v9M16 7l8 4M24 7l-8 4M10 14v9M6 17l8 4M14 17l-8 4M30 14v9M26 17l8 4M34 17l-8 4"/>') },
  { id: 'diamonds', label: 'Diamonds', glyph: '◆ ◆ ◆', svg: svg(80, '<path d="M16 6l6 6-6 6-6-6z M40 6l6 6-6 6-6-6z M64 6l6 6-6 6-6-6z" fill="#000" stroke="none"/>') },
  { id: 'wave', label: 'Wave', glyph: '∿∿∿', svg: svg(120, '<path d="M4 12c8-10 16 10 24 0s16 10 24 0 16 10 24 0 16 10 24 0 8 5 12 3"/>') },
  { id: 'fleuron', label: 'Fleuron', glyph: '❦', svg: svg(48, '<path d="M24 20c-8-4-12-9-9-13 3-3 7-1 9 3 2-4 6-6 9-3 3 4-1 9-9 13z" fill="#000" stroke="none"/>') },
  { id: 'laurel', label: 'Laurel', glyph: '❧', svg: svg(120, '<path d="M60 18c-10 0-20-3-30-10M60 18c10 0 20-3 30-10M36 9c-1 4 1 7 4 8M46 12c-1 4 1 6 4 7M84 9c1 4-1 7-4 8M74 12c1 4-1 6-4 7"/>') },
  { id: 'sword', label: 'Sword', glyph: '†', svg: svg(120, '<path d="M8 12h86M94 7v10M98 9l14 3-14 3"/><circle cx="6" cy="12" r="2" fill="#000"/>') },
  { id: 'crown-line', label: 'Crown line', glyph: '♔', svg: svg(120, '<path d="M4 12h42M74 12h42M50 17l-2-8 5 4 7-6 7 6 5-4-2 8z"/>') },
  { id: 'heart-rule', label: 'Heart rule', glyph: '♥', svg: svg(120, '<path d="M4 12h44M72 12h44"/><path d="M60 18c-9-5-10-10-6-11 3-1 5 1 6 3 1-2 3-4 6-3 4 1 3 6-6 11z" fill="#000" stroke="none"/>') },
  { id: 'chain', label: 'Chain', glyph: '○○○', svg: svg(120, '<circle cx="24" cy="12" r="5"/><circle cx="40" cy="12" r="5"/><circle cx="56" cy="12" r="5"/><circle cx="72" cy="12" r="5"/><circle cx="88" cy="12" r="5"/>') }
];

export const ornamentById = (id: string): Ornament | undefined => ORNAMENTS.find((o) => o.id === id);
/** The key an ornament has in a book's picture store. */
export const ornamentSrc = (id: string): string => `ornament:${id}`;
export const isOrnamentSrc = (src: string): boolean => src.startsWith('ornament:');
/** An ornament for the ebook. A reader's dark mode cannot recolour the inside of a picture, so it is drawn in a grey that shows on white, sepia and dark pages. Print keeps black. */
export const ebookOrnamentSvg = (black: string): string => black.replace(/"#000"/g, '"#808080"');

// ---- heading designs ---------------------------------------------------------------------------------------------------

export interface HeadingDesign {
  id: string;
  label: string;
  /** Where an ornament goes when one is chosen. */
  orn: 'top' | 'bottom' | 'both' | 'flank';
  /** Rules shown (the `hd-rule` spans). */
  rule: 'none' | 'between' | 'around' | 'above' | 'below';
  /** The number line on its own line above the title (otherwise "Chapter One: Title" runs on). */
  stacked: boolean;
  /** Extra CSS for `h1.chapter.hd-<id>`; `$` stands for the selector. */
  css: string;
}

const D = (id: string, label: string, orn: HeadingDesign['orn'], rule: HeadingDesign['rule'], stacked: boolean, css = ''): HeadingDesign => ({ id, label, orn, rule, stacked, css });

export const HEADING_DESIGNS: readonly HeadingDesign[] = [
  D('classic', 'Classic (“Chapter One: Title”)', 'bottom', 'none', false),
  D('stacked', 'Number over title', 'bottom', 'none', true, '$ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; margin-bottom: 0.4em; }'),
  D('stacked-italic', 'Number over italic title', 'bottom', 'none', true, '$ .hd-title { font-style: italic; } $ .hd-num { font-size: 0.7em; margin-bottom: 0.3em; }'),
  D('rule-between', 'Number, rule, title', 'bottom', 'between', true, '$ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; }'),
  D('rules-around', 'Title between two rules', 'bottom', 'around', true, '$ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; }'),
  D('orn-above', 'Ornament above', 'top', 'none', true, '$ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; }'),
  D('orn-below', 'Ornament below', 'bottom', 'none', true, '$ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; }'),
  D('orn-both', 'Ornaments above and below', 'both', 'none', true),
  D('small-caps', 'Small-caps number', 'bottom', 'none', true, '$ .hd-num { font-variant: small-caps; font-size: 0.8em; letter-spacing: 0.12em; }'),
  D('big-numeral', 'Large numeral', 'bottom', 'between', true, '$ .hd-num { font-size: 2.6em; line-height: 1; font-weight: 400; }'),
  D('left-numeral', 'Left, large numeral', 'bottom', 'none', true, '$ { text-align: left !important; } $ .hd-num { font-size: 2.4em; line-height: 1; }'),
  D('left-rule', 'Left, rule below', 'bottom', 'below', true, '$ { text-align: left !important; } $ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; }'),
  D('spaced-caps', 'Spaced capitals', 'bottom', 'none', true, '$ .hd-num, $ .hd-title { text-transform: uppercase; letter-spacing: 0.2em; } $ .hd-num { font-size: 0.7em; }'),
  D('boxed', 'Boxed', 'bottom', 'none', true, '$ { border: 1.5pt solid #000; padding: 0.7em 1em; display: block; margin-left: 1.5em; margin-right: 1.5em; } $ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; }'),
  D('underlined', 'Underlined title', 'bottom', 'none', true, '$ .hd-title { border-bottom: 1pt solid #000; padding-bottom: 0.25em; display: inline-block; } $ .hd-num { font-size: 0.7em; }'),
  D('circled', 'Number in a ring', 'bottom', 'none', true, '$ .hd-num { display: inline-block; border: 1.2pt solid #000; border-radius: 50%; min-width: 2.2em; line-height: 2.1em; height: 2.2em; font-size: 0.9em; margin-bottom: 0.6em; }'),
  D('flanked', 'Ornaments beside the number', 'flank', 'none', true, '$ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; }'),
  D('sunk', 'Sunk, title only', 'bottom', 'none', true, '$ { margin-top: 18% !important; } $ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; }'),
  D('title-large', 'Large title', 'bottom', 'none', true, '$ .hd-num { display: none; } $ .hd-title { font-size: 1.25em; }'),
  D('bar', 'Heavy bar above', 'bottom', 'above', true, '$ .hd-rule { border-top-width: 4pt !important; width: 100% !important; } $ { text-align: left !important; } $ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; }'),
  D('double-rule', 'Double rule below', 'bottom', 'below', true, '$ .hd-rule { border-top: 3pt double #000 !important; width: 4em !important; } $ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; }'),
  D('banner', 'Reversed banner', 'bottom', 'none', true, '$ { background: #000; color: #fff; padding: 0.7em 0.5em; } $ .hd-num { font-size: 0.7em; letter-spacing: 0.15em; text-transform: uppercase; }'),
  D('minimal', 'Minimal, small', 'bottom', 'none', true, '$ { font-size: 1.1em !important; } $ .hd-num { display: inline; margin-right: 0.5em; } $ .hd-title { display: inline; }'),
  D('dotted-number', 'Number between dots', 'bottom', 'none', true, '$ .hd-num::before { content: "· "; } $ .hd-num::after { content: " ·"; } $ .hd-num { font-size: 0.9em; margin-bottom: 0.4em; }')
];

export const headingDesignById = (id: string): HeadingDesign => HEADING_DESIGNS.find((d) => d.id === id) ?? HEADING_DESIGNS[0]!;

// ---- CSS ------------------------------------------------------------------------------------------------------------------

const HEX = /^#[0-9a-fA-F]{6}$/;
const hex = (v: string, fallback: string) => (HEX.test(v) ? v : fallback);

/** A grey of about the same lightness, for a black-and-white interior. */
function grey(c: string): string {
  if (!HEX.test(c)) return '#e6e6e6';
  const n = parseInt(c.slice(1), 16);
  const y = Math.round(0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255));
  const h = y.toString(16).padStart(2, '0');
  return `#${h}${h}${h}`;
}

const borderCss = (b: BoxBorder, thin = '1pt', thick = '3pt'): string => (b === 'none' ? 'border: 0;' : b === 'double' ? `border: ${thick} double #000;` : b === 'dashed' ? `border: ${thin} dashed #000;` : `border: ${thin} solid #000;`);

/** The CSS for a book's design. `families` gives the CSS font stack for a family name (it differs between the ebook and print). */
export function designCss(d: DesignSettings, medium: 'ebook' | 'print', stack: (family: string) => string, dropCaps = false): string {
  const h = d.heading;
  const des = headingDesignById(h.design);
  const sel = `h1.chapter.hd-${des.id}`;
  const out: string[] = [];
  // the heading's controls
  const tr = h.tracking ? `letter-spacing: ${(h.tracking / 1000).toFixed(3)}em;` : '';
  const cs = h.case === 'upper' ? 'text-transform: uppercase;' : h.case === 'smallCaps' ? 'font-variant: small-caps;' : '';
  out.push(`h1.chapter { font-size: ${h.size}em; text-align: ${h.align}; ${tr} ${cs} }`);
  // extra space: print adds it in its own chapter rule (which also has the chapter drop); the ebook has no such rule
  if (medium === 'ebook' && (h.spaceBefore || h.spaceAfter)) out.push(`h1.chapter { padding-top: ${h.spaceBefore}em; padding-bottom: ${h.spaceAfter}em; }`);
  const t = d.type;
  const body: string[] = [];
  if (t.figures !== 'default') body.push(`font-variant-numeric: ${t.figures === 'oldstyle' ? 'oldstyle-nums' : 'lining-nums'};`);
  if (!t.ligatures) body.push('font-variant-ligatures: none;');
  if (!t.kerning) body.push('font-kerning: none;');
  if (body.length) out.push(`body { ${body.join(' ')} }`);
  if (des.id !== 'classic') {
    out.push(`h1.chapter.hd span { display: block; }`);
    out.push(`h1.chapter.hd .hd-rule { display: none; border-top: 0.75pt solid #000; width: 3em; margin: 0.5em ${h.align === 'center' ? 'auto' : '0'}; height: 0; }`);
    out.push(`h1.chapter.hd .hd-orn { display: none; margin: 0.5em ${h.align === 'center' ? 'auto' : '0'}; text-align: ${h.align}; line-height: 1; }`);
    out.push(`h1.chapter.hd .hd-orn img { height: 0.9em; width: auto; max-width: 100%; }`);
    out.push(`h1.chapter.hd .hd-title { font-weight: inherit; }`);
    const rule = des.rule;
    if (rule === 'between') out.push(`${sel} .hd-rule.r-mid { display: block; }`);
    if (rule === 'around') out.push(`${sel} .hd-rule.r-mid, ${sel} .hd-rule.r-end { display: block; }`);
    if (rule === 'above') out.push(`${sel} .hd-rule.r-top { display: block; }`);
    if (rule === 'below') out.push(`${sel} .hd-rule.r-end { display: block; }`);
    const top = des.orn === 'top' || des.orn === 'both' || des.orn === 'flank';
    const bottom = des.orn === 'bottom' || des.orn === 'both';
    if (top) out.push(`${sel} .hd-orn-top { display: block; }`);
    if (bottom) out.push(`${sel} .hd-orn-bottom { display: block; }`);
    if (des.orn === 'flank') out.push(`${sel} .hd-orn-bottom { display: none; } ${sel} .hd-orn-top { margin-bottom: 0.2em; }`);
    if (des.css) out.push(des.css.replace(/\$/g, sel));
  }
  // first paragraph
  const f = d.firstParagraph;
  out.push(`p.opener { text-indent: 0; }`);
  if (dropCaps) out.push(dropCapRule(f, stack));
  if (f.leadIn === 'line') out.push(`p.opener::first-line { font-variant: small-caps; letter-spacing: 0.05em; }`);
  if (f.leadIn === 'words') out.push(`span.leadin { font-variant: small-caps; letter-spacing: 0.05em; }`);
  out.push(`h1.chapter + p.first, p.opener.first { text-indent: ${f.noIndent ? '0' : 'inherit'}; }`);
  // element styles
  const e = d.elements;
  const bw = medium === 'print' && e.bwSafe;
  const fill = (c: string, fb: string) => (bw ? grey(hex(c, fb)) : hex(c, fb));
  // text on a fill sets its own colour, so a reader's dark theme (light text on a dark page) cannot put light text on a light box
  const ink = (c: string) => {
    const n = parseInt(c.slice(1), 16);
    const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255) > 0.18 ? '#111' : '#fff';
  };
  const filled = (c: string, fb: string) => `background: ${fill(c, fb)}; color: ${ink(fill(c, fb))};`;
  out.push(`table.stats { ${borderCss(e.stats.border, '1.5pt', '3pt')} }`);
  out.push(`table.stats caption, table.stats th.stats-title { ${e.stats.titleBar ? filled(e.stats.fill, '#e8e8e8') : 'background: none;'} }`);
  // a titled element is a fieldset (a table on Kindle): the same border and fill, with the fill behind its title too, so the title reads
  out.push(`fieldset.box.stats, table.box.stats { ${borderCss(e.stats.border, '1.5pt', '3pt')} }`);
  if (e.stats.titleBar) out.push(`fieldset.box.stats legend, table.box.stats th.box-title { ${filled(e.stats.fill, '#e8e8e8')} }`);
  const system = `${borderCss(e.system.border)} ${filled(e.system.fill, '#f0f0f0')}`;
  const notice = `${borderCss(e.notice.border, '1pt', '4pt')} ${filled(e.notice.fill, '#e0e0e0')}`;
  out.push(`aside.box.system, fieldset.box.system, table.box.system { ${system} }`);
  out.push(`aside.box.notice, fieldset.box.notice, table.box.notice { ${notice} }`);
  out.push(`fieldset.box.system legend { ${filled(e.system.fill, '#f0f0f0')} }`);
  out.push(`fieldset.box.notice legend { ${filled(e.notice.fill, '#e0e0e0')} }`);
  out.push(`div.texts p.msg.left { ${filled(e.texts.left, '#e6e6e6')} }`);
  out.push(`div.texts p.msg.right { ${filled(e.texts.right, '#c4c4c4')} }`);
  if (e.systemFont) out.push(`aside.box, aside.box p, fieldset.box.system p, fieldset.box.notice p, table.stats { font-family: ${stack(e.systemFont)}; }`);
  if (e.textFont) out.push(`div.texts p.msg { font-family: ${stack(e.textFont)}; }`);
  if (e.letterFont) out.push(`div.letter, div.letter p { font-family: ${stack(e.letterFont)}; }`);
  if (e.handwrittenFont) out.push(`div.letter.hand, div.letter.hand p { font-family: ${stack(e.handwrittenFont)}; }`);
  const step = e.verseIndent / 10;
  out.push(...[1, 2, 3, 4, 5, 6].map((k) => `div.verse p.vl.i${k} { padding-left: ${(2 + k * step).toFixed(2)}em; }`));
  return out.join('\n');
}

/** The opening paragraph's drop cap as one rule, so the drop cap is composed with its paragraph (a float the text wraps around), never overlaid. */
export function dropCapRule(f: DesignSettings['firstParagraph'], stack: (family: string) => string): string {
  const size = (f.dropLines * 1.07 * f.dropSize).toFixed(2);
  const face = f.dropFont ? ` font-family: ${stack(f.dropFont)};` : '';
  const colour = f.dropColour ? ` color: ${f.dropColour};` : '';
  return `p.opener::first-letter { float: left; font-size: ${size}em; line-height: 0.8; padding-right: ${Number(f.dropGap.toFixed(2))}em; padding-top: 0.05em; font-weight: ${f.dropBold ? 700 : 400};${face}${colour} }`;
}

// ---- defensive parsing ---------------------------------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : d);
const num = (v: unknown, d: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const text = (v: unknown, d: string, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : d);
const colour = (v: unknown, d: string) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : d);
const ornament = (v: unknown) => (typeof v === 'string' && ORNAMENTS.some((o) => o.id === v) ? v : '');
const family = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f"'\\<>{};}]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100) : '');

/** Whatever was on disk, as valid design settings: anything unknown or wrong-typed falls back to the default. */
export function sanitizeDesign(raw: unknown): DesignSettings {
  const d = defaultDesign();
  if (!isObj(raw)) return d;
  const h = isObj(raw.heading) ? raw.heading : {};
  const f = isObj(raw.firstParagraph) ? raw.firstParagraph : {};
  const ty = isObj(raw.type) ? raw.type : {};
  const e = isObj(raw.elements) ? raw.elements : {};
  const st = isObj(e.stats) ? e.stats : {};
  const sy = isObj(e.system) ? e.system : {};
  const no = isObj(e.notice) ? e.notice : {};
  const tx = isObj(e.texts) ? e.texts : {};
  const img = typeof h.image === 'string' && /^art:[A-Za-z0-9_-]{1,80}$/.test(h.image.trim()) ? h.image.trim() : '';
  return {
    heading: {
      design: HEADING_DESIGNS.some((x) => x.id === h.design) ? (h.design as string) : d.heading.design,
      case: oneOf(h.case, HEADING_CASES, d.heading.case),
      tracking: Math.round(num(h.tracking, d.heading.tracking, 0, 400)),
      align: oneOf(h.align, HEADING_ALIGNS, d.heading.align),
      size: Math.round(num(h.size, d.heading.size, 0.8, 3) * 20) / 20,
      prefix: text(h.prefix, '', 30),
      ornament: ornament(h.ornament),
      image: img,
      spaceBefore: Math.round(num(h.spaceBefore, 0, 0, 4) * 20) / 20,
      spaceAfter: Math.round(num(h.spaceAfter, 0, 0, 4) * 20) / 20
    },
    firstParagraph: {
      dropLines: Math.round(num(f.dropLines, d.firstParagraph.dropLines, 2, 5)),
      leadIn: oneOf(f.leadIn, LEAD_INS, d.firstParagraph.leadIn),
      leadInWords: Math.round(num(f.leadInWords, d.firstParagraph.leadInWords, 1, 8)),
      noIndent: bool(f.noIndent, d.firstParagraph.noIndent),
      dropFont: family(f.dropFont),
      dropSize: Math.round(num(f.dropSize, d.firstParagraph.dropSize, 0.7, 1.4) * 20) / 20,
      dropColour: typeof f.dropColour === 'string' && f.dropColour === '' ? '' : colour(f.dropColour, ''),
      dropGap: Math.round(num(f.dropGap, d.firstParagraph.dropGap, 0, 0.5) * 100) / 100,
      dropBold: bool(f.dropBold, d.firstParagraph.dropBold)
    },
    type: { figures: oneOf(ty.figures, FIGURES, d.type.figures), ligatures: bool(ty.ligatures, d.type.ligatures), kerning: bool(ty.kerning, d.type.kerning) },
    sceneOrnament: ornament(raw.sceneOrnament),
    elements: {
      stats: { border: oneOf(st.border, BOX_BORDERS, d.elements.stats.border), fill: colour(st.fill, d.elements.stats.fill), titleBar: bool(st.titleBar, d.elements.stats.titleBar) },
      system: { border: oneOf(sy.border, BOX_BORDERS, d.elements.system.border), fill: colour(sy.fill, d.elements.system.fill) },
      notice: { border: oneOf(no.border, BOX_BORDERS, d.elements.notice.border), fill: colour(no.fill, d.elements.notice.fill) },
      texts: { left: colour(tx.left, d.elements.texts.left), right: colour(tx.right, d.elements.texts.right) },
      letterFont: family(e.letterFont),
      handwrittenFont: family(e.handwrittenFont),
      systemFont: family(e.systemFont),
      textFont: family(e.textFont),
      verseIndent: Math.round(num(e.verseIndent, d.elements.verseIndent, 5, 40)),
      bwSafe: bool(e.bwSafe, d.elements.bwSafe),
      ...usualTitles(e.titles)
    }
  };
}

function usualTitles(v: unknown): { titles?: DesignSettings['elements']['titles'] } {
  const kept = (['stats', 'system', 'notice', 'texts', 'letter', 'handwritten'] as const).flatMap((k) => {
    const t = (v as Record<string, unknown> | null | undefined)?.[k];
    return typeof t === 'string' && t.trim() ? [[k, t.replace(/\s+/g, ' ').slice(0, 80)] as const] : [];
  });
  return kept.length ? { titles: Object.fromEntries(kept) } : {};
}

/** The families a design asks for beyond the book's own fonts (letters, handwriting, system boxes, text bubbles), each once. */
export const designFontFamilies = (d: DesignSettings): string[] => [...new Set([d.firstParagraph.dropFont, d.elements.letterFont, d.elements.handwrittenFont, d.elements.systemFont, d.elements.textFont].filter(Boolean))];
