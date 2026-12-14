# Book Typesetting Software --- Product, Design and Technical Specification

**Document type:** Product and engineering brief\
**Purpose:** Build a professional book-design and typesetting
application inspired by the quality and ease of use of Vellum, with
first-class support for both print interiors and reflowable ebooks.\
**Status:** Initial implementation specification\
**Audience:** AI coding agent and human developer

------------------------------------------------------------------------

## 1. Product vision

Build a desktop-oriented book formatting application that allows an
author or small publisher to turn a clean manuscript into a
professionally typeset paperback/hardback interior and a high-quality
EPUB ebook without needing to understand typography, page composition,
CSS, or publishing production.

The product should feel like a publishing tool, not a generic word
processor or a developer utility. Its defining qualities are:

-   **Beautiful defaults.** A manuscript should look professionally
    designed after choosing a theme, with very little manual
    intervention.
-   **One source, multiple outputs.** Print and ebook editions share the
    same semantic manuscript and design intent, but each has its own
    rendering pipeline and layout rules.
-   **Author-friendly control.** Offer useful design choices in plain
    language. Expose advanced controls when needed without making them
    the normal workflow.
-   **Typographic quality.** Text composition, spacing, hyphenation,
    page turns, chapter openings, and special elements should be
    deliberately handled.
-   **Predictable output.** What the author sees in proof/preview should
    closely match the exported file.
-   **Non-destructive design.** Changing a theme or output format must
    not damage manuscript content or semantic structure.

This is not intended to be a full word processor. Manuscript editing can
be supported, but the central job is book design, composition, preview,
and export.

## 2. Core product principles

### 2.1 Separate content from presentation

The manuscript must be represented as structured, semantic content
rather than as a stream of arbitrary formatting instructions. A chapter
title is a chapter title, a scene break is a scene break, and a block
quotation is a block quotation. Their visual appearance comes from the
selected design system.

Do not encode semantic meaning solely through font size, bolding, blank
lines, or other visual formatting.

### 2.2 Shared source, separate renderers

The application must support two first-class publishing outputs:

1.  **Print interior:** fixed page dimensions and pagination, exported
    as a print-ready PDF.
2.  **Ebook:** reflowable EPUB 3, where readers and devices control font
    size, font face, line spacing, margins, and often theme colours.

Both outputs consume the same semantic manuscript and shared design
tokens, but they must not be forced through one layout engine. Print is
a page-composition problem; EPUB is a semantic document and stylesheet
problem.

### 2.3 Sensible defaults, explicit overrides

A theme should define a coherent design. Users should be able to change
the trim size, typeface, chapter treatment, ornaments, and other
supported options without having to rebuild the design from scratch.

Use a clear precedence model:

1.  Application defaults
2.  Theme defaults
3.  Book-level settings
4.  Element-level overrides, only where explicitly supported

Avoid hidden, unpredictable cascades.

### 2.4 Preserve user intent

Changing a theme must not rewrite manuscript content. Switching between
print and ebook must not discard content or silently remove elements.
Unsupported output features should be reported clearly, with a safe
fallback.

------------------------------------------------------------------------

## 3. Target users and primary workflow

### Primary user

An independent author or small publisher preparing fiction and narrative
non-fiction for commercial publication.

### Primary workflow

1.  Create a book project.
2.  Import a manuscript (initially DOCX and/or a well-defined
    application-native format).
3.  Parse it into semantic blocks and flag uncertain or unsupported
    structures.
4.  Review and correct chapter boundaries, headings, scene breaks, and
    special elements.
5.  Choose a design theme.
6.  Configure print and/or ebook output.
7.  Preview the result.
8.  Resolve layout and validation warnings.
9.  Export print PDF and/or EPUB.
10. Reopen the project later and reproduce the same output.

The project must retain the source manuscript and the structured
representation. Exporting must never be the only place where the book's
design state exists.

------------------------------------------------------------------------

## 4. Design system and visual style guide

The default visual direction should be classic, restrained, literary
book typography. It should feel at home on a professionally produced
commercial novel: elegant, readable, and invisible enough that the
reader notices the story rather than the formatting.

