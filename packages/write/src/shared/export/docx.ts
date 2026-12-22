import {
  AlignmentType,
  Bookmark,
  convertInchesToTwip,
  Document,
  BorderStyle,
  ExternalHyperlink,
  Footer,
  FootnoteReferenceRun,
  ImageRun,
  InternalHyperlink,
  LevelFormat,
  PageBreak,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ISectionOptions
} from 'docx';
import { bundledFont } from './fonts';
import type { BookBuild, BuiltChapter } from './assemble';
import { ornamentById } from './design';
import type { Align } from '../align';
import type { Block, Inline } from './manuscript';
import type { MatterPage, PageBlock } from './matter';
import { safeUrl } from './matter';
import { parseImageDataUrl } from './images';
import { trimByKey } from './trim';

/** The non-breaking space the skill requires for the blank paragraph between body paragraphs. */
export const NBSP = String.fromCharCode(160);

/** Word has none of the shipped fonts, so a Word file names Garamond; a font uploaded to the Studio is named as itself (the file says which font to use). */
const DEFAULT_FONT_NAME = 'Garamond';
const docxFont = (family: string, fallback: string): string => (bundledFont(family)?.library ? bundledFont(family)!.family : fallback);

interface RunStyle {
  bold?: boolean;
  italics?: boolean;
  code?: boolean;
  /** A different face (a boxed message is set in a typewriter face). */
  font?: string;
}

/** How a boxed element looks: its type, shading and indent. */
interface Deco {
  run?: RunStyle;
  shade?: string;
  left?: number;
  right?: number;
  box?: boolean;
}

type Flow = Paragraph | Table;

/**
 * Builds the ebook-import DOCX (Reedsy / Kindle Create). Rules from the format-for-kdp skill:
 * Garamond, justified, no first-line indent by default, a *non-breaking-space* paragraph between
 * body paragraphs (a truly empty one gets stripped by importers), explicit page size, two sections
 * (unnumbered front matter, numbered body), explicit centring, black Heading 1.
 * The contents list is static and linked but has no page numbers: pages can't be measured without Word.
 */
