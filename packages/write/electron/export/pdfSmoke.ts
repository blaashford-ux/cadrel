/**
 * Test harness (not part of the app): runs the real print pipeline inside Electron.
 *   electron pdfSmoke.js <manuscript.md> <details.json> <out.pdf> <repoRoot>
 * Writes <out.pdf> and <out.pdf>.json with { pages, gutter, warnings, passes }.
 */
import { app } from 'electron';
import { createRequire } from 'node:module';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { assembleBook } from '../../src/shared/export/assemble';
import { sanitizeBookDetails } from '../../src/shared/export/model';
import { detailsForEdition, targetOf } from '../../src/shared/export/editionDetails';
import { editionFromTemplate, EDITION_TEMPLATES } from '../../src/shared/export/editions';
import { resolveImages } from '../../src/shared/export/images';
import { parseManuscript } from '../../src/shared/export/manuscript';
import { fileImagePort } from './imagePort';
import { buildPrintPdf, buildPrintPreview } from './pdf';
import { FontLibrary } from '../fontLibrary';

app.disableHardwareAcceleration();
// The hidden render windows are destroyed after each pass; don't let that quit the harness.
app.on('window-all-closed', () => undefined);
app.whenReady().then(async () => {
  const [md, detailsFile, out, root] = process.argv.slice(-4);
  try {
    let details = sanitizeBookDetails(JSON.parse(await fs.readFile(detailsFile, 'utf8')));
    // EDITION_TEMPLATE: lay the book out as that edition (hardcover, large print…) the way an export does
    const tpl = process.env.EDITION_TEMPLATE ? EDITION_TEMPLATES.find((t) => t.id === process.env.EDITION_TEMPLATE) : undefined;
    const edition = tpl ? editionFromTemplate(tpl, []) : undefined;
    if (edition) details = detailsForEdition(details, edition);
    const text = await fs.readFile(md, 'utf8');
    const images = await resolveImages(parseManuscript(text).chapters, fileImagePort(md, { readBytes: async (f) => new Uint8Array(await fs.readFile(f)), readText: (f) => fs.readFile(f, 'utf8') }), [...(details.export.design.heading.image ? [{ src: details.export.design.heading.image, where: 'heading' }] : []), ...details.export.chapterOverrides.filter((o) => o.image).map((o) => ({ src: o.image!, where: o.title }))]);
    const assembled = assembleBook(text, details, { images, ...(edition ? { target: targetOf(edition), edition: edition.id } : process.env.EDITION ? { edition: process.env.EDITION } : {}) });
    if (!assembled.build) throw new Error(assembled.errors.join('; '));
    const started = Date.now();
    const resources = { ...(process.env.CADREL_FONT_LIBRARY ? { libraryFonts: () => new FontLibrary(process.env.CADREL_FONT_LIBRARY!).families() } : {}), fontsDir: path.join(root, 'assets', 'fonts'), pagedJsPath: path.join(path.dirname(createRequire(path.join(root, 'package.json')).resolve('pagedjs')), '..', 'dist', 'paged.polyfill.js') };
    if (process.env.PREVIEW_PAGES) {
      // preview mode: pictures of these pages (and when the first one was ready) instead of a PDF
      const want = process.env.PREVIEW_PAGES.split(',').map(Number);
      // PREVIEW_EARLIER: an earlier version of the manuscript, previewed first, so this preview reuses what it laid out
      if (process.env.PREVIEW_EARLIER) await buildPrintPreview(assembleBook(await fs.readFile(process.env.PREVIEW_EARLIER, 'utf8'), details, { images }).build!, resources, want);
      let first = -1;
      const blocks: Record<number, unknown> = {};
      const r = await buildPrintPreview(assembled.build, resources, want, undefined, (n, _png, b) => { blocks[n] = b; if (first < 0) first = Date.now() - started; }, process.env.PREVIEW_MODE === 'draft' ? 'draft' : 'proof');
      await fs.mkdir(out + '.preview', { recursive: true });
      await Promise.all(r.images.map((png, i) => fs.writeFile(path.join(out + '.preview', `${want[i]}.png`), png)));
      await fs.writeFile(out + '.json', JSON.stringify({ pages: r.pages, firstMs: first, ms: Date.now() - started, problems: r.problems, where: r.where, blocks }));
      await fs.writeFile(out, new Uint8Array(0));
      app.exit(0);
      return;
    }
    let maxPass = 0;
    const log: string[] = [];
    const r = await buildPrintPdf(
      assembled.build,
      { ...(process.env.CADREL_FONT_LIBRARY ? { libraryFonts: () => new FontLibrary(process.env.CADREL_FONT_LIBRARY!).families() } : {}), appVersion: '9.9.9', fontsDir: path.join(root, 'assets', 'fonts'), pagedJsPath: path.join(path.dirname(createRequire(path.join(root, 'package.json')).resolve('pagedjs')), '..', 'dist', 'paged.polyfill.js') },
      (p) => {
        maxPass = Math.max(maxPass, p.pass ?? 0);
        if (p.stage !== 'laying-out') log.push(`${Date.now() - started}ms ${p.stage} pass ${p.pass ?? '-'}`);
        else if (!log.some((l) => l.includes('first page poll'))) log.push(`${Date.now() - started}ms first page poll (${p.page} pages)`);
      }
    );
    await fs.writeFile(out, r.bytes);
    await fs.writeFile(out + '.json', JSON.stringify({ pages: r.pages, gutter: r.gutter, warnings: r.warnings, problems: r.problems, staleTweaks: r.staleTweaks, passes: maxPass, ms: Date.now() - started, log }));
    app.exit(0);
  } catch (e) {
    await fs.writeFile(out + '.error', String(e instanceof Error ? e.stack : e));
    app.exit(1);
  }
});