Avoid overly decorative templates, excessive flourishes, trendy web
typography, and layouts that look like a report or an ebook converted
directly from a word processor.

### 4.1 Default print format

Use the following as the initial fiction preset, while allowing the user
to select other supported trim sizes:

  Setting                                                    Default
  --------------------- --------------------------------------------
  Trim size                                         5.5 × 8.5 inches
  Body type size                                         10.5--11 pt
  Leading                                                  13--14 pt
  Paragraph alignment                                      Justified
  First-line indent                            Approximately 0.22 in
  Paragraph spacing                 0 pt between ordinary paragraphs
  Hyphenation                                Enabled, language-aware
  Page layout                                  Mirrored facing pages
  Chapter opening         New page, normally recto where appropriate
  Body text                                     One main text column

The application should distinguish trim size from the full PDF page box
and from bleed. Do not assume every book requires bleed. The default
novel interior generally does not.

### 4.2 Page geometry

Support:

-   Trim width and height.
-   Inner/gutter and outer margins.
-   Top and bottom margins.
-   Mirrored margins for facing pages.
-   Optional bleed and PDF page boxes where required.
-   Different first-page or chapter-opening treatments.
-   Optional blank pages inserted to preserve recto chapter starts.

The default margin preset should be conservative and readable, with
enough inner margin for binding. Do not hard-code one margin set for
every page count or binding type. Provide presets and allow manual
adjustment.

The layout engine must understand that inner and outer margins swap on
verso pages. The user should see a facing-page spread preview.

### 4.3 Typeface and typography

The default aesthetic should be based on traditional book faces such as:

-   EB Garamond
-   Garamond
-   Baskerville
-   Caslon
-   Minion
-   Sabon
-   Source Serif

These are examples and not a requirement to bundle fonts without
checking their licences. The application must use fonts the user has
installed or fonts that are properly licensed and bundled.

Typography requirements:

-   Support OpenType features where available, including ligatures,
    small caps, old-style figures, lining figures, and kerning.
-   Use real font metrics and shaping; do not approximate text widths
    with character counts.
-   Support language-aware quotation marks and punctuation.
-   Support italic and bold/semibold faces when available, with sensible
    fallback handling.
-   Avoid synthetic bold and italic when a genuine face exists.
-   Embed fonts in print PDFs when licensing permits and the export
    settings require it.
-   Preserve Unicode text and provide fallback fonts for missing glyphs.

### 4.4 Body paragraphs

Default fiction styling:

-   Justified body copy.
-   First-line indent around 0.22 inches.
-   No additional vertical gap between ordinary paragraphs.
-   No indent on the first paragraph after a chapter heading, scene
    break, illustration, or other configured break.
-   Paragraphs should not be split in ways that create avoidable
    single-line fragments.
-   Keep punctuation, quotation marks, and inline emphasis attached
    correctly during line breaking.

Provide optional paragraph styles for non-fiction or other genres,
including a block-paragraph style with paragraph spacing and no
first-line indent.

### 4.5 Chapter openings

Chapter starts should be visually distinct and consistently composed.

Support:

-   Chapter number, chapter title, subtitle, and optional epigraph.
-   Number-only, title-only, and combined chapter headings.
-   Configurable alignment (centred, left, or theme-defined).
-   Adjustable whitespace above and below the heading.
-   Optional decorative rules or ornaments.
-   Optional drop cap on the opening paragraph.
-   Optional small caps or display face for chapter labels.
-   Chapter opening on a new page.
-   Optional recto-only chapter starts, with intentional blank pages
    where necessary.
-   Different chapter styles within a book, if the user explicitly
    assigns them.

The theme should provide a polished default chapter design. Do not make
drop caps mandatory; some themes should use understated headings.

### 4.6 Drop caps

Drop caps should be a design feature, not a manually typed workaround.

Support:

-   Configurable number of lines.
-   Configurable font face and size.
-   Optional colour.
-   Configurable gap between the drop cap and body text.
-   Initial word treatment where appropriate.
-   Correct wrapping of the opening paragraph around the drop cap.
-   Graceful fallback in EPUB when a reader does not support the desired
    styling.

The print renderer must account for the drop cap in paragraph
composition. Do not simply overlay a large glyph on top of
already-composed text.

### 4.7 Scene breaks

Scene breaks must be semantic blocks, not runs of asterisks or blank
paragraphs.

Support theme-defined scene-break treatments such as:

-   Extra vertical whitespace.
-   A centred ornament or glyph.
-   A short decorative rule.
-   A restrained typographic symbol.

The user should be able to choose a default scene-break treatment and
optionally override it for a particular break. Ensure the break remains
recognisable in monochrome print and in EPUB readers that suppress some
styling.

### 4.8 Running heads and folios

Print output should support:

-   Outer or centred page numbers.
-   Header text based on book title, author, chapter title, or section
    title.
-   Different odd/even page headers.
-   No running header on title pages, blank pages, or chapter-opening
    pages, according to theme settings.
-   Roman numerals for selected front matter and Arabic numerals for the
    main text.
-   Configurable starting page number.
-   Suppression of folios on selected pages.

The default novel design should be restrained. Running heads should not
compete with the body text.

### 4.9 Front matter

Support semantic front-matter elements, including:

-   Half title.
-   Title page.
-   Copyright page.
-   Dedication.
-   Epigraph.
-   Table of contents where appropriate.
-   Foreword, preface, or introduction.
-   Other custom front-matter sections.

Users should be able to include, omit, reorder, and edit these elements.
The application should not invent legal or copyright wording. It may
provide clearly labelled editable templates.

### 4.10 Back matter

Support:

-   Acknowledgements.
-   About the author.
-   Also by the author.
-   Newsletter or website call-to-action.
-   Book description or preview of the next book.
-   Appendices, glossary, notes, and references where appropriate.

Back matter should use the same semantic model and theme system as the
main book, with optional dedicated styles.

### 4.11 Special content blocks

At minimum, support semantic styles for:

-   Block quotations.
-   Letters and diary entries.
-   Text messages and chat transcripts.
-   Emails.
-   Lists and numbered lists.
-   Poems and verse.
-   Song lyrics supplied by the author.
-   Footnotes and endnotes.
-   Images and captions.
-   Tables, where appropriate.
-   Separators and ornamental blocks.

Each block type must have a sensible print treatment and an EPUB
treatment. Do not flatten special content into ordinary paragraphs if
doing so loses meaning or structure.

------------------------------------------------------------------------

## 5. Manuscript model and import

### 5.1 Semantic document model

Represent the book as a hierarchy, for example:

-   Book
    -   Front matter
    -   Part
        -   Chapter
            -   Paragraph
            -   Scene break
            -   Block quotation
            -   Image
            -   List
            -   Note
    -   Back matter

The exact schema can differ, but it must distinguish structural elements
from inline formatting.

A paragraph should contain inline runs or nodes for text, emphasis,
strong emphasis, small caps, links, and other supported inline
semantics. It should not be stored as one opaque rich-text string if
that prevents reliable output.

### 5.2 Stable identity

Every meaningful content block should have a stable ID. IDs allow the
application to preserve references, overrides, diagnostics, and editing
state when content is re-imported or rearranged.

### 5.3 Import

Plan for DOCX import as the primary practical manuscript workflow.
Import should:

-   Preserve text and paragraph order.
-   Detect likely chapter headings and section breaks.
-   Detect common scene-break markers and convert them to semantic
    scene-break blocks where confidence is high.
-   Preserve italics, bold, superscript/subscript, hyperlinks, lists,
    and basic tables where supported.
-   Identify images and their placement.
-   Report ambiguous formatting rather than silently guessing.
-   Offer a review step for detected chapters and scene breaks.

Do not assume Word styles are always used correctly. Import should
combine style names, formatting patterns, and document structure, and
provide a review interface.

### 5.4 Native project format

Use a documented, versioned project format. It should store:

-   Semantic manuscript content.
-   Book metadata.
-   Theme selection and design settings.
-   Output-specific settings.
-   Per-element overrides.
-   Asset references.
-   Validation and diagnostic state where useful.

The project must be portable and recoverable. Avoid storing the only
copy of user content in a transient renderer or preview cache.

------------------------------------------------------------------------

## 6. Theme and style architecture

A theme is a reusable design definition, not a fixed document template.

It should define:

-   Font families and fallback stacks.
-   Body type size and leading.
-   Paragraph indentation and spacing.
-   Heading hierarchy.
-   Chapter opening design.
-   Drop-cap rules.
-   Scene-break treatment.
-   Special-block styles.
-   Front- and back-matter styles.
-   Print headers and folios.
-   EPUB CSS tokens and component styles.

Theme settings should be expressed as design tokens where practical. A
book-level setting can override a theme token without mutating the theme
itself.

The same theme should produce visually related print and EPUB editions,
but the EPUB theme must respect reader control and reflow. Do not
attempt to force print pagination or fixed line lengths into an EPUB.

Include several carefully designed themes rather than a large library of
mediocre templates. A small number of excellent, clearly differentiated
designs is preferable.

------------------------------------------------------------------------

## 7. Print composition and PDF rendering

Print is a fixed-layout composition problem. It requires a dedicated
layout engine that composes text into pages and then renders those pages
accurately.

### 7.1 Text shaping and line breaking

The engine must use proper font shaping and metrics. Recommended
capabilities:

-   HarfBuzz or an equivalent shaping engine for glyph shaping and
    OpenType behaviour.
-   Unicode-aware line-break opportunities.
-   Language-specific hyphenation dictionaries.
-   Knuth--Plass-style paragraph line breaking, or an equivalent
    high-quality paragraph optimiser.
-   Kerning and ligature support.
-   Correct treatment of punctuation, non-breaking spaces, em/en dashes,
    and other typographic characters.

Do not use a naïve character-count or word-count line wrapper.

### 7.2 Paragraph composition

The paragraph compositor should optimise line breaks to avoid poor
spacing and awkward hyphenation. It should consider:

-   Available line width.
-   Font metrics and glyph advances.
-   Word spacing.
-   Hyphenation opportunities.
-   Penalties for consecutive hyphenated lines.
-   Very short final lines.
-   Overfull and underfull lines.
-   Paragraph-level constraints.

Expose advanced controls only when useful. Normal users should receive
good composition without needing to understand the algorithm.

### 7.3 Page composition

The page engine must handle:

-   Text flowing from page to page.
-   Facing-page geometry and mirrored margins.
-   Chapter starts and page breaks.
-   Recto/verso constraints.
-   Headers and footers.
-   Folios and numbering schemes.
-   Images and captions.
-   Footnotes/endnotes if implemented.
-   Keep-with-next and keep-together rules.
-   Widow and orphan control.
-   Avoidance of headings stranded at the bottom of a page.
-   Avoidance of isolated single lines at the top or bottom of pages
    where possible.
-   Intentional blank pages.
-   Page-level exceptions.

### 7.4 Widow, orphan, and page-balance controls

The engine should prevent or minimise:

-   A single line of a paragraph at the top of a page (widow).
-   A single line of a paragraph at the bottom of a page (orphan).
-   A heading separated from its following paragraph.
-   A scene ornament stranded at the bottom of a page.
-   A drop cap with insufficient text alongside it.
-   Awkwardly short final lines where a better break is possible.

Use a hierarchy of remedies. Prefer adjusting paragraph composition and
local spacing before making large global changes or inserting arbitrary
blank space.

Page balancing should be conservative. Do not distort the entire book to
fix one difficult page.

### 7.5 Layout diagnostics

Provide actionable warnings, including:

-   Overfull text or content outside the page area.
-   Missing glyphs or font substitutions.
-   Font embedding/licensing problems.
-   Very short final lines.
-   Excessive consecutive hyphenation.
-   Widow/orphan violations.
-   Headings or ornaments stranded near page boundaries.
-   Unexpected blank pages.
-   Image resolution or placement problems.
-   Content that cannot be represented faithfully in the chosen output.

