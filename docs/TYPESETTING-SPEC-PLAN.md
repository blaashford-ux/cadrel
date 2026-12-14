# Typesetting spec: implementation plan for Format

Status: **T0 to T6 built** (14 December 2026; results and limits in `FORMAT-EXIT-TEST.md`, sections T0 to T5; T1 leaves a font report, a measure check and font-substitution detection unbuilt). T6 (golden files, repeatable output, odd scripts, long runs, `SUPPORTED-INPUT-OUTPUT.md`) is built; right-to-left and complex scripts are recorded as unsupported. The spec is `docs/TYPESETTING-SPEC.md`. It is the quality target for Format; `docs/FORMAT-PLAN.md` (F1 to F8, built) is what exists. Steps here are named **T0 to T6** so they don't clash with F-steps. The spec's own rule (section 15) applies: assess first, don't rewrite, keep the app runnable after each step.

How the assessment was done: a read of the FORMAT-EXIT-TEST.md limits plus code searches in `packages/write` (`src/shared/export`, `electron/export`). Cells marked *unverified* come from a search and were not run. T0 has turned every one of them into a tested yes or no (see the audit table in FORMAT-EXIT-TEST.md, T0), and the table below is corrected where T0 found it wrong.

## The one real decision

The spec (7.1, 7.2) recommends HarfBuzz shaping and Knuth-Plass line breaking in a dedicated layout engine. Format's print path is **Chromium (Electron 44) plus Paged.js**: Chromium shapes text with HarfBuzz and uses real font metrics, but breaks lines greedily (with `text-wrap: pretty` available as a better-than-greedy mode). It is not Knuth-Plass.

| Option | What it is | Cost | Effect on what's built |
|---|---|---|---|
| **A. Keep Chromium/Paged.js, close the gaps around it** (recommended) | Tune line breaking with `text-wrap: pretty`, Liang hyphenation (built), look-ahead detection of bad lines, anchored fixes (built) | Low to medium | Keeps "the preview is the file" and the 26 s / 400k-word result |
| B. Own compositor | harfbuzzjs shaping, own Knuth-Plass, own pagination, own PDF writer | Very high (months) | Replaces F4. Loses the Paged.js preview guarantee and re-opens the performance work |
| C. Hybrid | Knuth-Plass line breaks computed in JS, forced into the HTML as explicit lines | High and fragile | Breaks reflow in the preview and footnote/float handling |

**Recommendation: A, gated by measurement.** T0 builds a benchmark (a reference Knuth-Plass breaker in test code, run over fixture paragraphs at the default fiction measure) and records how Chromium's breaks compare: rivers, loose lines, hyphen ladders, short last lines. If the gap is small at the default 5.5 x 8.5 measure, A stands and the spec's requirement is met in outcome if not in algorithm. If it is large, T1 includes a bounded spike on C before anyone commits to B. This is the only decision in the plan that needs your say; the rest follows from the code.

### Decided by the T0 benchmark

**A stands.** Measured on 150 synthetic paragraphs in real Chromium (details and limits in FORMAT-EXIT-TEST.md, T0): with hyphenation, Chromium's lines are within 3 points of very loose lines and 1.4 times the mean badness of the best a no-shrink Knuth-Plass breaker finds. The larger gap to TeX is space shrinking, which CSS can only approximate with a small negative `word-spacing`. Three findings change T1:
1. **Hyphenation should be on by default** for justified print text (today off everywhere). Without it 27 % of lines have spaces over twice normal width; with it 6 %.
2. **A word-spacing setting** (about -0.03 to -0.05 em) is the cheap way to the rest: -0.05 em halves mean badness again.
3. **`text-wrap: pretty`** fixes lone-word last lines (10.7 % to 2 %) but loosens lines a little; offer it, don't default it.
T1 reruns the benchmark on a real chapter of the owner's before changing a default. The spec's literal "Knuth-Plass" is not built; its outcome (even word spacing, few ladders and short last lines) is what T1 is measured on.

## Where the spec already matches

