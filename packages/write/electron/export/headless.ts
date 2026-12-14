/**
 * The app's side of `--format-export <request.json>`: lay out one print PDF, or page images, for the AI server with no window, write
 * `<request.json>.result.json`, and report. The shell calls this at start-up; the integration test calls it from its own small main process.
 */
import { buildPrintPdf, buildPrintPreview, type PdfResources } from './pdf';
import { runHeadlessRequest } from './pdfBridge';

export const headlessHandlers = (resources: PdfResources) => ({
  pdf: (book: Parameters<typeof buildPrintPdf>[0]) => buildPrintPdf(book, resources),
  preview: (book: Parameters<typeof buildPrintPreview>[0], pages: number[]) => buildPrintPreview(book, resources, pages)
});

export const runFormatExport = (requestFile: string, resources: PdfResources): Promise<void> => runHeadlessRequest(requestFile, headlessHandlers(resources));
