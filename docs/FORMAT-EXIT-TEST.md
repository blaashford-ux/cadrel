# Format: exit tests

Each step of docs/FORMAT-PLAN.md has automated tests and a short manual walk-through. A step is done when both pass.

## F1. Editions, sets plumbing, permissions

**Automated** (all run in CI):

| Exit test | Where |
|---|---|
| An existing Book opens with its outputs as editions and exports byte-identical files before and after the editions are saved | `packages/write/electron/export/f1.exit.test.ts` |
| A Series shares a design set across two Books; a Book that set a field itself keeps it | same file |
| A Formatter formats and exports but cannot write the manuscript or manage design sets; Owner, Admin, Editor and Author hold what the plan says | `packages/kernel/test/roles.test.ts`, `packages/write/src/shared/formatPermissions.test.ts` |
| The role matrix in code equals the table in docs/PERMISSIONS.md | `packages/kernel/test/roles.test.ts` |
| A 400k-word book's preview updates in under 300 ms after a change to one chapter, and equals a build from scratch | `packages/write/src/shared/export/previewPerf.test.ts` |
| The Design and Editions steps, the design-set bar, the edition picker, and a read-only role, drawn for real | `packages/write/src/renderer/BookPages.test.tsx` |

**Manual walk-through** (Cadrel, a Studio with a server):

1. Open Format on an existing Book. *Editions* lists one edition per output it made before (eBook, Paperback (KDP), maybe Word). Export; the files are the same as last week's.
2. *Design* → choose a set from **Look**. The preview follows. Make a change to the scene break: it is this Book's own (tagged). **Make a copy for this book only** keeps the set's look in the Book.
3. As Owner, *Save as a set…*, then open a second Book in the Series and choose the set: both look the same. Change the set from the first Book (*Update the set from this book*): the second follows.
4. *Editions* → add a *Hardcover 6 × 9 (KDP)* edition and Save. Reopen: it is still there. The greyed *IngramSpark print* entry explains why it can't be added.
5. Sign in as a person with the Formatter role: the design and editions can be changed and exported, design sets can be picked but not created or deleted, and the manuscript stays read-only.
6. Sign in as an Author: Book details still save and export as before; editions and design links are read-only.

**Known limits at F1**: the edition picker only changes which edition the preview stands for (print page previews arrive in F4); per-edition overrides are stored but not yet applied; the first print edition's trim drives the PDF.

## F1.5. Profiles, easy defaults, Format over MCP

**Automated** (all run in CI; the headless ones on Linux, Windows and macOS through the `headless-export` job):

