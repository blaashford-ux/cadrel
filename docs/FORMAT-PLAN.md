# Format, from export tool to full formatting tool: implementation plan

Status: **F1, F1.5, F2, F3, F4, F5 and F6 built; F7 to F8 planned** (see FORMAT-EXIT-TEST.md) (13 December 2026; revised the same day to decide the open risks and drop IngramSpark print). Planned against the overhaul (`claude/keen-rubin-g61nq4`, steps 1–7), where Format, Matter and the Series frame live; work starts once that ships. Decisions marked *decided* were taken with the owner on 13 December 2026; the rest are recommendations to confirm at the start of each step.

## What it is

Format today takes one Book from its manuscript to an EPUB, a KDP paperback PDF and a DOCX, with a live EPUB preview beside six steps of settings (see OVERHAUL-PLAN.md, *Front and back matter, and Format, as their own tools*). This plan makes it a full formatting tool: **the capabilities of Vellum and Atticus, within Format's scope**, done the Cadrel way.

"Within scope" means Format formats books. It does not write them, design covers, upload to stores or make audiobooks (*decided*, see *Out of scope*).

## Principles

- **Not Vellum's or Atticus's workflow or UI** (*decided*). Both import a Word file and then become the book's home: the text is edited inside the formatter, so the draft and the formatted copy drift apart. In Cadrel the **manuscript in Write stays the one source of truth**. Format styles it and never edits the prose.
- **Everything special is Markdown in Write** (*decided*). Stat boxes, images, texts, letters, verse, footnotes and part pages are fenced blocks and standard syntax in the manuscript, inserted from Write's menu and drawn styled in Write's editor. Format only decides how they look.
- **Things you reuse are sets** (*decided*). Matter sets already work this way. Whole-book looks become **design sets** on the same pattern: named, Studio-wide, linked by a Book, layered under the Book's own choices, with *From design set* tags and *Make a copy for this book only*.
- **One Book, many editions** (*decided*). Kindle, wide ebooks, paperback, hardcover and large print are **editions** of one Book, each with its own ISBN, trim and paper, and each layered over the Book's design.
- **The preview is the file.** This already holds for the EPUB (`shared/export/preview.ts` uses `buildEpub`'s own body functions). Print gets the same guarantee: the spreads in the preview are the Paged.js layout the PDF prints.
- **Fast on long books** (*decided*). LitRPG books run to 200k–400k words. The bar is a 400k-word book: the preview updates within about 300 ms of a change, print lays out in the background, and a full PDF takes under about 60 s.
- **Two equal ways in** (*decided*). Formatting a book by hand must be easy, and telling the assistant over MCP "format this book as EPUB and paperback using the LitRPG profile" must just work. Both go through the same code, profiles and checks, so they get the same files (see *Format profiles* and *Format over MCP*).
- **Easy by default** (*decided*). A new Book in a Series is ready to export with no settings touched: it takes the Series' profile, and every problem Format shows comes with the action that fixes it.
- **The assistant never changes the manuscript.** Edits and reviews arrive as notes in Write, as with every other assistant job (overhaul step 6). When a person asks it directly over MCP, the assistant may change a Book's **format settings** and write **export files**, as a person with the same capabilities could. The previous settings are kept, so the change can be undone in one step.
- **Problems surface where they're fixed and again at Preflight.** Format flags a problem beside the setting that causes it. Preflight runs the same rules (one rule set, two places).

## The market feedback this answers

There was no internal feedback to draw on, so this table uses the widely reported complaints about both tools (*decided*). Treat it as the bar to beat, not as a feature list to copy.

| Reported problem | Vellum | Atticus | How Format answers it |
|---|---|---|---|
| Platform | Mac only | Web and desktop, uneven | Windows, macOS and Linux, already |
| Price and licensing | Expensive, ebook and print sold separately | Cheaper | Part of Cadrel |
| Lag and freezes on long books | — | Frequent complaint | Per-chapter incremental preview and background print layout, with a 400k-word perf test in the exit tests (F4) |
| Formatter becomes the book's home, so edits drift | Yes | Yes | The manuscript stays in Write. Format styles it and never stores a second copy |
| Rigid looks, few choices | Fixed styles, little tweaking | Themes look plainer, and the custom-theme builder is clunky | Curated heading designs and ornaments, each tweakable, saved as design sets (F3) |
| Fonts | Limited choice | Some | Studio font library with uploads and an embedding-licence check (F3) |
| No genre elements (LitRPG stat sheets, system messages) | None | Basic callouts at best | First-class `stats`, `system` and `notice` blocks, styled per design set, in EPUB and print (F2, F3) |
| Print preview doesn't match the PDF | — | Reported | The preview is the Paged.js layout the PDF prints (F4) |
| Fixing a widow or bad break | Limited | Limited | Anchored print tweaks that leave the text clean (F4) |
| Wide-store links and per-store editions | Store-specific links | Partial | Per-store editions with per-store URLs filled from Market and Launch (F5) |
| Box sets | Supported | Supported | Full box sets built from linked Books (F6) |
| Collaboration with a hired formatter | None | Limited | A Format capability, so a guest formatter can work on one Book without touching the text (F1) |
| Validation before upload | None | None | Bundled EPUBCheck, print preflight and store rule packs (F7) |

## Where it fits

| Piece | Where (overhaul branch) | Used for |
|---|---|---|
| Format page, its six steps, the EPUB preview | `write/src/renderer/FormatPage.tsx`, `BookPages.tsx`, `electron/export/run.ts` (`previewExport`) | Extended: new Design and Editions steps, and a Print tab in the preview |
| Settings model and layers | `write/src/shared/export/model.ts`, `layers.ts`, `defaultsFor` in `write/electron/module.ts` | Gains editions, design-set links and per-chapter overrides |
| Matter sets | `write/src/shared/matterSets.ts`, `write/electron/matterSets.ts` | The pattern design sets copy (store, set bar, link and detach) |
| Manuscript parser | `write/src/shared/export/manuscript.ts` (`Block`), `shared/align.ts` (`:::` fences), `shared/chapters.ts` | New block kinds, from the same fence syntax as alignment |
| Writers | `shared/export/epub.ts`, `printHtml.ts`, `docx.ts`, `html.ts` | Render the new blocks and designs |
| Print engine | `electron/export/pdf.ts` (Paged.js in a hidden window), `gutter.ts`, `trim.ts` | Chunked layout, spreads, bleed, footnotes |
| Write's editor | Milkdown Crepe (`@milkdown/crepe`) | Styled node views and an Insert menu for the new blocks |
| Notes anchoring | `kernel/anchor.ts`, notes by chapter, paragraph and offset (0.23.0) | Anchors print tweaks and assistant notes |
| Art assets | `kernel/asset.ts`, vault, approvals (M5) | Book images referenced by asset id, approved version resolved at export |
| Cover Designer | `shell/src/renderer/Art.tsx`, cover designs (COVER-DESIGNER-PLAN.md) | Reads each print edition's page count, trim and paper for the wrap |
| Preflight | `kernel/preflight.ts`, `preflightRules.ts` (`RulePack`, `KDP_PACK`) | New print, accessibility and store packs |
| Production template | `kernel/production.ts` (`export(format)` rule) | Gains `edition(id)`, so Publish ticks per edition |
| Assistant queue | overhaul step 6 (`Format for KDP` job, notes into Write) | Cleanup, format review and store copy |
| MCP server | `packages/mcp/src/modules/*` (about 85 tools today, none for formatting or export); the active-Studio file (`mcp/src/active.ts`) | A new `format` module; the server reaches the app's export through headless mode |
| Permissions | `kernel/capabilities.ts`, PERMISSIONS.md | New `format.edit`, `format.export` and `design.manage` |

## Design

### Manuscript elements (Markdown in Write)

Each element is a `:::` fence (the syntax alignment already uses) or standard GFM, so a plain Markdown viewer still shows readable text. These spellings are *decided*. Names are lower case, and a fence's first word picks the element:

| Element | Syntax | EPUB | Print | DOCX |
|---|---|---|---|---|
| Stat sheet | `::: stats Title` with `Key: Value` lines (a two-column table); `---` splits sections | Styled box, semantic `<table>` | Box, kept on one page when it fits, split with a "continued" mark when it doesn't | Bordered table |
| System message, notification | `::: system`, `::: notice` | Styled `<aside role="note">` | Box | Shaded paragraph |
| Text messages | `::: texts` with `Name: message` lines; Format chooses which names sit on the right | Bubbles (flat in Kindle-safe mode) | Bubbles drawn in B&W-safe tones | Indented, names in bold |
| Letter, handwritten note | `::: letter`, `::: handwritten` | Its own font and indent | Same | Same |
| Verse, poem | `::: verse` (line breaks kept, hanging indent on wrap) | Yes | Yes | Yes |
| Footnote | GFM `[^1]` (`remark-gfm`) | EPUB3 popup (`<aside epub:type="footnote">`), with endnotes as the fallback | At the page foot | Word footnote |
| Image | `![alt](art:<assetId>)`, optionally wrapped in `::: image full-page` / `full-bleed` / `chapter-head` / `small` | Responsive, alt text required | Sized to the text block, page or bleed | Inline |
| Part / volume page | `::: part` around a `#` heading (and an optional line of text) | Own document in the spine and contents | Own recto page, no folio | Section break |
| Chapter subtitle, chapter epigraph | `::: subtitle` and `::: epigraph` directly after a chapter's `#` | Styled under the heading | Same | Same |
| Page break, extra space, no indent | `::: page-break`, `::: space`, `::: no-indent` | Break and space honoured; `no-indent` | Same | Same |

- **Images live in Art** (*decided*). `art:<assetId>` resolves to the asset's **approved** version at export, or to the latest version with a warning if none is approved. A relative path to a file in the Write folder also works. The image's alt text is required and comes from the Markdown alt.
- **Write draws them** (*decided*). Each fence gets a Milkdown node view: a stat box looks like a box, a text thread like bubbles, an image shows its thumbnail and a footnote is a chip with a popover. An **Insert** menu (and slash commands) puts them in. Cadrel Reader and Write mobile show the same blocks plainly styled, so beta readers see them. Unknown fences stay as text, so an older app loses nothing.
- **The parser** gains block kinds `box` (`stats | system | notice`), `texts`, `letter`, `verse`, `image`, `part`, `footnoteRef` and `footnoteDef`, plus `meta` (subtitle and epigraph). The new kinds use `splitAligned`'s fence handling generalised to named fences. Nesting rules: alignment may wrap any block, and boxes may not nest.
- **The assistant's notes and word counts** treat fences as their content: notes still quote plain text (`@manuscript/<file>` plain text includes the fence contents without the fence lines), and words count the content.

### Design sets (whole-book looks)

A design set is named, Studio-wide and kept like matter sets (`design-sets.json` in Write's data folder, synced through the Studio once the font library is). It holds every "look" setting now spread across `ExportSettings.epub` and `.pdf`, plus the new ones:

- **Chapter heading design**: one of 20–30 curated designs (number and title stacking, rules, ornament above or below, small caps, a sunk start, an image band), each with controls for heading font, size, case, tracking, alignment, the chapter-number style (`verbatim | numberWord | numeral | roman`, with a prefix such as "Chapter"), and an optional chapter-head image from Art.
- **First paragraph**: drop cap (lines, font), lead-in small caps (words or first line), no indent.
- **Scene break**: a glyph, an ornament from the library (SVG, shipped), or an image asset. Print keeps a break at a page top or foot visible.
- **Body**: font, size, leading, paragraph style, alignment, hyphenation (print), and widow and orphan lines.
- **Element styles**: per box kind (border, background, title bar, font, B&W-safe tones), texts (bubble colours, which side), letter and handwritten fonts, and the verse indent.
- **Matter look**: the title page, copyright page and part page designs.

**Layers** become: app → project → **design set** → matter sets → Book → **edition** (in `defaultsFor`). Linking, *Make a copy for this book only*, *Save as a set…*, delete-copies-into-Books and field tags all work exactly as for matter sets. A Series can share one look by linking every Book to the same set. Cadrel ships a handful of starter sets (e.g. *Classic*, *Pulp*, *LitRPG*, *Romance*), built from the curated designs, so a new Book looks finished on first open.

### Format profiles (what "templates" means)

A **format profile** is a named bundle of choices, saved Studio-wide beside design and matter sets (`format-profiles.json`). It holds:

- a **design set**;
- a **front matter set** and a **back matter set** (each may be "none");
- a list of **edition templates** (below);
- optionally, the output folder and the smart quotes and scene-break choices.

It is the one thing a person picks, and the one name an assistant is given. Profiles are built from sets and add no settings of their own beyond these, so the layers stay as they are (app → project → design set → matter sets → Book → edition).

- **Applying a profile** to a Book links its sets and adds an edition for each template the Book doesn't already have. It never removes an edition or a Book's own field without asking first, the same rule as choosing a matter set today. Applying it again later re-links the sets, so a Book follows changes to the profile's sets as it does today.
- **A Series has a default profile** (set on Manage series and on Format's set bar). A Book added to the Series takes it at once, so its first visit to Format shows a finished-looking book with editions ready to export. Books already in the Series are offered *Apply to the other N books*.
- **Starter profiles** ship with Cadrel. Each pairs a starter design set with a matter set made from the author's profile (about the author, community, Patreon) and the usual editions:
  - *LitRPG*: Kindle, Wide ebook, 6 × 9 paperback;
  - *Romance*: Kindle, Wide ebook, 5.5 × 8.5 paperback;
  - *Pulp*: Kindle, 5 × 8 paperback;
  - *Classic*: Kindle, Wide ebook, 5.5 × 8.5 paperback, hardcover.
- Profiles, like sets, can be **duplicated, renamed and deleted**. Deleting one leaves its Books linked to its sets.

### Edition templates

An **edition template** is a named, reusable edition without the Book-specific parts: kind, channel, trim, paper, bleed and overrides, but no ISBN. *Kindle eBook*, *Wide eBook*, *Apple*, *Kobo*, *Google*, *B&N*, *Paperback 5 × 8 / 5.5 × 8.5 / 6 × 9 (KDP)*, *Hardcover 6 × 9 (KDP)*, *Large print 6 × 9 (KDP)* and *Word (DOCX)* ship with Cadrel. An author can save any edition as a template. *Add edition* lists the templates, and a profile names them.

### Easy by default

- **Zero setup.** A Book with no Format settings opens with its Series' default profile applied, or *Classic* if the Series has none. The title, author and year come from the Book's details. Export works on the first visit, with only the ISBN for print shown as missing (print exports without one and KDP assigns its own; Format says so).
- **One picker.** **Format as…** at the top of the page lists the profiles with a thumbnail of each (the first chapter's opening page in that design). Choosing one shows what it would change (sets linked, editions added, fields replaced) and applies it on *Apply*. This is the hand-formatting equivalent of the MCP request.
- **Every problem comes with its fix.** A problem shown beside the preview, on a step or in the export results always offers the action that resolves it, or opens the exact field:
  - a missing alt text opens the image in Write;
  - an unapproved image opens it in Art;
  - a widow offers the print tweaks;
  - a stale cover opens the Cover Designer;
  - an EPUBCheck error names the chapter and opens it;
  - a store link missing for a store's edition opens that title's link field.
- **Plain choices first.** Each step shows its few main choices first and folds the rest under *More*. Defaults come from the profile, so most Books never open *More*.
- **Export makes everything.** Export is one button that makes every edition, validates it and lists the files. Choosing editions is optional.

### Format over MCP

Format gets its own module in the MCP server (`packages/mcp/src/modules/format.ts`, with its instructions telling the assistant how to read a request like "format this book as EPUB and paperback using the LitRPG profile"). The tools work on any Book the person may format, found by Series and Book name as the other modules do.

| Tool | What it does |
|---|---|
| `format_options` | Lists the profiles, design sets, front and back matter sets and edition templates, each with its id, name and a one-line description, so names in a request can be matched |
| `format_status` | A Book's current format: its profile and sets, its editions, its problems with their severity, its last exports and whether they are out of date |
| `format_apply` | Applies a profile, or design and matter sets and edition templates individually, to a Book. It returns what changed and an `undo` id |
| `format_set` | Sets named fields on a Book or one edition (ISBN, trim, title page fields, per-store links), refusing unknown fields with the list of valid ones |
| `format_preview` | Returns the pages of an edition as images (the first page of each kind, or chosen pages), so the assistant can check the look it was asked for |
| `format_export` | Exports chosen editions (all by default), runs validation, and returns the result described below |
| `format_undo` | Restores the settings from before an `undo` id |

- **One call does the common case.** `format_export` also takes `profile`, `design`, `front`, `back` and `editions` (template names or kinds such as `epub`, `paperback`, `docx`). It applies them first, so "format this book in EPUB and paperback using the LitRPG profile" is a single call. Names are matched case-insensitively and by unique prefix. An ambiguous or unknown name is refused with the candidates, never guessed.
- **What it returns.** A structured result per edition:
  - **made**: the file path, page count, spine width, and EPUBCheck and Preflight summaries;
  - **made with warnings**: the same, plus each warning and its fix;
  - **not made**: the reason, and what would fix it.

  Requests Format can't do by design (IngramSpark print, store upload) are answered as **not made** with the in-app wording, so the assistant tells the person plainly.
- **It refuses rather than guesses.** No title or author, an image with no approved version where approval is required, a manuscript with unsaved edits open in Write, or a profile whose sets are missing all stop that edition with the reason. Other editions still run.
- **Print works without the app open.** EPUB and DOCX are pure functions and run in the MCP server's process. The print PDF needs Chromium, so the server calls **Cadrel's headless export**: the Cadrel app started with `--format-export <request.json>`. It runs Write's main-process export code (`electron/export/run.ts`, `pdf.ts`) with no window shown and writes its result as JSON. If the app is already running, the request goes to it instead over its local channel, so two layouts never run at once. Both paths call the same `runExport` the Format page uses, so the files are identical.
- **Permissions and safety.** The tools follow `format.edit` and `format.export` exactly as the page does. A confidential Series' Books are never reachable from a remote runner. The manuscript is read and never written, settings changes keep the old copy in `.cadrel/previous` and the `undo` id, and exports only write to the Book's output folder.
- **Through the assistant queue as well.** A Planner task *Format the book* assigned to the Assistant runs the same tools with the Book's default profile. Its result is a proposal in *In review* listing the files, and accepting it closes the Publish tasks the exports meet.

### Fonts

- **Studio font library** (*decided*): upload `.ttf`/`.otf`. The font's OS/2 `fsType` is read, and a font that forbids embedding is refused with the reason (a "preview & print" font is allowed for print only). Fonts are kept in the Studio vault and synced to members' computers, so a hired formatter has the same fonts. They are embedded in EPUB and PDF and named in DOCX.
- **Bundled fonts grow** beyond the 15 serifs: two or three sans and monospace faces for system boxes, a handwriting face for letters, and a display face or two. Each has a licence that allows embedding (OFL).

### Editions

A Book holds a list of editions (*decided*) in its settings file (`<stem>.export.json`, field `editions`). Existing Books are given one per output they already make, so nothing changes for them.

```
Edition {
  id, name                       // "Kindle", "Wide ebook", "Paperback (KDP)", "Hardcover (KDP)", "Large print"
  kind: ebook | paperback | hardcover | largePrint
  channel: kdp | apple | kobo | google | bn | d2d | universal
  isbn, trim, paper: white | cream | colourStandard | colourPremium, bleed: boolean
  overrides: Partial<design + matter + export settings>   // the last layer
}
```

- **Hardcover**: KDP case-laminate trims and their margins and gutter tables.
- **No IngramSpark print** (*decided*). Format makes KDP print files only. It doesn't make IngramSpark-ready PDFs, which need PDF/X that Chromium can't produce. The app says so where someone would look for it:
  - The **Editions** step's *Add edition* list ends with a greyed *IngramSpark print* entry, reading "Cadrel doesn't make IngramSpark print files (they need PDF/X). Use a KDP paperback or hardcover edition, or convert the PDF with another tool."
  - The same line appears on the **Export** step under any print edition, and in Format's help.
  - Ebooks sold through IngramSpark or Draft2Digital use the wide EPUB as normal.
- **Large print**: a generated variant (16 pt or more, a looser leading, its own trim, every box and image rescaled), labelled *Large Print* on the title page and copyright page.
- **Per-store ebooks**: a KDP-tuned EPUB (Kindle CSS quirks, KF8 media queries, no links to other stores) and wide EPUBs per store. Back-matter titles hold **per-store URLs** (Amazon, Apple, Kobo, Google, B&N, universal) (*decided*), filled from Market and Launch records where known. Each edition uses its store's link and falls back to the universal one.
- **Colour and B&W** (*decided*): a B&W edition converts images to greyscale (`sharp`) and checks DPI. A colour edition keeps RGB for ebooks and makes print-ready colour. Full-bleed images use the 0.125" bleed, and only on editions with bleed on.
- **Studio record** (*decided*: take the schema upgrade): each print edition's final page count, trim, paper and ISBN are written to the Studio after an export. This uses a new `edition` table, the next schema number after the overhaul's and a worker revision. The Cover Designer and Launch read it from there. It ships in F7 with its release note's "A Studio upgrade is needed". Until a Studio is upgraded, Format still exports, and the Cover Designer falls back to the hand-imported template, saying why. The spec isn't kept only in the Book's settings file because the Cover Designer and Launch run in the Studio and need it whether or not the Write folder is on this computer.

### Per-chapter overrides and print tweaks

- **Per-chapter** (Format's chapter list, on the Manuscript step): heading image, no drop cap, start recto or on the next page, hide from Contents, and "no running head on this chapter". They are stored by chapter title (as `excludedChapters` already is) and follow a renamed chapter by its anchor.
- **Print tweaks** live on the print preview: select a paragraph and apply *tighten* or *loosen* (tracking ±), *keep with next*, *break before here* or *allow one more line on this page*. They are stored per edition as **anchored overrides** (chapter, paragraph, offset and hash, through `kernel/anchor.ts`, as notes are), so the Markdown stays clean. A tweak whose paragraph has since changed is shown as **stale** in a list and not applied, never guessed.

### Format's page, reshaped

**Format as…** sits at the top of the page beside Save (see *Easy by default*). The page keeps its shape: steps on the left in finishing order, the preview on the right, Save at the top and the preview following unsaved settings. The steps become:

1. **Manuscript & cover**: unchanged, plus the per-chapter overrides in the chapter list and an **Elements** summary ("12 stat boxes, 3 images, 1 part page"), with any unresolved image or alt text shown as a problem.
2. **Front matter** and 3. **Back matter**: unchanged, plus per-store URLs on titles.
4. **Design**, which replaces *Ebook style*: the design-set bar, then headings, first paragraph, scene breaks, body and elements, each with a small live sample, and the preview jumping to a page that shows it.
5. **Editions**, which replaces *Print & Word*: the list of editions (add from a template, duplicate, remove), each opening its ISBN, trim, paper and bleed, its overrides with *From the Book* tags, and the spine width and page count from the last layout.
6. **Export**: choose the editions to make (all by default), then the run, the results and the validation for each (F7).

The preview gains an **eBook | Print** switch and an **edition** picker. eBook adds device frames (Kindle Paperwhite, Kobo, Apple Books on iPhone, tablet) and dark and sepia themes. Print shows facing spreads with folios, problem pages flagged (widow, orphan, stacked hyphens, a near-empty last page, an overflowing box) and the print tweaks.

### Box sets

Box sets are built on the existing omnibus (`shared/export/omnibus.ts`) (*decided*). A box set is a Book whose manuscript is a **list of linked Books**, not a merged copy, so a fix in book 2 reaches the box set. Its settings choose:

- **contents**: the box set's own contents page, with each book's contents nested under it or one line per book;
- **each book's front and back matter**: its own (title page, dedication, …), a shared set, or none;
- **numbering**: chapters restart per book or run on, and print folios run on;
- **design**: one design set across all books, with optional per-book heading images;
- the box set's own front and back matter around the whole.

### Validation

- **EPUBCheck, bundled** (*decided*): run on every EPUB. This needs a small runtime (see *Risks*). Results appear on Format's Export step and as a Preflight pack.
- **Print preflight**: fonts embedded, images at 300 DPI or more at their printed size, greyscale on B&W editions, bleed only where allowed, nothing in the margin safety zone, and the page count within KDP's limits.
- **Store rule packs** (*decided*): `RulePack`s beside `KDP_PACK` for Apple, Kobo, Google and B&N (other stores' links in a store's edition, image size limits, required metadata, Large Print labelling).
- **Accessibility** (*decided*): EPUB Accessibility 1.1 metadata (`schema:accessMode`, features, hazards, summary), the semantic nav and landmarks, `lang` attributes, required alt text and a check that reading order follows the spine. This matters for the EU Accessibility Act.

### Cover Designer link

- After each print export, the edition's page count, trim, paper and bleed are published to the Studio (*decided*).
- The Cover Designer's paperback and hardcover canvases take their wrap size and spine from that record instead of a hand-imported template. A cover made for 312 pages is flagged as **stale** when the edition now lays out at 320 (the spine differs by more than KDP's tolerance). Preflight's final-cover check uses the same comparison.

### The assistant

These are added to the `Format for KDP` job and two new jobs, all through the assistant queue (*decided*):

- **Pre-format cleanup**: reads an imported or plain manuscript and proposes, as Write notes with suggested rewordings, the fences it should have: stat sheets written as plain lines, system messages in brackets, texts, letters, scene breaks typed as `***` or `#`, and chapter headings that are not `#`. Accepting a suggestion inserts the fence.
- **Format review**: given the laid-out edition (its problem pages and the parsed blocks), it leaves notes on widows, bad breaks, inconsistent element use ("stat box in ch. 4 uses *STR*, elsewhere *Strength*") and missing matter.
- **Store copy**: drafts per-store descriptions and fills per-store links it can find in Market. The result is a proposal to accept in the task panel.

### Permissions

These are new capabilities (*decided*), Owner-only until placed, per PERMISSIONS.md:

- `format.edit`: change a Book's format settings, editions, per-chapter overrides and print tweaks. It does **not** grant editing the manuscript, so a guest formatter can be invited to one Book for 30 days.
- `format.export`: make files into the Book's Exports folder.
- `design.manage`: create, edit and delete design sets and upload fonts (Owner and Admin by default).

Default roles: Owner and Admin get all three. Editor gets `format.edit` and `format.export`. A new **Formatter** role template holds Read on the Book plus the two format capabilities.

## Steps

Each step ships on its own, behind no flag, with its own exit test (automated where possible, plus a manual walk-through in `FORMAT-EXIT-TEST.md`).

| Step | Contents | Exit test |
|---|---|---|
| **F1. Editions, sets plumbing, permissions** | The `editions` model and the migration of existing settings, the design-set store and layer (holding today's style settings only), the Design and Editions steps with today's controls, the preview's edition picker, `format.*` and `design.manage`, the Formatter role, `edition(id)` completion rule, and incremental per-chapter EPUB preview | An existing Book opens with its outputs as editions and exports byte-identical files. A Series shares a design set across two Books. A guest with Formatter changes the design but cannot save the manuscript. The 400k-word EPUB preview updates in under 300 ms |
| **F1.5. Profiles, easy defaults, Format over MCP** | Format profiles and edition templates, the Series default profile and new Books taking it, starter profiles, the **Format as…** picker, fix actions on every problem Format shows at this point, the *More* folding, the `format` MCP module with all seven tools, headless export (`--format-export`) and its routing to a running app, and the *Format the book* queue job | **By hand:** a new Book added to a Series with a default profile reaches a valid EPUB and paperback PDF in three clicks or fewer (open Format, Export, confirm the title readback) with nothing typed. **Over MCP:** with the app closed, one `format_export` call ("EPUB and paperback, LitRPG profile") on a fresh Book returns *made* for both, with the same bytes the Format page makes. An unknown profile name is refused with the candidates, and an IngramSpark request returns *not made* with the in-app wording. `format_undo` restores the earlier settings |
| **F2. Manuscript elements** | Fence and GFM syntax, parser block kinds, Write node views and the Insert menu, Reader and mobile fallbacks, rendering in EPUB, print and DOCX with a default style, `art:` images with approved-version resolution, footnotes (EPUB popups, print and DOCX), part pages, chapter subtitles and epigraphs, and page break, space and no-indent | A fixture manuscript with every element round-trips through Write unchanged, renders in all three outputs and passes EPUBCheck (F7 adds the check, so run it by hand here). A missing alt text or an unapproved image is flagged on the Manuscript step |
| **F3. Design** | Curated heading designs and their controls, the ornament library, first-paragraph options, element styles, starter design sets, the Studio font library with upload, `fsType` check and sync, and the grown bundled fonts | A Book switched between the starter sets changes in the preview and both outputs. An uploaded font that forbids embedding is refused with the reason. A member on another computer exports with the uploaded font |
| **F4. Print** | Chunked Paged.js layout per chapter in background windows with stitched folios, the live spreads preview, problem-page detection, anchored print tweaks with stale detection, per-chapter overrides, images in print with bleed, colour and B&W handling, and hyphenation | The 400k-word fixture's print preview shows the first spreads within 2 s and finishes in the background. The PDF finishes in under 60 s and matches the preview page for page. A tweak fixes a widow, survives an unrelated edit and goes stale when its paragraph changes |
| **F5. Editions out** | KDP hardcover, large print, per-store EPUBs with per-store URLs from Market and Launch, the KDP-tuned EPUB, EPUB accessibility metadata, and device and theme preview frames | One Book exports Kindle, Wide, Paperback, Hardcover and Large print editions in one run. The Kindle EPUB carries no other store's links. The IngramSpark notice shows on the Editions and Export steps |
| **F6. Box sets** | A box set as a Book of linked Books, its contents, matter, numbering and design options, and the omnibus becoming a box set | A three-book box set updates when book 2's manuscript changes, with correct nested contents and run-on folios |
| **F7. Validation and the cover link** | Bundled EPUBCheck, print preflight and store rule packs as Preflight packs and on Format's Export step, the Studio `edition` record (schema upgrade), the Cover Designer reading it, and the stale-cover flag | Preflight lists EPUBCheck errors for a broken EPUB. Changing the trim makes the cover stale, in Cover & Art and in Preflight |
| **F8. The assistant** | Pre-format cleanup, format review and store copy, through the queue as notes and proposals, built on the F1.5 tools (the review reads `format_status` and `format_preview`) | A plain-text LitRPG manuscript gets cleanup notes. Accepting them produces the fences, and the format review flags a seeded widow |

F1.5 comes straight after F1 so both ways in work from the start. Each later step adds its features to the page, to profiles and to the MCP tools together: every new setting is reachable from `format_set`, and every new problem carries its fix action. A step isn't done until both are true. The order runs foundations first, then what customers see most (elements, design, print), then breadth (editions, box sets), then safety nets and the assistant. F5 to F7 can run in parallel once F4 is in.

## Technical decisions

These were open risks in the first draft. Each is now decided (*decided*), so no step waits on a spike.

- **IngramSpark print PDFs are dropped.** There is no PDF/X work and no Ghostscript. The app says so instead (see *Editions*).
- **EPUBCheck: bundled with a cut-down Java runtime.**
  - What ships: EPUBCheck 5.x with a `jlink`-trimmed runtime (only `java.base`, `java.xml` and `java.naming`, roughly 35–40 MB per platform), built per platform in CI. Nothing is downloaded at run time, and the installer grows by that much.
  - How it runs: in a child process with a time limit, its JSON report (`--json`) mapped to Preflight findings.
  - When it's missing: if the runtime is missing or fails, the Export step says "EPUBCheck could not run" with the reason, and the export still succeeds. Preflight marks the check as not run, never as passed.
  - Why not a port: no maintained JavaScript port exists, and the Java one is the reference that stores use.
- **Footnotes in print: Paged.js's `float: footnote`, with a per-chapter endnotes fallback.**
  - The approach: footnote bodies are placed with Paged.js 0.4's footnote support (`float: footnote`, `footnote-display: block`), styled by the design set.
  - The fallback: a design-set switch, **Print footnotes as**, offers *page foot* (the default) or *endnotes at the end of each chapter*, the safe fallback for footnote-heavy books.
  - Problems: a footnote that can't fit on its page is flagged as a problem page. The exit test of F4 includes a chapter with long and many footnotes.
  - In the EPUB, footnotes are always popups.
- **Chunked print layout.** Each chapter that starts a new page is laid out in its own background window, and folios are stitched afterwards. A chapter set to "start anywhere" is laid out with the chapter before it. Part pages and front and back matter are their own chunks.
- **Write's editor: one remark plugin and one Milkdown node for all fences.**
  - The plugin: `splitAligned`'s fence reader is generalised into a remark plugin, so Write, Format and the assistant read fences with the same code. It produces a `fence` mdast node (name, argument, children).
  - The node: Milkdown gets a single `fence` node whose content is `block+`, so its contents stay editable and alignment can wrap a box. A node view per name draws the box, bubbles, letter or image card. Unknown names draw as a plain labelled block.
  - Footnotes: these use the footnote nodes in Crepe's GFM preset, with a node view for the popover.
  - Round trip: serialising back to Markdown writes the exact fence spelling, and a round-trip test runs every fixture through the editor unchanged (the F2 exit test).
- **Headless export for MCP: the Cadrel app's own binary, not a separate renderer.**
  - How it runs: `--format-export <request.json>` starts Cadrel's main process with no window, loads Write's export module, runs `runExport` and writes the result JSON next to the request.
  - Why not Chromium or Playwright in the MCP server: that would add a second browser engine whose layout could differ from the app's.
  - Finding the app: the MCP server knows where Cadrel is installed from the active-Studio file, which gains the app's path.
  - When Cadrel is already running: the request goes to the running app over a local channel (a named pipe or socket that only this user can open), so only one layout runs at a time.
  - Where it's tested: in CI on all three platforms, as part of F1.5's exit test.
- **Kindle rendering: a Kindle-safe stylesheet on the KDP edition always.** It has no flex or grid layout and no background images. Bubbles become indented, labelled paragraphs with a left border, and boxes become bordered tables. Wide editions keep the full styling. Kindle Previewer is not bundled, and checking it by hand is part of the F5 manual walk-through.

## Out of scope

These were *decided*:

- Editing the prose in Format (it stays in Write).
- Uploading to KDP, IngramSpark or any store.
- IngramSpark-ready (PDF/X) print files. Format says so in the app (see *Editions*).
- Audiobooks.
- Cover design beyond feeding the Cover Designer its specs.