export async function buildDocx(book: BookBuild): Promise<Uint8Array> {
  /** Word numbers footnotes itself; each needs an id of its own across the whole file. */
  const notes: Record<string, { children: Paragraph[] }> = {};
  const noteIds = new Map<string, number>();
  const s = book.settings.docx;
  const trim = trimByKey(s.trim);
  const size = Math.round(s.fontSize * 2); // half-points
  const gap = s.paragraphStyle === 'blockGap';
  const indent = s.paragraphStyle === 'indent';
  const dz = book.settings.design;
  const FONT = docxFont(book.settings.pdf.font, DEFAULT_FONT_NAME);
  const sceneBreak = (dz.sceneOrnament && ornamentById(dz.sceneOrnament)?.glyph) || book.settings.sceneBreak;
  const margin = convertInchesToTwip(0.75);
  /** One blank line (in twips) after every back-matter paragraph, line and link. */
  const BACK_GAP = Math.round(size * 10 * 1.2);

  const run = (text: string, st: RunStyle = {}, extra: Record<string, unknown> = {}) =>
    new TextRun({ text, font: st.code ? 'Courier New' : (st.font ?? FONT), size, bold: st.bold, italics: st.italics, ...extra });

  let curChapter = '';
  const runsFor = (inlines: Inline[], st: RunStyle = {}): (TextRun | ExternalHyperlink | FootnoteReferenceRun)[] =>
    inlines.flatMap((i): (TextRun | ExternalHyperlink | FootnoteReferenceRun)[] => {
      switch (i.t) {
        case 'text':
          return [run(i.text, st)];
        case 'em':
          return runsFor(i.children, { ...st, italics: true });
        case 'strong':
          return runsFor(i.children, { ...st, bold: true });
        case 'code':
          return [run(i.text, { ...st, code: true })];
        case 'br':
          return [new TextRun({ break: 1 })];
        case 'fnref': {
          const id = noteIds.get(`${curChapter}:${i.n}`);
          return id ? [new FootnoteReferenceRun(id)] : [];
        }
        case 'link': {
          const url = safeUrl(i.url);
          return url
            ? [new ExternalHyperlink({ link: url, children: [new TextRun({ text: textOf(i.children), font: FONT, size, color: '0563C1', underline: {} })] })]
            : runsFor(i.children, st);
        }
      }
    });
  const textOf = (inl: Inline[]): string => inl.map((x) => (x.t === 'text' || x.t === 'code' ? x.text : x.t === 'br' ? ' ' : x.t === 'fnref' ? '' : textOf(x.children))).join('');

  const alignment = (a: Align | undefined, fallback: (typeof AlignmentType)[keyof typeof AlignmentType]) =>
    a === 'center' ? AlignmentType.CENTER : a === 'right' ? AlignmentType.RIGHT : a === 'left' ? AlignmentType.LEFT : a === 'justify' ? AlignmentType.JUSTIFIED : fallback;
  const bodyDefault = s.bodyAlign === 'left' ? AlignmentType.LEFT : AlignmentType.JUSTIFIED;
  const edge = { style: BorderStyle.SINGLE, size: 6, color: '444444', space: 4 };
  const body = (children: (TextRun | ExternalHyperlink | FootnoteReferenceRun)[], opts: { first?: boolean; quote?: boolean; align?: Align; deco?: Deco } = {}) =>
    new Paragraph({
      children,
      alignment: alignment(opts.align, opts.deco ? AlignmentType.LEFT : bodyDefault),
      spacing: { before: 0, after: 0 },
      ...(opts.deco?.shade ? { shading: { type: ShadingType.CLEAR, fill: opts.deco.shade, color: 'auto' } } : {}),
      ...(opts.deco?.box ? { border: { top: edge, bottom: edge, left: edge, right: edge } } : {}),
      indent: {
        firstLine: indent && !opts.first && !opts.quote && !opts.deco && opts.align !== 'center' && opts.align !== 'right' ? Math.round(0.3 * 1440) : 0,
        ...(opts.quote ? { left: convertInchesToTwip(0.4), right: convertInchesToTwip(0.4) } : {}),
        ...(opts.deco ? { left: opts.deco.left ?? convertInchesToTwip(0.4), right: opts.deco.right ?? convertInchesToTwip(0.4) } : {})
      }
    });
  const maxW = Math.round((trim.width - 1.5) * 96);
  const maxH = Math.round((trim.height - 2.5) * 96);
  const imageParas = (b: Extract<Block, { t: 'image' }>): Paragraph[] => {
    const img = book.images.get(b.src);
    if (!img) return [];
    const frac = b.mode === 'small' ? 0.4 : 1;
    const k = Math.min((maxW * frac) / img.width, maxH / img.height, 1.5);
    const out: Paragraph[] = [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 120, after: 120 },
        keepNext: !!b.caption?.length,
        ...(b.mode === 'full-page' || b.mode === 'full-bleed' ? { pageBreakBefore: true } : {}),
        children: [new ImageRun({ type: img.mime === 'image/png' ? 'png' : 'jpg', data: img.bytes, transformation: { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) }, altText: { name: img.path, title: b.alt || img.path, description: b.alt } })]
      })
    ];
    if (b.caption?.length) out.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 0, after: 120 }, children: runsFor(b.caption, { italics: true }) }));
    return out;
  };
  const cellEdge = { style: BorderStyle.SINGLE, size: 8, color: '444444' };
  const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const statsTable = (b: Extract<Block, { t: 'stats' }>): Table => {
    const rows: TableRow[] = [];
    const cell = (children: (TextRun | ExternalHyperlink | FootnoteReferenceRun)[], o: { w: number; span?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; fill?: string; top?: boolean }) =>
      new TableCell({
        width: { size: o.w, type: WidthType.PERCENTAGE },
        columnSpan: o.span,
        shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: 'auto' } : undefined,
        borders: { top: o.top ? cellEdge : none, bottom: none, left: none, right: none },
        margins: { top: 40, bottom: 40, left: 120, right: 120 },
        children: [new Paragraph({ alignment: o.align ?? AlignmentType.LEFT, spacing: { before: 0, after: 0 }, children })]
      });
    if (b.title) rows.push(new TableRow({ cantSplit: true, tableHeader: true, children: [cell([run(b.title.toUpperCase(), { bold: true })], { w: 100, span: 2, align: AlignmentType.CENTER, fill: 'E6E6E6' })] }));
    b.sections.forEach((sec, si) =>
      sec.forEach((r, ri) =>
        rows.push(
          new TableRow({
            cantSplit: true,
            children: r.key
              ? [cell([run(r.key, { bold: true })], { w: 50, top: si > 0 && ri === 0 }), cell(runsFor(r.value), { w: 50, align: AlignmentType.RIGHT, top: si > 0 && ri === 0 })]
              : [cell(runsFor(r.value, { italics: true }), { w: 100, span: 2, align: AlignmentType.CENTER, top: si > 0 && ri === 0 })]
          })
        )
      )
    );
    return new Table({
      width: { size: 70, type: WidthType.PERCENTAGE },
      alignment: AlignmentType.CENTER,
      borders: { top: cellEdge, bottom: cellEdge, left: cellEdge, right: cellEdge, insideHorizontal: none, insideVertical: none },
      rows
    });
  };
  const elementTitle = (title: string) => new Paragraph({ children: [run(title.toUpperCase(), { bold: true })], alignment: AlignmentType.LEFT, spacing: { before: 0, after: 0 } });
  const blank = () => new Paragraph({ children: [new TextRun({ text: NBSP, font: FONT, size })], spacing: { before: 0, after: 0 } });
  const centered = (children: TextRun[], after = 0) => new Paragraph({ children, alignment: AlignmentType.CENTER, spacing: { before: 0, after } });

  /** Body blocks → paragraphs, with the blank (nbsp) paragraph between consecutive items when the style asks for it. */
  const blocksToParagraphs = (blocks: Block[], quote = false, inherit?: Align, deco?: Deco): Flow[] => {
    const items: { p: Flow[]; kind: Block['t'] }[] = [];
    let prev: Block['t'] | null = null;
    for (const b of blocks) {
      const first = prev === null || prev === 'scene' || prev === 'sub' || (prev !== 'para' && prev !== 'quote' && prev !== 'list' && prev !== 'code');
      switch (b.t) {
        case 'para':
          items.push({ kind: 'para', p: [body(runsFor(b.inlines, deco?.run), { first: first || !!b.noIndent, quote, align: b.align ?? inherit, deco })] });
          break;
        case 'scene':
          items.push({ kind: 'scene', p: [centered([run(sceneBreak)])] });
          break;
        case 'sub':
          items.push({
            kind: 'sub',
            p: [deco ? body(runsFor(b.inlines, { ...deco.run, bold: true }), { align: b.align, deco }) : new Paragraph({ children: runsFor(b.inlines, { bold: true }), alignment: alignment(b.align, AlignmentType.CENTER), spacing: { before: 0, after: 0 } })]
          });
          break;
        case 'quote':
          items.push({ kind: 'quote', p: blocksToParagraphs(b.blocks, true, b.align) });
          break;
        case 'stats':
          items.push({ kind: 'stats', p: [statsTable(b), new Paragraph({ children: [], spacing: { before: 0, after: 0 } })] });
          break;
        case 'box':
          {
          const boxed: Deco = { run: { font: docxFont(dz.elements.systemFont, 'Courier New') }, shade: b.kind === 'notice' ? 'E0E0E0' : 'F0F0F0', box: true };
          // Word cannot set a title into a border: it is the first line inside the box
          items.push({ kind: 'box', p: [...(b.title ? [body([run(b.title.toUpperCase(), { bold: true })], { deco: boxed })] : []), ...blocksToParagraphs(b.blocks, false, undefined, boxed)] });
          }
          break;
        case 'texts':
          items.push({
            kind: 'texts',
            p: [...(b.title ? [elementTitle(b.title)] : []), ...b.messages.map((m) =>
              body([...(m.name ? [run(`${m.name}: `, { bold: true, font: docxFont(dz.elements.textFont, 'Arial') })] : []), ...runsFor(m.inlines, { font: docxFont(dz.elements.textFont, 'Arial') })], {
                align: 'left',
                deco: { shade: m.side === 'right' ? 'D0D0D0' : 'EBEBEB', left: m.side === 'right' ? convertInchesToTwip(1.4) : convertInchesToTwip(0.2), right: m.side === 'right' ? convertInchesToTwip(0.2) : convertInchesToTwip(1.4) }
              })
            )]
          });
          break;
        case 'letter':
          items.push({ kind: 'letter', p: [...(b.title ? [elementTitle(b.title)] : []), ...blocksToParagraphs(b.blocks, false, b.align ?? 'left', { run: { italics: true }, left: convertInchesToTwip(0.6), right: convertInchesToTwip(0.6) })] });
          break;
        case 'verse':
          items.push({
            kind: 'verse',
            p: b.stanzas.flatMap((st, si) => [
              ...(si > 0 ? [blank()] : []),
              ...st.map(
                (l) =>
                  new Paragraph({
                    children: runsFor(l.inlines),
                    alignment: alignment(b.align, AlignmentType.LEFT),
                    spacing: { before: 0, after: 0 },
                    indent: { left: convertInchesToTwip(0.8 + l.indent * 0.3), hanging: convertInchesToTwip(0.3) }
                  })
              )
            ])
          });
          break;
        case 'image':
          items.push({ kind: 'image', p: imageParas(b) });
          break;
        case 'pagebreak':
          items.push({ kind: 'pagebreak', p: [new Paragraph({ children: [new PageBreak()] })] });
          break;
        case 'space':
          items.push({ kind: 'space', p: Array.from({ length: b.lines }, () => blank()) });
          break;
        case 'list':
          items.push({
            kind: 'list',
            p: b.items.flatMap((it, idx) =>
              it.flatMap((blk) =>
                blk.t === 'para'
                  ? [
                      new Paragraph({
                        children: runsFor(blk.inlines),
                        alignment: alignment(b.align, AlignmentType.LEFT),
                        spacing: { before: 0, after: 0 },
                        ...(b.ordered ? { numbering: { reference: 'ordered', level: 0, instance: idx } } : { bullet: { level: 0 } })
                      })
                    ]
                  : []
              )
            )
          });
          break;
        case 'code':
          items.push({ kind: 'code', p: b.text.split('\n').map((l) => new Paragraph({ children: [run(l, { code: true })], spacing: { before: 0, after: 0 } })) });
          break;
      }
      prev = b.t;
    }
    const out: Flow[] = [];
    items.forEach((it, i) => {
      if (gap && i > 0 && items[i - 1].kind !== 'sub' && items[i - 1].kind !== 'space' && it.kind !== 'space' && it.kind !== 'pagebreak') out.push(blank()); // never right after a heading, never doubled
      out.push(...it.p);
    });
    return out;
  };

  // ---- front matter -----------------------------------------------------------------------
  /** Text runs for a field value; typed newlines become line breaks. */
  const textRuns = (text: string, st: RunStyle = {}) =>
    text.split('\n').map((l, i) => run(l, st, i > 0 ? { break: 1 } : {}));
  const pageBlock = (b: PageBlock, pageBreakBefore = false, backMatter = false): Paragraph => {
    const pb = pageBreakBefore ? { pageBreakBefore: true } : {};
    switch (b.t) {
      case 'title':
        return new Paragraph({ children: [new TextRun({ text: b.text, font: FONT, size: Math.round(size * 2.4), bold: true })], alignment: AlignmentType.CENTER, spacing: { before: 0, after: 200 }, ...pb });
      case 'subtitle':
        return new Paragraph({ children: [new TextRun({ text: b.text, font: FONT, size: Math.round(size * 1.3), italics: true })], alignment: AlignmentType.CENTER, spacing: { before: 0, after: 600 }, ...pb });
      case 'author':
        return new Paragraph({ children: [new TextRun({ text: b.text, font: FONT, size: Math.round(size * 1.3), bold: true })], alignment: AlignmentType.CENTER, spacing: { before: 0, after: 0 }, ...pb });
      case 'heading':
        return new Paragraph({ children: [new TextRun({ text: b.text, font: FONT, size: Math.round(size * 1.4), bold: true })], alignment: AlignmentType.CENTER, spacing: { before: 0, after: 360 }, ...pb });
      case 'line':
        return new Paragraph({ children: textRuns(b.text, { bold: b.bold }), alignment: AlignmentType.LEFT, spacing: { before: 0, after: backMatter ? BACK_GAP : 120 }, ...pb });
      case 'para': {
        const align = b.align === 'center' ? AlignmentType.CENTER : b.align === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT;
        return new Paragraph({ children: textRuns(b.text, { bold: b.bold, italics: b.italic }), alignment: align, spacing: { before: 0, after: backMatter ? BACK_GAP : 180 }, ...pb });
      }
      case 'subheading':
        return new Paragraph({ children: [new TextRun({ text: b.text, font: FONT, size: Math.round(size * 1.15), bold: true })], alignment: AlignmentType.LEFT, keepNext: true, spacing: { before: 120, after: 120 }, ...pb });
      case 'image':
        return new Paragraph({ children: [], spacing: { before: 0, after: 0 }, ...pb });
      case 'weblink':
        return new Paragraph({
          children: [new ExternalHyperlink({ link: safeUrl(b.url), children: [new TextRun({ text: b.url, font: FONT, size, color: '0563C1', underline: {} })] })],
          spacing: { before: 0, after: backMatter ? BACK_GAP : 120 },
          ...pb
        });
      case 'address':
        return new Paragraph({
          children: [
            new TextRun({ text: `${b.name}: `, font: FONT, size }),
            new ExternalHyperlink({ link: safeUrl(b.url), children: [new TextRun({ text: b.url, font: FONT, size, color: '0563C1', underline: {} })] })
          ],
          spacing: { before: 0, after: backMatter ? BACK_GAP : 120 },
          ...pb
        });
      case 'link':
        return new Paragraph({
          children: [new ExternalHyperlink({ link: safeUrl(b.url), children: [new TextRun({ text: b.label, font: FONT, size, color: '0563C1', underline: {} })] })],
          spacing: { before: 0, after: backMatter ? BACK_GAP : 120 },
          ...pb
        });
    }
  };
  /** An Also By book's cover, under its title; nothing if the stored picture cannot be read. */
  const coverParagraph = (b: Extract<PageBlock, { t: 'image' }>): Paragraph[] => {
    const img = parseImageDataUrl(b.src);
    if (!img) return [];
    const k = Math.min((maxW * 0.6) / img.width, (maxH * 0.5) / img.height);
    return [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: 120 },
        children: [new ImageRun({ type: img.mime === 'image/png' ? 'png' : 'jpg', data: img.bytes, transformation: { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) }, altText: { name: b.alt, title: b.alt, description: b.alt } })]
      })
    ];
  };
  const matterParagraphs = (p: MatterPage, startsNewPage: boolean): Paragraph[] =>
    p.blocks.filter((b) => b.t !== 'image').map((b, i) => pageBlock(b, startsNewPage && i === 0));

  const frontChildren: Paragraph[] = [];
  book.front.forEach((p, i) => {
    const ps = matterParagraphs(p, i > 0);
    if (p.id === 'title') frontChildren.push(new Paragraph({ children: [], spacing: { before: convertInchesToTwip(1.8), after: 0 } }));
    frontChildren.push(...ps);
  });
  // Contents (static: linked entries, no page numbers)
  frontChildren.push(
    new Paragraph({
      children: [new TextRun({ text: 'CONTENTS', font: FONT, size: Math.round(size * 1.4), bold: true })],
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 360 },
      pageBreakBefore: true
    })
  );
  for (const t of book.toc) {
    frontChildren.push(
      new Paragraph({
        children: [new InternalHyperlink({ anchor: t.id, children: [new TextRun({ text: t.label, font: FONT, size })] })],
        alignment: AlignmentType.LEFT,
        spacing: { before: 0, after: 160 },
        indent: t.level === 2 ? { left: 480 } : undefined
      })
    );
  }

  // ---- body: chapters + back matter ---------------------------------------------------------
  const caseOpts = { allCaps: dz.heading.case === 'upper', smallCaps: dz.heading.case === 'smallCaps' };
  const hSize = Math.round(size * dz.heading.size);
  const headingText = (c: BuiltChapter) =>
    c.heading.rest
      ? [new TextRun({ text: `${c.heading.prefix}: `, font: FONT, size: hSize, bold: true, color: '000000', ...caseOpts }), new TextRun({ text: c.heading.rest, font: FONT, size: hSize, bold: true, italics: true, color: '000000', ...caseOpts })]
      : [new TextRun({ text: c.heading.prefix, font: FONT, size: hSize, bold: true, color: '000000', ...caseOpts })];
  const headAlign = dz.heading.align === 'left' ? AlignmentType.LEFT : dz.heading.align === 'right' ? AlignmentType.RIGHT : AlignmentType.CENTER;
  const headOrnament = dz.heading.ornament ? ornamentById(dz.heading.ornament)?.glyph : '';

  const bodyChildren: Flow[] = [];
  /** Where each part page's section starts, and how far its content runs: a part page is a section of its own. */
  const partRanges: { from: number; to: number }[] = [];
  const noteParas = (c: BuiltChapter) => {
    for (const f of c.footnotes ?? []) {
      const id = Object.keys(notes).length + 1;
      noteIds.set(`${c.id}:${f.n}`, id);
      curChapter = c.id;
      notes[String(id)] = {
        children: f.blocks.flatMap((b) => (b.t === 'para' ? [new Paragraph({ children: runsFor(b.inlines), spacing: { before: 0, after: 0 } })] : []))
      };
    }
    curChapter = c.id;
  };
  let firstBody = true;
  for (const c of book.chapters) {
    noteParas(c);
    if (c.kind === 'part') {
      const from = bodyChildren.length;
      bodyChildren.push(
        new Paragraph({
          heading: 'Heading1',
          children: [new Bookmark({ id: c.id, children: [new TextRun({ text: c.heading.plain, font: FONT, size: Math.round(size * 2.2), bold: true, color: '000000' })] })],
          alignment: AlignmentType.CENTER,
          spacing: { before: convertInchesToTwip(2.2), after: 240 }
        }),
        ...blocksToParagraphs(c.blocks)
      );
      partRanges.push({ from, to: bodyChildren.length });
      firstBody = false;
      continue;
    }
    bodyChildren.push(
      new Paragraph({
        heading: 'Heading1',
        children: [new Bookmark({ id: c.id, children: headingText(c) })],
        alignment: headAlign,
        spacing: { before: 0, after: c.subtitle?.length ? 120 : 480 },
        // no page break before chapter 1: the section boundary already starts it fresh
        ...(!firstBody ? { pageBreakBefore: true } : {})
      })
    );
    firstBody = false;
    if (headOrnament) bodyChildren.push(new Paragraph({ alignment: headAlign, spacing: { before: 0, after: 240 }, children: [run(headOrnament)] }));
    if (c.subtitle?.length) bodyChildren.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 0, after: 360 }, children: runsFor(c.subtitle, { italics: true }) }));
    if (c.epigraph) {
      const ep = c.epigraph;
      const set = { run: { italics: true }, left: convertInchesToTwip(0.8), right: convertInchesToTwip(0.8) } as Deco;
      bodyChildren.push(...blocksToParagraphs(ep.blocks, false, 'center', set));
      if (ep.by?.length) bodyChildren.push(new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { before: 60, after: 360 }, indent: { right: convertInchesToTwip(0.8) }, children: [run('— '), ...runsFor(ep.by)] }));
      else bodyChildren.push(blank());
    }
    bodyChildren.push(...blocksToParagraphs(c.blocks));
  }
  for (const p of book.back) {
    let books = 0; // each book on the Also By page after the first starts a new page
    p.blocks.forEach((b, i) => {
      if (b.t === 'image') return void bodyChildren.push(...coverParagraph(b));
      if (i === 0 && b.t === 'heading') {
        bodyChildren.push(
          new Paragraph({
            heading: 'Heading1',
            children: [new Bookmark({ id: `back-${p.id}`, children: [new TextRun({ text: b.text, font: FONT, size: Math.round(size * 1.4), bold: true, color: '000000' })] })],
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 360 },
            pageBreakBefore: true
          })
        );
      } else bodyChildren.push(pageBlock(b, i === 0 || (b.t === 'subheading' && books++ > 0), true));
    });
  }

  const pageProps = { size: { width: convertInchesToTwip(trim.width), height: convertInchesToTwip(trim.height) }, margin: { top: margin, bottom: margin, left: margin, right: margin } };
  const footer = () => new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 20 })] })] });
  const sections: ISectionOptions[] = [{ properties: { page: pageProps }, children: frontChildren }];
  // The body is one numbered section, cut at each part page: a part page is a section of its own with no page number.
  let cursor = 0;
  let first = true;
  const bodySection = (children: Flow[], numbered: boolean) => {
    sections.push({
      properties: { page: first ? { ...pageProps, pageNumbers: { start: 1 } } : pageProps },
      footers: { default: numbered ? footer() : new Footer({ children: [new Paragraph({ children: [] })] }) },
      children: children as Paragraph[]
    });
    first = false;
  };
  for (const r of partRanges) {
    if (r.from > cursor) bodySection(bodyChildren.slice(cursor, r.from), true);
    bodySection(bodyChildren.slice(r.from, r.to), false);
    cursor = r.to;
  }
  if (cursor < bodyChildren.length || first) bodySection(bodyChildren.slice(cursor), true);

  const doc = new Document({
    creator: book.meta.author,
    title: book.meta.title,
    description: book.meta.subtitle || undefined,
    styles: {
      default: { document: { run: { font: FONT, size } } },
      paragraphStyles: [
        // Heading 1 would otherwise pull in Word's blue theme colour
        {
          id: 'Heading1',
          name: 'Heading 1',
          basedOn: 'Normal',
          next: 'Normal',
          quickFormat: true,
          run: { font: FONT, size: Math.round(size * 1.6), bold: true, color: '000000' },
          paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 0, after: 480 } }
        }
      ]
    },
    footnotes: notes,
    numbering: {
      config: [{ reference: 'ordered', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }]
    },
    sections
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}