Warnings should identify the page and, where possible, the relevant
paragraph or block. Distinguish errors that must be fixed from quality
suggestions.

### 7.6 PDF output

Export a print-ready PDF with:

-   Correct trim dimensions.
-   Appropriate PDF page boxes (MediaBox, TrimBox, and BleedBox where
    applicable).
-   Embedded fonts where licensing permits.
-   Correct glyph positioning and Unicode text mapping.
-   Vector text and ornaments where possible.
-   Raster images at adequate effective resolution.
-   Correct page order and page count.
-   No accidental crop marks unless explicitly requested.
-   No bleed unless required by the selected production settings.
-   Metadata such as title and author.
-   Consistent output independent of preview zoom or display resolution.

Provide a PDF preflight report before or after export. The export must
be reproducible from the saved project and settings.

------------------------------------------------------------------------

## 8. EPUB 3 export and ebook-specific requirements

EPUB is not a PDF with smaller pages. It is a reflowable publication
whose presentation is partly controlled by the reading system and reader
preferences.

### 8.1 EPUB format

Export a valid EPUB 3 package containing:

-   `mimetype` in the required position and format.
-   `META-INF/container.xml`.
-   Package document (OPF) with metadata, manifest, spine, and
    navigation.
-   XHTML content documents.
-   CSS stylesheets.
-   Images and other required assets.
-   Navigation document with a usable table of contents.
-   Optional NCX only where legacy compatibility requires it.

Use semantic XHTML and valid EPUB 3 conventions. Do not export one giant
HTML file if a sensible chapter-based structure is possible.

### 8.2 Reflowable layout

The default EPUB must be reflowable.

Requirements:

-   Reader controls for font size, font family, line spacing, margins,
    and light/dark themes must remain usable.
-   Do not set fixed page dimensions or fixed text-container heights.
-   Avoid absolute positioning for ordinary text.
-   Do not hard-code line breaks to imitate print pages.
-   Do not force a print page count or page numbering into the EPUB.
-   Use relative units and responsive CSS.
-   Images must scale to fit the available reading area without
    distortion.
-   Tables and wide content must degrade gracefully on narrow screens.

The application may offer optional fixed-layout EPUB only as a future,
separate capability. It is not part of the initial target.

### 8.3 EPUB styling

The EPUB should retain the book's design identity while respecting
reader preferences.

Use CSS for:

-   Body font stack and base line-height.
-   Paragraph indentation and spacing.
-   Chapter headings.
-   Scene breaks.
-   Block quotations.
-   Lists, verse, and special blocks.
-   Images and captions.
-   Links and notes.

Avoid over-prescriptive CSS. Do not use `!important` or fixed font
sizing in a way that prevents reader overrides. Use relative sizing
where possible and test with common reading systems.

### 8.4 Navigation and landmarks

Provide:

-   A navigable table of contents.
-   Correct chapter/section hierarchy.
-   EPUB landmarks for major book sections where appropriate.
-   Useful document titles and language metadata.
-   Logical reading order.
-   Working internal links and footnote/endnote links.

The navigation structure should be generated from semantic chapter and
section data, not inferred from visual heading appearance at export
time.

### 8.5 Metadata

Allow the user to set and validate:

-   Title.
-   Author and contributor roles.
-   Language.
-   Publisher, if applicable.
-   Publication date, if applicable.
-   Description.
-   Identifier (such as ISBN when supplied).
-   Rights statement.
-   Subject/category metadata where supported.

Do not invent ISBNs, publication dates, or rights information. Clearly
distinguish required metadata from optional metadata.

### 8.6 Accessibility and semantics

At minimum:

-   Use semantic XHTML elements.
-   Preserve heading hierarchy.
-   Provide meaningful image alternative text fields.
-   Use accessible link text.
-   Maintain logical reading order.
-   Mark language correctly.
-   Avoid relying on colour alone to convey meaning.
-   Ensure scene breaks and ornaments have appropriate accessible
    treatment.