| Spec section | Status | Where |
|---|---|---|
| 2.1, 2.2, 16.1 One semantic source, two pipelines | **Built**, with a different model: the manuscript is Markdown plus `:::` fences and GFM, the single source in Write; EPUB, print and DOCX are separate writers over one parse (`manuscript.ts` `Block`) | `epub.ts`, `printHtml.ts`, `docx.ts` |
| 2.3 Precedence: app, theme, book, element | **Built**: app defaults, design set, Book, per-chapter override and print tweak layers | `layers.ts`, `designSets.ts`, `printTweaks.ts` |
| 4.5 Chapter openings (number, title, subtitle, epigraph, new page, recto, own picture) | **Built**, breadth *unverified* against the full list | F2, F3, F4 |
| 4.6 Drop caps | **Partial** (tested): built, with a line count of 2 to 5 only. Face, size, colour, gap and initial word are not settings | `epub.ts` line 99, `printHtml.ts` |
| 4.7 Scene breaks | **Built**; ornament never stranded at a page foot | F3, F4 |
| 4.9, 4.10 Front and back matter | **Built** (Matter sets, Also by, About) | overhaul, F6 |
| 4.11 Special blocks | **Built**: stats, system, texts, letter, handwritten, verse, footnotes, pictures, part pages | F2 |
| 4.3 Fonts, licence and embedding | **Partial**: Studio font library with an embedding-licence check (F3). OpenType feature controls (old-style figures, ligatures, kerning) tested: **not built** | `fontLibrary.ts` |
| 4.2 Mirrored margins, facing spreads, bleed | **Built**: gutter by page count, spreads with page 1 alone on the right, bleed 0.125 in | F4 |
| 7.3, 7.4 Widows, orphans, keep rules, stranded ornament | **Built** as settings plus detection with fixes; headings stranded at a foot *unverified* | F4 |
| 7.5 Diagnostics | **Partial**: problem pages with fixes (F4), preflight packs (F7). Tested: image-resolution is a check; missing-glyph, font-substitution, short-last-line, stranded heading and unexpected-blank-page checks are **not built** | `printProblems.ts`, `kernel/preflight.ts` |
| 7.6 PDF | **Partial**: correct size, embedded fonts, vector text, bleed. **Tested: only a MediaBox is written; no TrimBox, BleedBox, title or author** | `pdf.ts`, `printChunks.ts` (pdf-lib) |
| 8 EPUB 3 | **Built**: valid package, chapter files, nav and landmarks, accessibility metadata, EPUBCheck 5.4.0 bundled | `epub.ts`, F5, F7 |
| 5.3 DOCX import | **Built (T4)**: review step, confidence and evidence, report, word check | `importDocx.ts`, `importReport.ts`, `ImportReviewDialog.tsx` |
| 5.4 Native project, 10.1 determinism | **Partial**: settings and editions are saved with the Book; tested: the PDF is not byte-stable and records no renderer version | `sidecar.ts` |
| 10.2 Performance | **Built**: chunked layout, first spread 0.6 s, 400k words in 26 s | F4 |
| 14 Non-goals | Match the Format plan's own *Out of scope* list | |

## Gaps to build

**Not built** (nothing found, or the F-steps recorded it as a limit): PDF page boxes; Roman front-matter numbering and starting page number; odd/even running heads beyond the current `none | author | title | authorTitle`; per-page folio suppression; draft and proof modes; click-a-paragraph-in-preview to its manuscript block; a structure view tied to the preview; the DOCX import review step; stable block IDs; a manuscript fixture covering everything in section 13; golden-output comparisons; a document of supported features.

**Partial or unverified**: drop-cap controls; OpenType features; missing-glyph and substitution diagnostics; short-last-line and consecutive-hyphen scoring; image alt text required; the accessibility checker beyond EPUBCheck; reading-system testing beyond one renderer.

**Deliberately different from the spec** (explain, don't fight): the semantic model is Markdown plus fences, not a JSON tree, so the spec's "stable ID per block" (5.2) becomes content-anchored IDs derived from chapter, paragraph and offset (the notes system already anchors this way, `kernel/anchor.ts`) and is never stored in the manuscript. Cover design (spec 14) is already the Cover Designer's job.

## Rule for every step: fit the UI, be easy, preview at once

Added 14 December 2026 at the owner's request. It applies to T1 to T6 and is part of each step's exit test.

- **Fit the current UI.** No new pages or modes of working. A control goes where its neighbours already are: design controls in Format's Design and Editions steps and the design-set bar, print problems in the Print preview's problem list, per-chapter exceptions under *Print exceptions*, assistant results as notes in Write. New settings follow the existing layers (design set, Book, chapter, tweak), with *From design set* tags and *Make a copy for this book only*.
- **Easy.** Plain-language names, a good default so nothing has to be touched, a picker or switch before any number field, and every problem carries the button that fixes it. Advanced typography sits behind one *Advanced* fold. Every setting is also reachable over MCP (`format_set`) through the same code.
- **Previewed at once.** Changing a setting updates the preview (ebook, or print spreads) without a manual refresh, within the existing budget (about 300 ms for the ebook, first spreads in about 2 s for print, the rest laid out in the background). Where a setting only matters in one output, the preview switches to that output or says why nothing changed. A setting with no visible effect in either preview is not added.
- **How it is checked.** Each step's exit test includes: the control is found in an existing panel (a renderer test), changing it changes the preview output (a test of the preview, not only the setting), and the default needs no input. A step that fails this isn't done, whatever else passes.
- **Progress bar over 300 ms.** Any processing task or preview update that can take longer than 300 ms shows a progress bar, using the app's existing progress component and the existing progress events (not a new spinner style). It shows real progress where the work can report it (pages laid out, chapters done, checks run) and an indeterminate bar only where it can't. The bar appears after 300 ms, so quick updates don't flash one. Background layout (the print preview's remaining pages, EPUBCheck, proof mode) keeps showing its progress while the author carries on, and cancelling or changing a setting restarts it cleanly. Each exit test measures the slow cases (the 400k-word book, proof mode, import, EPUBCheck) and checks the bar appears and finishes.
- **Where it can't apply.** Features that act on the file and not on the pages (PDF boxes, metadata, byte-stable output, diagnostics for fonts) have no visual preview. They get a line in the preview's *Checks* list showing the result, so the author still sees them working.

