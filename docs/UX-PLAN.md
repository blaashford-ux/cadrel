# The UX plan

**The one plan for correcting how Cadrel is organised and edited.** It replaces the separate navigation plan and one-master audit. New findings and decisions are added here, not in new documents.

Started 25 Dec 2026, audited at release 1.1.14. Findings A to D come from reading the code, except A1 and B1, which were also run. Findings E to H come from running the built app on Linux with a demo Series of three books, at 1440×900 and 1100×700, light and dark, unless marked *read*. Paths are under `packages/`. It finishes the rule in [OVERHAUL-PLAN.md](OVERHAUL-PLAN.md) that "the Series is the workspace", and changes [UI-MODEL.md](UI-MODEL.md).

## 1. In short

Three causes explain nearly everything found:

- **Several ideas of what is open.** The Series workspace was added on top of the old app as a filter, and the old app is still underneath.
- **No record of "the book".** Its title, author, dates, cover and matter are kept in several places that do not know about each other.
- **No shared design system.** Each page and module draws its own tabs, dialogs, dates, save buttons and messages, so nothing behaves the same twice, and mistakes are repeated page by page.

So five rules, for everything:

1. **One context.** The Series you opened and the tab you are on decide everything on screen.
2. **Outside is for looking.** Anything from another book opens read-only, with *Copy here* and *Move here*.
3. **One master.** Each fact has one place it is edited. Everywhere else shows it, links to it, or overrides it on purpose and says so. Every check reads the master.
4. **Moving is a real operation.** A file or a book moves with its history, notes and settings.
5. **Nothing is lost and nothing surprises.** Work is saved as you go, anything big can be undone, and every control looks and acts the same everywhere (section 4, *The standard*).

## 2. Progress

Status: **Proposed** · **Approved** · **Building** · **Done** (with the release).

| Stage | Step | What | Fixes | Status |
|---|---|---|---|---|
| Built | 17 | Cover Designer dragging, duplicating an asset | H11, H12 | Built in 1.2.0, not released |
| 1 | 13 | Never lose work | E1-E4 | Built, not released |
| 1 | 15 | One design system | G1-G7 | Built, not released |
| 2 | 3 | Renames, moves and deletes that stick | A1 | Built, not released |
| 3 | 4 | One context | A2, A3 | Built, not released |
| 3 | 14 | The frame: rail, header, search | F1-F5 | Built, not released |
| 4 | 5 | Book details | C1-C8, D1, D2 | Built, not released |
| 4 | 2 | Front and back matter | A4, D3 | Built, not released: a Book takes the Series’ pages when told to (decision 26) |
| 4 | 1 | Quick faults | B1-B5 | Built, not released |
| 4 | 6 | One release date, one task list | C5, C10 | Built, not released |
| 4 | 9 | Editing passes on the Edit page | C9 | Built, not released |
| 4 | 10 | World, outline and comps | C11-C13 | Built, not released |
| 5 | 25 | One right click menu in the manuscript, with element titles | H29-H32 | Built, not released |
| 5 | 23 | Right click works on text, and spelling can be corrected | H24-H26 | Built, not released |
| 5 | 24 | Ground for the full checker | H27, H28 | Built, not released |
| 5 | 26 | Reports always open as reports | H33-H37 | Built, not released |
| 6 | 7 | Look outside without saving there | A3 | Built, not released |
| 6 | 8 | Reorganise files and books | A5 | Built, not released: Write’s tree moves by menu, not by dragging onto a tab |
| 7 | 21 | Repair: the book's size reaches the cover | H17-H19, H22 | Built, not released: hardcover figures not checked against a KDP template |
| 7 | 22 | Cover size straight from Format | H20, H21, H23 | Built, not released |
| 7 | 18 | Centre on the front, back and spine of a wrap | H13, H14 | Built, not released: not tried on a real KDP template (decision 33) |
| 7 | 20 | Right click menu for the items on a cover | H16 | Built, not released |
| 7 | 19 | Select and delete art assets | H15 | Built, not released |
| 8 | 16 | Page by page | H1-H10 | Built, not released |
| 8 | 11 | People and money | C14, C15 | Built, not released: names are shared, Finance’s records are not merged (decision 31) |
| 9 | 12 | Tidy up | A6, D4, D5 | Built, not released |
| After | 27 | Print PDFs that KDP accepts as they are | H38, H39 | Built in 1.2.1, not released: not yet uploaded to KDP |

### How it is built: one run, nine stages

The steps say **what** to build. The stages say **in what order**, chosen so that nothing is built twice when it is all done in one run. This replaces the earlier order, which was for releasing one step at a time.

What the earlier order would have repeated:

- **Up to ten upgrades of every server Studio.** Steps 3, 5, 6, 8, 9, 10, 11, 19, 21 and 24 may each need the server or its database changed. They become one change, in stage 2.
- **Nine passes over the same Write screen** (`App.tsx`, 1,880 lines): steps 4, 5, 7, 8, 14, 15, 23, 25 and 26. They become two: take out the old parts in stage 3, then work on the text in stage 5.
- **Pages restyled and then removed or redrawn.** What is going (the switcher, Write's old home and *Export* window, the separate book pickers) goes before anything is restyled. Each page is then changed once, with the shared parts, in the stage that changes what it holds.
- **Stopgaps** that were only there so a step could be released alone. They are gone from the steps below.

| Stage | What is done | Ready to go on when |
|---|---|---|
| **0. Keep today's results** | With 1.2.0, before any change: export a sample book in every layout and edition; save a filled Studio of each kind (one computer, server); take a picture of every page. Turn the scripts used to find these faults into one test that drives the real app | The app test runs, and two exports from the same book match |
| **1. Shared parts** | Step 15's sizes, colours and components, with the menu, dialog, picker, *Undo* message and the text box that saves itself. Step 13, using them. Tests that stop pages making their own, listing today's exceptions, a list that may only shrink | Typing into every box and leaving loses nothing |
| **2. The server, once** | One database step and one server revision holding everything the later stages need: moving and removing files (all of step 3), restoring deleted art, the book's record, linked release dates, sheets and people, saved comps, the dictionary and language, and cover sizes (H17). One list of services for the app and server (step 21) | Step 3's tests pass on two computers, and the saved Studios from stage 0 open with nothing lost |
| **3. One context, one frame** | Step 4, then 14. The old parts are removed here, including Write's *Export* window (D1) | One test walks every tool on every tab and finds nothing from another book |
| **4. The book** | Step 5, then 2, 1, 6, 9 and 10. The word goal and the EPUB's series (B1, B4) come from the book's record, so they are not patched first. The checks that close tasks are all corrected together | Every export from stage 0 comes out the same, apart from the corrections this plan lists |
| **5. The text** | Step 25's menu, built with step 23's spelling in it from the start. Then 24 and 26 | A word can be corrected, an element made and undone, and every report opens drawn |
| **6. Looking and moving** | Steps 7 and 8, with *Copy here* and *Move here* together | A book moved away and back is as it was |
| **7. Covers** | Step 21, then 22, 18, 20 and 19 | Each kind of cover is made at the right size from a book that was never exported |
| **8. The other pages** | The rest of 16: Home, Planner, People, Settings, Market and Finance. The list of exceptions from stage 1 reaches none. Step 11 last, by itself | Every page passes the accessibility and layout checks, and Finance's figures match stage 0's |
| **9. Finish** | Step 12. The checklist in section 10 is gone through against the finished app and corrected where a name or place changed. The full tests, the app test on the saved Studios, new pictures of every page, version numbers, the change list, and a Windows installer to try | Everything below under *Finished* |

Stage 2 comes before the screens because almost everything after it needs it. Stage 7 needs only stages 1, 2 and 4. If anything has to be left out, step 11 and stage 7 can be, without touching the rest.

**Working rules for the run**
1. Each stage ends with its tests passing, a commit and a push, and its row here updated, so the work can be picked up from this file at any point.
2. While building, run the tests of the packages being changed. At the end of a stage, run them all, side by side, and the app test.
3. A test that fails today is written before the fix for every finding marked as a fault.
4. Choices the plan leaves open are made by its five rules and written in section 7. The run stops to ask only if someone's work could be lost, a payment figure would change, or two findings cannot both be fixed.
5. Nothing is released during the run. It ends as one release.

**Done so far**

| Stage | When | What was kept or built |
|---|---|---|
| 0 | 26 Dec 2026 | Starting point: every test passes (35 skipped). `write/src/shared/export/baseline.test.ts` pins the EPUB, print and Word output of all 15 edition templates. Pictures of 18 pages were taken for comparison; they are not kept in the repository. The app tests that drive the built app (`shell/test/*.e2e.test.ts`) serve as the app test, and each stage adds its faults to them or to tests beside the code. Server Studios need no saved copy: the database only ever gains, which stage 2 tests with data in it |
| 1 | 26 Dec 2026 | Step 13 built. Of step 15: the shared dialog, name and confirm boxes, Undo bar and saving text in `ui/`; readable light text, field edges and chosen tabs (G1, G2); Tab stays in every modal (G3); a test that stops new hand-made dialogs. Table, Field, EmptyState and dates (G4, G5) arrive with the pages that use them |
| 2 | 26 Dec 2026 | Step 3 built: move, delete and restore in the vault (database step 32, server revision 23), followed by the sync on other computers; Write's, documents' and Series and Book renames go through it; Files has Delete, Deleted files and Duplicates. H17 fixed, with one shared list of services. The database additions later stages need are made with those stages, not now: nothing is released until the end, so it is still one upgrade to accept |
| 3 | 26 Dec 2026 | Step 4 built: a Book's tab holds only that Book; a tab opens its own manuscript in Write (the Series' own on the Series tab); Write has no switcher, project list or "All manuscripts" inside Cadrel; Files follows the tab, with *View all files* to look outside; Matter and Format edit the tab's book and ask on the Series tab; Market keeps the Series header; a closed Book cannot be saved to |
| 3 | 26 Dec 2026 | Step 14 built: Inbox, Profile and Settings stay in reach; a Series' tools are grouped and drop their labels on a short window; Ctrl+K goes to any series, book, page or file, with F1 listing the shortcuts, Ctrl+F and Ctrl+comma; inside Cadrel, Write's logo row is now a slim row of menus and the open file's name. Still to do at the finish: the walk of every page at 1280×720, and the one test that switches tabs on every tool (step 4) |
| 4 | 26 Dec 2026 | Stage 4, in part. Step 1 (B1-B5) built. Step 5: the catalogue entry is the master for title, subtitle and author, on the Book's Overview; a new Book gets its entry; disagreeing copies are picked between; the approved cover is used; the EPUB names series and number. **Still to do:** ISBN, ASIN and price are shown there but still edited in My Books; no one place yet for language, blurb and keywords. Step 2: Format's front and back matter are read-only with a per-edition override; an About chapter counts. **Still to do:** Series-level pages on the Series tab, one resolver for all six checks, the Planner's matter rule, community links in Studio settings. Step 6: moving the release date in one place moves the other. **Still to do:** merging the launch checklist with the Planner's launch phase, and the published date. Steps 9 and 10 not started |

**Needed from the author**

| What | When | Without it |
|---|---|---|
| A yes to the decisions marked *Proposed* in section 7 | Before the start | They are taken as written |
| KDP's own cover templates, one paperback and one hardcover, PDF and PNG | Before stage 7 | Built from KDP's published figures, and marked as not checked against a real template (steps 18 and 21) |
| The checklist in section 10, with the Windows installer, on a **copy** of a real Studio | After stage 9 | It has only been run on Linux, with made-up books |
| Accepting the server upgrade the app offers | On release | A server Studio stays as it is, and says so |

The full checker is best started after stage 5, or the two would be changing the same editor at the same time.

**Finished** means every step's *Done when* holds, no finding in section 3 can still be made to happen, and what could not be tested is listed.

**Adding to this plan**
- A new finding takes the next free ID in its group, with where it is in the code and whether it was run or only read. IDs are never reused or renumbered.
- It goes into an existing step if one fits, otherwise a new step, placed in the stage that already changes the same thing. The table's order can change; the step numbers do not.
- When a step ships, set its status and release here. Findings stay, so the reason is not lost.
- Decisions go in section 7 and every change to the plan in section 9.
- Every step has its checks in section 10, in the author's words where they asked for it. A new or changed step adds or changes them at the same time.

