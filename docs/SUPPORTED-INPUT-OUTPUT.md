# Supported input and output (Format, Write)

What goes into Format and what comes out, as tested on 14 December 2026. "Tested" means a test in `packages/write` checks it; "not verified" means it is built or assumed but no check was run. Details and numbers are in `FORMAT-EXIT-TEST.md`.

## Input

| Input | Status |
|---|---|
| Markdown manuscript (headings as chapters, emphasis, block quotes, lists, links, footnotes, scene breaks) | Tested |
| Book elements as `:::` fences (stat sheet, system box, notice, text messages, letter, verse, picture, and the rest of the elements fixture) | Tested |
| Pictures (`art:` ids from the project's art index, or a path inside the Write folder), with a description or "decoration" | Tested. A picture with no description is an **error** in Preflight |
| Word (.docx) import: chapters, scene breaks, footnotes and endnotes, pictures, text boxes, equations as text, tracked deletions skipped; review dialog before it is applied | Tested on one messy file built for the test, and a 660,000-word generated file (0.56 s). **Not** tested on real Word, Google Docs, Scrivener or Pages files |
| Left-to-right scripts: Latin, Greek, Cyrillic | Tested through EPUB, print HTML, Word and PDF text |
| Chinese, Japanese, Korean, Thai, emoji | Text reaches the EPUB, print HTML and Word unchanged (tested). In the PDF, Chinese and Japanese text was found in the PDF text on this machine (how the glyphs were drawn was not inspected). Not tested: line-breaking rules for these scripts, vertical text |
| Right-to-left (Arabic, Hebrew) and complex scripts (Devanagari and other Indic scripts) | **Not supported.** The text is kept in the EPUB, print HTML and Word files (tested), but nothing sets direction, shaping-dependent layout, hyphenation or fonts for them. In the PDF the Arabic text was not found in the extracted text, and Hebrew and Devanagari only in part. No warning is raised for them |
| Other input (Scrivener projects, Pages, PDF, HTML) | Not supported |

## Output

| Output | Status |
|---|---|
| EPUB 3 per edition (generic, Kindle-safe, Apple, Kobo, Google, B&N link sets), with accessibility metadata, contents list, alt text, embedded fonts | Tested; EPUBCheck passes where installed; Ace passes on the fixture where installed. **Not** opened in a Kindle, Kindle Previewer, Apple Books or Kobo |
| Print PDF at the supported trims, paperback, hardcover, large print, with bleed and TrimBox, PDF metadata, page numbers, running heads, contents with page numbers | Tested in real Electron; byte-identical on repeat on one machine |
| Word (.docx) | Tested for content and structure; the Word library stamps times, bookmark and picture numbers, so repeats match in content, not byte for byte |
| Box sets (one composed book from several) | Tested with short books |
| Preview of each output in the app (ebook, print spreads, draft and proof) | Tested |
| IngramSpark print | Refused by design |
| Fixed-layout EPUB, audiobooks, HTML export | Not supported |

## Fonts

Bundled: EB Garamond and the other faces in the font library. Uploaded fonts are embedded in EPUB and PDF where the licence flag allows (an install-only font is refused). Characters a bundled font lacks are drawn by whatever the print engine falls back to on that computer; a missing-glyph check reads only the body font's regular face.

## Sizes and speed (this machine: 4 cores)

- EPUB of a 673,000-word, 200-chapter book: assembled in about 2.8 s, packaged in under 0.1 s.
- Word file of the same book: about 0.5 s.
- Print PDF of the 400,000-word fixture: about 26 s (chunked, with a progress bar; anything over 300 ms shows one).

## Known limits, all steps, in one place

The per-step lists in `FORMAT-EXIT-TEST.md` carry the detail; the ones that matter to a reader of this page:

1. **Nothing was checked in a real reading system or by KDP's own uploader.** The Kindle stylesheet is audited as text, EPUBCheck and Ace are run, and the book is opened in Chromium under reader-like conditions, but no Kindle, Apple Books, Kobo or Kindle Previewer was used.
2. **No real manuscript was used for tuning.** The repo has no real prose; the print defaults rest on a synthetic benchmark (T0) and the Word-import rules on one messy file I built.
3. **Right-to-left and complex scripts are unsupported** (above). Other languages are not hyphenated unless a pattern exists (English, German, French, Spanish, Italian, Portuguese, Dutch, Swedish).
4. **Store limits for Apple, Kobo, Google, B&N and KDP's paper/spine figures were written from memory** and are marked "not verified"; they only warn.
5. **Print layout is Chromium plus Paged.js, not a dedicated engine.** Lines break greedily with Chromium's own rules plus the tweaks Format adds (hyphenation by soft hyphen, word and letter spacing, a "tighten" line), not Knuth-Plass over a whole paragraph. A font report, a measure check, font-substitution detection and crop marks were not built.
6. **Byte-identical output holds on one machine and one Chromium build.** A different Chromium or font version gives a different PDF; the golden page text may then need rewriting (`UPDATE_GOLDEN=1`).
7. **Real-app steps not run:** the Word import dialog with the real file picker, the click-to-Write round trip through the shell, the Studio font sync between two installs, and Windows and macOS builds.
8. **Box sets** use the first book's design and settings; a very long print box set was not laid out.
9. **Hardcover and large print** reuse the same code as paperback and were not clicked through; there is no hardcover cover wrap.