-   Preserve list, quotation, and note semantics.

The export should be designed to support EPUB accessibility requirements
and be tested with an EPUB accessibility checker where available.

### 8.7 EPUB validation and testing

Run EPUBCheck as part of the validation workflow where practical. Report
errors and warnings in plain language, with the relevant file or content
block.

Test generated EPUBs in more than one reading system or renderer. At
minimum, maintain a repeatable test set covering:

-   Chapter navigation.
-   Internal links.
-   Images.
-   Scene breaks.
-   Italics and bold.
-   Special blocks.
-   Long chapter titles.
-   Large and small reader font settings.
-   Narrow and wide reading viewports.
-   Light and dark reader themes.
-   Metadata and language.
-   Footnotes/endnotes if supported.

A valid EPUBCheck result is necessary but not sufficient: visual and
reading-order testing are also required.

------------------------------------------------------------------------

## 9. Preview and editing experience

The application should make it easy to see what the reader or printer
will receive.

### 9.1 Preview modes

Provide distinct previews:

-   **Print preview:** fixed pages, facing-page spreads, page numbers,
    margins, headers, and actual pagination.
-   **Ebook preview:** reflowable view with adjustable viewport and
    reader-like font-size controls.
-   **Structure view:** chapters and semantic blocks in an outline or
    navigation panel.

Do not present the EPUB preview as if it has fixed pages. Any simulated
device pagination must be clearly identified as a preview convenience,
not part of the exported EPUB.

### 9.2 Design controls

Common controls should be accessible through plain-language settings:

-   Theme.
-   Trim size.
-   Body typeface.
-   Body text size.
-   Line spacing.
-   Paragraph indent.
-   Chapter heading style.
-   Scene-break style.
-   Drop caps on/off.
-   Running heads and page numbers.
-   Front- and back-matter inclusion.

Advanced typography controls can live in an advanced panel.

### 9.3 Direct selection and diagnostics

Selecting a paragraph, heading, or other element in preview should
identify the corresponding manuscript block. Selecting a diagnostic
should navigate to the relevant page and block.

Where feasible, support direct adjustment of a specific element's
semantic type or local design override. Keep global design controls
separate from content editing.

### 9.4 Draft and proof modes

Support at least two modes:

-   **Draft mode:** faster rendering and convenient navigation while the
    user is making changes.
-   **Proof mode:** final-quality composition, accurate pagination, font
    embedding checks, and full diagnostics.

Do not allow a draft preview to be mistaken for final print pagination.

------------------------------------------------------------------------

## 10. Application architecture

Use a modular architecture with clear boundaries between:

1.  Project and persistence layer.
2.  Manuscript import and semantic document model.
3.  Theme and design-token system.
4.  Print text-shaping and paragraph-composition engine.
5.  Print page-layout engine.
6.  PDF renderer/exporter.
7.  EPUB serializer/exporter.
8.  Validation and diagnostics.
9.  User interface and preview layer.

The print and EPUB renderers should consume the same semantic model but
use their own format-specific layout logic.

### 10.1 Deterministic output

Given the same project, fonts, application version, and export settings,
output should be reproducible. Record the renderer version and relevant
export settings in project metadata or export diagnostics.

### 10.2 Performance

-   Preview should update quickly for local changes where possible.
-   Use incremental recomposition when safe, rather than rebuilding the
    entire book after every minor edit.
-   Full proof composition may take longer but must provide progress
    feedback.
-   Cache derived assets and layout data without treating caches as the
    source of truth.

### 10.3 Error handling

Never silently drop manuscript content. If an element cannot be
represented in an output format, report it and provide a clear fallback
or require the user to resolve it.

### 10.4 Extensibility

Design themes, block types, importers, and exporters so they can be
extended without rewriting the entire application. Do not over-engineer
a plugin ecosystem in the first release; establish clean interfaces
first.

------------------------------------------------------------------------

## 11. Quality and acceptance criteria

The first usable release should meet these criteria.

### Manuscript and project