## 3. Findings

### A. Navigation and structure

#### A1. Renames, moves and deletes are undone by the sync (fault, reproduced)

The vault knows a file by its path and has no rename, move or delete (`VAULT_STORE_METHODS`, `kernel/src/vaultStore.ts:47`). Write renames and deletes on disk without telling it (`write/electron/module.ts:561`, `:567`). The next full sync sees a file missing and fetches it back (`shell/src/main/projectSync.ts`, `pass`, the `not-local` case).

Run against the real sync and vault code, after checking in `A/x.md`:

| Done on disk | After the next sync |
|---|---|
| Move `A/x.md` to `B/x.md` | Both exist. `B/x.md` is a new file at version 1, without the old one's history |
| Rename `A/x.md` to `A/y.md` | Both exist, the same way |
| Delete `A/x.md` | It is back |
| Rename the whole folder `A` to `C` | `A` is back with its files; `C`'s are all new files |

The last row is what renaming a Series or Book does (`shell/src/main/manage.ts:195`): the tree link is updated, the vault is not. The Studio's records of the old file (its card, references, art and cover records) stay with the old copy. This may be behind some of the "which one is the real one" confusion.

#### A2. Write still runs on the old project model

| Finding | Where |
|---|---|
| "All manuscripts" is remembered for good. While it is on, the book tabs do nothing in Write and the full old switcher returns: *Switch to*, *All projects…*, *New project…*, *Open folder…* | `write/src/renderer/useWriteScope.ts:4`, `App.tsx:217-218`, `:1274` |
| The same switch makes a **closed** book editable, because the read-only check uses the same list | `App.tsx:218-221` |
| The switcher is drawn even inside a Series, and shows the Series' name rather than the open book's | `App.tsx:1261-1262` |
| Clicking a book tab does not open that book. Write goes to its old home page of cards, and you pick the book a second time. Open files are not remembered per book | `App.tsx:883-885`, `workspace.ts:302` |
| With the Series' own folder open, clicking a book tab changes nothing, since a Book's view includes the Series' folder | `kernel/src/viewScope.ts:94` |
| On start it reopens the last folder used, whatever Series the app is showing | `App.tsx:469-470` |
| The menu still has Open Project, Switch Project (Ctrl+K), Open Folder | `write/electron/menu.ts:44-50` |
| There is no "from another book, so read-only". The read-only window that does exist (*Check Reference*) only sees the folder already open | `App.tsx:1817`, `ReferenceWindow.tsx` |

#### A3. Pages disagree about what you are looking at

There are at least **seven** separate selections: the shell's scope; `cadrel.project` (`shell/src/renderer/App.tsx:62`); Write's last project; Write's "All manuscripts"; Files' own project (`Files.tsx:66`); the book picker in Matter and Format; the book select in Canon's continuity check (`Canon.tsx:338`).

- **Files ignores the Series and the tab.** It lists the whole Studio, narrowed by its own remembered dropdown.
- **A Book tab is not only that book.** `inViewScope` adds the Series' own records everywhere it is used: Notes, Planner, My Books, Write.
- **Matter and Format can edit a different book from the one in the header**, through their own picker (`write/src/renderer/BookPages.tsx`). On the Series tab, Format quietly takes the first book.
- **Art, Preflight and Launch** show one project at a time and handle the tab properly, but choosing art or files from elsewhere is not possible: Art offers only files inside the current project (`shell/src/main/art.ts`, `candidates`).
- Opening a book from a list always lands on Overview, so you lose the tool you were in (`shell/src/renderer/App.tsx:110-119`).
- Opening Market or My work from a Series drops the Series header with no obvious way back.

#### A4. Front and back matter: many places to define it, several opinions on whether it exists

**Seven places edit it, and they do not mean the same thing.** The same three forms (`write/src/renderer/bookForms.tsx`) are reused in each:

| Where | What saving there changes |
|---|---|
| **Matter** in the sidebar (`BookPages.tsx`) | The book; or, if it uses a saved set, **the set, for every book that uses it** |
| **Format**, steps *Front matter* and *Back matter* (`FormatPage.tsx:306`) | Exactly the same as Matter. **It is a second master, not an override.** Fixing one book here can change others; a test expects it (`BookPages.test.tsx:291`) |
| **Book details**, from Write (`BookDetailsDialog.tsx`) | The book only, even when it uses a set. From then on that field no longer follows the set |
| **Project settings** (`ProjectDefaultsEditor.tsx`) | Every manuscript in that one folder |
| **Write's Settings** (`SettingsDialog.tsx`) | Every book in the Studio that has not set its own |
| **Project templates** (`DefaultsEditor.tsx`) | Projects made from the template later |
| The assistant's `format_apply` | Swaps the book's sets |

Pages can also be typed as ordinary chapters in the manuscript.

What follows from that:

- **Format can replace the master.** *Format as…* a profile links the profile's front and back sets and drops the book's own pages (`write/electron/formatApply.ts:71-75`). It asks first if the book has its own, but choosing a look should not touch them at all. The first visit to Format does this by itself for a book with no settings yet.
- **There is no Series master.** A book reads settings from its own folder and then the app (`write/electron/bookLayers.ts`, `projectDirOf`). Series and Books are separate folders, so nothing set on the Series' folder reaches its Books. The only way to share is a saved set, which belongs to the whole Studio.
- **The Series tab shows a book.** Matter opened there edits the first book in the list. Its table of "Books in this Series" can switch to another book without the tab at the top changing.
- **A real override already exists, but has no screen for this.** Each edition can carry its own values, applied last when the file is made (`write/src/shared/export/editionDetails.ts:27`).

**Whether it exists is decided separately by:**

| Check | Looks at | So it is wrong when |
|---|---|---|
| Format's review (`write/src/shared/export/formatReview.ts:134-136`) | Only the About and links settings | The page is a chapter in the manuscript |
| Preflight's rules (`kernel/src/preflightRules.ts:327`) | Words in the finished EPUB's headings and file names | You titled it "Meet the author" |
| The Studio's own checks (`kernel/src/preflightChecks.ts:84-86`) | A **different** list of words in headings | As above. One gap can also be reported twice |
| Export (`write/src/shared/export/assemble.ts:76`) | A third list of words, in chapter titles | A back page is numbered as a chapter |
| Planner's "Front and back matter" task (`kernel/src/production.ts:340`) | Nothing. It has no rule, unlike the tasks beside it | Always: it stays open until ticked by hand |
| Launch's back matter and Also by items (`kernel/src/launch.ts:126-127`) | Nothing | The same |

**The manuscript itself** has to be marked with *Set as Manuscript*. If it isn't, Matter and Format say the Series has none, even when the book plainly has one.

**The same pattern elsewhere:** the blurb, keywords, premise and series arc are only found at fixed paths such as `Marketing/Blurb.md`. Only the bible and outline can be pointed at a file of your choice.

#### A5. Reorganising is barely possible

- **Files:** no way to move one to another book, or between Series and Book, anywhere in the app. Even inside one folder Write can rename but not move.
- **Books:** "Move to" exists, but only outside a Series, under *Manage series* (`shell/src/renderer/Projects.tsx:337`). It changes the tree and nothing else (`kernel/src/projects.ts:250`). Left behind or left wrong:
  - the Series' LitRPG and timeline ledgers, which are kept in the old Series' folder by book;
  - the catalogue's `series_id`, which is separate from the tree;
  - stage and workflow, when a Series becomes a Book or the reverse;
  - the books of a Series moved under another Series, which end up inside a book with no tab;
  - who can see it, since access can follow the Series. Nothing warns you.
- **The assistant** has no move tools either.

#### A6. Leftovers

- *Project*, *Series*, *Book*, *Subproject* and *Manuscript folder* are used for the same things.
- Instructions refer to controls that no longer exist, such as the "Project | All switch" (`shell/src/renderer/Associations.tsx:80`).
- `setMode` in `PageScope.tsx` does nothing.

### B. Faults that give wrong results today

| ID | What happens | Why |
|---|---|---|
| B1 | **The word goal you set in Write is not seen anywhere else.** Home, Overview and My Books show no goal, and the Planner's "Draft to target words" says "The Book has no word goal yet" and never closes by itself | Write saves the goal on the active manuscript (`write/src/shared/projects.ts:368`). The rest reads an older project-wide goal that Write's own screen can no longer set (`shell/src/main/overview.ts:13`). Run: Write sees 80,000, the others see none |
| B2 | **Writing the premise does not finish the premise task** | Develop has a Premise box (`Premise.md`), but the task waits for a separate *Manuscript brief* on the same page (`kernel/src/production.ts`, `s.premise` and `b.premise`). The page's own hint has to explain this for a Series. A rule for the document exists and is unused |
| B3 | **Writing the series arc does not finish the arc task** | Outline edits `Series Arc.md`. The task waits for an *event* in the series bible (`s.arc`) |
| B4 | **Preflight can ask for something Cadrel cannot do.** For a book in a catalogue series it says the EPUB does not name the series | Cadrel's exporter never writes the series, and the book's settings have no field for it. Only the checker knows about it (`shell/src/main/epubInspect.ts:125-129`) |
| B5 | **"Start the manuscript" finishes before anything is written** | It checks only that the book has a folder (`shell/src/main/production.ts`, `hasManuscript`) |

### C. Facts with several masters

The same book exists separately as a project in the tree, a folder in Write, an export settings file, a catalogue entry in My Books, a production plan and a release plan. Changing one does not change the others. Preflight then compares two of them and reports your own copies as errors (`kernel/src/preflightRules.ts:340-365`).

**The book itself**

| ID | Fact | Edited in | What goes wrong |
|---|---|---|---|
| C1 | **Title and subtitle** | Project name; Write's book details and Format (`export.json`); My Books (catalogue) | Three titles. The Cover Designer uses the project name, the EPUB uses book details, Preflight checks against My Books and calls a difference an error |
| C2 | **Author / pen name** | Book details, typed; My Books, typed; Profile's pen names; the Studio's pen name records; Finance's own list of people with pen names | Five lists. The Cover Designer uses none and starts blank |
| C3 | **Series and book number** | Tree (parent and order); My Books (series and position) | Moving or reordering a book changes one only. The number Preflight uses is the My Books one |
| C4 | **ISBN** | Copyright page; each Format edition; My Books edition | Preflight compares the EPUB with the My Books one |
| C5 | **Release date** | Production plan (Overview); release plan (Launch); My Books "published" date | Launch copies the Overview's date **once**, when the plan is made (`Launch.tsx:143`). Moving either later leaves the other, and the two sets of tasks drift apart |
| C6 | **Description** | Blurb on the Publish page (`Marketing/Blurb.md`); a separate Description box in the export settings | The Planner and Preflight read the first. The EPUB carries the second, which is empty until you fill it in as well |
| C7 | **eBook cover** | Approved in Art; chosen again in Format, from Art **or any file on disk** | Approving a cover does not use it. The Planner says the cover is done while the book may have another, or none. Preflight catches it at the end |
| C8 | **Archived** | Tree and Write folder (kept in step); My Books | Archiving a book leaves its catalogue entry active |

**The work**

| ID | Fact | Where it is | What goes wrong |
|---|---|---|---|
| C9 | **Editing passes** | Edit page: notes and Editing Report. A tab called *Earlier passes*: the older system, with its own queries, comments and suggestions | You edit in the new one, but the Planner's developmental, line and copy tasks close only when a pass is closed in the **old** one |
| C10 | **Launch tasks** | Production plan's Publish and Launch phases; the release plan's own checklist | Both make real tasks. "EPUB passes Preflight", "cover approved", "marketing brief" and "post-launch review" can each appear twice for one book, with different dates |
| C11 | **Comparable books** | Saved from Market (Develop shows them); typed again as ASINs in each marketing brief; named comp sets | Three lists. Only the first counts towards "Choose 5-10 comps" |
| C12 | **Characters, places, rules** | Sheets in the Series' folder (`Characters/`…); entries in the *Series bible* tab; a chosen "Series bible file" | A finished character sheet does not count towards "Main cast", and nothing links a sheet to its entry |
| C13 | **Outline** | Files recognised as outlines; and separately a "Chosen outline" | With several outlines, the first is shown at the top and the chosen one below. The task accepts any of them |