## Steps

Each step ends with automated tests, a recorded exit test in `FORMAT-EXIT-TEST.md`, and a stated list of limits, as F1 to F8 did.

### T0. Audit, fixture, benchmark (small; do first)
- The permanent **section 13 fixture** manuscript in `shared/export/testing/`: short and long chapters, dashes, curly quotes, ellipses, non-breaking spaces, long and short headings, scene breaks near page boundaries, drop caps, quotes, lists, verse, pictures with alt text, footnotes, front and back matter, hyphenation words, unusual glyphs, a many-page chapter.
- A **spec audit test**: one test per *unverified* cell above, so the table becomes tested facts. Tests that fail are the true gap list, copied into this document.
- The **composition benchmark** from the decision above, with the numbers written into the exit test.
- **Exit:** every cell in this plan is yes or no with a test; the Knuth-Plass gap is measured and decision A, or a C spike, is recorded.

### T1. Print composition and PDF (largest)
- PDF: set MediaBox, TrimBox and BleedBox (pdf-lib, in the chunk join); title, author and language metadata; no crop marks unless asked; creation date and ids fixed so repeated exports are byte-stable; a font report (embedded or not, licence flag).
- Composition: `text-wrap: pretty`, scored short-last-line and hyphen-ladder checks with fixes, a measure check (characters per line), headings and drop caps stranded at a foot, drop-cap minimum lines alongside.
- Numbering: Roman numerals for front matter, Arabic from the first chapter, a starting page number, per-page folio suppression (title, blank, chapter-opening pages by setting).
- Running heads: separate odd and even content (book title, author, chapter title, section title).
- Diagnostics: missing glyphs and font substitution, image effective resolution, unexpected blank pages; each tagged *must fix* or *suggestion* and linked to a page and block.
- **Exit:** the fixture prints with correct boxes (read back with pdf-lib), correct numbering across the front-matter switch, odd/even heads, byte-stable repeat exports, and every diagnostic fires on a seeded fault.

### T2. Design controls the spec lists
- Drop-cap settings: lines, face, size, colour, gap, initial word. Chapter heading anatomy options and spacing as design-set tokens. Paragraph style choice (indent or block). OpenType feature switches (small caps, old-style or lining figures, ligatures) per design set where the font has them.
- A **theme review**: each starter design set is checked against sections 4 and 6 and kept only if it clears the bar (the spec prefers a few excellent ones to many).
- **Exit:** each control changes the print and EPUB output visibly in tests; a book-level override never edits the design set.

### T3. Preview and navigation
- Click a paragraph in the print or ebook preview to select its block, and "go to Write" from there; a diagnostic opens its page and block.
- **Draft and proof modes**: draft lays out fast (no pictures at full resolution, hyphenation as set) and is labelled; proof runs full composition and all checks and is the only mode whose result may be called final.
- A structure view (chapters and blocks) beside the preview; ebook preview viewport and font-size controls (device frames exist from F5).
- **Exit:** the selection round trip works on every block kind; the draft label can't be missed; proof results equal the exported PDF page for page.

### T4. Import and semantic checks
- DOCX import review: detected chapters and scene breaks listed with a confidence level and the evidence (style, pattern, position); ambiguous items shown for a decision; nothing dropped silently; an import report saved.
- Content-anchored block IDs derived on demand for diagnostics, tweaks and notes.
- **Exit:** a messy DOCX fixture (misused styles, typed breaks, images) imports with no text lost (checked by comparing word counts and content) and every ambiguity listed.

### T5. EPUB hardening and accessibility
- Image alt text required (a preflight error, with a field in Write); a CSS audit (no `!important`, no fixed heights, relative units, no print leakage) as a test over the output; EPUB accessibility checking beyond EPUBCheck (a licence and platform check of an available checker comes first; the Format plan's rule about bundled tools applies).
- Reader-condition rendering tests in Chromium: narrow and wide viewports, large and small font, light and dark.
- **Exit:** the fixture's EPUB passes EPUBCheck with no errors and the CSS audit; the rendering matrix produces no overflow.

### T6. Hardening and documentation
- Golden-output comparisons for selected print pages and EPUB files (structure compared as files, not only screenshots); long-manuscript and odd-script runs (complex scripts and right-to-left are recorded as unsupported unless T0 finds otherwise); a *Supported input and output* document; the plan's known limits consolidated.
- **Exit:** repeated exports are stable, no content is lost, and the limits are listed.

## Order and size

T0 first (about a day). T1 and T5 are independent and can run side by side. T2 needs T1's drop-cap checks. T3 needs T1's diagnostics. T4 is independent. T6 last. T1 is the biggest; if decision B or C is chosen it dominates everything else.

## What can't be verified here

Real reading systems (Kindle, Apple Books, Kobo) and KDP's own preflight; a real printer's proof; Windows and macOS packaged builds. Those stay on the by-hand list in each exit test.
