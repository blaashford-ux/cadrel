# One master for each fact: audit and plan

**Status: proposed (25 Dec 2026). Nothing here is built.** Companion to [NAVIGATION-AND-STRUCTURE-PLAN.md](NAVIGATION-AND-STRUCTURE-PLAN.md), which covers front and back matter (its section 4.1). This looks for the same fault everywhere else: a fact with no master, or several places to edit it that disagree.

Audited at release 1.1.14 by reading the code. Finding 1 was also run. The app itself was not opened. Paths are under `packages/`.

## 1. The pattern

**There is no record of "the book".** The same book exists separately as a project in the tree, a folder in Write, an export settings file, a catalogue entry in My Books, a production plan and a release plan. Each keeps its own copy of the title, author, dates and so on. Changing one does not change the others. Preflight then compares two of them and reports your own copies as errors (`kernel/src/preflightRules.ts:340-365`).

The rule to apply everywhere, the same as for matter:

> **Each fact has one place it is edited. Everywhere else shows it, links to it, or overrides it on purpose and says so.**

## 2. Faults: these give wrong results today

| # | What happens | Why |
|---|---|---|
| 1 | **The word goal you set in Write is not seen anywhere else.** Home, Overview and My Books show no goal, and the Planner's "Draft to target words" says "The Book has no word goal yet" and never closes by itself | Write saves the goal on the active manuscript (`write/src/shared/projects.ts:368`). The rest reads an older project-wide goal that Write's own screen can no longer set (`shell/src/main/overview.ts:13`). Run: Write sees 80,000, the others see none |
| 2 | **Writing the premise does not finish the premise task** | Develop has a Premise box (`Premise.md`), but the task waits for a separate *Manuscript brief* on the same page (`kernel/src/production.ts`, `s.premise` and `b.premise`). The page's own hint has to explain this for a Series. A rule for the document exists and is unused |
| 3 | **Writing the series arc does not finish the arc task** | Outline edits `Series Arc.md`. The task waits for an *event* in the series bible (`s.arc`) |
| 4 | **Preflight can ask for something Cadrel cannot do.** For a book in a catalogue series it says the EPUB does not name the series | Cadrel's exporter never writes the series, and the book's settings have no field for it. Only the checker knows about it (`shell/src/main/epubInspect.ts:125-129`) |
| 5 | **"Start the manuscript" finishes before anything is written** | It checks only that the book has a folder (`shell/src/main/production.ts`, `hasManuscript`) |

## 3. Facts with several masters

### The book itself

| Fact | Edited in | What goes wrong |
|---|---|---|
| **Title and subtitle** | Project name; Write's book details and Format (`export.json`); My Books (catalogue) | Three titles. The Cover Designer uses the project name, the EPUB uses book details, Preflight checks against My Books and calls a difference an error |
| **Author / pen name** | Book details, typed; My Books, typed; Profile's pen names; the Studio's pen name records; Finance's own list of people with pen names | Five lists. The Cover Designer uses none and starts blank |
| **Series and book number** | Tree (parent and order); My Books (series and position) | Moving or reordering a book changes one only. The number Preflight uses is the My Books one |
| **ISBN** | Copyright page; each Format edition; My Books edition | Preflight compares the EPUB with the My Books one |
| **Release date** | Production plan (Overview); release plan (Launch); My Books "published" date | Launch copies the Overview's date **once**, when the plan is made (`Launch.tsx:143`). Moving either later leaves the other, and the two sets of tasks drift apart |
| **Description** | Blurb on the Publish page (`Marketing/Blurb.md`); a separate Description box in the export settings | The Planner and Preflight read the first. The EPUB carries the second, which is empty until you fill it in as well |
| **eBook cover** | Approved in Art; chosen again in Format, from Art **or any file on disk** | Approving a cover does not use it. The Planner says the cover is done while the book may have another, or none. Preflight catches it at the end |

### The work

| Fact | Where it is | What goes wrong |
|---|---|---|
| **Editing passes** | Edit page: notes and Editing Report. A tab called *Earlier passes*: the older system, with its own queries, comments and suggestions | You edit in the new one, but the Planner's developmental, line and copy tasks close only when a pass is closed in the **old** one |
| **Launch tasks** | Production plan's Publish and Launch phases; the release plan's own checklist | Both make real tasks. "EPUB passes Preflight", "cover approved", "marketing brief" and "post-launch review" can each appear twice for one book, with different dates |
| **Comparable books** | Saved from Market (Develop shows them); typed again as ASINs in each marketing brief; named comp sets | Three lists. Only the first counts towards "Choose 5-10 comps" |
| **Characters, places, rules** | Sheets in the Series' folder (`Characters/`…); entries in the *Series bible* tab; a chosen "Series bible file" | A finished character sheet does not count towards "Main cast", and nothing links a sheet to its entry |
| **Outline** | Files recognised as outlines; and separately a "Chosen outline" | With several outlines, the first is shown at the top and the chosen one below. The task accepts any of them |