**The business**

| ID | Fact | Where it is | What goes wrong |
|---|---|---|---|
| C14 | **Royalty shares** | Finance's splits, per ASIN, in the Market library; the Studio's own share records | Finance pays from the first. The assistant's "who is owed what share" reads the second, which has no screen in the app, so it can be empty or wrong |
| C15 | **People** | Studio members; Finance's people | The same co-author is entered twice, unconnected |

### D. Too many ways to edit one thing

| ID | Thing | Screens | Keep |
|---|---|---|---|
| D1 | **How a book is exported and styled** | Format; Write's older *Export* window (`ExportDialog.tsx`); Write's Settings; Project settings; project templates; design sets | **Format** for a book, **design sets** for a shared look. Write's Export button opens Format |
| D2 | **Book details** | Write's dialog; Format; Matter (title and author form in all three); My Books | One **Book details** card (step 5) |
| D3 | **Community links** | Edited inside one book's back matter form, but shared by the whole Studio | Studio settings. The book only switches each on or off |
| D4 | **Notes about a project** | A free text box on the Overview and in Write's settings; the Notes list; comments on tasks | The Notes list. The text box becomes a pinned note |
| D5 | **Templates** | Folder templates, production template, workflows, launch checklists, format profiles, each separate | Keep them, but reach all from one *Templates* page, saying which one a new Book uses |

### E. Losing work and unsafe actions

| ID | What happens | Where |
|---|---|---|
| E1 | **Text you typed is thrown away without a word.** Type a premise, a brief or a note, click another tool or book tab, and it is gone. Nothing is on disk. Matter keeps edits when you change tool, but loses them when you change book tab. Only Write's editor protects its text | Premise, brief, note and matter each tested. The same document editor holds the blurb, keywords and series arc (`shell/src/renderer/PhaseTools.tsx`) |
| E2 | **Three buttons do nothing.** *Copy…* on a role, *Copy…* on a workflow, and *Rename* on a format profile. They ask for a name with `window.prompt`, which Electron does not support, so the click fails silently | `PeopleRoles.tsx:375` (tested), `WorkflowBuilder.tsx:236` and `write/src/renderer/DesignEditions.tsx:412` (*read*: same call) |
| E3 | **Big actions happen on one click, with no question and no undo.** *Move to Published* made the book vanish from the tabs with 26 tasks still open. *Cancel* beside every task removes it. *Archive* is immediate | `Projects.tsx`, `WorkCard.tsx:71` |
| E4 | **Four ways of saving.** Some fields save when you leave them, some at once, some need *Save*, some need *Save* and offer *Discard*. Nothing tells you which kind you are in | Overview notes; Settings; People; Matter, Format, Admin |

### F. The frame around every page

| ID | What happens | Where |
|---|---|---|
| F1 | **Inbox, Profile and Settings are cut off inside a Series.** The rail needs 1,063 px of height and hides its scrollbar, so on an ordinary 1080p screen with a taskbar they are out of sight with no sign that they exist. At 700 px Files, Notes and Market go too | `Rail.tsx`; `styles.css` `.rail` |
| F2 | **Write is an app inside the app:** its own logo and name, menu bar and title line under Cadrel's header, using about 85 px before the page starts. No other tool has menus | `write/src/renderer/TitleBar.tsx`, `MenuBar.tsx` |
| F3 | **No search and no shortcuts outside Write.** Ctrl+K, Ctrl+F, Ctrl+N, Ctrl+comma, Ctrl+Z and F1 do nothing | Tested on the Planner |
| F4 | **Three frames.** Cadrel's pages sit on a rounded card with a title; Market and Finance fill the window, have no title and use boxed tabs; Matter and Format have a third layout. Market also has its own Settings tab | |
| F5 | **Names do not match.** *Publish* is Preflight, *Extensions* is the assistant, *Series* is the home page, *Manage series* opens *Projects*, and its button is *New project* with a free text *Kind*. Page names appear two or three times at the top of a page | `App.tsx` `TITLES` |

### G. No shared design system

| ID | What happens | Where |
|---|---|---|
| G1 | **You cannot see which tab you are on** in Planner, Develop, Launch and Art: the chosen tab differs only by a slight tint. There are at least four tab styles for the same job (`tabs`, `subtabs`, `seg`, boxed) | `styles.css:363` |
| G2 | **Light theme text is too faint**, on every page checked. Measured against the 4.5:1 needed: secondary text 3.8 to 4.5, warnings 3.6 to 4.3, placeholder and hint text 2.0 to 2.3. A field's edge against its card is 1.1, where 3 is needed. Dark is better: only its placeholder text fails (2.6 to 3.8) | `write/src/shared/theme.ts:90-96` |
| G3 | **Every dialog is built separately,** about 25 of them. In the one tested, Tab walks out into the page behind, and after that Esc no longer closes it. About 30 other questions use the plain system box | `Projects.tsx:65` |
| G4 | **No scale.** The main stylesheet has 15 text sizes, from 10 to 26 px, and 13 corner sizes. Much of the interface is 12.5 px or smaller | `styles.css` |
| G5 | **One date, five forms:** *Apr 30, 2027*, *Nov 6*, *2026-11-06*, *11-06* and *49 days ago*, sometimes on one page. Code has about ten separate date helpers | Overview, Planner, Launch, Calendar |
| G6 | **Keyboard and screen reader gaps.** Arrow keys do not move between book tabs; tab bars contain things that are not tabs; headings skip levels; Write's project cards nest buttons inside a button | Automated check (axe), all 24 main pages |
| G7 | **Little feedback.** No shared "Saved" or "Undo" message, and errors show the program's own wording (*read*) | |

### H. Individual pages

| ID | What happens |
|---|---|
| H1 | **Overview is over five screens long** with about 100 controls. All 27 open tasks are listed, each with its own *Cancel*, repeating the Planner. Word count is near the bottom. A third of the width is empty |
| H2 | **Toolbars fall apart at a normal size.** At 1440 px wide, Format's preview bar stacks into four lines and pushes the page preview half off the screen. In Write, the chapter name and *Save* wrap, and the file buttons take three rows |
| H3 | **A new plan is late the moment it is made.** Planning a book for April 2027 gave "52 days behind its dates" and six late tasks at once, with no warning first |
| H4 | **Home contradicts itself:** "6 late" at the top, and "Late books 0" just below |
| H5 | **Pages explain themselves instead of being clear.** Develop, Art, Launch and Files open with a paragraph of rules |
| H6 | **Internal wording shows:** *vault*, *Listening for captures on port 48399*, *Force disconnect*, `people.read` beside each permission, *LF* in the status bar, and *doc* as the reason a task closes, in Admin |
| H7 | **Pickers do not say which one.** On a Book tab, Edit offers the Series' *Draft* and the book's *Draft*, both shown only as "Draft" once chosen, and picks neither. The printed title page of *The Broken Oath* says "Draft" (see C1) |
| H8 | **Empty pages are dead ends.** Matter and Format say to go elsewhere, link a project and set a manuscript, with no button. This was for a book whose draft Files already labels *manuscript* |
| H9 | **Layout faults in the Planner:** the calendar's *Late* list is squeezed into centred scraps, long task names are cut off, and the timeline's release date collides with the row below |
| H10 | **People puts three jobs on one screen:** add a person, edit a person, and test access, with names only inside the fields. The delete dialog begins "This and every note written on it." and is not announced as a dialog |
| H11 | **Dragging and resizing on a cover stops working** (run, real mouse in Chromium). Handles of anything touching or larger than the cover were out of reach; a border took drags meant for what is inside it; a layer picked in the list could not be dragged under a larger one; small and thin elements resized instead of moving; a saved design was never fitted to the window; the cover shifted as something was picked (`cover/CoverDesigner.tsx`, `shared/cover/hit.ts`) |
| H12 | **An art asset could not be duplicated**, so trying a second version of a cover meant starting again (*read*) |
| H13 | **A paperback wrap snaps as if it were one page** (*read*). The centre, thirds, golden lines and margins are those of the whole wrap, so there is nothing to centre on for the front or the back cover, and only the spine has a centre line. The Arrange buttons and the title block also use the whole wrap, so a title block runs across back, spine and front (`shared/cover/snap.ts` `linesFor`, `arrange.ts` `align`, `titleBlock`) |
| H14 | **The KDP template is only a picture.** Importing it puts the spine at a guess (46% to 54%) and you drag two lines to correct it. Nothing is read from the template, and the trim edge is not known (*read*: `CoverDesigner.tsx` `importFile`) |
| H15 | **Art assets cannot be deleted, or picked several at a time.** The only way out is *Retire*, one at a time, with a reason. A retired asset leaves the list with no way to see it or bring it back, and its file is offered again under *Add as an asset* (*read*: `main/art.ts` `state`) |
| H16 | **Items on a cover have no right click menu, and cannot be copied and pasted.** What can be done is spread over the bar above the cover, small symbols in the list of layers, and the panel below it. Several items cannot be duplicated together, and bringing one right to the front takes a click for every layer, though the code can do it in one (*read*: `cover/CoverDesigner.tsx`, `reorder` in `shared/cover/doc.ts`) |
| H17 | **On a Studio kept on a server, the book's size never reaches the Cover Designer** (*run*, against the real server code). Page counts are kept under `editionSpecs`, which was never added to the two lists of what the app may ask a server for, so saving and reading are both refused. The Cover Designer then always says to export first, however often you do. Preflight's print checks and the "cover no longer fits" warning lose the same information. It is the only part of the service missing from the lists. A Studio kept on one computer works: all 156 combinations of binding, trim and paper arrived (`SERVICE_NAMESPACES` in `studio-client/src/remote.ts`, `NAMESPACES` in `worker/src/server.ts`) |
| H18 | **An export made by the assistant never sends its size**, on any Studio. `format_export` makes the same PDF but tells the Studio nothing, and `format_lorem` only says to use the Format page instead (*read*: `write/electron/formatTools.ts`; only `module.ts` calls `tellHostPrintEditions`) |
| H19 | **Every failure on the way is hidden** (*run*). No Studio, no permission, a refused request and a server error all end as "nothing exported yet", and Format says "Sent to Art" without checking. This is why H17 went unnoticed (`shell/src/main/editionSpecs.ts`, `write/electron/module.ts`, `LoremPages` in `FormatPage.tsx`) |
| H20 | **Only an export sends the size, though Format already has it.** Its print preview lays out the whole book and counts the pages, then keeps the count to itself (*read*: `PrintPreview.tsx`). That count cannot be passed on as it is: the preview leaves out the edition's own settings and large print's type size. The 6 x 9 large print edition previews at 11 pt and exports at 16 pt (*run*: `applyEditions` against `detailsForEdition`), so **the preview shows the wrong pages** too |
| H21 | **A size taken from the book is not a template** (*run*). It resizes the cover and adds two guides, but the back, spine and front are not marked, so there is no shading, no snapping to the parts, and *Centre on the spine* uses the middle of the canvas (`applyEditionSpec` in `shared/cover/editionSize.ts`, `centreOnSpine`) |
| H22 | **On a hardcover the spine is marked 0.6 in too far left** (*run*). The wrap is made wider for the board, but the spine's place is worked out without it. The binding is also not saved with the cover, so the front is cut out in the wrong place (`spineFractions`, `frontStart`, `EditionRef`) |
| H23 | **The size is hard to find and easy to get wrong** (*read*). It is only on a paperback wrap, on the *Wrap* tab. It lists every book in the Studio, not this one first. A cover that is open does not see a new count until it is reopened. An eBook cover cannot become a wrap (`CoverDesigner.tsx`, `coverDesign.ts` `context`, `Art.tsx`) |
| H24 | **Misspelled words are underlined but cannot be corrected** (*run*, real app and dictionary). The underlines come from the browser inside Cadrel, which is on by default. It also works out the suggestions ("sowrd": *sword*, *sowed*), but the app has to show them, and nothing in Cadrel does. No window listens for a right click on text (`context-menu` appears nowhere in the code) |
| H25 | **Text has no right click menu at all** (*run*), so no Cut, Copy or Paste either: Cadrel's own fields and Write's Source view. Market, Finance and the reader are the same (*read*) |
| H26 | **In Write's formatted editor the right click is taken by comments** (*run*). It shows only *Add comment* and *Suggest a change*, selects the whole paragraph, and cancels the event, so the suggestions never leave the page. Adding a menu to the app alone would therefore still not work here. With the event let through, a suggestion replaced the word properly and Undo put it back (`Editor.tsx` `onContextMenu`, `selectionAt` in `reviewPlugin.ts`) |
| H27 | **The checker knows nothing about the book.** It uses the computer's language, not the book's, so *colour* is an error on a US computer (*run*). Character and place names are errors (*Kaelith*: "Israelite"), and there is no *Add to dictionary*. The words the browser can remember stay on one computer, for every book alike. There is no setting to choose a language or turn it off (no spelling code exists beyond a few fields that opt out) |
| H28 | **The dictionary is fetched from the internet the first time** (*run*: the app asked for it). Offline or behind a firewall, spelling is not checked, and nothing says so |
| H29 | **Selecting and right clicking open two separate menus, at the same time** (*run*). Selecting shows a floating bar (bold, italic, strikethrough, code, link) that comes with the editor component. Right click adds Cadrel's own menu with only the two comment actions. Neither knows about the other, and the bar covers the text above. Alignment and *Insert…* are in a third place, the bar at the top, and "/" and the + beside a paragraph are a fourth (`Editor.tsx`, `App.tsx`) |
| H30 | **Text already written cannot be made into a book element** (*run*). With a paragraph selected, *Insert… Text messages* leaves it alone and adds a sample ("Her: hello") for you to retype. It can also land in the wrong place: after a triple click it went below the *next* paragraph. The command only ever inserts (`insertElementCommand` in `fencePlugin.ts`) |
| H31 | **An element cannot be changed once it is there.** Right clicking inside one offers only the comment actions, and the format bar does not appear (*run*). There is no way to change its kind or title, turn it back into ordinary text, or format words in it except in Source (*read*: its text is held as plain text, `marks: ''`) |
| H32 | **An element's title can only be set by the assistant, or by typing it in Source** (*read*). Six kinds print a title in the top border of their box: stat sheet, system message, notification, text messages, letter and handwritten note. The words after the name are the title (`::: texts Group chat`). The formatted editor shows it but cannot change it, *Insert* leaves it empty (a stat sheet gets "Character"), and no kind can have a usual title. The assistant's code can already wrap, retitle and unwrap (`shared/agent/elements.ts`); the editor does not use it |
| H33 | **A text analysis can get stuck as raw Markdown** (*run*). *Edit as Markdown*, or Ctrl+Shift+M, switches it to Source. It stays that way when you go to another file and come back, until the tab is closed. The way back is a small *Report* button among the editing buttons. A new analysis still opens as the drawn report, and the code that draws it has not changed since 19 November (`showRaw` and `rawReports` in `App.tsx`) |
| H34 | **A small change to the file stops it being recognised as a report, for good** (*run*). The charts are drawn from data hidden in the last line, and only the *last chapter* is searched for it. Adding a chapter after it, moving the last section up, or a tool that wraps long lines all break it, without a word. So does one invisible line-break character (U+2028) in a chapter title, from the first time it is opened. It then opens as an ordinary document, with charts made of block characters (`reportOf` in `App.tsx`, `analysis/embed.ts`) |
| H35 | **The Edit page's report has no drawn version in Write** (*run*). *Attach analysis* saves `Editing/… - Editing Report.md`, which Write opens as plain text, though the same report has a proper page for PDF. Text typed into it there is overwritten the next time the Edit page saves (*read*: `writeReport` in `editingDesk.ts`). *Check Reference* shows any report as raw text, hidden data included (*read*: `ReferenceWindow.tsx`) |
| H36 | **Reports are treated as manuscripts.** An analysis is saved among the manuscripts, its sections are listed as chapters with word counts and "not edited" marks (*run*), and clicking a section does not go to it in the drawn report (*read*) |
| H37 | **Develop's *Series files* page shows a report as plain text** (*run*; the likeliest cause of what the author saw). It has its own small Markdown reader, separate from Write's, added on 14 December. It draws no tables, so each becomes one run of words and `|` signs, and it prints the report's hidden data at the end. The same file opens drawn from *Open in Write*. Tables in any other series file, such as a character's stats, are flattened too. The page also offers *Edit*, *Use as series bible* and notes on a report (`MarkdownView` in `PhaseTools.tsx`, `parseMarkdown` in `markdownBlocks.ts`, `SeriesFiles.tsx`) |
| H38 | **KDP refuses a print PDF whose inside margin is exactly KDP's minimum** (*run*, on the author's report). The automatic margin was KDP's own figure for the page count, with nothing to spare. Letters overhang their line a little, italics and round ones most: up to 0.015 in was measured in EB Garamond and Lora, 0.01 in in Literata. So page after page has ink past the line (`gutter.ts`, `trim.ts`). A margin set by hand below the minimum for its page count was not warned about either |
| H39 | **The print PDF carries links, which KDP reports as "non-printable markup"** (*run*). Chromium makes a link of every footnote number and *Also by* address. The footnote ones led nowhere, since their targets are lost when the chapters are joined (`printChunks.ts`) |