-   A user can create and save a book project.
-   A manuscript can be imported without losing text.
-   Chapters and common semantic blocks can be reviewed and corrected.
-   Project data survives closing and reopening the application.
-   Theme changes do not alter manuscript content.

### Print

-   A book can be exported to a PDF at the selected trim size.
-   Facing pages use mirrored margins correctly.
-   Fonts and glyphs render correctly.
-   Paragraphs are properly shaped and justified.
-   Chapter openings, scene breaks, headers, and folios behave according
    to settings.
-   Widow/orphan and keep rules are applied.
-   The PDF passes the application's preflight checks, with any
    unresolved issues reported.

### Ebook

-   A valid reflowable EPUB 3 can be exported.
-   Navigation and chapter order are correct.
-   Reader font-size and layout controls are not unnecessarily
    overridden.
-   Images and special blocks remain usable on narrow screens.
-   Metadata is correct and user-controlled.
-   EPUBCheck is run or can be run as part of the workflow, and errors
    are surfaced.
-   No print page numbers, fixed page geometry, or print-only layout
    hacks leak into the EPUB.

### Preview and usability

-   Print preview reflects actual fixed-page composition.
-   Ebook preview behaves as a reflowable document.
-   Diagnostics link to the affected content.
-   Common design changes do not require editing CSS or manually
    formatting every chapter.

------------------------------------------------------------------------

## 12. Suggested implementation sequence

Build in vertical slices so that the application produces a useful
artefact early, while keeping the architecture sound.

### Phase 1 --- Project model and manuscript import

-   Define the versioned project format.
-   Implement the semantic manuscript model.
-   Implement basic DOCX import.
-   Build chapter/scene-break review and correction.
-   Save and reopen projects.
-   Establish stable block IDs.

**Exit condition:** A manuscript can be imported, represented
semantically, corrected, saved, and reopened without losing content.

### Phase 2 --- First print pipeline

-   Implement font loading and text shaping.
-   Implement paragraph line breaking and hyphenation.
-   Implement page geometry and text flow.
-   Implement chapter starts, page numbers, and basic headers.
-   Render a basic PDF.
-   Add basic diagnostics.

**Exit condition:** A complete novel-length manuscript can produce a
readable, correctly sized PDF with reliable pagination.

### Phase 3 --- Print quality

-   Add widow/orphan control and keep rules.
-   Improve paragraph composition and spacing.
-   Add drop caps, ornaments, special blocks, and front/back matter.
-   Add mirrored headers and advanced folio controls.
-   Add PDF preflight and font embedding checks.
-   Add facing-page proof preview.

**Exit condition:** The print output is suitable for detailed human
proofing and commercial production after the author reviews the
diagnostics.

### Phase 4 --- Theme system and user experience

-   Implement design tokens and theme definitions.
-   Add several high-quality default themes.
-   Build plain-language design controls.
-   Add structure view and preview-to-content navigation.
-   Add draft and proof modes.

**Exit condition:** A non-technical author can produce a coherent design
without editing raw style definitions.

### Phase 5 --- EPUB pipeline

-   Implement EPUB 3 package generation.
-   Generate XHTML content documents and CSS from semantic content.
-   Implement navigation, metadata, and landmarks.
-   Add reflowable image and special-block styling.
-   Add EPUBCheck integration and error reporting.
-   Build ebook preview.

**Exit condition:** The same project can export a valid, navigable,
accessible-minded reflowable EPUB without relying on print pagination.

### Phase 6 --- Hardening

-   Test long manuscripts and edge cases.
-   Test a range of fonts and scripts.
-   Test output in multiple EPUB reading systems.
-   Add regression fixtures and golden-output comparisons.
-   Improve import edge cases and diagnostics.
-   Document supported input and output features.

**Exit condition:** Repeated exports are stable, content is not lost,
and known limitations are clearly reported.

------------------------------------------------------------------------

## 13. Testing strategy

Create a permanent fixture manuscript that exercises the full feature
set:

-   Short and long chapters.
-   Very short paragraphs and long paragraphs.
-   Italics and bold.
-   Em dashes, curly quotes, ellipses, non-breaking spaces, and Unicode
    punctuation.