| Exit test | Where |
|---|---|
| Profiles: shipped ones use sets and templates that exist; planning, replacing a Book's own fields only when told, names matched by id, name or unique prefix, unknown names refused with the candidates, a profile made from a Book | `packages/write/src/shared/formatProfiles.test.ts` |
| Applying a profile links its sets, replaces the editions worked out from outputs with its own, and `undo` restores the earlier settings byte for byte | `packages/write/electron/formatApply.test.ts` |
| A new Book with no settings takes its Series' default profile on first visit (page) and on its first `format_export` (MCP); a Book with settings is never touched | `packages/write/src/renderer/BookPages.test.tsx`, `packages/write/electron/formatTools.test.ts` |
| Format as… shows pictures, the plan, asks before replacing, applies, undoes; the Series default and *Apply to the other N books*; save, duplicate, delete profiles | `packages/write/src/renderer/BookPages.test.tsx` |
| Each problem Format shows names its fix; the change fixes the field | `packages/write/src/renderer/problemFixes.test.ts` |
| Tools: options, status, apply, set (unknown field refused with the valid ones), undo, export (EPUB equals the Format page's), IngramSpark refused with the in-app wording, no title or author refused | `packages/write/electron/formatTools.test.ts` |
| The print PDF and page images over the app bridge (running app, headless start, failures) | `packages/write/electron/export/pdfBridge.test.ts` |
| **With the app closed, one `format_export` call ("EPUB and paperback, LitRPG profile") on a fresh Book returns *made* for both**, and a page image comes back as a PNG, through the real Electron started with `--format-export` | `packages/write/electron/export/headless.integration.test.ts` (and `.github/workflows/build.yml`, job `headless-export`, three platforms) |
| The `format` MCP module registers its tools beside the others with no name collision | `packages/mcp/test` |
| Starter profiles link the shipped matter sets; the Reader pages set follows the author's profile | `packages/write/electron/formatTools.test.ts` |

**Manual walk-through** (Cadrel):

1. In *Manage series*, note the Series. Open Format on its *Format as…* panel and choose **LitRPG**, then **Make it this Series' default**, then **Apply to the other N books**.
2. Add a new Book to the Series. Open Format: a banner says it was set up with the LitRPG profile (Undo is there). Open *Export*, confirm the title readback, press Export: an EPUB and a 6 × 9 paperback PDF. That is three clicks, with nothing typed.
3. Format as… → another profile: the plan lists what changes. Pictures show the first chapter in each design. *Save this Book's setup as a profile*, then Duplicate, Rename, Delete it.
4. Cause a problem (clear the author) and see **Fill in the title page** beside it; switch a Patreon page on with no profile link and see **Switch the Patreon page off**.
5. With the AI app connected and Cadrel **closed**, ask: "format *The Lost King* as EPUB and paperback using the LitRPG profile". Both files appear in the Exports folder; Cadrel does not stay open. Ask the same with Cadrel open: the same files, laid out by the running app.
6. Ask for an IngramSpark file: it says plainly that Cadrel doesn't make those and suggests KDP. Ask for a profile that doesn't exist: it lists the real ones. Say "undo that": the earlier settings return.
7. Give a *Format the book* task to the Assistant on a Book: it lands in *In review* with the files listed; the *Print PDF* task closes when the PDF exists.

**Known limits at F1.5**: several editions of one *print* kind (a 5 × 8 and a 6 × 9 paperback together) make only the first per run until F4; ebook and Word editions of one kind share one file until their layouts differ (F5). The print preview in the Format page still shows the ebook until F4. The assistant's *Format the book* skill runs on the AI app's own session: it needs the AI Kit connected and the format tools available (Cadrel passes them to the server).

## F2. Book elements (fences, footnotes, pictures)

Fixture: `packages/write/src/shared/export/testing/elementsFixture.ts` holds one manuscript with every element: subtitle, epigraph, footnote, no-indent, stat sheet (two sections), system message, notification, text messages, letter, handwritten note, verse (also inside an alignment fence), a full-page Art picture, an inline picture, extra space, a page break and a part page.

Automated (all run in CI):
- `src/shared/export/elements.test.ts`: the grammar; the fixture parses to every block kind; EPUB, print HTML and Word contain each element; `verifyEpub` is clean; **EPUBCheck** (the real validator, via `pip install epubcheck`) reports no errors or warnings on the fixture.
- `src/renderer/fencePlugin.test.ts`: the fixture goes through the real Milkdown editor and comes out as the same book (same blocks, same warnings), and saving twice gives the same text. A `---` line in a stat sheet is not turned into a heading.
- `electron/export/pdf.integration.test.ts` ("book elements in the real print layout"): real Electron + Paged.js lays out the fixture. The stat sheet, the footnote at the page foot and the part page are in the PDF, the part page is on a recto and has no folio. Set `ELEMENTS_PDF=/some/file.pdf` to keep the PDF and look at it.

By hand (not automated):
1. Open a chapter in Write and use **Insert…** (or `/` then "Book elements"). Each element appears as a labelled box; type in it, save, reopen: the text is as typed.
2. Format → Manuscript & cover shows "Book elements: 1 stat sheet, …"; remove an image's alt text and the step says so; export shows the problem with a **Review the pictures** / **Add the alt text** button.
3. Export all three outputs. Open the EPUB in a reader that supports pop-up footnotes (Apple Books, Kindle Previewer) and tap a note; open the .docx in Word and check the stat table, the shaded boxes, the Word footnote and that the part page has no page number.
4. A stat sheet taller than a page runs over onto the next page without losing a row (tested). The plan also asked for a "continued" mark on the second piece; I tried two ways (a repeated title row, a marker on the split piece) and Paged.js did not apply either, so the mark is **not** built.

Known limits: how `art:` ids map to files is the project's `.cadrel/art.json` index (version → file, `approved`); nothing in the app writes that file yet, so until Art's sync does, pictures from Art resolve only when the index is present. A plain path inside the Write folder always works. Elements are edited as their written text in a styled box (not a custom per-element widget). Text-message sides default to "first speaker left, others right"; Format choosing the names comes with the design sets (F3).

## F3. Design (heading designs, ornaments, element styles, starter sets, font library)

Exit test (plan): a Book switched between the starter sets changes in the preview and both outputs; an uploaded font that forbids embedding is refused with the reason; a member on another computer exports with the uploaded font.

| Check | Where it is tested |
|---|---|
| 24 heading designs, 14 ornaments; numbering `verbatim / numberWord / numeral / roman` with a prefix; case, tracking, alignment, size; optional chapter-head picture from Art | `src/shared/export/design.test.ts` (every design builds a valid EPUB; flanked/laurel/roman book passes EPUBCheck) |
| First paragraph: drop cap (ebook and print), lead-in small caps (words or line), no indent; scene-break glyph or ornament; element borders, fills, B&W-safe greys, bubble colours, verse indent, element fonts | `design.test.ts`, `elements.test.ts` |
| Switching Classic / Pulp / LitRPG / Romance changes the preview, the EPUB (EPUBCheck clean, each set's own fonts embedded) and the Word file | `electron/f3.exit.test.ts` |
| Same four sets in the real print layout: heading page found, every font embedded, four different font sets (Cinzel; JetBrains Mono + Inter; Caveat + Playfair) | `electron/export/pdf.integration.test.ts` ("design sets in the real print layout", real Electron under xvfb) |
| OS/2 `fsType` reader: restricted and bitmap-only fonts refused with the reason, preview-and-print accepted for print only, woff/ttc/damaged files refused | `src/shared/export/fontLibrary.test.ts` (real font files, patched flags) |
| Upload store, duplicates, removal; sync through the Studio vault (font file first, then its name card); a font arriving with a forbidden licence or wrong hash is refused on the receiving side | `electron/fontLibrary.test.ts` |
| A member on another computer syncs, then exports an EPUB embedding the uploaded font byte for byte (no OFL file: the owner's licence is theirs), named in Word; without the font the export warns and falls back | `electron/f3.exit.test.ts` |
| An uploaded font is embedded in the real print PDF, also with a print-only licence | `pdf.integration.test.ts` ("an uploaded font in the real print layout") |
| A print-only font is not put in the EPUB, and the export says so | `electron/fontLibrary.test.ts` |
| Bundled fonts grown: Inter, Open Sans (sans); JetBrains Mono, Courier Prime (mono); Caveat (handwriting); Cinzel, Bebas Neue (display). All OFL, no Reserved Font Name, every file permits embedding | `src/shared/export/fonts.test.ts` |
| Design step UI: heading gallery with live samples, controls, live samples for first paragraph / scene breaks / elements, "Show in the preview", font library panel with the refusal reason | `src/renderer/DesignStep.test.tsx` (also looked at in a real browser) |

Known limits (not built or not verified):
- Fonts are shared through the Studio vault (a `Studio Fonts` folder; `electron/fontVault.ts`, wired in the shell). The vault adapter is tested against a stand-in for `LocalVault`, and the sync logic against two simulated computers. It has **not** been run between two real Cadrel installs against a live Studio server.
- Removing a font removes it from that computer only; it stays in the vault and other members keep it.
- The format page's existing print controls (fonts, margins) stay on the Editions step; print-only design pieces (drop cap in print) are on the Design step.
- A Word file names an uploaded font but cannot embed it; shipped fonts are not named (Word has none of them), so Word keeps Garamond.
- The MCP server uses the library as last synced by the app; it does not sync itself.

## F4. Print (chunked layout, preview spreads, problem pages, tweaks, overrides, pictures, hyphenation)

Exit test (plan): the 400k-word fixture's print preview shows the first spreads within 2 s and finishes in the background; the PDF finishes in under 60 s and matches the preview page for page; a tweak fixes a widow, survives an unrelated edit and goes stale when its paragraph changes.

**Measured** (this container: 4 cores, real Electron under xvfb, `electron/export/pdf.integration.test.ts` → "F4 exit test"; the book is the generated filler fixture, 70 chapters × 90 paragraphs, 558k whitespace-separated tokens, 1,211 pages):

| | Before (one document) | Now (chunked) | Plan |
|---|---|---|---|
| First preview picture | whole layout first (~3 minutes for 2,753 pages; ~70 s extrapolated to this size) | **0.6 s** | under 2 s |
| Whole preview layout | same | **15.8 s** | background |
| PDF | ~70–75 s (extrapolated from the 2,753-page run: 180 s) | **26 s wall, 18 s in the harness**, 6.1 MB | under 60 s |

The same test compares the preview's pages 2, 3 and 6 with the PDF's pages (ink in the same places, within 3 %), and the two page counts are equal. Run it with `npx vitest run electron/export/pdf.integration.test.ts -t "F4 exit"` (`SKIP_PERF=1` skips it).

| Check | Where it is tested |
|---|---|
| Chunks: each chapter, the Contents, each front and back page is laid out in its own hidden window, several at once, then joined; folios, running heads, recto starts, blank versos and Contents numbers match the single-document layout (55k and 95k word gutter tables, front-matter sides, recto/no-recto, folio side, running heads) | `pdf.integration.test.ts` (the existing print tests, now through the chunked path) |
| Page arithmetic (where a chunk falls, padding, folios, heads, Contents numbers) | `src/shared/export/printPlan.test.ts` |
| Hyphenation (Liang patterns, 9 languages): long words break at line ends, off by default; three or more lines in a row ending in a hyphen is a problem with a "Turn hyphenation off" fix | `pdf.integration.test.ts` ("print settings, problems and tweaks…") |
| Widow and orphan lines are settings; with 1 allowed the layout finds widows with fixes; with the default 2 it finds none and no overflow | same |
| Print tweaks (tighten, loosen, keep with next, new page here, one more line): a tweak removes a real widow; survives an unrelated edit (text added elsewhere); goes stale when its paragraph changes and is then reported and not applied | `pdf.integration.test.ts`; `src/shared/export/printTweaks.test.ts` (moves with the paragraph, same-words twins, renamed chapter, per-edition, tighten/loosen cancel) |
| Chapter overrides (no drop cap, starts on the next page or a recto, no running head, out of the Contents, own heading picture) | `pdf.integration.test.ts` ("a chapter override…") |
| Pictures: a black-and-white edition prints greyscale pictures (no colour in any page raster), a colour edition keeps colour; bleed makes pages the trim + 0.125 in on the outer edge, top and foot with every page the same size, and a full-bleed picture covers the page; a picture below 200 pixels per inch is a problem with advice | `pdf.integration.test.ts` ("pictures, colour, bleed and footnotes…") |
| Scene break is never left alone at the foot of a page | same |
| Footnotes: "endnotes at the end of each chapter" puts every note after the chapter under a Notes heading; a note too long for a page (Paged.js cuts it off) is a problem page with the endnote switch as its fix, and the switch removes it | same |
| Settings and layers: tweaks, overrides, bleed and colour are the Book's own (bleed and colour follow the edition's bleed and paper); hyphenation, widow/orphan lines and the footnote mode are part of a design set and so of profiles | `src/shared/designSets.test.ts`, `src/shared/export/printFixes.test.ts` |
| MCP `format_set`: `hyphenate`, `widow_lines`, `orphan_lines`, `print_footnotes`; `format_preview` returns the problem pages and stale tweaks | `electron/formatTools.test.ts` |
| Print preview in the Format page (eBook / Print switch, print edition picker, facing spreads with page 1 alone on the right, arrows, jump to a problem page, fix buttons make the tweak or change the setting, stale tweaks shown and removable) | `src/renderer/PrintPreview.test.tsx` |

By hand (not automated): open a book in Format, choose **Print** above the preview, step through the spreads; open **Chapters** in the Manuscript step and use *Print exceptions* on a chapter; in Editions switch hyphenation on and see the page count change.

**Known limits (not built or not verified)**
- Print tweaks are created from a problem page's fix button (or by the Format page's list). There is no "tweak this paragraph" button on an arbitrary paragraph, and MCP can read problems and change settings but cannot add tweaks or chapter overrides.
- Tweaks anchor to top-level paragraphs; a paragraph inside a quote, list, letter or box cannot be tweaked.
- Hyphenation inserts soft hyphens, so the PDF's text carries them (copy or search can show a stray soft hyphen). Chromium's own hyphenation dictionaries are not used (they are not present in Electron). Languages without patterns (anything beyond English, German, French, Spanish, Italian, Portuguese, Dutch, Swedish) are not hyphenated. The "no more than two lines in a row" rule is not enforced while laying out; a stack of three is reported as a problem page instead.
- Moving to a spread whose pictures were not asked for lays the book out again (about 16 s on the 400k book; the first spreads and the one being viewed are always asked for).
- A black-and-white edition's pictures are greyscale pixels in an RGB image, not single-channel greyscale images. Not checked against KDP's uploader.
- Bleed is 0.125 in on the outer edge, top and foot (KDP's print-interior rule). It changes the PDF's page size; no crop marks. Only a full-bleed picture uses it.
- A footnote too long for its page is cut off by Paged.js in "foot of the page" mode; it is detected and the endnote switch offered, but not repaired automatically.
- Each chunk embeds its own font subsets, so the PDF is larger than one laid out as a single document would be: 6.1 MB for 1,211 pages here. Not compared with a single-document PDF of the same book.
- The 400k number is for generated filler text with no pictures or footnotes; a book with many large pictures will take longer.
- The legacy single-document layout (`buildPrintHtml`) is kept only for its tests; the app and the MCP use the chunked layout.

## F5. Editions out (every edition its own file, KDP hardcover, large print, per-store ebooks, accessibility, device frames)

Exit test (plan): one Book exports Kindle, Wide, Paperback, Hardcover and Large print editions in one run; the Kindle EPUB carries no other store's links; the IngramSpark notice shows on the Editions and Export steps.

**What changed.** An export used to make one file per *kind* (one EPUB, one PDF, one DOCX) and the MCP export refused a second PDF ("only one per run for now") and gave two ebooks the same file. Now every edition in the Book's list is its own file, made with its own details: the Book's settings, then the edition's overrides, then its own trim, paper, bleed, ISBN and (for large print) type (`detailsForEdition`, `src/shared/export/editionDetails.ts`). File names are the plain `<Title> - Ebook.epub` / `Print Interior.pdf` / `Ebook.docx` when a kind has one edition, and `<Title> - <Edition name>.<ext>` when it has several (numbered if two names collide). A Book whose editions were never saved still has one edition per output, so its files and names are unchanged. An omnibus keeps making the outputs its recipe switches on.

| Check | Where it is tested |
|---|---|
| One run, five editions (Kindle, Wide, Paperback 6 × 9, Hardcover 6 × 9, Large print 6 × 9): five files, five names; the print layouts get their own trim, type size, leading and hardcover/large-print flags; the Kindle EPUB's links are Amazon's or neutral, the Wide EPUB's are the universal ones | `electron/export/run.test.ts` ("one run, every edition") |
| The same through MCP `format_export`: all five "made", five distinct files, page counts, no "only one PDF" or "same file" notes left | `electron/formatTools.test.ts` |
| A failing edition is named and the others are still made; two print editions with one ISBN are warned about by name; the plan lists the same files the run writes, with the edition each is, and takes unsaved editions | `electron/export/run.test.ts` |
| Hardcover: KDP's five hardcover trims (the paperback list leaves out 8.25 × 11), 75 to 550 pages, KDP's inside-margin table; a real-Electron hardcover is laid out at 6 × 9 in (432 × 648 pt) and a 60-page book gets "KDP hardcovers need at least 75" | `src/shared/export/editionsOut.test.ts`; `electron/export/pdf.integration.test.ts` ("hardcover and large print") |
| Large print: 16 pt (or the author's bigger size), 1.5 leading, no hyphenation, "Large Print Edition" on the title and copyright pages, its own trim. Measured in real Electron: line pitch 13.75 pt for the paperback and 24 pt for large print, 1.6 times or more the pages, the label twice in the first four pages and not in the paperback; boxes, texts, verse and pictures stay inside the margins | same |
| Per-store links: Amazon, Apple, Kobo, Google, B&N and the universal link on every Also-by title and Continue-the-story link; a store's edition uses its own link, else the universal one; a link that belongs to another store is left out and reported with a fix (open Back matter); a Wide edition takes the universal link | `editionsOut.test.ts`; `src/renderer/StoreLinks.test.tsx` |
| Kindle EPUB: no other store's link anywhere (matter *and* manuscript text: the anchor is removed, its words kept, and it says so); a Kindle-safe stylesheet (no flex or grid, no background pictures, no `url()`, no viewport units); boxes are bordered tables; text-message bubbles are indented, labelled paragraphs with a rule at the left; a Wide edition keeps full styling | `editionsOut.test.ts` |
| EPUB accessibility metadata on every EPUB: `schema:accessMode`, `accessModeSufficient`, `accessibilityFeature` (readingOrder, structuralNavigation, tableOfContents, displayTransformability, alternativeText only when every picture has alt text), `accessibilityHazard`, `accessibilitySummary`; every document has `lang`; the self-check now also fails a missing `lang`, missing metadata, or a contents list out of spine order; pictures without alt text are warned about with a fix | `editionsOut.test.ts` |
| EPUBCheck (the real validator, Java) reports **no errors or warnings** for the Kindle, Wide, Kobo and Apple editions of the elements fixture | same (`it.runIf(epubcheckAvailable)`) |
| Editions step: an ebook edition picks its store; a hardcover offers only the hardcover sizes; large print and a note on each kind; the greyed *IngramSpark print* entry and its note | `src/renderer/BookPages.test.tsx` |
| Export step: a file per edition with its name, the "replaces the existing file" flag, and the IngramSpark note under any print edition | same |
| Preview: Kindle Paperwhite, Kobo, Apple Books (iPhone) and tablet frames; light, sepia and dark themes; an ebook edition is previewed as it will be made (the Kindle edition with the Kindle stylesheet) | same |
| MCP: `format_set` takes `print_font_size`, `line_height` and, on an edition, `store` and hardcover-only trims; new `format_store_links` sets a title's link per store (bad store, bad address and unknown title refused; undoable); `format_preview` lays a hardcover or large-print edition out as that edition | `electron/formatTools.test.ts`; `packages/mcp/test/format.test.ts` |
| Every new problem has a fix button | `src/renderer/problemFixes.test.ts` |

By hand (not automated): in Format → Editions add a *Hardcover 6 × 9 (KDP)* and a *Large print 6 × 9 (KDP)*, give the eBook edition a store, then Export and see one file for each; in Back matter open *Links for each store* on an Also-by title; above the preview pick Kindle Paperwhite and Dark.

**Known limits (not built or not verified)**
- **Market and Launch links are not filled in.** The plan says store links are "filled from Market and Launch records where known". Write has no connection to those records, so nothing fills them: the author types them, or an assistant sets them with `format_store_links`. `fillStoreUrls` (tested) is the function that would merge known links without replacing the author's; nothing calls it yet.
- The hardcover trims, 75 to 550 pages and the margin table are KDP's published figures as I know them, not checked against KDP today (no network). KDP changes these; the layout *warns* about a size or page count outside them and does not refuse.
- There is no hardcover *cover* (case wrap) here; that is the Cover Designer's job (F7). Hardcover bleed and paper are whatever the edition says; nothing is hardcover-specific beyond the trims, page limits and the warning.
- Large print is generated by rule (16 pt, 1.5 leading, no hyphenation, the label). Nothing re-checks a design for it: a design set with a large drop cap or fixed-width box will simply scale with the type. It was checked on the elements fixture and filler prose, not on every starter design.
- The Kindle stylesheet is written from Kindle's documented quirks and checked by EPUBCheck and by tests on its text; it was **not** opened in Kindle Previewer, a Kindle, or KDP's uploader. Boxes and bubbles lose the design set's fills and borders on Kindle (plain borders only). The `: ` after a text-message speaker comes from CSS `:after`, which the oldest Kindle renderer ignores.
- Another store's link is detected by its host name (Amazon, Apple, Kobo, Google, B&N and their short links). A shortener (bit.ly) or the author's own redirect to a store is not recognised and is left in.
- The accessibility metadata says what was built; it does not claim conformance (no `a11y:certifiedBy`, no `dcterms:conformsTo`). Alt text is only checked as present, not as good. A reading-order check compares the contents list with the spine; it can't tell whether the text itself reads in a sensible order.
- Per-store rule packs (Apple's, Kobo's, Google's and B&N's checks) are F6, not here. The store a channel names only changes the links and (for Kindle) the stylesheet.
- The device frames are drawn from approximate page widths and a grey-scale filter for e-ink; each reader app paginates in its own way, so this shows how the book's styling holds up, not exact line breaks.
- IngramSpark print is still refused by design. The Editions and Export steps and MCP say so; there is no separate Format help page in Write to repeat it on.
- Editions made together share one manuscript parse but each lays out separately: five print editions of a long book take five layouts (about 26 s each for the 400k fixture from F4); nothing runs them in parallel.

## F6. Box sets (linked books, nested contents, run-on numbers, matter from one book)

The box set is the existing omnibus, grown: a project's saved recipe lists books by path and they are **read again every time the box set is made**, so a change to any book reaches it. Nothing is copied.

| Check | Where |
|---|---|
| Contents: `flat` (as before, one list), `nested` (each book is a part page with its chapters indented under it) or `books` (one line per book, chapters kept in the book but out of the Contents). Nested is a new book setting, `export.contentsNested`, drawn in the EPUB nav (nested `<ol>`) and NCX (nested `navPoint`s), the print Contents (indented lines), Word (indented) and the preview | `src/shared/export/omnibus.test.ts`; `electron/export/run.test.ts` ("a three-book box set") |
| Numbering: chapter numbers restart in each book or run on through them (headings written with digits are rewritten in the composed text, not in the books); a chapter with no digit is named in a warning with a fix | same |
| Matter: the box set's front and back matter, layout and copyright page come from a chosen book (default the last); each book's own dedication and epigraph on its title page, or none; every book's own back matter or only that book's | same |
| A picture above each book's title page (a chapter override on the book's page) | `omnibus.test.ts` |
| **Exit test:** a three-book box set is rebuilt after book 2 gains a chapter: the nested Contents shows the new chapter, the run-on numbers move book 3's chapter from 5 to 6, and it appears before "Book Three" | `run.test.ts` |
| EPUBCheck (the real validator) reports **no errors or warnings** for a nested and for a one-line-per-book box set; the built-in EPUB self-check passes with nested lists | `src/shared/export/editionsOut.test.ts` |
| Real Electron print: three books with run-on numbering and a nested Contents: folios run on without restarting at a book and equal the page's distance from the first page counted, chapters 1 to 8 run on, and each Contents line (book and chapter) carries the real folio of its page; chapter lines sit to the right of their book | `electron/export/pdf.integration.test.ts` ("a three-book box set") |
| Dialog: contents, numbering, matter-from and a picture per book are sent; a problem with a known fix (no title, no author, differing authors, numbers that cannot run on) shows a button that applies it | `src/renderer/OmnibusDialog.test.tsx`; `omnibus.test.ts` (`boxSetFix`) |
| MCP: `format_boxset` reads or changes a project's box set (books by title or file, title, author, ISBN, contents, numbering, matter_from, outputs; refuses an unknown book or value), `format_boxset_export` makes the files from the books as they are; `format_set` takes `contents_nested` | `electron/formatTools.test.ts`; `packages/mcp/test/format.test.ts` |

**Known limits (not built or not verified)**
- A box set is still one composed book, not a Book in its own right: it has no row in the Series frame, no editions of its own (it makes the EPUB, print PDF and Word its recipe switches on) and no Book Details sidecar. Its own title, author, ISBN and cover live in the recipe.
- Run-on numbering rewrites chapter headings written as digits (`Chapter 4`). Headings written as words (`Chapter Four`) or with no number can't be renumbered; they are named in a warning and the fix is to restart the numbers in each book.
- "Each book's front matter: its own, shared or none" is covered by: its own dedication and epigraph on its title page (on or off), and one shared set of front and back matter from the chosen book. A book's own title and copyright pages are not repeated inside the box set.
- The design is the first book's; there is no per-book design. Per-book heading pictures are typed as `art:<id>`; the dialog has no picker for them.
- A print box set was checked in real Electron with three short books (about 30 pages); a very long one was not laid out.
- The one-line-per-book Contents hides the chapters with a per-title "hide from contents" override, so two chapters with the same title in one box set are both hidden or both shown.
- Each book's own chapter-heading style and design are not read: the first book's settings apply to all.


## F7. Validation and the cover link (EPUBCheck, print preflight, store packs, the edition record, stale covers)

| Check | Where |
|---|---|
| **Exit test 1:** Preflight lists the real EPUBCheck errors for a broken EPUB (EPUBCheck 5.4.0 run in a child process, its JSON mapped to findings with the rule id and file) | `packages/shell/test/preflightF7.test.ts` |
| **Exit test 2:** changing the trim makes the cover stale, in Cover & Art (a "stale" chip and a banner on the design with the reason and a button to size the wrap again) and in Preflight (rule `cover.stale`, an error) | `packages/shell/test/preflightF7.test.ts`, `coverDesigner.test.tsx`, `artPages.test.tsx`, `coverEdition.test.ts` |
| Bundled EPUBCheck: `npm run build:epubcheck -w @cadrel/write` downloads the pinned 5.4.0 jar (sha256 checked) and builds a trimmed JRE with jlink (about 55 MB); it is packed as `extraResources`. If either is missing the Export step says "EPUBCheck could not run" with the reason, the export still succeeds, and Preflight shows a "did not run" warning, never a pass | `electron/export/f7.test.ts` (real jar on a broken EPUB and on Write's own EPUB, which has no errors), `electron/export/epubcheck.ts` |
| Rule packs: KDP, Apple Books, Kobo, Google Play and Barnes & Noble, chosen from a "Store rules" menu in Preflight, and by the edition's channel on the Export step. Accessibility rules (metadata, language, alt text, landmarks), store rules (links, picture bytes and sides, file size, required fields, ISBN, large print) | `packages/kernel/test/preflightF7.test.ts` |
| Print preflight on the Export step: fonts not embedded, picture resolution (warning under 300 dpi, error under 150), colour pictures in a grey-only book, bleed, margins under 0.25 in, gutter, page count | `src/shared/export/printChecks.ts`, `electron/export/f7.test.ts`; the font scan was compared with poppler `pdffonts` on a real Chromium PDF in `pdf.integration.test.ts` (same set of names) |
| Studio `edition_spec` record (schema 29, worker revision 18): Write publishes a print edition's trim, paper, colour, page count and spine after a print export; the Cover Designer reads it ("Size from the book") and sizes the wrap | `packages/worker/test/studio.test.ts`, `packages/kernel/test/editionSpec.test.ts`, `packages/service/test/editionSpecs.test.ts`, `packages/shell/test/editionSpecsPublish.test.ts` |
| Every problem carries a fix button on the Export step | `src/renderer/problemFixes.test.ts`, `ExportValidation.test.tsx` |
| New setting `export.validate` (on by default), in profiles and in MCP `format_set`; `format_export` returns a `checks` block (EPUBCheck line, rules line, problems) | `electron/formatTools.test.ts` |

**Known limits (not built or not verified)**
- The Apple, Kobo, Google and B&N limits were written from memory, not read from the stores. Those packs are marked as not verified, and their limits only ever produce warnings that say "limit not verified". The KDP paper thickness and spine tolerance were also written from memory.
- The printed size of a picture is estimated from the layout rules, not measured on the page, so the dpi check is approximate.
- Only the paperback wrap is sized in the Cover Designer. Hardcover specs are published but there is no hardcover wrap canvas.
- The bundled EPUBCheck and JRE are a per-platform build step. It was built and run on Linux only. The Windows CI step was added but not run, and no installer was built and tested.
- Publishing editions from Write to the Studio goes through an IPC hook that is covered by unit tests of what it publishes and by typecheck, not by driving Electron.
- EPUBCheck adds a few seconds per EPUB (two run at a time, beside later layouts). It has a 120 s limit and then reports "not run".
- The edition's book key is the project folder plus the manuscript path. Moving the project makes a new record.
- Preflight judges only covers sized from a published edition. A hand-sized cover gets a warning, and a book with no edition record gets a suggestion.
- Large print is labelled in Write's export from the edition's kind. Preflight cannot label it, because the catalogue has no large-print format.
- The alt-text check only sees whether an `alt` attribute is present, not whether the text is any good.
- Print editions made from fake PDFs (in tests) can't have their fonts read, so they are reported "made with warnings".
- A Studio upgrade is needed (schema 29, worker revision 18).

## F8. The assistant (pre-format cleanup, format review, store copy)

Three assistant skills, all through the queue (a Planner task given to the assistant, or MCP `assistant_claim`), built on Format's own tools. None changes the manuscript text: each leaves notes in Write's notes panel, or a proposal to accept in the task panel.

| Check | Where |
|---|---|
| **Exit test 1:** a plain-text LitRPG manuscript gets cleanup notes (a stat sheet, system messages, text messages, a letter as suggestions; a typed scene break and a typed chapter title as comments), and **accepting the suggestions in the real editor produces the fences**, which Format then reads as the elements | `src/renderer/cleanupAccept.test.ts` (real Milkdown editor, notes placed through Write's own `addNotes`), `src/shared/export/cleanup.test.ts` |
| The same through the queue on one computer, with real files and **no API key**: a task with the *Pre-format cleanup* skill is run by Cadrel itself, its notes are in Write's notes panel, the manuscript is untouched, and accepting closes the task | `packages/shell/test/formatCleanupJob.test.ts` |
| **Exit test 2:** the format review flags a seeded widow as a note on that paragraph, with the page and the fixes (real Electron + Paged.js, the loose layout seeds the widows; with the default two-line rule there is none to flag) | `electron/export/pdf.integration.test.ts` ("F8 exit test") |
| Format review also notes a stat label spelled two ways across the book's stat sheets ("STR" here, "Strength" there), and lists missing matter and editions (title, author, About the author, links, ISBN, no print edition) in its summary | `src/shared/export/formatReview.test.ts` |
| Store copy: the stores the editions are sold in, each description limit (flagged not verified), the blurb and keywords, which back-matter titles lack which store links and which links other Books already hold, and a check of a drafted `Marketing/Store Copy.md` against the limits | `src/shared/export/storeCopy.test.ts`, `electron/formatTools.test.ts` |
| MCP tools `format_cleanup`, `format_review`, `format_store_copy` (read-only), and the module's instructions say how to run each skill | `electron/formatTools.test.ts` (the tools), `packages/mcp/test/format.test.ts` |
| A suggestion can carry a `fence` (the element to wrap the quoted paragraphs in); the kernel refuses a comment with one, an unknown element, or a multi-line title | `packages/kernel/test/assistant.test.ts` |

**Known limits (not built or not verified)**
- **Only the cleanup runs on this computer without a model.** *Format review* needs the app's print layout and the format tools, and *Store copy* needs a model to write the copy, so both are run by an AI app connected over MCP (Cowork, Claude Desktop, Claude Code) that calls `format_review` / `format_store_copy`. The built-in runner (Agent SDK) has no tools of its own, so it can write a plain store-copy proposal from the blurb but cannot see the layout. The three skills were not run through a real model here: the tools, the notes and the placement were tested, not an AI's use of them.
- The cleanup is a set of pattern rules, not understanding. It looks for three or more `Label: number` lines, lines wholly in square brackets, three or more `Name: words` lines between two to four speakers, `Dear …` to a sign-off, scene breaks typed as `~`, `◆`, `• • •`, `. . .`, and chapter titles typed as `Chapter N` text. A stat sheet without numbers, a system message without brackets, or a letter without "Dear" is not found. Prose that happens to look like these will be suggested, and the author declines it.
- A scene break typed as `***` or `#` is already a break or a heading in Markdown, so it is not reported. Typed glyph breaks and typed chapter titles are **comments**, because a suggestion rewords text and cannot make a heading or a break.
- A suggestion over 600 characters, or whose element is over 2000, becomes a comment on its first line.
- Accepting a suggestion wraps whole paragraphs, in the formatted editor only. If the paragraphs have been edited since, or the note is open in the source view, it can't be applied there (the panel says so).
- `flattenMarkdown` now gives a line break inside a paragraph as the editor's placeholder (`￼`) instead of a newline, so a quote that runs over such a break finds its text. Notes left earlier across such a break may now show as moved.
- The review only notes problems the layout finds in a paragraph (widows, orphans, stacked hyphens, short last pages, overflow). Low-resolution pictures and footnote overflow are listed in its summary, not placed on a passage. It reads one print edition per call.
- Store description limits (4000 characters; Barnes & Noble 5000) are from memory, and so is the idea that each store takes plain text. Links "known" are those other Books already hold in their back matter (and a `knownLinks` hook where an app supplies Market or Launch records); nothing in Market or Launch stores per-store links yet, so none is read from there.
- No new settings: F8 adds skills and tools, not format settings, so nothing was added to profiles or `format_set`.

## T0. Typesetting spec: audit, fixture, composition benchmark

Step T0 of `docs/TYPESETTING-SPEC-PLAN.md`. It changes no output: it adds the spec's fixture, a test for every cell the plan called *unverified*, and a benchmark of Chromium's line breaking against a reference Knuth-Plass breaker. The tests that record "NOT BUILT" fail the day a later step builds the feature; that step flips the line and the table below in the same commit.

| Check | Where |
|---|---|
| **The section 13 fixture**: 4 chapters (a few lines, 14-word title, a one-word title, about 9,000 words), one-word and 400-word paragraphs, emphasis, dashes, curly quotes, ellipses, non-breaking spaces, doubled scene breaks, quote, lists, verse, two pictures (one with no alt text), two footnotes (one long), stats/system/texts/letter/handwritten, hyphenation words, accents, characters the body fonts lack (猫 ☃ ⚔), dedication, epigraph, also-by, about, links. It parses, builds an EPUB and print HTML with no errors | `src/shared/export/testing/specFixture.ts`, `specFixture.test.ts` |
| Reference Knuth-Plass breaker (optimal fit with hyphen and ladder penalties, fitness classes, optional space shrink) and a line-quality scorer (loose lines, hyphen ladders, short last lines, badness); not used by the print pipeline | `src/shared/export/typeset/` (`typeset.test.ts`, 8 tests) |
| **Composition benchmark** in real Electron (Chromium 152, EB Garamond 11 pt, justified, 0.25 in indent): 150 synthetic paragraphs (11,030 words) at the default 5.5 x 8.5 measure (4.5 in) and a 3.3 in mass-market measure, six browser variants and three reference variants scored the same way | `electron/export/compositionBench.ts`, `composition.integration.test.ts` (6 tests, about 3 s) |
| **Audit of the print PDF** of the fixture, read back with pdf-lib and pdf.js | `electron/export/specAudit.integration.test.ts` (9 tests) |
| **Audit of design, import, EPUB and UI cells** | `src/shared/export/specAudit.test.ts` (17 tests) |

**Benchmark results** (default measure 4.5 in; the mass-market measure is in the test output). Per cent of full lines; "very loose" means spaces more than twice normal width; badness is TeX's `100 * |r|^3` averaged:

| Line breaking | Very loose | Loose | Tight | Hyphen ladders (of 150) | Mean badness |
|---|---|---|---|---|---|
| Chromium, no hyphenation (**the app's default today**) | 26.7 | 55.9 | 0 | 0 | 1961 |
| Chromium, hyphenation | 5.9 | 35.7 | 0 | 7 | 204 |
| Chromium, hyphenation, `word-spacing: -0.03em` | 2.3 | 22.3 | 0 | 8 | 108 |
| Chromium, hyphenation, `word-spacing: -0.05em` | 1.8 | 15.8 | 7.7 | 7 | 83 |
| Chromium `text-wrap: pretty`, hyphenation | 7.4 | 38.4 | 0 | 6 | 253 |
| Knuth-Plass, hyphenation, spaces never shrink | 2.8 | 33.2 | 0 | 12 | 145 |
| Knuth-Plass, hyphenation, spaces may shrink (TeX) | 0.4 | 4.2 | 16.7 | 8 | 34 |

What it says:
- **Hyphenation is the big lever, not the breaking algorithm.** Without it, a quarter of lines have spaces over twice as wide, in Chromium and in the reference breaker alike (26.7 % and 28.1 %). With it, 5.9 %. The app's print default is hyphenation off.
- **With hyphenation Chromium is close to the best a no-shrink breaker can do** (very loose 5.9 % against 2.8 %; badness 204 against 145; 1.4 times). The plan's gate was "very loose within 5 points and badness within twice the reference, at both measures"; both hold. **Decision A stands.** The gate numbers were set after the first run, not before; they are in the test, so a Chromium change that breaks them is caught.
- **The rest of the gap is shrinking spaces**, which the reference does on 17 % of lines and justified CSS never does. A small negative `word-spacing` is the CSS stand-in: `-0.05em` takes mean badness from 204 to 83 and loose lines from 36 % to 16 %, at the cost of 7.7 % of lines having spaces tighter than normal. It is a setting for T1 to expose, not yet one.
- **`text-wrap: pretty`** turns lone-word last lines from 10.7 % to 2.0 % of 3-line-plus paragraphs but raises badness (204 to 253). Worth offering, not as a default.
- Hyphen ladders (three or more hyphenated lines in a row) occur in 7 of 150 paragraphs even with hyphenation on. F4 already flags them.

**Audit results.** Cells the plan marked *unverified* are now tested:

| Spec | Result |
|---|---|
| 4.1 defaults | **Different.** Base defaults are 11 pt, justified, **no first-line indent, no hyphenation**; the fiction profile sets an indent; nothing turns hyphenation on |
| 4.2 mirrored margins | Built (`@page :left/:right` swap inner and outer) |
| 4.3 OpenType features | **Not built.** No setting for old-style/lining figures, ligatures or kerning; small caps only in headings and lead-ins |
| 4.3 language-aware quotes | **Not built.** Smart quotes are English-style only |
| 4.6 drop caps | **Partial.** Only the number of lines (2 to 5); no face, size, colour, gap or initial word |
| 5.2 stable block ids | **Not built** (blocks have none; notes anchor by chapter, paragraph and offset) |
| 5.3 DOCX import review | **Not built.** `docxToMarkdown(bytes)` returns text only: no report, no confidence |
| 7.5 diagnostics | **Partial.** Found: widow, orphan, stacked hyphens, near-empty last page, overflow, footnote overflow, low-resolution picture. Not found: short last line, heading or drop cap stranded at a foot, missing glyph, font substitution, unexpected blank page |
| 7.6 PDF page boxes | **Not built.** Page size is right (396 x 612 pt), only a MediaBox is written; no TrimBox or BleedBox |
| 7.6 PDF title and author | **Not built.** The PDF's info is empty |
| 7.6 fonts embedded | Built |
| 10.1 determinism | **Partial.** Same pages and same text each run; the bytes differ run to run (dates and ids) |
| 4.8 folios and heads | **Not built:** Roman front-matter numbers (the front matter uses Arabic); chapter-title heads (only author and title, same on both sides) |
| 7.5 missing glyph | **Not built.** A character the fonts lack (猫) produces no warning. Whether it draws as a box or from a system font on a given computer is not checked |
| 8.1, 8.4 EPUB structure | Built: container, package, chapter documents, nav, landmarks, legacy NCX, `epub:type` footnotes and note references with `doc-*` roles, document language |
| 8.3 EPUB CSS | Built: no `!important`, no absolute or fixed positioning, no `@page`, heights in em. **Partial:** body and paragraph font size is `11pt`, not left to the reader (for T5 to review) |
| 8.6 alt text | **Partial.** A picture with no alt exports with `alt=""` and is counted in the accessibility summary only; no export warning and no error |
| 9.1 previews | Built: print spreads and ebook preview with device frames |
| 9.3 preview to block, 9.4 draft and proof, structure view | **Not built** |

**Known limits (not built or not verified)**
- The corpus is synthetic (word lengths and sentence patterns close to fiction's, but not real prose, and its long words are over-weighted). The size of the effects will differ on a real book; the direction (hyphenation first, space shrink second) should not. T1 reruns the benchmark on a real chapter before it changes a default.
- One font (EB Garamond Regular), one size, justified text. Other fonts, sizes, scripts and languages are not benchmarked. Rivers and the look of spacing between neighbouring lines are not measured.
- The reference breaker adds widths of word pieces, so it ignores kerning across a hyphenation point; the scorer measures whole lines in the browser. A small error in the reference's favour or against it is possible.
- Chromium's own breaks are read back by putting each word piece in a span; the spans do not change where the lines break in the cases checked, but this was not compared with the same text unspanned.
- The audit's "no draft or proof mode", "no preview-to-block" and similar cells are checked by searching the source for the feature, so a feature built under an unexpected name would not trip them.
- The PDF audit uses a fixture of about 1,500 words in the long chapter; page counts differ from the full 9,000-word fixture.
- The DOCX, Windows and macOS builds, real reading systems and KDP's own checks are not covered by T0.

## T1. Print composition and PDF (boxes, metadata, numbering, heads, diagnostics)

Step T1 of `docs/TYPESETTING-SPEC-PLAN.md`. Built and checked in real Electron (Chromium 152) on the section 13 fixture. The T0 cells it flipped are marked *BUILT (T1)* in `specAudit.test.ts` and `specAudit.integration.test.ts`.

| Check | Result |
|---|---|
| **PDF boxes** | Every page has a MediaBox and a TrimBox; a book with bleed also has a BleedBox. The trim sits on the outer-edge side (recto at x=0, verso at x=bleed). Read back with pdf-lib in a real PDF, with and without bleed (0.125 in on top, foot and outer edge; trim stays 396 x 612 pt) |
| **PDF facts** | Title, author, language (`/Lang`), producer ("Cadrel Write <version>"), subject; DisplayDocTitle. No creation or modification date |
| **Byte-stable exports** | Two exports of the fixture are byte-identical (compared with `Buffer.compare`). The cause of the difference was Paged.js's footnote anchor ids (clock and `Math.random`); the clock and random source are now seeded from the section's id during layout only |
| **Numbering** | New settings *Page numbers in the front matter* (none or Roman on the Contents page, counted from the first page of the book), *First chapter's page number*, *Page number on a chapter's first page*. Checked in the PDF: Contents shows `vii`, chapter openers show no number, the pages after them do |
| **Running heads** | Added chapter, author-and-chapter and title-and-chapter (chapter title read from the manuscript, or the back-page heading). Checked in the PDF: the head changes between chapters |
| **Composition** | *Space between words* (Normal, -0.03 em, -0.05 em, +0.03 em) and *Avoid a one-word last line* (`text-wrap: pretty`). **New books default to hyphenation on and word spacing -0.03 em**; saved books keep what they chose |
| **Diagnostics** | Short last line, stranded heading, drop cap too short for its lines, blank page, missing glyph. Each is tagged **Fix** (overflow, footnote overflow, blank page, low-resolution picture) or **Suggestion**; the print preview shows the tag; MCP `format_preview` returns it. A short last line offers the one-word-last-line setting; the others give advice |
| **Missing glyph** | Reads the font's cmap (formats 4 and 12) and checks every character of the page; reports 猫, ☃ and ⚔ in the fixture, once per page and character, with the code point. No false reports for the fixture's accents, curly quotes and dashes |
| **Settings reach** | Every new setting is in `format_set` (MCP), the layers and design sets (`wordSpacing` and `balanceLastLines` are looks; page-number and start-page settings are not) |
| **Controls** | Rendered in jsdom: each changes the Book's setting (`PrintComposition.test.tsx`) |
| **Benchmark on real prose** | `CADREL_BENCH_TEXT=/path/to/chapter.md` makes `compositionBench.ts` use the owner's paragraphs |

**Progress bars (the 300 ms rule).** T1 adds no slow work: the font-coverage read is done once per print run, alongside loading the fonts, and the diagnostics run in the existing per-chapter layout. Both already report progress through the existing print progress events.

**Known limits (not built or not verified)**
- **The default changes were made without the planned rerun on a real chapter.** The repo has no real prose; the decision rests on the synthetic benchmark of T0. Run `CADREL_BENCH_TEXT` on a chapter before relying on the numbers.
- **Stranded heading and blank page are built but did not fire on any layout I could build**: Chromium keeps a heading with its next paragraph, and the layout inserts blank pages only where planned. Their detectors are checked only by reading them, not by a seeded fault. Short last line, drop cap too short and missing glyph were seen firing in real layouts.
- **Not built from the plan's T1 list:** a font report (embedded or not, licence flag) in the output, a measure check (characters per line), font substitution detection, crop marks, a link from every diagnostic to its manuscript block (only the existing anchors for widow, orphan and short last line are used).
- Missing-glyph detection uses the bundled fonts' cmaps; a font from the font library or a system font is not checked (no report, no false alarm). Only the body font's regular face is checked, not italic or bold.
- Roman numerals run on the Contents page only; other front matter (title, copyright, dedication) is unnumbered by convention. Back matter keeps the Arabic count.
- The byte-stability check is on one machine and one Chromium build. Different Chromium or font versions will give different bytes.
- Part pages and padding blank pages carry no number, as before.

## T2. Design controls the spec lists (drop caps, type details, heading space, theme review)

Step T2 of `docs/TYPESETTING-SPEC-PLAN.md`. All controls are in Format's Design step, in the section they belong to (first paragraph, chapter headings); the drop-cap style and type details sit behind one *Drop cap style and type details* fold. They are design settings, so they travel in design sets and can be overridden for one book (*Make a copy for this book only*) without editing the set.

| Check | Result |
|---|---|
| **Drop cap** | Face, size (0.7 to 1.4 times), colour, gap to the text (0 to 0.5 em) and bold, beside the existing height in lines and lead-in words. One rule serves print and ebook (`dropCapRule` in `design.ts`); the cap is a float the paragraph wraps around, not an overlay. Checked in a real PDF: the first three lines are indented past the letter, the fourth returns to the margin, a wider gap indents them further, and the colour is in the PDF's content (`.4784 .1216 .1216 rg`) |
| **Ebook** | The same rule in the ebook stylesheet; the Kindle line-height override now comes after it; no `!important` |
| **Type details** | Figures (the font's own, old-style, lining), ligatures and kerning, in print and ebook. Nothing is emitted at the defaults, so existing books are unchanged |
| **Heading space** | Extra space above and below a chapter heading (0 to 4 em). Print adds it to its chapter rule (with the chapter drop); the ebook to the heading's padding |
| **Paragraph style** | Already a per-output choice (indent, gap, none). **The new-book print default is now an indent** (it was no indent and no gap, which sets paragraphs off by nothing) |
| **Live preview** | The Design step's samples are made by the ebook code, so they change as a control changes (tested for the drop-cap colour; the controls change the Book: `DesignStep.test.tsx`) |
| **Assistant** | `format_set` has `drop_cap_lines`, `drop_cap_size`, `drop_cap_gap`, `drop_cap_colour`, `drop_cap_font`, `heading_space_before`, `heading_space_after`, `figures`, `ligatures`, `kerning` |
| **Theme review** | `typographyT2.test.ts` holds the bar to the four starter sets: bundled fonts only, paragraphs set off by an indent or a gap, print and ebook fonts the same, body size 10.5 to 12 pt, each set differing from the others in two or more of font, heading design, scene ornament, paragraph style and drop cap, and at least one understated set without a drop cap. **Result:** Classic, Pulp, LitRPG and Romance all pass. One real fault was found and fixed: LitRPG's print used no indent and no gap |

**Known limits (not built or not verified)**
- **Whether a theme is beautiful is not tested.** The bar is only what a test can see; a designer's eye on the four sets is still needed. No set was dropped or added.
- **"Where the font has them" is not enforced.** The figure, ligature and kerning settings write the CSS; a font without old-style figures ignores it silently, and the control does not grey out. The bundled fonts' features were not checked.
- A drop cap's face can be any bundled or library family; the drop cap is not checked for a glyph missing in that family.
- The ebook drop cap still depends on the reading system: some ignore `::first-letter` floats.
- The indent is 0.25 in (the spec says about 0.22 in); the size of the indent is not a setting.
- The print preview and the ebook preview show a changed drop cap at once through the existing refresh; the print preview lays out in the background as before, so a large book takes the usual time. No new slow work was added, so no new progress bar was needed.
- Chapter heading anatomy options beyond the existing 20-odd heading designs, tracking, case, alignment and size (number-only, title-only and epigraph choices) were already built in F3 and were not changed.

## T3. Preview and navigation (select a block, Edit in Write, structure view, draft and proof)

Step T3 of `docs/TYPESETTING-SPEC-PLAN.md`. Everything is in the two existing previews in Format; no new page or mode.

| Check | Result |
|---|---|
| **Block marks** | The preview HTML marks every top-level block that draws something with `data-b` (its place in the chapter) and `data-k` (its kind); the exported EPUB is unchanged (marks are off there). Checked for all kinds in `structure.test.ts` (paragraph, subheading, scene break, quote, list, code, stat sheet, box, texts, letter, verse; a chapter heading is block -1); no id repeats within a chapter; footnote and epigraph text carry none |
| **Ebook preview** | A click on a block outlines it and names it in a bar above the preview ("Paragraph · Chapter · first words") with **Edit in Write**. Tested on paragraph, scene break, quote, stat sheet and heading (`EbookPreviewNav.test.tsx`) |
| **Print preview** | A click on a page picks the smallest block under the pointer, using each page's block boxes taken from the real layout (as fractions of the page); the block is outlined on its page. Each problem has **Show in Write** and its page link outlines its paragraph. Boxes checked in real Electron to lie inside the page, and each block's first page to be a page that really holds it |
| **Edit in Write** | The preview leaves the block in `writeRequest.ts`, asks the shell to show Write (`shell:writeGoToWrite`, sender-checked like the Format one), and Write opens the chapter (by its title) and finds the block's first words in it (the find highlight, cleared after 2.5 s) |
| **Structure view** | A *Structure* button in each preview's bar opens the chapters and their blocks beside it; picking a block selects it and moves the preview (ebook: to its chapter; print: to the spread of the block's first page, from a whole-book map the layout builds as it goes) |
| **Reader text size** | A− / A+ in the ebook preview (80 % to 160 %), labelled as this preview only; it zooms the preview, it does not change the book |
| **Draft and proof** | A change shows a **Draft** (one layout pass at the estimated margin, no checks, a *DRAFT* tag on each page, a note that page breaks and checks are not final). When the settings have been still for 1.5 s the **Proof** follows by itself (the PDF's own layout with the margin search and every check) and the tag goes. A change goes back to a draft. Real Electron: the proof has the PDF's page count and **the same problem list as the PDF**; the draft returns no problems |
| **Assistant** | Unchanged (it has no preview to click); `format_preview` problems carry `block` for the paragraph |

**Known limits (not built or not verified)**
- **Draft is not much faster.** It skips the checks and the second margin pass (when the page count crosses a margin band); the first layout pass costs the same, because page numbers depend on every earlier chapter. The gain was not measured. It earns its place as the honest label, not as a speed-up.
- **The click-to-Write round trip was not run in the real app.** The pieces are tested (the preview's selection, the request, the shell channel's guard by typecheck, the real-layout boxes); the final steps (shell shows Write, Write opens the chapter and finds the words) are code I could not exercise without the full shell, and they find the text by searching its first 40 characters, so they miss when the paragraph starts with formatting characters the editor shows differently, or in source mode.
- A block inside a quote, list, box or letter is selected as the whole outer block. Footnote text, epigraph text, the Contents and the front and back matter pages are not mapped (the first two carry no marks; matter pages are not manuscript blocks).
- The print preview has boxes only for the pages whose pictures it holds (the current spread and the first two); the structure view's page jumps use the whole-book first-page map, which has no boxes.
- The draft/proof label exists for print only. The ebook preview is not paginated and has no draft.
- "Proof equals the exported PDF" is checked by page count and problem list for one book, plus the existing ink comparison of four pages; every page was not compared.
- ~~An edit to the manuscript while the preview shows a selected block can leave the selection pointing at a changed block until the preview refreshes.~~ Fixed in T4: the selection is kept by the block's content-anchored id and follows the block (or clears if its words changed).
- Hardcover, large-print and other editions use the same code but were not clicked through.

## T4. Import and semantic checks (Word import review, import report, content-anchored block ids)

Step T4 of `docs/TYPESETTING-SPEC-PLAN.md`. The Word import already existed (File → Import Word Document…); it now reads the file first, says what it found and how sure it is, asks only about the doubtful things, drops nothing without saying so, and saves a report. No new page: the review is a dialog in the same place the import was.

| Check | Result |
|---|---|
| **What is detected** | Chapters: Word's Heading 1 / Title style (*high*, "by the style"); a typed head such as "Chapter 3", "Part II", "Prologue" with a page break, centering, bold or larger type (*high*), the same with none of those (*medium*), a bare number or a short centered bold line after a page break (*low*). Scene breaks: a line of only symbols (`***`, `* * *`, `###`, `⁂`, `◆◆◆` …) (*high*), a drawn horizontal rule or a paragraph border (*high*), two symbols (*medium*), one stray mark or three or more blank paragraphs between text (*low*). A Heading 1 style on a paragraph of more than 20 words is offered back as plain text (*medium*). A contents line ("Chapter 4 … 55") is not a chapter. Each item records the paragraph number, the chapter it sits in, the text around it and the evidence in words |
| **What is asked** | Only *medium* and *low* items and misused headings. By default *high* and *medium* are used and *low* are left as text. The dialog groups them (might be chapter starts / scene breaks / misused headings), shows evidence and context, offers *Use all / Use none / Reset* per group and two buttons per item, and the counts above update as you choose. When nothing is doubtful, the import just happens |
| **Nothing dropped silently** | Footnotes and endnotes come across as footnotes at the end of the paragraph that mentions them; text boxes as paragraphs after the one that held them (Word's duplicate "fallback" copy is not imported twice); equations as plain text; pictures are saved in a folder beside the file (`Name images/`) and linked in place with their alt text; tracked insertions are kept and deletions left out. What is *not* imported is listed in the dialog and the report with a count: headers and footers, comments, tracked deletions, right-to-left text (imported as written, not laid out). Blank paragraphs that were only spacing are counted |
| **Word check** | The Word file's words are counted straight from its XML (not through the importer) and compared with the words of the Markdown. The dialog, the report and the notice say "all N words are accounted for" or show the difference |
| **Import report** | `Name - Import report.md` is saved beside the imported file: counts, the word check, a table for chapters, scene breaks and misused headings (paragraph, confidence, text, evidence, **what was done**), carried over, not imported |
| **Messy fixture** (`src/shared/importMessy.ts`, built by hand) | Misused styles (a Heading 1 on a long paragraph, a typed "Chapter 3" with no support, a bare "12", a short centered title after a page break), three typed scene-break forms, a drawn rule, a run of blank lines, a contents line, a footnote, a text box with its fallback copy, a picture with alt text, an equation, tracked insertions and deletions, a list, a table, a header. **No text lost** whatever is decided (all items used, none used, the defaults): source words equal imported words (169 each, the footnote's included), and the text of the deleted passage is absent. Every one of the 11 candidates is listed with confidence and evidence (`importMessy.test.ts`); the result is the same on every run |
| **Real files** (`electron/importDocx.test.ts`) | Review writes nothing; Apply writes the Markdown, the pictures folder and the report with the decisions that were sent; a second import of the same file moves the Markdown, the pictures folder and the report on together (`Name (2)`). Apply accepts only files the person picked in the dialog (a path in the decisions that was not picked is ignored) |
| **Progress bar (the 300 ms rule)** | Measured: a generated book of **661,640 words (a 3.9 MB document.xml) is read in 0.56 s** in this container, so a long book crosses 300 ms. Reading yields to the event loop every 400 paragraphs and reports a fraction; the dialog's bar (`ImportBusy`) appears after 250 ms, or at once when progress arrives, shows the file's name and "n of m", and is indeterminate only while the file is being opened. The 90,000-word novel takes about 80 ms and shows nothing. Tested with fake timers: hidden for a quick read, shown for a slow one |
| **Content-anchored block ids** (`blockId.ts`) | Derived on demand, never stored: a block's kind plus a hash of its words (a scene break or page break: the hash of the block before it); identical blocks in a chapter get `.2`, `.3` in order. Tested: the same after text is added above; changes only for the block whose words changed; found again after the manuscript is rearranged; null when its words changed. In the outline and the Write target. **Used for the preview selection**, which now follows its block when the manuscript changes and clears when its words do (`previewNav.test.ts`). Print tweaks keep their F4 anchor (it uses the same hash plus the end of the paragraph before) |
| **Spec audit** | `specAudit.test.ts` cells 5.2 and 5.3 flipped: ids derived (the model still stores none); import has a report with confidence and evidence |

**Known limits (not built or not verified)**
- **Only one messy file was tried**, and it is one I built. No real manuscript from Word, Google Docs, Scrivener or Pages was imported, so the detection rules (the size of "larger type", the 20-word heading rule, three blank paragraphs) are my judgement, not tuned on real files. Documents that put chapter heads in a table, in a text box, in a header, or use custom styles named "Chapter Title" are not detected (a custom style whose name is not "Heading n" and has no outline level counts as plain text unless it matches a typed pattern and is set apart).
- **Footnotes inside a table cell** are written after the table, not in the cell. Footnote text keeps its character formatting only for bold and italic; nested footnote references are not handled.
- **Text boxes** are placed after their paragraph, where they may not belong (the report says so). **Equations** lose their layout. **Right-to-left and complex scripts** are imported as written and not laid out (the plan's recorded limit).
- **Comments** are listed, not imported (the Review tools read them from the Word file). **Headers and footers** are listed, not imported. **Section breaks** and **columns** are not used.
- **Images**: only embedded pictures of the main body (not in headers or footnotes). The picture's file type is whatever Word held (WMF/EMF are written as they are; the print engine may not draw them). Alt text comes from Word's "alt text" field; without it Write asks, as before.
- **The word check counts words with a letter or digit**; if Word text uses a symbol-only word (a lone "&" or "—") it is not counted on either side, so such text could be lost without the check noticing. Text inside a text box counts on both sides.
- **The review dialog was drawn and clicked in a test renderer, not in the real app**: the real file picker, the IPC (`fs:importDocxReview`, `fs:importDocxApply`, `import:progress`) and the progress bar over a real slow import were not run in Electron end to end, only the electron functions (real files) and the renderer (stand-in bridge) separately. The progress bar is a small new component, not the Export dialog's list (the app has no shared progress-bar component to reuse).
- **A hundred or more doubtful items** are all listed in one scrolling dialog with the group buttons; there is no filter or "next" key.
- **Block ids are not yet used by** notes, print tweaks or the MCP tools; they are used for the preview selection and carried in the Write target. A block whose words are edited gets a new id (that is the design: it cannot follow an edit, so a selection on it clears).
- Importing several files asks about all of them in one dialog; Cancel imports none of them.

## T5. EPUB hardening and accessibility (picture descriptions, CSS audit, Ace, reader conditions)

Step T5 of `docs/TYPESETTING-SPEC-PLAN.md`. Nothing new on the page: the description field is in Write, the errors are in the Export step's and Preflight's existing lists, and the checks are tests.

| Check | Result |
|---|---|
| **A picture with no description is an error** | Before T5 a picture with no alt text was exported as `alt=""`, which the EPUB standard reads as "decoration", so the accessibility rule never fired and the warning was only a count. Now the EPUB marks every deliberate decoration (heading ornaments, scene-break pictures, a picture marked decorative) with `role="presentation"`, and `access.alt` is a preflight **error** for any picture with an empty or missing `alt` and no such mark. Tested: no description → error with the count; a description → clear; marked decorative → clear and `role="presentation"` in the page (`altRequired.test.ts`) |
| **The field in Write** | A picture with no description is outlined with "Needs a description". Clicking into an `::: image` element, or selecting a picture in a paragraph, shows a box under the page with the description and a *Just decoration* switch; typing writes `![description](source)` into the manuscript text itself (decoration: `![](source "decorative")`), so every export reads it. The manuscript parser reads the mark and stops warning. Tested in a real Milkdown editor (jsdom): flag, field appears and hides, typing changes the saved Markdown and clears the flag, decoration switch (`altPlugin.test.ts`, `imageAlt.test.ts`) |
| **CSS audit** (`epubCssAudit.ts`) | Over the stylesheet of the default design and of every starter design (Classic, Pulp, LitRPG, Romance), each as a normal and a Kindle build: no `!important`; no absolute or fixed position; no fixed width or height in points, pixels or inches; type and spacing in `em`, `rem` or `%`; no print page boxes, print-only properties or physical units; the Kindle build also has no flex, grid, `url()` or viewport units. 12 stylesheets audited, clean. It found two things to fix: the body size was in points (now a share of the reader's own size: 11 pt is 91.7 %) and the Kindle build still carried the `95vh` picture rule |
| **Accessibility checker** | **DAISY Ace 1.4.6** (MIT licence; runs on Linux, Windows and macOS). It brings its own copy of Electron (about 400 MB installed), so it is not bundled in the installer; it is a development and release check, run by `electron/export/ace.test.ts` when `ACE_BIN` names an installed `ace` (skipped, with the skip shown, otherwise). It ran here under `xvfb-run` with the sandbox off. It found one real problem in our EPUB: the contents `<nav epub:type="toc">` had no matching ARIA role. Fixed (`role="doc-toc"`); the fixture EPUB now passes Ace with no violations |
| **Reader conditions in real Chromium** (`readerMatrix.test.ts`, Playwright) | Every document of the fixture EPUB opened at screen widths 320, 414, 768 and 1280 px, with the reader's text size at 75 %, 100 % and 200 %, in a light and a dark theme (a dark page with light text set on the root, as readers do): nothing past the screen edge, no sideways scroll, every piece of text at least 3:1 against what is behind it. The four starter designs get the corners (320 and 1280 px, 100 % and 200 %). 23 conditions. It found three things to fix: text on a design's own fill (stat-sheet title, system and notice boxes, text-message bubbles) took the reader's light colour on a light fill, so every fill now sets its own text colour (a choice of dark or white by the fill's lightness); links took the browser's blue; and a long web address on the Also By page pushed the page wider than a 320 px screen at 200 % text (now wraps) |
| **Spec audit** | `specAudit.test.ts` 8.3 flipped to built (size relative, the `vh` picture rule kept for wide builds and replaced for Kindle); 8.6's "alt text is only a count" is now an error |

**Behaviour changes to know about**
- A book with an undescribed picture, which exported without complaint, now shows an **error** in Preflight and on the Export step's problem list until each picture has a description or is marked decoration. The export itself still completes.
- Links in an EPUB take the text's colour (they stay underlined); text size is 91.7 % of the reader's size rather than 11 pt (same on a 12 pt reader default; larger readers' settings now scale it).
- A design's filled boxes also set their own text colour in print.

**Known limits (not built or not verified)**
- **No real reading system was used.** Chromium is not Apple Books, Kobo, Kindle or an Android reader; the dark theme and the text-size setting are my simulation of what they do on the root element (some readers override on every paragraph, some paint backgrounds themselves). The Kindle build's CSS is audited but not rendered. The three-to-one contrast limit is the large-text one, not the stricter 4.5:1 for body text, and background pictures and gradients are not considered.
- **Ace is not part of a normal test run or the installer.** It passed here on one machine (Linux, root, no sandbox, Ace 1.4.6). It does not flag a picture exported with `alt=""` (it is valid, if wrong), which is why our own rule exists. Ace's optional "certified by" fields are missing from our package metadata (not a violation).
- **The CSS audit is my reading of the spec's rules** (px allowed only for borders; the `vh` rule kept), over the stylesheet only: inline `style` attributes and the CSS a reader or a cover adds are not covered. Fonts' `@font-face` rules are not audited.
- **The description field** works for `::: image` elements and for a picture selected inside a paragraph. It was driven in a jsdom editor, not clicked in the real app; the Crepe image block is switched off in Write, so a picture in a paragraph appears only as the editor draws it. A read-only (review) editor shows the flag but no field. Cover and Also By pictures have their own fields and are not covered. DOCX and print keep their earlier alt handling (DOCX reads the description; print needs none).
- **The matrix covers the fixture book**, which has every element kind but not every design option (a custom font, a user's own ornaments).


## T6. Hardening and documentation (golden files, repeatable output, no lost words, odd scripts, long manuscripts)

Built 14 December 2026. The checks are `src/shared/export/t6.exit.test.ts` (no Electron) and the "T6 hardening on a real PDF" block of `electron/export/pdf.integration.test.ts` (real Electron). The document is `docs/SUPPORTED-INPUT-OUTPUT.md` (new), which also gathers the known limits of every step.

**What was checked**
- **Golden files.** The fixture book's EPUB is compared file by file with committed copies under `src/shared/export/golden/epub-spec/` (every xhtml, css, opf, nav and ncx as text; the pictures by hash in `binary-files.json`), once for the generic edition and once for the Kindle edition. The print HTML is compared with `golden/print-spec/print.html`. For the PDF, `golden/pdf-spec/pages.json` holds the page count and the text of every page (real layout in Electron), not a screenshot. After a change you meant, rewrite them with `UPDATE_GOLDEN=1` and read the diff.
- **Repeated exports.** The EPUB twice is byte-identical, and a fresh assembly of the same manuscript gives the same EPUB. The print HTML twice is identical. The PDF twice is byte-identical (real Electron). The Word file twice matches once its random parts are set aside (document properties, bookmark and picture numbers, the picture relationship ids the library draws at random); it is not byte-identical, and the check says so.
- **No content lost.** Every word of a plain manuscript (as a count of each word) is found in the EPUB, the print HTML and the Word file; the spec fixture's words (four letters or more) are found in the EPUB; a 6-chapter generated book's words are all found in the PDF text.
- **Odd scripts.** Greek, Cyrillic, Chinese/Japanese, Korean, Arabic, Hebrew, Devanagari, Thai and emoji lines pass through the EPUB, the print HTML and the Word file unchanged. In the PDF: Greek, Cyrillic and Chinese/Japanese text is found in the PDF text; Arabic was not found; Hebrew and Devanagari only in part (pdf.js's reading of the PDF may be part of the cause; the PDF was not inspected by eye). No missing-glyph or direction warning was raised for any of them.
- **Long manuscript.** 200 chapters, 673,000 words: assembled in 2.8 s, EPUB packaged in about 80 ms, Word in about 0.55 s, EPUB valid, last chapter present in the Word file. (The 400,000-word print layout of F4, about 26 s, was not repeated.)

**Found and fixed while building it:** Word's picture numbers (`docPr id`) count up across calls like the bookmark numbers, so the repeat check numbers them alike. The print layout puts soft hyphens inside words; the word comparison removes them first (the F4 limit: copy and search of the PDF can show them).

**Known limits (not built or not verified)**
- **Right-to-left and complex scripts are unsupported**, as the plan said they would be: kept as text in EPUB, print HTML and Word, not laid out or flagged. The PDF check shows they are not reliably in the PDF text either. Nothing warns the author.
- **Golden PDF files are tied to this machine's Chromium and fonts.** The EPUB and print HTML goldens are plain text and do not depend on the machine. A new Chromium or font version will change the PDF goldens.
- **Golden PDF compares text, not the look.** Page text and page count are compared; ink positions are not (the existing ink-grid tests do some of that).
- **Not compared byte-for-byte across machines**, and the Word file is not byte-stable.
- **The word check is a count of each word.** It would not notice words moved to a different place, only lost or duplicated ones. The fixture check only counts words of four or more letters and leaves out the picture and fence lines.
- **No Windows or macOS run**, and no real reading system, as in earlier steps.
- **The long run is generated filler** of one repeated sentence in 200 equal chapters; a real book with many pictures, footnotes and boxes will take longer. The long print layout and the long import were run in F4 and T4 and not repeated here.