### Looked at and fine

These look like duplicates and are not, so they stay:

- **Theme:** Settings is the master. Write's own Appearance tab says so.
- **The Notes page** gathers notes from Write and the Studio, and each is still changed at its source.
- **Book stage:** with a production plan it follows the tasks. By hand you can only close it or put it on hold.
- **Title and price in Market:** what Amazon shows is a fact of its own. Comparing it with yours is useful.
- **Figures pinned to a brief:** a record of that day, meant not to change.

## 4. How it should work

```
┌ ◀ All series   OATHBOUND ▾    [ Series ] [ Book 1 ] [ Book 2 • ] [ Book 3 ]  +  ┐
│  Overview │ files, notes, tasks, art, matter, exports: Book 2 only              │
│  Write    │                                                                     │
│  ...      │ any picker:  This book │ Series │ View all…                         │
└─────────────────────────────────────────────────────────────────────────────────┘
```

1. **Open a Series.** The tabs are the Series' shared material and each Book.
2. **A tab is the whole context.** On Book 2 you see Book 2's things and nothing else, in every tool. The Series' files are on the Series tab. This **replaces** UI-MODEL's rule that a Book also shows the Series' own records.
3. **Changing tab keeps the tool.** In Write, Book 2 opens with the files, tab and position you left it with. Unsaved work prompts first; Cancel keeps you on the old tab.
4. **Every picker is the same picker.** *This book* first, *Series* second, *View all…* for a searchable window over the Studio.
5. **Opened from outside means read-only**, with a coloured bar: "From Book 1. Read-only. *Go to Book 1* · *Copy here* · *Move here*". This is enforced where files are saved, not only on screen.
6. **New things go to the open tab.** Saving never asks which project.
7. **Moving:** *Move to…* on any file, folder or book, and dragging a file onto a book tab.
8. **Ctrl+K** finds a series, book or file and *goes* there, changing the context visibly.
9. **Words:** Studio, Series, Book, File. A standalone book is a Series with one Book and shows no tabs.

Things that belong to no Series (loose manuscripts) get an **Unfiled** card on the Studio home, whose files can be moved into a book.

### The standard

What "enterprise level" means here, so each page can be checked against it.

- **Saving.** Text and settings save as you go, with a quiet *Saved*. *Save* is only for things that publish or affect others, such as a template, a role or a check-in. Leaving never loses anything.
- **Undo first, ask second.** What can be undone just happens and shows *Undo*. What cannot is confirmed in a dialog that names the thing and the effect, on a button that says the action.
- **One of each:** tabs, dialog, menu, table, field, empty page, message, date. A page may not make its own.
- **One main action per page,** in the same place. Rare and dangerous actions go in a **⋯** menu.
- **Every page has the same top:** title, one line at most, actions on the right. Longer help sits behind a **?**.
- **Dates:** *6 Nov 2026* in the order your computer uses, and *6 Nov* where the year is obvious. *49 days late* only beside a date.
- **Size:** works fully at 1280×720, and at 200% zoom. Toolbars move extra buttons into **⋯** and never wrap.
- **Reach:** everything works by keyboard, focus is always visible, and text meets 4.5:1 in both themes (WCAG 2.2 AA).
- **Empty pages** say what goes there and have the button that starts it.
- **Words** are the author's, never the program's.

### Who is master

| Fact | Master | Others |
|---|---|---|
| Book details (step 5) | Book details | Show, or a marked override in Format |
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

## 5. The steps

### Step 1: quick faults

Done in stage 4 with the book's record, which B1 and B4 read.

1. B1: everything reads the word goal set in Write.
2. B2, B3: the premise and series arc tasks watch the document you write. A brief is optional, for instructions to someone else.
3. B4: the EPUB names its series and number.
4. B5: "Start the manuscript" needs words in it.

*Done when* each has a test that fails today.

### Step 2: front and back matter

1. **One resolver** that gives, for each page (title, copyright, dedication, About, Also by, links and so on): present or not, where it comes from (this book, matter set, Series, app default, or a chapter in the manuscript) and what it says. One shared list of heading words, which you can add to.
2. Format's review, Preflight, the Studio's checks, export, the Planner task and the Launch items all use it. The Planner task gets a completion rule. The finished EPUB is still checked, against what the resolver expected, so a page lost in export is still caught.
3. **The sidebar's Matter page is the master**, and the only place matter is written. It follows the tab at the top, with *Front matter* and *Back matter* inside. The full design is below.
4. A chapter can be marked "this is the About page", for when the title doesn't say so.
5. If a book has one obvious manuscript, use it and say so. Ask only when there are several.
6. Blurb, keywords, premise and series arc can point at any file, as the bible and outline can.
7. Community links (D3) are edited in Studio settings; a book only switches each on or off.

*Done when* the tests below pass, and a page made in any supported way is reported the same by all six checks. Existing books export the same as before, tested by comparing files.

#### The master and the override

| Where you are | What you edit | Reaches |
|---|---|---|
| Matter, **Series** tab | The Series' pages | Every Book in the Series, unless the Book has its own version of that page |
| Matter, a **Book** tab | That Book's pages. Each says *From the Series* or *This book's own*, with *Change for this book* and *Go back to the Series'* | That Book, everywhere |
| Format, *Front* and *Back* steps | An **override** for the files Format makes | Those files only. Never the master, the Series or a set |

**Order, weakest first:** starting values (app) < saved set the Series or Book starts from < Series < Book < Format override < one edition's override.

**The Matter page**
- Its table of books, and any other way of changing book in the page, goes. The tab is the only switch. On the Series tab a small read-only list says which Books have their own version of a page.
- Decided page by page (Copyright, Dedication, About, Also by, Links and so on), not field by field and not all-or-nothing.
- Title, year, edition and ISBN are always the Book's, as now.
- A standalone book has only its own.

**The Format steps**
- They open **read-only, showing the master**, with *Edit in Matter*, which goes to the same page for the same Book.
- *Override for this export* on a page unlocks just that page. Choose *every edition* or one, such as a Kindle edition with different links.
- An overridden page is marked in the steps, in the preview and on the Export step: "About the author is overridden for Kindle". *Remove override* puts the master back.
- If the master changes afterwards, the override stays and says that the master is newer.
- *Format as…* and first-visit setup choose design and editions only. They never touch matter. The front and back sets in existing profiles become a suggestion on the Matter page.

**The other places**
- Book details keeps the title and cover fields and links to Matter for the rest.
- Project settings, project templates and Write's Settings lose their front and back tabs. What they hold becomes starting values, shown on the Matter page.
- **Saved sets** stay as something to start from. Editing a set is its own action that names the books it will change, never a side effect of editing a book.
- The assistant gets tools for the master and, separately, for a Format override.

**Which one counts.** Everything that asks about a book's matter (Planner, Launch, the Studio's checks, the box set) asks the master. Preflight checks a finished file, so it compares with master plus override. A page switched off by an override shows as *overridden*, not *missing*.

**Existing books.** Until now Format and Matter wrote to the same place, so what a book has today **is** its master, whichever page it was typed on. Nothing is turned into an override, since it cannot be told which edits were meant that way. Books using a set keep using it. Edition overrides stay as they are. The settings file is backed up before its first change.

