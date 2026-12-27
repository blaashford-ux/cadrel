/**
 * Format from the assistant: the same layers, profiles and export code as the Format page (one implementation, `FormatTools` in Write), so
 * "format this book as EPUB and paperback using the LitRPG profile" makes the files the page would. The tools never touch manuscript text.
 */
import { z } from 'zod';
import { FormatTools, type FormatToolsOptions } from '@cadrel/write/electron/formatTools';
import type { McpModule } from '../server.js';

export const FORMAT_INSTRUCTIONS =
  'Format tools style a book without changing its text. format_options lists the profiles (a design set + matter sets + editions in one name, such as "LitRPG"), design sets, matter sets and edition templates; format_status shows a book\'s current settings and problems. format_apply applies a profile or named parts (a profile only suggests front and back matter sets; name front or back to apply one; it refuses to replace a book\'s own edition choices unless replace_own is true) and returns an undo id; format_set changes named fields; format_export makes the files (EPUB, DOCX; print PDF only where the app\'s layout is available) and reports each edition as made, made with warnings, or not made with the reason and a fix. format_preview returns page images of a print edition. format_lorem gives the page count of each print edition with Lorem Ipsum standing in for the manuscript (chapters of 2,500 words up to a word target), for a paperback cover made before the book is written. format_store_links sets a title\'s link for each store (each store\'s edition uses its own link and never another store\'s). format_boxset reads or changes a project\'s box set (linked books, contents, numbering, matter) and format_boxset_export makes its files from the books as they are now. format_undo restores the settings from before an apply or set. Every edition is its own file: a Book exports Kindle, Wide, per-store ebooks, paperback, hardcover and large print editions in one format_export call. To "format this book as EPUB and paperback using the LitRPG profile", call format_export with profile "LitRPG" and editions naming the kinds wanted. An unknown profile or book name is refused with the candidates: pick one, never guess. IngramSpark print files are not made (they need PDF/X): use a KDP paperback or hardcover edition, or convert the PDF with another tool; ebooks for IngramSpark or Draft2Digital use the wide EPUB. For a queued task with the skill “Format the book”, claim it, do exactly this with the book\'s Series default profile (or the profile the task names), then submit a summary listing each file made and anything that needs the author. For a queued task with the skill “Pre-format cleanup”, claim it, call format_cleanup and submit its notes (a suggestion with a fence wraps the quoted lines in a book element when the author accepts it; leave the manuscript alone). For “Format review”, call format_review (it lays out the print edition in the Cadrel app) and submit its notes and summary. For “Store copy”, call format_store_copy, write each store\'s description under a “## <Store name>” heading in Marketing/Store Copy.md, check it by calling format_store_copy again with the draft, and submit it; the links it lists are applied with format_store_links once the author accepts.';

const reply = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] });
const failure = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });
async function guarded<T>(job: () => Promise<T>) {
  try {
    return reply(await job());
  } catch (e) {
    return failure(e instanceof Error ? e.message : String(e));
  }
}