-   Long and short chapter headings.
-   Scene breaks near page boundaries.
-   Drop caps.
-   Block quotations.
-   Lists and verse.
-   Images with captions and alternative text.
-   Footnotes/endnotes if supported.
-   Front matter and back matter.
-   Words that exercise hyphenation.
-   Unusual glyphs and missing-font scenarios.
-   A chapter long enough to cross many pages.

Use automated tests for semantic parsing, line-breaking constraints,
page geometry, EPUB package validity, navigation, and metadata. Use
visual regression tests for selected print pages and EPUB renderings. Do
not rely solely on screenshots: verify document structure and exported
files programmatically as well.

------------------------------------------------------------------------

## 14. Scope boundaries and non-goals for the initial release

Do not let the first release become an attempt to recreate every feature
of a word processor or a full publishing suite.

Unless required by the existing application, defer:

-   Full collaborative editing.
-   Cloud publishing/distribution.
-   Cover design.
-   Ebook DRM.
-   Fixed-layout EPUB.
-   Complex academic publishing workflows.
-   A large third-party theme marketplace.
-   Full-featured image editing.
-   Automated rewriting or AI-generated manuscript content.

The initial product should excel at turning a structured manuscript into
beautiful, reliable print and ebook editions.

------------------------------------------------------------------------

## 15. Instructions to the AI coding agent

Treat this document as the product and quality target, not as a mandate
to implement every feature in one pass.

Before changing code:

1.  Inspect the existing repository and identify the current framework,
    architecture, persistence model, and implemented features.
2.  Summarise what already exists and map it against this specification.
3.  Identify architectural risks, especially any existing coupling
    between manuscript content, visual formatting, and output rendering.
4.  Propose a staged implementation plan that fits the existing
    codebase.
5.  Identify any technical decisions that genuinely require
    clarification. Do not ask questions whose answers can be established
    by inspecting the repository.

Implementation rules:

-   Preserve existing working functionality unless there is a clear
    reason to replace it.
-   Do not introduce a new framework or rewrite the application without
    first explaining why it is necessary.
-   Keep the semantic manuscript model independent of print and EPUB
    presentation.
-   Keep print and EPUB output pipelines separate.
-   Prefer established, maintained libraries for font shaping, PDF
    generation, DOCX parsing, EPUB packaging, and validation rather than
    implementing complex standards from scratch.
-   Verify library licences and platform compatibility before adopting
    dependencies.
-   Do not use placeholder output and describe it as production-ready.
-   Do not silently omit unsupported manuscript content.
-   Add automated tests alongside each meaningful capability.
-   Keep the application runnable after each implementation phase.
-   Document assumptions, limitations, dependencies, and decisions.
-   When a requirement cannot be implemented in the current
    architecture, explain the constraint and propose the smallest sound
    change.

Start by inspecting the repository and producing a concise
implementation assessment and plan. Do not begin a broad rewrite before
that assessment is reviewed.

------------------------------------------------------------------------

## 16. Important architectural decisions to preserve

These are foundational constraints, not optional stylistic preferences:

1.  **One semantic manuscript, two output pipelines.** Do not create
    separate manuscript copies for print and ebook.
2.  **Print is fixed layout.** It requires real text shaping, paragraph
    composition, pagination, page geometry, and PDF preflight.
3.  **EPUB is reflowable.** It must preserve semantic structure and
    reader control rather than mimic printed pages.
4.  **Themes are shared design intent, not identical CSS and print
    settings.** A theme can express a related visual identity
    differently in each output.
5.  **Content must never be silently lost.** Unsupported content
    requires a diagnostic and a safe resolution path.
6.  **Preview must be honest.** Print preview must reflect actual
    pagination; ebook preview must reflect reflow behaviour.
7.  **Quality over template quantity.** Prioritise a small set of
    excellent themes and high-quality composition over a large
    collection of superficial templates.
8.  **Build incrementally.** Establish the document model and a reliable
    print pipeline before expanding into advanced features.
