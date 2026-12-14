/**
 * Reader-condition rendering (typesetting plan T5): the fixture EPUB's documents opened in real Chromium under the conditions a reader changes: screen width
 * (a narrow phone to a wide tablet), the reader's own text size (small, normal, very large) and a dark theme (a reader paints the page dark and sets a light text
 * colour; anything that sets its own background must still be readable). For each: nothing sticks out past the screen, no picture is wider than it, and every
 * piece of text keeps enough contrast against what is behind it. Skipped, and says so, where Chromium (Playwright) is not available.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assembleBook } from '../../src/shared/export/assemble';
import { buildEpub } from '../../src/shared/export/epub';
import { resolveImages } from '../../src/shared/export/images';
import { parseManuscript } from '../../src/shared/export/manuscript';
import { fixturePort } from '../../src/shared/export/testing/elementsFixture';
import { specFixtureDetails, specFixtureMd } from '../../src/shared/export/testing/specFixture';
import { applyOverrides } from '../../src/shared/export/layers';
import { STARTER_DESIGNS } from '../../src/shared/formatProfiles';

type Browser = { newPage(o?: object): Promise<Page>; close(): Promise<void> };
type Page = { goto(u: string): Promise<unknown>; addStyleTag(o: { content: string }): Promise<unknown>; evaluate<T>(f: (...a: never[]) => T, ...a: unknown[]): Promise<T>; setViewportSize(s: { width: number; height: number }): Promise<void>; emulateMedia(o: { colorScheme: string }): Promise<void>; close(): Promise<void> };
let launch: (() => Promise<Browser>) | null = null;
try {
  launch = (createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<Browser> } }).chromium.launch.bind((createRequire(import.meta.url)('playwright') as { chromium: object }).chromium) as () => Promise<Browser>;
} catch {
  launch = null;
}

const CONDITIONS = {
  widths: [320, 414, 768, 1280],
  /** The reader's text size as a share of its normal one (what Apple Books, Kobo and Android readers set on the root). */
  sizes: [0.75, 1, 2],
  themes: ['light', 'dark'] as const
};

/** What runs in the page: problems found for the page as it is now. */
function inspect(): string[] {
  const out: string[] = [];
  const w = window.innerWidth;
  const doc = document.documentElement;
  if (doc.scrollWidth > w + 1) out.push(`the page scrolls sideways (${doc.scrollWidth} wide on a ${w} screen)`);
  const rgb = (s: string) => {
    const m = /rgba?\(([^)]+)\)/.exec(s);
    if (!m) return null;
    const [r, g, b, a] = m[1]!.split(',').map((x) => parseFloat(x));
    return { r: r!, g: g!, b: b!, a: a ?? 1 };
  };
  const lum = (c: { r: number; g: number; b: number }) => {
    const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const backdrop = (el: Element) => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const c = rgb(getComputedStyle(e).backgroundColor);
      if (c && c.a > 0.5) return c;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  const seen = new Set<string>();
  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    const r = el.getBoundingClientRect();
    const tag = `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').join('.') : ''}`;
    if (r.width > 0 && r.right > w + 1 && !seen.has('w' + tag)) {
      seen.add('w' + tag);
      out.push(`<${tag}> ends ${Math.round(r.right - w)} px past the right edge`);
    }
    const hasText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0);
    if (!hasText || r.width === 0) continue;
    const fg = rgb(getComputedStyle(el).color);
    if (!fg) continue;
    const bg = backdrop(el);
    const l1 = lum(fg);
    const l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    if (ratio < 3 && !seen.has('c' + tag)) {
      seen.add('c' + tag);
      out.push(`<${tag}> text is hard to read (contrast ${ratio.toFixed(1)}:1)`);
    }
  }
  return out;
}

describe.skipIf(!launch)('T5: reader conditions in Chromium', () => {
  let browser: Browser;
  let page: Page;
  const books = new Map<string, string[]>();
  const names = ['Default design', ...STARTER_DESIGNS.map((s) => `${s.name} design`)];
  beforeAll(async () => {
    const md = specFixtureMd({ longWords: 600 });
    const images = await resolveImages(parseManuscript(md).chapters, fixturePort());
    for (const [i, name] of names.entries()) {
      const details = specFixtureDetails();
      const styled = i === 0 ? details : applyOverrides(details, STARTER_DESIGNS[i - 1]!.overrides);
      const r = assembleBook(md, styled, { images, uuid: () => '123e4567-e89b-42d3-a456-426614174000', now: new Date('2031-01-01T00:00:00Z') });
      const files = unzipSync(buildEpub(r.build!));
      const dir = mkdtempSync(path.join(tmpdir(), 'reader-'));
      for (const [file, bytes] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
        writeFileSync(path.join(dir, file), bytes);
      }
      books.set(name, Object.keys(files).filter((n) => n.endsWith('.xhtml') && strFromU8(files[n]!).includes('<body')).map((n) => 'file://' + path.join(dir, n)));
    }
    browser = await launch!();
    page = await browser.newPage();
  }, 120_000);
  afterAll(async () => void (await browser?.close()));

  it('has documents to open', () => expect([...books.values()].every((d) => d.length > 8)).toBe(true));

  for (const [n, name] of names.entries()) {
    // the default design gets the whole matrix; each starter design the corners of it
    const widths = n === 0 ? CONDITIONS.widths : [320, 1280];
    const sizes = n === 0 ? CONDITIONS.sizes : [1, 2];
    for (const theme of CONDITIONS.themes) {
      for (const size of sizes) {
        it(`${name}, ${theme} theme, text at ${size * 100}%: no overflow, readable at ${widths.join(', ')} px`, async () => {
          const found: string[] = [];
          await page.emulateMedia({ colorScheme: theme });
          for (const width of widths) {
            await page.setViewportSize({ width, height: 800 });
            for (const url of books.get(name)!) {
              await page.goto(url);
              // a reader sets the text size and, in a dark theme, a dark page with light text, on the document's root and body
              await page.addStyleTag({ content: `html { font-size: ${size * 100}%; } ${theme === 'dark' ? 'html, body { background: #121212; color: #e6e6e6; }' : ''}` });
              for (const p of await page.evaluate(inspect)) found.push(`${path.basename(url)} @${width}px: ${p}`);
            }
          }
          expect([...new Set(found)].slice(0, 12)).toEqual([]);
        }, 120_000);
      }
    }
  }
});