export function formatModule(o: FormatToolsOptions): McpModule {
  return {
    id: 'format',
    title: 'Format (profiles, editions, export)',
    instructions: FORMAT_INSTRUCTIONS,
    register: (server) => {
      const tools = new FormatTools(o);
      const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
      const write = (idempotent: boolean) => ({ readOnlyHint: false, destructiveHint: false, idempotentHint: idempotent, openWorldHint: false }) as const;
      const book = z.string().describe('A book: "Project / file", its title, or its file name. An ambiguous name is refused with the candidates.');
      const parts = {
        profile: z.string().optional().describe('A format profile: its id or name (see format_options).'),
        design: z.string().optional().describe('A design set, by id or name.'),
        front: z.string().optional().describe('A front-matter set, by id or name.'),
        back: z.string().optional().describe('A back-matter set, by id or name.'),
        editions: z.array(z.string()).optional().describe('Edition template ids or names, e.g. "kindle", "pb-6x9".'),
        replace_own: z.boolean().optional().describe('Allow replacing editions or settings the book chose for itself. Without it such a request is refused.')
      };

      server.registerTool('format_options', { description: 'What can be applied: profiles, design sets, matter sets, edition templates and the settable fields.', inputSchema: {}, annotations: readOnly }, () => guarded(() => tools.options()));
      server.registerTool('format_status', { description: 'A book\'s current format settings (design, matter, editions, where each setting comes from) and any problems.', inputSchema: { book }, annotations: readOnly }, ({ book: b }) => guarded(() => tools.status(b)));
      server.registerTool('format_apply', { description: 'Applies a profile and/or named parts to a book. Returns what changed and an undo id.', inputSchema: { book, ...parts }, annotations: write(true) }, ({ book: b, ...req }) => guarded(() => tools.apply(b, req)));
      server.registerTool(
        'format_set',
        { description: 'Changes named fields on a book (see format_options for the names), or fields of one edition. Returns an undo id.', inputSchema: { book, fields: z.record(z.string(), z.union([z.string(), z.boolean(), z.number()])).describe('Field name → new value.'), edition: z.string().optional().describe('An edition (name) whose name, isbn, trim, paper or bleed the fields change.') }, annotations: write(true) },
        ({ book: b, fields, edition }) => guarded(() => tools.set(b, fields, edition))
      );
      server.registerTool(
        'format_override',
        { description: 'Gives the files of one edition (or every edition) their own front or back matter fields, leaving the Book’s own pages as they are (format_set changes those). remove: true goes back to the Book’s pages. Returns an undo id.', inputSchema: { book, fields: z.record(z.string(), z.union([z.string(), z.boolean()])).describe('Matter field name → value; with remove, the fields to give back (empty: all).'), edition: z.string().optional().describe('An edition by name; default every edition.'), remove: z.boolean().optional() }, annotations: write(true) },
        ({ book: b, fields, edition, remove }) => guarded(() => tools.override(b, fields, edition, remove))
      );
      server.registerTool('format_export', { description: 'Makes the files for a book\'s editions (all, or those named), applying a profile first if given. Each edition is reported made / made with warnings / not made, with the reason and a fix.', inputSchema: { book, ...parts }, annotations: write(false) }, ({ book: b, ...req }) => guarded(() => tools.export(b, req)));
      server.registerTool(
        'format_preview',
        { description: 'Page images of a print edition (default: its first page), so the look can be checked. Needs the Cadrel app (it is started if closed).', inputSchema: { book, edition: z.string().optional().describe('A print edition by name; default the first one.'), pages: z.array(z.number().int().min(1)).max(12).optional().describe('Page numbers, 1-based; default [1].') }, annotations: readOnly },
        async ({ book: b, edition, pages }) => {
          try {
            const r = await tools.preview(b, { ...(edition ? { edition } : {}), ...(pages ? { pages } : {}) });
            return { content: [{ type: 'text' as const, text: JSON.stringify({ book: r.book, edition: r.edition, pageCount: r.pageCount, pagesShown: r.shown, problems: r.problems, staleTweaks: r.staleTweaks }) }, ...r.images.map((i) => ({ type: 'image' as const, data: Buffer.from(i).toString('base64'), mimeType: 'image/png' }))] };
          } catch (e) {
            return failure(e instanceof Error ? e.message : String(e));
          }
        }
      );
      server.registerTool(
        'format_lorem',
        { description: 'A page count from Lorem Ipsum, for sizing a paperback cover before the book is written: lays each print edition out with stand-in chapters of 2,500 words (up to the word target) between the book\'s real front and back matter, and returns each edition\'s page count. Makes no file and never changes the manuscript. Needs the Cadrel app (it is started if closed).', inputSchema: { book, words: z.number().int().min(2500).max(600000).describe('Words of Lorem Ipsum: the book\'s target length.') }, annotations: readOnly },
        ({ book: b, words }) => guarded(() => tools.lorem(b, { words }))
      );
      server.registerTool('format_cleanup', { description: 'Pre-format cleanup, read-only: finds in a book\'s manuscript the stat sheets, system messages, text messages and letters written as plain lines, scene breaks typed as glyphs and chapter titles that are not headings, as notes ready for assistant_submit (a suggestion with a fence turns the quoted paragraphs into that book element when the author accepts it). Changes nothing.', inputSchema: { book }, annotations: readOnly }, ({ book: b }) => guarded(() => tools.cleanup(b)));
      server.registerTool('format_review', { description: 'Format review, read-only: lays out a print edition in the Cadrel app and returns notes on its problem pages (widows, orphans, stacked hyphens, short last pages), on inconsistent element use (STR in one stat sheet, Strength in another), and the missing matter and editions. Notes are ready for assistant_submit; items not tied to a passage are in the summary.', inputSchema: { book, edition: z.string().optional().describe('A print edition by name; default the first one.') }, annotations: readOnly }, ({ book: b, edition }) => guarded(() => tools.review(b, edition ? { edition } : {})));
      server.registerTool('format_store_copy', { description: 'Store copy, read-only: the stores a book\'s editions are sold in with each description limit (from memory, not verified), the book\'s blurb and keywords, and which back-matter titles lack which store links, with the links that Market or Launch records can fill. With draft (the text of Marketing/Store Copy.md, each store under a “## <Store name>” heading) it checks each store\'s section against its limit.', inputSchema: { book, draft: z.string().optional().describe('The drafted Marketing/Store Copy.md, to check against the limits.') }, annotations: readOnly }, ({ book: b, draft }) => guarded(() => tools.storeCopy(b, draft !== undefined ? { draft } : {})));
      server.registerTool(
        'format_store_links',
        { description: 'Sets a title\'s link for each store (amazon, apple, kobo, google, bn) on a book\'s back matter: a title on its Also-by page, or a link on its Continue-the-story page. A store\'s edition uses its own link, else the title\'s universal one, and never carries another store\'s link. An empty address clears that store. Returns an undo id.', inputSchema: { book, title: z.string().describe('The title (Also-by page) or label (Continue-the-story page), exactly as in the book.'), links: z.record(z.string(), z.string()).describe('Store → address, e.g. { "amazon": "https://…", "kobo": "https://…" }.') }, annotations: write(true) },
        ({ book: b, title, links }) => guarded(() => tools.storeLinks(b, title, links))
      );
      server.registerTool(
        'format_boxset',
        { description: 'Reads or changes a project\'s box set: books linked in reading order (not copied, so a change to any book reaches the box set), its title, subtitle, author, ISBN, how the Contents lists the books (contents: flat, nested or books), whether chapter numbers restart in each book or run on (numbering: restart or runOn), which book supplies the front and back matter (matter_from) and the outputs (epub, pdf, docx). With no fields it only reads. Returns problems and notes.', inputSchema: { project: z.string().describe('The project\'s name.'), books: z.array(z.string()).optional(), title: z.string().optional(), subtitle: z.string().optional(), author: z.string().optional(), isbn: z.string().optional(), contents: z.string().optional(), numbering: z.string().optional(), matter_from: z.string().optional(), outputs: z.array(z.string()).optional() }, annotations: write(true) },
        ({ project, ...change }) => guarded(() => tools.boxSet(project, change))
      );
      server.registerTool('format_boxset_export', { description: 'Makes the box set\'s files from its books as they are now (EPUB, DOCX; print PDF only where the app\'s layout is available).', inputSchema: { project: z.string().describe('The project\'s name.') }, annotations: write(false) }, ({ project }) => guarded(() => tools.boxSetExport(project)));
      server.registerTool('format_undo', { description: 'Restores a book\'s format settings from before a format_apply or format_set, using its undo id.', inputSchema: { book, undo: z.string().describe('The undo id returned earlier.') }, annotations: write(true) }, ({ book: b, undo }) => guarded(() => tools.undo(b, undo)));
    }
  };
}