### The business

| Fact | Where it is | What goes wrong |
|---|---|---|
| **Royalty shares** | Finance's splits, per ASIN, in the Market library; the Studio's own share records | Finance pays from the first. The assistant's "who is owed what share" reads the second, which has no screen in the app, so it can be empty or wrong |
| **People** | Studio members; Finance's people | The same co-author is entered twice, unconnected |

## 4. Too many ways to edit one thing

| Thing | Screens | Keep |
|---|---|---|
| **How a book is exported and styled** | Format; Write's older *Export* window (`ExportDialog.tsx`); Write's Settings; Project settings; project templates; design sets | **Format** for a book, **design sets** for a shared look. Write's Export button opens Format |
| **Book details** | Write's dialog; Format; Matter (title and author form in all three); My Books | One **Book details** card (section 5) |
| **Community links** | Edited inside one book's back matter form, but shared by the whole Studio | Studio settings. The book only switches each on or off |
| **Notes about a project** | A free text box on the Overview and in Write's settings; the Notes list; comments on tasks | The Notes list. The text box becomes a pinned note |
| **Templates** | Folder templates, production template, workflows, launch checklists, format profiles, each separate | Keep them, but reach all from one *Templates* page, saying which one a new Book uses |

## 5. The fix: one Book details card

On the Book's **Overview**, reached from any tool by clicking the book's name. It is the master for:

title · subtitle · author (picked from one Studio list) · series and number (from the tree) · release date · target length · language · blurb and keywords · cover · formats, each with ISBN, ASIN, price and published date

- **Project, Write folder and catalogue entry become one book.** Making a Book makes its catalogue entry. Existing ones are matched by their link in My Books, then by title, and you confirm any that are not certain.
- **Everything else reads it:** cover, title page, copyright page, EPUB, Preflight, Planner, Launch, My Books.
- **Format may override** the title, author, ISBN or description for one edition, in the same marked way as matter.
- **Working title:** a book can keep a different working title for its tab and folder. Only the real title is used in the finished book.
- **Preflight** checks the finished file against this record, so it finds a stale export, not two copies of your own typing.
- **Approving a cover in Art uses it.** Format shows "Approved cover, version 3" and can override it. A file from disk is added to Art first.

## 6. Who is master

| Fact | Master | Others |
|---|---|---|
| Details in section 5 | Book details | Show, or a marked override in Format |
| Series name, book order | The tree | My Books shows them |
| Release date | Book details | Overview and Launch move the same date, with one preview of every task that shifts |
| Tasks | The Planner's one list | Launch's checklist fills the launch phase and does not repeat tasks already there |
| Editing | The Edit page | A pass is started and closed there, over the same notes. Earlier passes become read-only history |
| Premise, arc, blurb, keywords | The document you write | The task watches the document. A brief is optional, for instructions to someone else |
| Characters and world | The series bible entry | A sheet is its long description, opened from the entry. Existing sheets are offered for linking |
| Outline | The chosen outline | Other outlines are listed as alternatives. With only one, it is chosen automatically |
| Comparable books | The Series' or Book's saved list | Briefs pick from it and keep the figures as they were on the day |
| Royalty shares | Finance's splits | The assistant reads those |
| People and pen names | The Studio's People | Finance, Profile and books pick from it |

## 7. Order of work

| Step | What | Why then |
|---|---|---|
| **A. Quick faults** | Findings 1 to 5: read the real word goal; premise and arc tasks watch their documents; write the series into the EPUB; "Start the manuscript" needs words in it | Small, separate, no change to how anything is stored |
| **B. Matter** | Section 4.1 of the navigation plan | Sets the master-and-override pattern the rest reuse |
| **C. Book details** | Section 5, with matching of existing books | Removes most of section 3. Uses the pattern from B |
| **D. Dates and tasks** | One release date; Launch merged into the Planner's list | Needs C |
| **E. Editing** | Passes over the Edit page's notes | Independent |
| **F. World and comps** | Sheets linked to entries; one comps list; one outline | Independent |
| **G. People and money** | One list of people; one source for shares | Last and most careful: it affects payments. Finance's figures must not change |

The navigation plan's phases 1 (renames that stick) and 2 (one context) come alongside: phase 2 before C, so the card follows the book tab.

**When two copies disagree** at upgrade, Cadrel never chooses silently. It lists the book with both values and you pick. Until you do, each screen keeps what it uses now.

**Tests for every fact:** change it at its master and every reader shows it; no other screen can change it; an override is visible and can be removed.

## 8. Looked at and fine

These look like duplicates and are not, so they stay:

- **Theme:** Settings is the master. Write's own Appearance tab says so.
- **The Notes page** gathers notes from Write and the Studio, and each is still changed at its source.
- **Book stage:** with a production plan it follows the tasks. By hand you can only close it or put it on hold.
- **Title and price in Market:** what Amazon shows is a fact of its own. Comparing it with yours is useful.
- **Figures pinned to a brief:** a record of that day, meant not to change.