**Tests**
1. No action in Format changes the Book, the Series or a set. Compare the stored files before and after.
2. A change on the Series tab reaches every Book without its own version of that page, and no other.
3. Changing the tab at the top changes the Book in Matter and in Format, and nothing else can.
4. An override shows only in the files it is for. Removing it gives the same file as before.
5. Every existing book exports the same before and after the upgrade.

It is built on step 4, which already makes Matter and Format follow the tab, and on the book's record from step 5.

### Step 3: renames, moves and deletes that stick

1. Vault methods `move` and `remove`, for one file or a whole folder in one transaction. A move changes the path and the project and keeps the file's id, so its history, card, references and art and cover records follow without being touched. A remove marks the file deleted and keeps its versions, so it can be restored.
2. Refuse when someone else has a file checked out, naming them. Need write access at **both** ends. Record it in the audit log.
3. Write's rename and delete, documents' rename, and Series and Book rename all go through these.
4. The sync applies moves and removals made on other computers. A tracked file that disappears outside Cadrel is listed as *Missing: restore or remove*, not silently fetched back. A computer that never had the file still fetches it.
5. Server revision and database step. An older server refuses clearly, before anything changes on disk.
6. A one-time **Duplicates** list for pairs already created by the fault: same content, same Series, one of them never changed since. You choose. Nothing is removed automatically.

*Done when* the four cases in A1 are tests that pass, on one computer and on two, with the file's history intact.

### Step 4: one context

1. Make a Book's scope strict (`viewScope.ts`), with the Series' records asked for separately by the few places that need them.
2. **Write:** delete "All manuscripts", the switcher, the old home page and its menu items. A tab opens that Book's folder and restores its open files. Start from the shell's scope, not the last folder.
3. **Files:** follow the tab; delete its dropdown.
4. **Matter, Format, Canon:** delete their own book pickers. On the Series tab, Format asks you to choose a book instead of taking the first.
5. Delete `cadrel.project`. Opening a book from anywhere keeps the current tool.
6. Keep the Series header when visiting Market or My work, as the way back.
7. Refuse saves to a closed or different book in the main process.

*Done when* one test walks every tool, switches tabs, and finds nothing from the other book; and no page stores its own project.

### Step 5: Book details

On the Book's **Overview**, reached from any tool by clicking the book's name. It is the master for:

title · subtitle · author (picked from one Studio list) · series and number (from the tree) · release date · target length · language · blurb and keywords · cover · formats, each with ISBN, ASIN, price and published date

- **Project, Write folder and catalogue entry become one book.** Making a Book makes its catalogue entry. Existing ones are matched by their link in My Books, then by title, and you confirm any that are not certain.
- **Everything else reads it:** cover, title page, copyright page, EPUB, Preflight, Planner, Launch, My Books.
- **Format may override** the title, author, ISBN or description for one edition, in the same marked way as matter.
- **Working title:** a book can keep a different working title for its tab and folder. Only the real title is used in the finished book.
- **Preflight** checks the finished file against this record, so it finds a stale export, not two copies of your own typing.
- **Approving a cover in Art uses it.** Format shows "Approved cover, version 3" and can override it. A file from disk is added to Art first.
- **One place to export and style** (D1): Format for a book, design sets for a shared look. Write's Export button opens Format, and the older Export window goes.
- **Archiving** a book archives its catalogue entry.

**When two copies disagree** at upgrade, Cadrel never chooses silently. It lists the book with both values and you pick. Until you do, each screen keeps what it uses now.

*Done when*, for every fact: changing it at its master shows everywhere; no other screen can change it; an override is visible and can be removed.

### Step 6: one release date, one task list

1. Overview and Launch move the same date, with one preview of every task that shifts.
2. Launch's checklist fills the Planner's launch phase and does not repeat tasks already there. Books that already have both are shown the pairs to merge.
3. My Books' "published" date stays as what happened, per edition, and is filled in from the release date when the book is out.

*Done when* no step appears twice for a book, and moving the date in either place moves both.

### Step 7: look outside without saving there

1. One picker component, replacing the separate ones in Art, Cover, Editing, Files, outline and bible, tasks and references.
2. The read-only view from outside, built from *Check Reference*, able to sit beside the chapter you are writing.
3. *Copy here* and *Move here*, the second using step 8.
4. Ctrl+K.

*Done when* you can write in Book 2 with Book 1's chapter beside it, and no route saves into Book 1.

### Step 8: reorganise files and books

1. **Move files:** within a book, to another Book, Book to Series, Series to Book, to another Series. From Write's tree, Files and Overview, by menu or by dragging onto a tab. Several at once.
2. What travels with a file: history (step 3), review notes, export settings, manuscript and outline markers, goals, rewrite links.
3. A name clash offers keep both, or cancel. Never overwrite.
4. **Move a book** to another Series, make it standalone, or make a standalone book part of a Series. This also handles the ledgers, `series_id`, stage and numbering. A Series that has books can be *merged* into another, not nested inside a book.
5. **A preview first**, in plain words: what moves, what stays, who gains or loses access, what is checked out. Then Undo until the next change to those files.
6. The assistant gets the same move tools, with the same preview.

*Done when* moving a book away and back leaves its files, notes, tasks, ledgers and access as they were.

### Step 9: editing passes on the Edit page

A pass is started and closed on the Edit page, over the notes already there. Closing it closes the Planner's task. *Earlier passes* becomes read-only history. Any pass still open there can be finished or carried over.

*Done when* a developmental, line and copy edit can each be done from start to closed task without opening *Earlier passes*.

### Step 10: world, outline and comps

1. A character, place or rule has one entry in the series bible, and its sheet is the long description, opened from the entry. Existing sheets are offered for linking, never linked silently.
2. One chosen outline, automatic when there is only one. Others are listed as alternatives.
3. One saved list of comparable books. Briefs pick from it and keep the figures as they were on the day.

*Done when* writing a character sheet counts towards the cast task, and no comp is typed twice.

### Step 11: people and money

1. One list of people and pen names, in the Studio. Finance, Profile and books pick from it.
2. Finance's splits are the only royalty shares, and the assistant reads those.

Last of the large steps and the most careful, since it affects payments.

*Done when* every figure in Finance is the same before and after.

### Step 13: never lose work

Built in stage 1, with the shared parts, because it affects what people have written.

1. One saving component for text: saves as you type, keeps a local copy until it is stored, and finishes saving before a page, book tab or window closes. Used for premise, series arc, blurb, keywords, outline, briefs, notes, matter and Format.
2. If saving fails, or the file is checked out by someone else, the text stays on screen and in the local copy, and says so.
3. A naming dialog replaces the three `window.prompt` calls, and a check stops the call being used again.
4. *Undo* for cancelling a task, archiving, and closing or publishing a book. *Move to Published* first lists what is still open.

*Done when* a test types into every text box in the app, leaves by rail, book tab, *Studio* and closing the window, and finds every word on return.

### Step 23: right click works on text, and spelling can be corrected

1. **One menu for all text,** added once for every window and view, so new pages get it by themselves: suggestions first, then *Ignore*, *Add to dictionary*, Cut, Copy, Paste and Select all.
2. **Write's formatted editor uses the same menu.** *Add comment* and *Suggest a change* stay in it, below the suggestions. Right clicking no longer selects the paragraph; that happens only when one of those two is chosen. It is built as step 25's menu, not made separately first.
3. **A correction is an ordinary edit:** it can be undone, marks the chapter as changed, and is not offered in a locked chapter. Copy still is.
4. **It opens from the keyboard** (Shift+F10 or the menu key). *No suggestions* is said, not left blank.
5. No underlines in fields that are not prose: names of files and projects, links, codes, keys, search boxes.
6. It is the shared menu of step 15.

*Done when* a misspelled word can be corrected and undone in Write (formatted and Source) and in a Cadrel, Market, Finance and reader text field, tested in the real app with a real dictionary.

### Step 25: one right click menu in the manuscript

Everything you can do to text, in one menu. The floating bar that appears on selecting goes, so selecting text only selects it.

| Part | What it holds |
|---|---|
| Spelling | Suggestions, *Ignore*, *Add to dictionary* (only on a marked word) |
| A row of buttons | Bold, Italic, Strikethrough, Link, Clear formatting. The ones in use are shown pressed |
| Edit | Cut, Copy, Paste, Paste as plain text |
| Make this ▸ | Paragraph, Heading, Quote, List, then the book elements: Text messages, Stat sheet, System message, Notification, Letter, Handwritten note, Verse, Epigraph, Chapter subtitle, Part page, No indent |
| Align ▸ | Left, Centre, Right, Justify |
| Insert here ▸ | Scene break, Footnote, Picture…, Page break, Extra space, or an empty book element |
| Notes | *Add comment…*, *Suggest a change…* |

Right clicking inside an element puts its own actions first:

| Element | Added at the top |
|---|---|
| Any | *Change to ▸*, *Title ▸* (the six kinds that have one, below), *Turn back into ordinary text*, *Delete* |
| Text messages | *Add a message*, *Who sent this ▸* (the names used so far), *Swap sides* |
| Stat sheet | *Add a line*, *Add a section*, *Which character…* |
| Picture | *Choose from Art…*, *Describe the picture…*, *Size ▸* |

1. ***Make this* uses the words you selected,** never sample text. It takes the whole paragraphs the selection touches, or the one under the pointer if nothing is selected. A triple click means that one paragraph only.
2. **Each paragraph becomes a line.** For messages, "Name: words" is recognised; a line without a name is kept as it is and *Who sent this* is offered. For a stat sheet, lines without "Key: value" are kept too. **No word is ever dropped,** and *Turn back into ordinary text* gives the paragraphs back.
3. **Bold, italic and links survive** going in and out, and work inside elements that print them. Where one does not, such as the label side of a stat sheet, the button is grey and says why.
4. **Comments and suggestions stay on their words** through a change of kind.
5. **One list of actions for every route.** The rules for wrapping, retitling and unwrapping are the ones the assistant's tools already use. This menu, the *Insert* list and alignment at the top, "/" and the + use the same commands and names, so they cannot drift apart. The top *Insert* follows rule 1 when text is selected. "/" and Ctrl+B, I and the rest stay for the keyboard.
6. **Short enough to use:** submenus for the long lists, the last few elements used at the top of *Make this*, and nothing that does not apply. It works by keyboard (Shift+F10, arrows, letters) and stays inside the window.
7. Every action is one step of Undo. In a locked chapter only *Copy* and what the person may still do is shown.
8. **The Source view has the same menu,** writing the same marks and `:::` lines. On a phone, the docked bar stays and gets *Make this*.

**Titles**

Each kind has a usual title, and any one element can differ from it.

| *Title ▸* | What it does |
|---|---|
| *Use the usual title: "Messages"* | Follows the title set for this kind. This is how a new element starts |
| *Own title…* | A box to type it in, right there. It applies to this element only |
| *No title* | None here, even if the kind has one |
| *Change the usual title for text messages…* | Changes it for every one in the book that follows it, and says how many that is |

1. **The usual titles are set in Format's design,** beside that kind's border and colours, for the six kinds that print one. They can be shared across a series by a design set, and a book can override them, like the rest of the design.
2. **They start empty,** so existing books export exactly as they do now. A title already on an element stays as its own title.
3. **Changing the usual title changes every element that follows it,** because the element does not hold a copy. An element that must have no title needs its own mark in the file. Choose one that an older Cadrel does not print as words.
4. **The editor shows the title that will print,** fainter when it is the usual one. Clicking it opens the same choice.
5. Changing an element to another kind keeps its own title if the new kind has titles. If not, it says the title will be lost, and Undo brings it back.
6. The assistant sees which titles are usual and which are an element's own, and can set either.
7. eBook, print, Word and the previews all use the same title.

*Done when* every kind of element can be made from selected text, changed to another kind and turned back with the same words, from the mouse and the keyboard, in both views, selecting text opens nothing, and a usual title, an own title and no title each print correctly in eBook, print and Word. Exports of existing books are unchanged.

### Step 24: ground for the full checker

The author is building a full checker next. This step is the part it needs whatever it turns out to check, so that nothing in step 23 is thrown away.

