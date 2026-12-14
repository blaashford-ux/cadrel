/**
 * The facts the print preflight (kernel `runPrintPreflight`) measures, taken from the build and the finished PDF (docs/FORMAT-PLAN.md, F7).
 * Picture sizes on the page are *estimated from the layout rules* (the same ones the stylesheet applies: a picture is its natural size at 96 pixels
 * to the inch, shrunk to fit the text block or its mode's limit), not measured on the page, and the message says so through `where`.
 */
import { unzlibSync } from 'fflate';
import { imageInfo, type PrintFacts, type PrintImageFact } from '@cadrel/kernel';
import type { BookBuild } from './assemble';
import { gutterForPages, pageLimits, trimByKey } from './trim';

/** CSS pixels to the inch. */
const CSS_PPI = 96;
const BLEED_IN = 0.125;

/** Every dictionary in a PDF's objects, including those packed inside compressed object streams (which PDF 1.5 and later use for most of them). */
function pdfDictionaries(pdf: Uint8Array): string[] | null {
  const text = new TextDecoder('latin1').decode(pdf);
  if (!text.startsWith('%PDF')) return null;
  const dicts: string[] = [];
  for (const m of text.matchAll(/\d+\s+\d+\s+obj\s*(<<[\s\S]*?>>)\s*(stream\r?\n)?/g)) {
    const d = m[1]!;
    dicts.push(d);
    if (m[2] && /\/Type\s*\/ObjStm/.test(d)) {
      const len = Number(/\/Length\s+(\d+)/.exec(d)?.[1]);
      const first = Number(/\/First\s+(\d+)/.exec(d)?.[1]);
      const n = Number(/\/N\s+(\d+)/.exec(d)?.[1]);
      if (!len || !first || !n) return null;
      const start = m.index! + m[0].length;
      let body: Uint8Array;
      try {
        const raw = pdf.subarray(start, start + len);
        body = /\/FlateDecode/.test(d) ? unzlibSync(raw) : raw;
      } catch {
        return null;
      }
      const inner = new TextDecoder('latin1').decode(body);
      const nums = inner.slice(0, first).trim().split(/\s+/).map(Number);
      for (let i = 0; i < n; i++) {
        const at = first + (nums[2 * i + 1] ?? NaN);
        const end = i + 1 < n ? first + (nums[2 * i + 3] ?? NaN) : inner.length;
        if (Number.isNaN(at) || Number.isNaN(end)) return null;
        dicts.push(inner.slice(at, end));
      }
    }
  }
  return dicts;
}

/**
 * The fonts in a PDF and whether each is embedded, or null when the file cannot be read this way (so the check says it did not run, and is never
 * taken as passed). Embedded means the font's descriptor points at a font file (FontFile, FontFile2 or FontFile3), or the font is a Type 3 font whose
 * glyphs are drawn in the file itself.
 */
export function scanPdfFonts(pdf: Uint8Array): { name: string; embedded: boolean }[] | null {
  const dicts = pdfDictionaries(pdf);
  if (!dicts) return null;
  const fonts = new Map<string, boolean>();
  for (const d of dicts) {
    if (/\/Type\s*\/FontDescriptor/.test(d)) {
      const name = /\/FontName\s*\/([^\s/<>\[\]()]+)/.exec(d)?.[1]?.replace(/^[A-Z]{6}\+/, '') ?? 'unknown';
      fonts.set(name, (fonts.get(name) ?? false) || /\/FontFile[23]?\b/.test(d));
    } else if (/\/Type\s*\/Font\b/.test(d) && /\/Subtype\s*\/Type3/.test(d)) {
      fonts.set('Type 3 font', true);
    }
  }
  // a simple font with no descriptor at all is one of the 14 standard fonts, which a PDF may leave unembedded
  for (const d of dicts) {
    if (/\/Type\s*\/Font\b/.test(d) && /\/Subtype\s*\/Type1\b/.test(d) && !/\/FontDescriptor/.test(d)) {
      const name = /\/BaseFont\s*\/([^\s/<>\[\]()]+)/.exec(d)?.[1];
      if (name && !fonts.has(name)) fonts.set(name, false);
    }
  }
  return fonts.size ? [...fonts].map(([name, embedded]) => ({ name, embedded })) : null;
}

/** The pictures of the book with their estimated size on the page. */
export function printImageFacts(book: BookBuild, text: { width: number; height: number }, trim: { width: number; height: number }): PrintImageFact[] {
  const out: PrintImageFact[] = [];
  for (const ch of book.chapters) {
    for (const b of ch.blocks) {
      if (b.t !== 'image') continue;
      const img = book.images.get(b.src);
      if (!img || !img.width || !img.height) continue;
      const natW = img.width / CSS_PPI;
      const ratio = img.height / img.width;
      let w: number;
      let h: number;
      let fullBleed = false;
      if (b.mode === 'full-bleed') {
        const s = Math.max(trim.width / img.width, trim.height / img.height);
        w = img.width * s;
        h = img.height * s;
        fullBleed = true;
      } else if (b.mode === 'full-page') {
        w = Math.min(text.width, text.height / ratio);
        h = w * ratio;
      } else if (b.mode === 'chapter-head') {
        h = Math.min(img.height / CSS_PPI, 2.2);
        w = Math.min(h / ratio, text.width);
        h = w * ratio;
      } else {
        w = Math.min(natW, b.mode === 'small' ? text.width * 0.4 : text.width);
        h = w * ratio;
        if (h > text.height) {
          h = text.height;
          w = h / ratio;
        }
      }
      const info = imageInfo(img.bytes);
      out.push({ where: `${ch.title} (${b.src})`, pixelsW: img.width, pixelsH: img.height, printedW: w, printedH: h, colour: info ? (info.colour === 'grey' ? false : info.colour === 'rgb' || info.colour === 'cmyk' ? true : null) : null, fullBleed });
    }
  }
  return out;
}

export function printFactsFor(book: BookBuild, laid: { pages: number; gutter: number; pdf: Uint8Array }, edition: string): PrintFacts {
  const s = book.settings.pdf;
  const trim = trimByKey(s.trim);
  const hard = book.target?.hardcover === true;
  const textW = trim.width - laid.gutter - s.outerMargin;
  const textH = trim.height - s.topMargin - s.bottomMargin;
  return {
    edition,
    kind: hard ? 'hardcover' : book.target?.largePrint ? 'largePrint' : 'paperback',
    pages: laid.pages,
    pageLimits: pageLimits(hard ? 'hardcover' : 'paperback'),
    colour: s.colour,
    bleed: s.bleed,
    outerMargin: s.outerMargin,
    gutter: laid.gutter,
    minGutter: gutterForPages(laid.pages),
    fonts: scanPdfFonts(laid.pdf),
    images: printImageFacts(book, { width: textW, height: textH }, trim)
  };
}
