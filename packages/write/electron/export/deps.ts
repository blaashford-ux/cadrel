import type { AuthorLinks } from '../../src/shared/export/matter';
import { app } from 'electron';
import path from 'node:path';
import { buildPrintPdf, type PdfResources } from './pdf';
import type { ExportDeps } from './run';
import { defaultAppDefaults, type AppDefaults } from '../../src/shared/appDefaults';
import { makeNodeExportDeps } from './nodeDeps';

let assetsRoot: string | null = null;
/** Where the bundled `fonts/` and `vendor/` folders are, when that is not the app's own `assets` folder (a host app ships them). */
export function setAssetsDir(dir: string | null): void {
  assetsRoot = dir;
}
/** The folder holding the bundled assets (`fonts/`, `vendor/`, `help/`, `icon.png`). */
export const assetsDir = () => assetsRoot ?? path.join(app.getAppPath(), 'assets');

/** Bundled files the print pipeline needs (inside the asar when packaged). */
export function pdfResources(): PdfResources {
  return {
    fontsDir: path.join(assetsDir(), 'fonts'),
    pagedJsPath: path.join(assetsDir(), 'vendor', 'paged.polyfill.js')
  };
}

/** The real-file-system implementation of everything the export orchestrator needs. */
export function makeExportDeps(
  resources: PdfResources = pdfResources(),
  getDefaults: (file: string) => AppDefaults | Promise<AppDefaults> = () => defaultAppDefaults(),
  author?: () => Promise<AuthorLinks | null>
): ExportDeps {
  return {
    ...makeNodeExportDeps(resources.fontsDir, getDefaults, author),
    buildPdf: (book, say, signal) =>
      buildPrintPdf(
        book,
        resources,
        (p) => say(p.stage === 'laying-out' ? `Laying out pages… ${p.page ?? ''}` : p.stage === 'printing' ? 'Writing the PDF…' : 'Preparing fonts and layout…'),
        signal
      )
  };
}