1. **One place that finds problems, one that shows them.** The menu asks for "the problems at this word" and does not know who found them. Today the answer is the browser's spelling; the full checker takes its place without the menu changing. A problem has a place, a kind (spelling, grammar, style, consistency), a message and its suggestions.
2. **Only one set of underlines.** When the full checker is on for the manuscript, the browser's is switched off there, or every mistake is marked twice. It stays on for the small fields elsewhere.
3. **Underlines drawn by Cadrel** in the formatted editor, the way comments are, with a colour and a shape for each kind. They are never written into the manuscript. The Source view is a plain text box that cannot carry them, so the checker lists its problems beside it, or that box is replaced first.
4. **The dictionary belongs to the work** (H27): words for this book, for the series, or for the whole Studio, shared and synced with it. Names in the World pages count as known. The list can be seen and edited, and the style sheet reads the same words.
5. **The language is the book's own,** set once in Book details (step 5) with its region (US, UK, Australian, Canadian), and used by the checker, export and hyphenation.
6. **Dictionaries come with the app** for those four kinds of English (H28). Others are downloaded when chosen, and a failure is shown.
7. **Checking never slows typing or sends text anywhere unasked.** It runs in the background, on the paragraph that changed. Anything that needs an online service is off until it is turned on, and says what it sends.
8. **Settings:** on or off for the app and for a book, and which kinds to show.

What the full checker checks, and how, is its own piece of work and is planned here when it starts. It should send what it finds in a whole book to the Edit page (step 9), not to another list.

*Done when* a second, test-only checker can be plugged in and its problems appear, are corrected, ignored and added to the dictionary like spelling, and a word added on one computer is known on another.

### Step 26: reports always open as reports

1. **Find the data wherever it is in the file,** not only in the last chapter, and read it when it has been wrapped or holds unusual line breaks. Write it so that neither can happen again. Reports already broken this way open properly again, with nothing to redo.
2. **A report is for reading.** *Edit as Markdown* becomes *View as text*, read-only, under *More*. It lasts until you leave the report, and *Back to report* is a clear button at the top. Ctrl+Shift+M does the same and no more.
3. **If the data really is gone,** say so above the text and offer *Analyse again*, instead of showing the text as if that were the report.
4. **One way to show every report.** Text analysis, the Edit page's report and Preflight's use the same viewer, with *Save as PDF*, in Write, the Edit page, Develop's *Series files*, *Check Reference* and Files. In *Series files* a report has no *Edit*, *Use as series bible* or notes. The Edit page's report opens on the Edit page to be changed; in Write it is read-only, so nothing typed can be lost.
5. **Reports are not manuscripts.** They are listed under *Reports* for their book. They have no chapters, no word counts and no editing marks, and they are left out of exports, totals and the full checker (step 24). Existing ones are moved there by step 3's rules.
6. **Running it again updates it.** The analysis says when it was made and whether the manuscript has changed since, with *Analyse again*. Earlier ones are kept as versions, not as *Analysis 2* and *Analysis 3*.
7. The report follows the app's light or dark theme, and its contents list goes to each section.
8. **The small Markdown reader in Develop and Outline draws tables** and never prints hidden comments, so ordinary series files read properly too.

*Done when* a report opens drawn from every place it can be opened, after switching away and back, after restarting, after a chapter has been added to its file, and with an old report from before this step.

### Step 14: the frame

1. **Rail:** Inbox, Profile and Settings move out of the scrolling part and are always visible. Tools are grouped (Plan, Write, Produce, Publish) and shrink to icons with tooltips when short. If anything is still hidden, it shows.
2. **One header** for every tool, Write, Market and Finance included. Write's logo and title line go. Its menus become the app's, or move into its toolbar.
3. **Ctrl+K everywhere:** go to any series, book, page or file, or run an action. Ctrl+F searches the current page, Ctrl+comma opens Settings, F1 opens help and the list of shortcuts.
4. One name for each page, used in the rail, title and links.

*Done when* every page passes at 1280×720 with nothing out of reach.

### Step 15: one design system

1. In `packages/ui`: tokens (six text sizes, three corner sizes, one spacing scale) and components (Tabs, Dialog, Menu, Table, Field, Button, EmptyState, Message, DateText, Toolbar), with a page showing them all.
2. Correct the light colours at their source in the theme, so every page is fixed at once. People's own themes are kept, with a warning if text is hard to read.
3. Each page changes over once, in the stage that changes what it holds, and the rest in stage 8. The old styles are deleted as each goes.
4. **Kept that way by tests:** an accessibility check, a layout check at 1280×720 and screenshots of every page in both themes run on each change. New code may not add its own dialog, tabs, date format or system box.

*Done when* the accessibility check finds nothing serious on any page, and there is one implementation of each component.

### Step 16: page by page

Each page is done together with the step that changes what it holds, so no page is redrawn twice: Overview, Matter and Format in stage 4, Edit in 4, Write in 3 and 5, Files in 6, the rest in 8.

| Page | Becomes |
|---|---|
| Overview | One screen: where the book stands, the next three tasks, words, dates, cover. The rest moves to its own tool |
| Planner | One look for tabs and filters, readable late list, calendar and timeline fixed |
| Planning a book | If dates would already be past, says so first and offers to fit the time left or move the release |
| Home | One count of what is late, the same everywhere |
| Write, Format | Toolbars that fit; the preview gets the space |
| Edit | Opens the book's manuscript by itself. The name shows which book it is from |
| Matter, Format | Offers the book's draft with one button when none is set |
| People | A list, with one person's details beside it. Adding and testing access are separate actions |
| Files | The rules go behind **?**. Plain names for states |
| Settings | Sections down the side. The assistant, capture and connection details move to an *Advanced* part |

*Done when* each page meets the standard in section 4, checked with real screenshots before and after.

### Step 17: Cover Designer dragging, duplicating an asset

Built in 1.2.0. All of H11 is fixed and held by a test that uses a real mouse (`shell/test/coverDrag.test.ts`). *Duplicate…* copies the newest version, and its design if it has one, as a separate draft in the same Series or Book, with the licence but not the approvals, uses or comments.

### Step 21: repair, so the book's size reaches the cover

1. **Add `editionSpecs` to both lists** (H17). Tried and taken out again: with those two lines the size is saved on a server Studio and read back. The server's revision goes up, so each server Studio has to accept the upgrade the app offers. Until it has, the Cover Designer says so.
2. **One list, not two.** The app and the server use the same one, and a test fails if any part of the service is missing from it.
3. **The assistant's exports and page counts send their size too** (H18), through the same code as the Export button.
4. **Say what happened** (H19). The export result reads *Size sent to Art*, or why not: no permission, not reachable, the Studio needs its upgrade. The Cover Designer tells *nothing laid out yet* apart from *could not be read*, with *Try again*. A size that could not be sent is kept and sent later.
5. **Put a hardcover's spine in the right place** (H22), and save the binding with the cover. Check the hardcover board and paper figures against KDP's own templates: the code says they were written from memory.

Sizes from exports already made on a server Studio were never saved. Lay the book out once more after the upgrade.

*Done when* a book exported by the button and by the assistant, on a local Studio and on a server Studio, shows its size in the Cover Designer, and each failure shows its reason.

### Step 22: cover size straight from Format

1. **No export needed.** Whenever Format finishes a full layout of a print edition, it saves the pages, trim, paper and binding for that edition. A quick draft layout does not count.
2. **The preview is laid out exactly as the export is** (H20): the edition's own settings and large print's type included, using the same code for both. A test compares the two page counts for every kind of edition.
3. **Ask from the cover.** *Size from the book* lists this book's print editions from Format, even ones never laid out. *Use this size* lays the edition out in the background if there is no count, or if the manuscript or its format has changed since. It shows progress and can be cancelled. Other books are under *View all*.
4. **It is a real template** (H21). Back, spine, front, trim, bleed, safe margins and the barcode space are drawn from the numbers, with the same show, hide and strength controls as an imported one. Step 18 snaps to these parts. A KDP template can still be imported, and it says so if the two disagree.
5. **Start from either side.** *New cover* asks *From this book* or *Blank*. In Format, each print edition has *Create cover* or *Open cover*. An eBook cover can be copied into a wrap, landing on its front.
6. **It stays current.** An open cover learns of a new count without being reopened: "The book is now 340 pages, spine 0.850 in", with *Update the wrap*. It never resizes by itself. On updating, the front, spine and back move as three parts, so nothing is stretched.
7. **Say where the number came from:** the book, or stand-in text (*Estimate*), and when. An estimate never replaces a real count.
8. The eBook cover takes its size and shape from the store the edition is for.

*Done when*, starting from a book that has never been exported, a paperback, a hardcover and a large print cover can each be made at the right size from Art and from Format, and the later export has the same page count.

### Step 18: centre on the front, back and spine of a wrap

1. **Find the three parts by itself.** When a KDP template is imported, read the spine and trim edges from its own lines and colours. If the wrap was sized from the book (step 22), use those exact numbers and check the template against them. Show what was found, with the two lines still there to correct it. If the edges cannot be read, say so and ask for them to be marked, never guess silently.
2. **Each part snaps like an eBook cover.** The front and the back each get their own centre across and down, thirds, golden lines, edges and safe margin. The spine gets its centre and its own margins. An item uses the lines of the part it is mostly in, so the other parts' lines do not pull at it. The whole-wrap thirds and golden lines go.
3. **Centre means the centre you see on the printed book:** between the spine edge and the trim edge, leaving out the bleed that is cut off.
4. **Arrange works on a part.** *Align to* offers *Front*, *Spine*, *Back*, *Whole wrap* and *Each other*, and starts on the part the item is in. This replaces *Centre the selected layer on the spine*. The title block is laid out on the front.
5. The guides show the three parts by name, their safe margins, and the space KDP prints the barcode in on the back.
6. Artwork can still cross all three parts: a picture that fills the wrap snaps to the outer edges.

*Done when* an item dragged near the middle of the front, the back or the spine lands on that part's exact centre, tested with a real mouse on real KDP templates (PDF and PNG) at several page counts, and an eBook cover snaps as it does now.

### Step 19: select and delete art assets

1. **Select** in the Art list: a tick box on each row, *Select all*, Shift for a range, and a bar with the count and what can be done: *Delete*, *Export*, *Move* (with step 8).
2. **Delete**, also from an asset's own page, moves it to *Deleted* with *Undo*. A cover goes with its design and front picture. The pictures used in it stay, because other covers may use them.
3. **Ask first only when it matters.** One dialog for the whole selection, naming any that are approved, used somewhere (a listing, an edition, an ad), used in another design, a chosen concept, or checked out by someone.
4. ***Deleted* is a filter in the list,** with *Restore*, which brings back the versions, approvals, licence and uses. Nothing is destroyed for good (decision 3).
5. **Retire stays, with its own meaning:** the art was used and should not be used again. It gets a filter and can be undone, and its file is no longer offered as new.
6. Deleting needs the same permission as retiring. Assets you may not delete are left out of the selection, and it says so.

It uses step 3's removal, or the sync would bring the deleted files back.

*Done when* several assets are deleted and restored on two synced computers and come back exactly as they were.

Items inside a cover design can already be selected, several at once, and deleted with the Delete key or the *Delete* button.

### Step 20: right click menu for the items on a cover

Right click an item on the cover, or its row in *Layers*, and get the same menu. It picks the item first if it was not picked; if it is one of several, the menu acts on all of them.

| Group | Any item |
|---|---|
| Edit | Cut, Copy, Paste, Duplicate, Delete |
| Order | Bring to front, Bring forward, Send backward, Send to back |
| Place | Centre across, Centre up and down, Fill the cover. On a wrap, the same for *Front*, *Spine* and *Back* (step 18) |
| Look | Copy style, Paste style |
| Layer | Rename, Lock, Hide |

| Item | Added at the top |
|---|---|
| Words | Edit words, Darken behind this text |
| Picture | Swap picture…, Fit inside, Fill and crop, Flip |
| Shape | Change colour… |
| Several items | Align, Space evenly, Stack, Match width |
| Empty cover | Paste, Add words, Add a picture…, Select all, Show or hide the safe margin |

