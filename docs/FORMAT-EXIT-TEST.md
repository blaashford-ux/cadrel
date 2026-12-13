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
