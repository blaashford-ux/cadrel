import type { AuthorLinks } from '../../src/shared/export/matter';
import { app } from 'electron';
import path from 'node:path';
import { buildPrintPdf, buildPrintPreview, type PdfResources } from './pdf';
import type { ExportDeps } from './run';
import { defaultAppDefaults, type AppDefaults } from '../../src/shared/appDefaults';
import { makeNodeExportDeps } from './nodeDeps';
import { FontLibrary } from '../fontLibrary';
import type { BundledFont } from '../../src/shared/export/fonts';
import { locateEpubCheck, runEpubCheck, type EpubCheckOutcome } from './epubcheck';

let assetsRoot: string | null = null;
/** Where the bundled `fonts/` and `vendor/` folders are, when that is not the app's own `assets` folder (a host app ships them). */
export function setAssetsDir(dir: string | null): void {
  assetsRoot = dir;
}
/** The folder holding the bundled assets (`fonts/`, `vendor/`, `help/`, `icon.png`). */
export const assetsDir = () => assetsRoot ?? path.join(app.getAppPath(), 'assets');

let libraryDir: string | null = null;
/** Where the Studio font library is kept (a folder in Write's data folder), once the app knows its data folder. */
export function setFontLibraryDir(dir: string | null): void {
  libraryDir = dir;
}
let librarySync: (() => Promise<unknown>) | null = null;
/** What brings the library level with the Studio before an export reads it (so a member exports with fonts someone else uploaded). */
export function setFontLibrarySync(fn: (() => Promise<unknown>) | null): void {
  librarySync = fn;
}
export const libraryFontsNow = async (): Promise<BundledFont[]> => {
  if (!libraryDir) return [];
  await librarySync?.().catch(() => undefined);
  return new FontLibrary(libraryDir).families();
};

/** Bundled files the print pipeline needs (inside the asar when packaged). */
export function pdfResources(): PdfResources {
  return {
    fontsDir: path.join(assetsDir(), 'fonts'),
    pagedJsPath: path.join(assetsDir(), 'vendor', 'paged.polyfill.js'),
    libraryFonts: libraryFontsNow,
    appVersion: app.getVersion()
  };
}

/**
 * The bundled EPUBCheck: in the installer under the app's resources (`epubcheck/` and `jre/`), in a development checkout under `assets/`.
 * Located on each run, so a missing runtime is reported with its reason instead of failing the export.
 */
export async function bundledEpubCheck(bytes: Uint8Array): Promise<EpubCheckOutcome> {
  const roots = [...(app.isPackaged ? [process.resourcesPath] : []), assetsDir()];
  const at = locateEpubCheck(roots);
  return 'found' in at ? runEpubCheck(bytes, at.found) : { status: 'not run', reason: at.reason };
}

/** The real-file-system implementation of everything the export orchestrator needs. */
export function makeExportDeps(
  resources: PdfResources = pdfResources(),
  getDefaults: (file: string) => AppDefaults | Promise<AppDefaults> = () => defaultAppDefaults(),
  author?: () => Promise<AuthorLinks | null>
): ExportDeps {
  return {
    ...makeNodeExportDeps(resources.fontsDir, getDefaults, author, resources.libraryFonts),
    epubcheck: bundledEpubCheck,
    buildPreview: (book, pages, onImage, mode) => buildPrintPreview(book, resources, pages, undefined, onImage, mode),
    buildPdf: (book, say, signal) =>
      buildPrintPdf(
        book,
        resources,
        (p) => say(p.stage === 'laying-out' ? `Laying out pages… ${p.page ?? ''}` : p.stage === 'printing' ? 'Writing the PDF…' : 'Preparing fonts and layout…'),
        signal
      )
  };
}