1. **Select layer** lists everything under the pointer, top first, so an item beneath another can be reached without hunting in the list. Locked items are in it, with *Unlock*.
2. **Copy and paste work between covers,** including from the eBook to the paperback, keeping the item's proportions. A picture copied from another program pastes in as a new picture, kept in the project's files.
3. Shortcuts are shown beside each action and work without the menu: Ctrl+X, C, V, D and A, Ctrl+] and Ctrl+[ for order, F2 to rename, Delete.
4. Short enough to read: what does not apply is left out, what cannot be done now is grey with the reason, and nothing is *only* in the menu. The menu opens from the keyboard too (Shift+F10 or the menu key), and stays inside the window.
5. Everything is one step of Undo.
6. It is the shared menu of step 15, so Files, Write's tree and the Art list open the same kind.

*Done when* every action works from the cover, the list and the keyboard, on one item and on several, tested with a real mouse.

### Step 12: tidy up

One vocabulary, stale instructions, unused code, UI-MODEL and FILES brought up to date, tests that hold the old behaviour rewritten. Also: the free text notes box becomes a pinned note (D4), and all templates are reached from one page (D5).

### Step 27: print PDFs that KDP accepts as they are

1. **The automatic inside margin is KDP's minimum plus 1/16 in,** set by *Extra inside margin* in Format's print settings (0 to 0.5). The preview and the export use the same figure. Books already saved get it too, unless their inside margin is set by hand.
2. **A side margin under KDP's minimum, or right on it, is a warning on the export,** with the figure KDP wants for that page count.
3. **No links in the print PDF.** The addresses are still printed. *Clickable web links in the PDF* keeps the web ones, for a PDF that is not going to KDP; links inside the book always go.
4. The assistant can set both (`extra_inside_margin`, `print_links`).

*Done when* no letter crosses KDP's line at the default settings, measured on the printed page, a PDF with footnotes and an *Also by* page has no links in it, and KDP's previewer shows neither message for the author's book.

## 6. Risks

| Risk | What we do |
|---|---|
| Moving loses work | The vault keeps every version. Copy, check, record the move, then remove the original. A move interrupted halfway is finished or reversed at next start |
| Computers on different versions share a Studio | An old app would bring a moved file back. Moves are refused until the server is upgraded, and older apps are told to update before syncing |
| Working offline | Moves wait for a connection in the first version, and say so |
| A Book tab feels too bare without the Series' files | The picker's *Series* section and the side-by-side view. Judge it after step 7 |
| Separating the master from Format's override, or unifying the checks, changes exported books | Compare exports before and after for every existing book layout |
| One large release hides a fault that small ones would have shown | Stage 0's exports, Studios and pictures are compared at every stage. Each stage is its own commit, so a fault can be traced and a stage taken out. The author tries it on a copy before release |
| Step 4 breaks habits and tests | It removes the old way in one release instead of leaving both |
| A wrong match joins two different books in step 5 | Match by existing link first. Anything uncertain is confirmed by you |

## 7. Decisions, to overrule if wrong

| # | Decision | From |
|---|---|---|
| 1 | A Book tab hides the Series' own files; they are one click or one picker section away | **Approved by the author, 26 Dec 2026** |
| 2 | The sidebar's Matter page is the master, switched by the tab at the top. Format shows it and can only override it | **The author, 25 Dec 2026** |
| 3 | Deleted files stay restorable. There is no permanent delete in this plan | **Approved by the author, 26 Dec 2026** |
| 4 | Step 3 must come before anything that moves files (step 8). Now in stage 2, with the rest of the server's changes | **Approved by the author, 26 Dec 2026** |
| 5 | The Book details card is on the Overview, and the tree is master for series and order | **Approved by the author, 26 Dec 2026** |
| 6 | Finance's splits, not the Studio's share records, are the master for royalties | **Approved by the author, 26 Dec 2026** |
| 7 | One plan, kept in this file and added to | **The author, 25 Dec 2026** |
| 8 | The app must be clean and professional, at the level of enterprise software | **The author, 25 Dec 2026** |
| 9 | Text saves by itself. *Save* stays only where saving publishes something or affects others | **Approved by the author, 26 Dec 2026** |
| 10 | Step 13 and the shared parts of the design system (15) go first, before any page is redrawn (16) | **Approved by the author, 26 Dec 2026** |
| 11 | On a wrap, the front and the back are measured from the spine to the trim edge, not to the bleed | **Approved by the author, 26 Dec 2026** |
| 12 | Deleting an asset keeps the pictures it was made from | **Approved by the author, 26 Dec 2026** |
| 13 | Format is the master for a print cover's size. An export is not needed to use it | **The author, 25 Dec 2026** |
| 14 | A cover offers the new size when the book changes, and never resizes by itself | **Approved by the author, 26 Dec 2026** |
| 15 | Text is underlined by one checker at a time. The browser's spelling is a stopgap in the manuscript until the full checker replaces it | **Approved by the author, 26 Dec 2026** |
| 16 | Words are kept with the book, series or Studio, not with the computer | **Approved by the author, 26 Dec 2026** |
| 17 | Formatting, book elements, spelling and comments share one right click menu in the manuscript. The bar that pops up on selecting goes | **The author, 25 Dec 2026** |
| 18 | The top bar, "/" and the + stay as other ways to the same actions | **Approved by the author, 26 Dec 2026** |
| 19 | Element titles are set for each kind, and can be changed on each element from the right click menu | **The author, 25 Dec 2026** |
| 20 | An element follows its kind's title rather than taking a copy, so changing it once changes them all | **Approved by the author, 26 Dec 2026** |
| 21 | Reports are read, not edited. What an editor writes goes in on the Edit page | Agreed, 25 Dec 2026 |
| 22 | The whole plan is built in one run, in nine stages, and released once | **The author, 26 Dec 2026** (one run); one release is proposed |
| 23 | The server and its database change once for all of it | **Approved by the author, 26 Dec 2026** |
| 24 | Inside Cadrel, Write keeps its menus and the open file's name in one slim row under the header, rather than moving each menu into the app | Decided in the build (rule: no second place for one thing, and nothing lost) |
| 25 | An element with no title, where its kind has a usual one, is written `::: texts {none}`. An older Cadrel would print those characters as a title | Decided in the build: every mark that can follow the element's name is printed by an older app |
| 26 | The Series’ pages are kept as a saved set named after the Series. A Book takes the front or back set only when told to; after that, each page can be the Book’s own and go back, page by page. So a change on the Series tab reaches the Books that took its pages, not every Book | Decided in the build (stop rule: nobody’s pages change without being asked) |
| 27 | Replaced by 30 | |
| 28 | *Swap sides* was first left out. It is now in the menu, as step 25 says | Reversed in the build |
| 29 | Replaced by 31 | |
| 30 | The computer’s own spelling checker is used where it knows the book’s language. Dictionaries that come with the app stand in where it does not | Decided in the build |
| 31 | Finance, Profile and books offer the same names. Finance keeps its own records and ids, which are not merged | Decided in the build (stop rule: a payment figure could change) |
| 32 | A series with one Book so far keeps showing its tabs. Only a standalone book, named as its series is, has none | Decided in the build (rule: nothing lost) |
| 33 | From a KDP template only the spine is read; the other edges are drawn from the book’s own numbers | Decided in the build |
| 34 | The automatic inside margin adds 1/16 in to KDP's figure: four times the furthest a letter was measured past its line. A book may gain a few pages, and its cover then needs the new size | Decided in the build |

## 8. Not yet looked at

- The app on Windows, with a shared Studio and several people, and with real books, sales and Market data. The demo had none of these.
- In use: the Cover Designer beyond dragging and resizing (H11), the reader view, exports, the check-in and assistant flows, and Market and Finance with data in them.
- Speed with a large library.
- The phone app (`write-mobile`) and the reader, for the same two causes.
- Whether changing the Overview's date also shifts Launch's tasks, which belong to the same project. Check before step 6.

## 9. Log

| Date | Change |
|---|---|
| 25 Dec 2026 | Navigation and structure audit; front and back matter design; one-master audit. Merged into this plan, with new IDs and one order of work. Added C8 |
| 25 Dec 2026 | Ran the app and audited it against enterprise standards. Added findings E to H, *The standard*, steps 13 to 16 and a fifth rule |
| 25 Dec 2026 | Added H11, H12 and step 17, asked for by the author, and built them |
| 25 Dec 2026 | Added H13 to H15 and steps 18 and 19, asked for by the author: centring on each part of a wrap, and selecting and deleting art assets |
| 25 Dec 2026 | Added H16 and step 20, asked for by the author: a right click menu for the items on a cover |
| 25 Dec 2026 | Added H17 to H23, steps 21 and 22, and decisions 13 and 14, reported by the author: a cover could not take its size from an export or from Format. Cause found by running it. Put H16 back in its own table |
| 25 Dec 2026 | Added H24 to H28, steps 23 and 24, and decisions 15 and 16, reported by the author: spelling is underlined but cannot be corrected. Reproduced in the real app. Grammarly was not looked into: the author is removing it. Step 24 prepares for the full checker the author is building next |
| 25 Dec 2026 | Added H29 to H31, step 25, and decisions 17 and 18, asked for by the author: one right click menu for formatting, book elements, spelling and comments. Run in the real app |
| 25 Dec 2026 | Added H32, titles in step 25, and decisions 19 and 20, asked for by the author. Corrected step 25: bold does print in a stat sheet's values |
| 25 Dec 2026 | Added H33 to H36, step 26 and decision 21, reported by the author: text analysis showing as raw Markdown. No change in the code explains it; four ways it happens were found, three of them by running the app |
| 25 Dec 2026 | Added H37 and extended step 26: the author's report was in the series folders, and *Series files* in Develop shows any report as plain text. Decision 21 agreed |
| 26 Dec 2026 | Reordered into nine stages for one run, asked for by the author. One server change instead of up to ten, removals before restyling, stopgaps taken out of the steps. Added decisions 22 and 23. No finding or step was dropped |
| 26 Dec 2026 | Added section 10, a checklist for the author covering every step |
| 26 Dec 2026 | The author approved the plan and its decisions and started the full build |
| 26 Dec 2026 | Built in one run: see *What this build holds* in section 10. Steps 7, 9, 10, 11, 12, 16, 19 and 24 were not started, and several others are built in part. Version 1.3.0 |
| 26 Dec 2026 | Second run: steps 19 and 9 built; steps 24, 10, 16, 20, 21 and 25 extended. Steps 7, 11 and 12 are not started |
| 26 Dec 2026 | Third run, asked for by the author to complete the plan: steps 7, 8, 11, 22, 25, 2, 5, 10, 16, 18, 19, 20 and 26 extended. Added decisions 26 to 29. Step 12 is not started |
| 26 Dec 2026 | Fourth run, asked for by the author to build all that was left: every step is built. Added decisions 30 to 33. A full test run found an empty test file and a Market app test that had been out of date since before this build; both are put right |
| 26 Dec 2026 | The author set the number: everything is 1.2.0, not 1.3.0, and is released from `dev` only, as a pre-release |
| 27 Dec 2026 | Added H38, H39, step 27 and decision 34, reported by the author from KDP's print previewer, and built them. The faults were reproduced with a made-up book, not the author's own file |

## 10. Your checklist

What to try by hand for each change, so nothing has to be remembered. Each part says where the change came from, then what to do and **what you should see**. The step number leads to the detail in section 5.

- **Before you start:** make a backup, and use a **copy** of a real Studio. Write down a few Finance totals and keep an export of a finished book, to compare.
- **When:** a stage can be checked once its steps are *Done* in section 2, or all of it with the installer at the end.
- **If something is wrong:** say the step number and what you saw, such as "step 25, the third one, it dropped a line". It is written here as a finding.
- Ticks are yours. The automatic tests are separate, and what they could not cover is listed here when a stage ends.

### What this build holds (1.2.0)

**Every step is built.** Where the build differs from the description, it is here:

| Difference | What you will see |
|---|---|
| Series matter pages (decision 26) | A book shows them once you choose the Series’ set on its Matter page |
| People (decision 31) | The same names are offered everywhere. Finance’s own records are as they were |
| Moving from Write | *Move to another Book or Series* in the tree’s menu. Dragging onto a tab works from Files |
| KDP templates (decision 33) | The spine is read from a template. The other edges come from the book’s own numbers |

**Not tried at all:** Windows, a Studio kept on a server, two computers at once through the real app, a real KDP template (paperback or hardcover), and the installer itself.

### Built first

**Dragging, resizing and duplicating** (step 17)  
**You asked:** duplicate an art asset, and find out why dragging and resizing sometimes stops.

- [ ] Open a cover with a picture bigger than the cover. Drag it, then resize it by a corner. **Both work every time.**
- [ ] Drag something small and thin, such as a line. **It moves; it does not resize.**
- [ ] Pick a layer in the list that sits under a bigger one, then drag it on the cover. **The picked one moves.**
- [ ] In Art, choose *Duplicate…* on a cover. **You get a separate draft. Changing it leaves the first one alone.**

### Stage 1: shared parts

**Never lose work** (step 13)  
**Found in the audit:** text you typed vanished when you clicked away.

- [ ] Type in Premise, a brief, a note, the blurb and Matter. Each time, click another tool or book tab straight away and come back. **Every word is there.**
- [ ] Type something and close Cadrel at once. Open it again. **It is there.**
- [ ] Copy a role, copy a workflow and rename a format profile. **Each asks for a name and does it.**
- [ ] Cancel a task and archive a book. **Both offer *Undo*, and it works.**
- [ ] Move a book with open tasks to Published. **It lists what is still open first.**

**One look** (step 15)  
**You asked:** a clean, professional app at the level of enterprise software.

- [ ] Look at the tabs in Planner, Develop, Launch and Art. **You can see at a glance which one you are on.**
- [ ] Read the small grey text in the light theme. **It is comfortable to read.**
- [ ] Open a few dialogs and press Tab, then Esc. **Tab stays in the dialog, Esc closes it.**
- [ ] Compare dates on Overview, Planner and Launch. **They are written the same way.**

### Stage 2: files and the server

**Renames, moves and deletes that stick** (step 3)  
**Found in the audit:** renamed or deleted files came back after a sync.

- [ ] Rename a file in Write and press *Sync now*. **There is one file, with the new name and its old history.**
- [ ] Delete a file and sync. **It stays gone, and can be restored.**
- [ ] Do both with a second computer on the same Studio. **It ends up the same.**
- [ ] Open *Duplicates*. **It lists old pairs and removes nothing until you choose.**
- [ ] If your Studio is on a server, accept the upgrade. **You are asked once, and everything is still there.**

### Stage 3: finding your way around

**One context** (step 4)  
**You asked:** open a Series, move between its books with the top tabs, and have everything follow. The project switcher was still in Write.

- [ ] Open a Series and click each book tab while in Write, Matter, Format, Files, Notes, Art and Planner. **You only ever see that book's things, and you stay in the same tool.**
- [ ] Look for the project switcher in Write, and for book pickers in Matter, Format and Files. **They are gone.**
- [ ] Open two chapters in Book 1, go to Book 2, then come back. **Your chapters are open where you left them.**
- [ ] Leave unsaved work and change tab. **You are asked first, and Cancel keeps you where you were.**

**The frame** (step 14)  
**Found in the audit:** Settings and Inbox were cut off, and Write looked like an app inside the app.

- [ ] Make the window small. **Inbox, Profile and Settings can still be reached.**
- [ ] Open Write, Market and Finance. **All have the same top as every other page.**
- [ ] Press Ctrl+K on any page and type a book's name. **It takes you there.** Try Ctrl+F, Ctrl+comma and F1 too.

### Stage 4: the book

**Book details** (step 5)  
**You asked:** find everything with no master, or several places to edit it.

- [ ] Change a book's title on its Overview. Look at the cover, the title page, Format, Preflight and My Books. **All show the new title.**
- [ ] Do the same for the author, ISBN and book number. **Same result.**
- [ ] Try to change the title anywhere else. **It is shown there, or marked as an override you can remove.**
- [ ] Approve an eBook cover in Art and open Format. **It is already using it.**
- [ ] Press *Export* in Write. **It opens Format.**
- [ ] If you are shown books whose details disagree, check them. **Nothing was chosen for you.**

**Front and back matter** (step 2)  
**You asked:** the sidebar's Matter page is the master, switched by the book tab. The Format step only overrides it.

- [ ] On the Series tab, write an About page. On a book's Matter, choose the Series' set for back matter. **It appears, marked *From the Series*.**
- [ ] Type a change into that page on one book. **Only that book changes. *Go back to the Series’* undoes it.**
- [ ] Open Format's *Front* and *Back* steps. **They show the master and cannot be typed in until you choose *Override for this export*.**
- [ ] Override a page for Kindle, export, then look at Matter. **The override is only in the Kindle file. Matter has not changed.**
- [ ] Check Planner, Launch and Preflight for a book with an About page. **None says it is missing.**
- [ ] Export a finished book and compare it with an export from before. **The matter is the same.**

**Tasks and goals that agree** (step 1)  
**Found in the audit:** finished work was not counted.

- [ ] Set a word goal in Write. **Home, Overview, Planner and My Books show it.**
- [ ] Write a premise and a series arc. **Their tasks close.**
- [ ] Start a book with an empty manuscript. **"Start the manuscript" stays open until there are words in it.**
- [ ] Run Preflight on a book in a series. **It no longer says the EPUB does not name the series.**

**One release date, one task list** (step 6)  
**Found in the audit:** Overview and Launch kept separate dates.

- [ ] Move the release date on the Overview, then look at Launch. Then the other way round. **Both move, and you see which tasks shift first.**
- [ ] Read the task list of a book with a launch plan. **Nothing is in it twice.**

**Editing passes** (step 9)  
**Found in the audit:** tasks closed only from the old *Earlier passes* tab.

- [ ] Start and close a line edit on the Edit page. **The Planner's line edit task closes.**
- [ ] Open *Earlier passes*. **Your old passes are there to read.**

**World, outline and comps** (step 10)  
**Found in the audit:** the same things were entered twice.

- [ ] Write a character sheet. **It counts towards the cast task and opens from the series bible.**
- [ ] Save a comparable book from Market, then make a marketing brief. **You can pick it instead of typing it.**

### Stage 5: the text

**One right click menu, with element titles** (step 25)  
**You asked:** formatting, text messages, character sheets and the rest in one right click menu, with titles set for each type and changeable on each one.

- [ ] Select some text in Write. **No bar pops up.**
- [ ] Right click it. **One menu has spelling, formatting, *Make this*, *Insert here* and comments.**
- [ ] Select three paragraphs and make them text messages. **Your own words are used, one message each.** Try a stat sheet, a letter and a system message.
- [ ] Right click inside one and choose *Turn back into ordinary text*. **Every word is still there.**
- [ ] Set the usual title for text messages in Format. **Every one that follows it changes.**
- [ ] Give one its own title and another *No title*. Export to eBook and print. **All three print correctly.**
- [ ] Press Ctrl+Z after each. **One press undoes one action.**

**Spelling** (step 23)  
**You asked:** red squiggles, but nothing on right click.

- [ ] Right click a misspelled word in Write, in Source view, and in a Cadrel, Market and Finance text box. **Suggestions appear. Choosing one replaces the word.**
- [ ] Do it once with Grammarly uninstalled. **It still works.**

**Ready for your full checker** (step 24)  
**You asked:** keep in mind the full checker comes next.

- [ ] Add a character's name to the dictionary. **It is no longer underlined in that series, here or on another computer.**
- [ ] Set a book to UK English. **"colour" is fine there, and "color" is not.**
- [ ] Turn off the internet and start Cadrel. **Spelling still works.**

**Reports** (step 26)  
**You asked:** the text analysis showed as raw Markdown. Reports are read only.

- [ ] In Develop, *Series files*, open the Oathbinder 1 report you noticed. **It shows cards and charts, not `#` and `|`.**
- [ ] Open it from Write, Files and *Check Reference* too. **It looks the same.**
- [ ] Choose *View as text*, go to another file and come back. **The drawn report is back.**
- [ ] Try to type in it. **You cannot.**
- [ ] Look at the chapter list and word totals. **Reports are not counted as manuscripts.**
- [ ] Open a character sheet with a table in *Series files*. **The table is drawn.**

### Stage 6: looking and moving

**Look outside without saving there** (step 7)  
**You asked:** open things from another book, but not save into it.

- [ ] In Book 2, open a chapter of Book 1 beside your own. **A bar says it is from Book 1 and read only.**
- [ ] Try to type or save in it. **You cannot. *Copy here* puts a copy in Book 2.**
- [ ] Open any picker. **This book is first, then the Series, then *View all*.**

**Reorganise files and books** (step 8)  
**You asked:** move files between projects, books and the Series.

- [ ] Drag a file onto another book's tab, then move one from a book to the Series and back. **You see what will move first, and its history and notes go with it.**
- [ ] Move a file where one has the same name. **It never overwrites.**
- [ ] On a copy of your Studio, move a whole book to another Series and undo it. **Everything is as it was.**

### Stage 7: covers

**Book size reaches the cover** (step 21)  
**You asked:** the cover size could not be pulled from an export.

- [ ] Export a paperback, then open its cover. **Its pages, trim and spine are there.** Do this on your real Studio, since the fault was only on Studios kept on a server.
- [ ] Compare a hardcover wrap with KDP's own template. **The spine is in the same place.**

**Cover size straight from Format** (step 22)  
**You asked:** use the format tool without having to export.

- [ ] Take a book you have never exported. In Art, choose *New cover*, *From this book*, paperback. **The wrap is the right size, with back, spine and front marked.**
- [ ] Add several chapters. **The open cover offers the new size and does not change by itself.**
- [ ] Compare the page count in the print preview with the exported PDF, large print included. **They match.**

**Centre on front, back and spine** (step 18)  
**You asked:** use the KDP template to find the centre of each part, with the same snaps as the eBook.

- [ ] Import a KDP template. **It finds the spine by itself.**
- [ ] Drag a title near the middle of the front, then the back, then the spine. **It snaps to the centre of each.**
- [ ] Use *Align to* with *Front*, *Spine* and *Back*. **It centres on that part.**

**Right click on a cover** (step 20)  
**You asked:** a useful right click menu for the items inside an art asset.

- [ ] Right click words, a picture, a shape, several items and an empty spot. **Each shows what is useful for it.**
- [ ] Copy an item from the eBook cover into the paperback. **It keeps its shape.**
- [ ] Right click where items overlap and use *Select layer*. **You can reach the one underneath.**

**Select and delete art assets** (step 19)  
**You asked:** select and delete items in art assets.

- [ ] Tick several assets and delete them. **They go together, and *Undo* brings them back.**
- [ ] Delete one that a book uses. **It warns you and names the book.**
- [ ] Show *Deleted* and restore one. **Its versions and approval are back.**

### Stage 8: the other pages

**Page by page** (step 16)  
**You asked:** look for anything that does not work the way it should.

- [ ] Open every page at your usual window size. **Nothing is cut off, squashed or wrapped onto extra rows.**
- [ ] Open the Overview. **It fits on about one screen.**
- [ ] Plan a book with a release date that is too soon. **It says so before making the plan.**
- [ ] Compare the late counts on Home. **They agree.**
- [ ] Look for words only a programmer would use. **There are none outside *Advanced*.**

**People and money** (step 11)  
**Found in the audit:** royalty shares and people were kept twice.

- [ ] Write down a few Finance totals **before you upgrade**, and compare them after. **They are exactly the same.**
- [ ] Ask the assistant who is owed what on a shared book. **It matches Finance's splits.**
- [ ] Add a co-author to a book. **The names offered are the ones Finance and your Profile know.**

### Stage 9: finish

**Tidy up** (step 12)  
**Found in the audit:** leftovers from older versions.

- [ ] Find the free text notes you kept on a project. **They are now a pinned note, with nothing missing.**
- [ ] Open *Templates*. **Every kind is there, and it says which one a new book uses.**
- [ ] Open your oldest and your busiest Series. **Everything you expect is there.**

### After 1.2.0

**Print PDFs that KDP accepts** (step 27)  
**You asked:** KDP's previewer found text just outside the margin, and non-printable markup.

- [ ] Export *Oathbinder*'s paperback again and upload it to KDP. **The previewer shows no margin errors and no "non-printable markup".**
- [ ] Look at the page count. **If it changed, the cover says it needs the new size.**
- [ ] In Format's print settings, open the further settings and change *Extra inside margin*. **The preview's inside margin moves.**
- [ ] Set the inside margin by hand to 0.5 on a book of over 300 pages and export. **It warns you, and says what KDP wants.**
