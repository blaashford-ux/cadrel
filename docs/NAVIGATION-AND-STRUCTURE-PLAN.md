# Navigation and structure: audit and plan

**Status: proposed (25 Dec 2026). Nothing here is built.** Audited at release 1.1.14. Read with [OVERHAUL-PLAN.md](OVERHAUL-PLAN.md), whose rule "the Series is the workspace" this finishes, and [UI-MODEL.md](UI-MODEL.md), which it changes (section 3).

How it was checked: by reading the code, plus one reproduction for finding 1. The app itself was not run. Paths are under `packages/`.

## 1. In short

The Series workspace was added on top of the old app as a **filter**. The old app is still underneath it, with its own idea of what is open. That one cause explains most of the friction. Four things need to become true:

1. **One context.** The Series you opened and the tab you are on decide everything on screen. No page keeps its own.
2. **Outside is for looking.** Anything from another book opens read-only, with *Copy here* and *Move here*.
3. **One answer per question.** "Does this book have an About the author page?" is worked out in one place, and every page asks it.
4. **Moving is a real operation.** A file or a book moves with its history, notes and settings.

The audit also found a fault to fix before any of that: **renaming, moving or deleting a file that has been checked in does not stick** (finding 1).

## 2. What is wrong

### 1. Renames, moves and deletes are undone by the sync (fault, reproduced)

The vault knows a file by its path and has no rename, move or delete (`VAULT_STORE_METHODS`, `kernel/src/vaultStore.ts:47`). Write renames and deletes on disk without telling it (`write/electron/module.ts:561`, `:567`). The next full sync sees a file missing and fetches it back (`shell/src/main/projectSync.ts`, `pass`, the `not-local` case).

Run against the real sync and vault code, after checking in `A/x.md`:

| Done on disk | After the next sync |
|---|---|
| Move `A/x.md` to `B/x.md` | Both exist. `B/x.md` is a new file at version 1, without the old one's history |
| Rename `A/x.md` to `A/y.md` | Both exist, the same way |
| Delete `A/x.md` | It is back |
| Rename the whole folder `A` to `C` | `A` is back with its files; `C`'s are all new files |

The last row is what renaming a Series or Book does (`shell/src/main/manage.ts:195`): the tree link is updated, the vault is not. The Studio's records of the old file (its card, references, art and cover records) stay with the old copy. This may be behind some of the "which one is the real one" confusion.

### 2. Write still runs on the old project model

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

### 3. Pages disagree about what you are looking at

There are at least **seven** separate selections: the shell's scope; `cadrel.project` (`shell/src/renderer/App.tsx:62`); Write's last project; Write's "All manuscripts"; Files' own project (`Files.tsx:66`); the book picker in Matter and Format; the book select in Canon's continuity check (`Canon.tsx:338`).

- **Files ignores the Series and the tab.** It lists the whole Studio, narrowed by its own remembered dropdown.
- **A Book tab is not only that book.** `inViewScope` adds the Series' own records everywhere it is used: Notes, Planner, My Books, Write.
- **Matter and Format can edit a different book from the one in the header**, through their own picker (`write/src/renderer/BookPages.tsx`). On the Series tab, Format quietly takes the first book.
- **Art, Preflight and Launch** show one project at a time and handle the tab properly, but choosing art or files from elsewhere is not possible: Art offers only files inside the current project (`shell/src/main/art.ts`, `candidates`).
- Opening a book from a list always lands on Overview, so you lose the tool you were in (`shell/src/renderer/App.tsx:110-119`).
- Opening Market or My work from a Series drops the Series header with no obvious way back.

### 4. Front and back matter: many places to define it, several opinions on whether it exists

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

### 5. Reorganising is barely possible

- **Files:** no way to move one to another book, or between Series and Book, anywhere in the app. Even inside one folder Write can rename but not move.
- **Books:** "Move to" exists, but only outside a Series, under *Manage series* (`shell/src/renderer/Projects.tsx:337`). It changes the tree and nothing else (`kernel/src/projects.ts:250`). Left behind or left wrong:
  - the Series' LitRPG and timeline ledgers, which are kept in the old Series' folder by book;
  - the catalogue's `series_id`, which is separate from the tree;
  - stage and workflow, when a Series becomes a Book or the reverse;
  - the books of a Series moved under another Series, which end up inside a book with no tab;
  - who can see it, since access can follow the Series. Nothing warns you.
- **The assistant** has no move tools either.

### 6. Leftovers

- *Project*, *Series*, *Book*, *Subproject* and *Manuscript folder* are used for the same things.
- Instructions refer to controls that no longer exist, such as the "Project | All switch" (`shell/src/renderer/Associations.tsx:80`).
- `setMode` in `PageScope.tsx` does nothing.

## 3. How it should work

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

## 4. The plan

Each phase can be released by itself. Order matters: moving needs phase 1, and the shared picker needs phase 2.

### Phase 1: make renames, moves and deletes stick

1. Vault methods `move` and `remove`, for one file or a whole folder in one transaction. A move changes the path and the project and keeps the file's id, so its history, card, references and art and cover records follow without being touched. A remove marks the file deleted and keeps its versions, so it can be restored.
2. Refuse when someone else has a file checked out, naming them. Need write access at **both** ends. Record it in the audit log.
3. Write's rename and delete, documents' rename, and Series and Book rename all go through these.
4. The sync applies moves and removals made on other computers. A tracked file that disappears outside Cadrel is listed as *Missing: restore or remove*, not silently fetched back. A computer that never had the file still fetches it.
5. Server revision and database step. An older server refuses clearly, before anything changes on disk.
6. A one-time **Duplicates** list for pairs already created by the fault: same content, same Series, one of them never changed since. You choose. Nothing is removed automatically.

*Done when* the four cases in finding 1 are tests that pass, on one computer and on two, with the file's history intact.

### Phase 2: one context

1. Make a Book's scope strict (`viewScope.ts`), with the Series' records asked for separately by the few places that need them.
2. **Write:** delete "All manuscripts", the switcher, the old home page and its menu items. A tab opens that Book's folder and restores its open files. Start from the shell's scope, not the last folder.
3. **Files:** follow the tab; delete its dropdown.
4. **Matter, Format, Canon:** delete their own book pickers. On the Series tab, Format asks you to choose a book instead of taking the first.
5. Delete `cadrel.project`. Opening a book from anywhere keeps the current tool.
6. Keep the Series header when visiting Market or My work, as the way back.
7. Refuse saves to a closed or different book in the main process.

*Done when* one test walks every tool, switches tabs, and finds nothing from the other book; and no page stores its own project.

### Phase 3: look outside without saving there

1. One picker component, replacing the separate ones in Art, Cover, Editing, Files, outline and bible, tasks and references.
2. The read-only view from outside, built from *Check Reference*, able to sit beside the chapter you are writing.
3. *Copy here* in this phase, *Move here* with phase 5.
4. Ctrl+K.

*Done when* you can write in Book 2 with Book 1's chapter beside it, and no route saves into Book 1.

### Phase 4: one answer on front and back matter

1. **One resolver** that gives, for each page (title, copyright, dedication, About, Also by, links and so on): present or not, where it comes from (this book, matter set, Series, app default, or a chapter in the manuscript) and what it says. One shared list of heading words, which you can add to.
2. Format's review, Preflight, the Studio's checks, export, the Planner task and the Launch items all use it. The Planner task gets a completion rule. The finished EPUB is still checked, against what the resolver expected, so a page lost in export is still caught.
3. **The sidebar's Matter page is the master**, and the only place matter is written. It follows the tab at the top, with *Front matter* and *Back matter* inside. The full design is in 4.1.
4. A chapter can be marked "this is the About page", for when the title doesn't say so.
5. If a book has one obvious manuscript, use it and say so. Ask only when there are several.
6. Blurb, keywords, premise and series arc can point at any file, as the bible and outline can.

*Done when* the tests in 4.1 pass, and a page made in any supported way is reported the same by all six checks. Existing books export the same as before, tested by comparing files.

#### 4.1 The master and the override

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

This part can be built before phase 1: it does not move files, and needs only the tab-following part of phase 2 for these two pages.

### Phase 5: reorganise

1. **Move files:** within a book, to another Book, Book to Series, Series to Book, to another Series. From Write's tree, Files and Overview, by menu or by dragging onto a tab. Several at once.
2. What travels with a file: history (phase 1), review notes, export settings, manuscript and outline markers, goals, rewrite links.
3. A name clash offers keep both, or cancel. Never overwrite.
4. **Move a book** to another Series, make it standalone, or make a standalone book part of a Series. This also handles the ledgers, `series_id`, stage and numbering. A Series that has books can be *merged* into another, not nested inside a book.
5. **A preview first**, in plain words: what moves, what stays, who gains or loses access, what is checked out. Then Undo until the next change to those files.
6. The assistant gets the same move tools, with the same preview.

*Done when* moving a book away and back leaves its files, notes, tasks, ledgers and access as they were.

### Phase 6: tidy up

One vocabulary, stale instructions, unused code, UI-MODEL and FILES brought up to date, tests that hold the old behaviour rewritten.

## 5. Risks

| Risk | What we do |
|---|---|
| Moving loses work | The vault keeps every version. Copy, check, record the move, then remove the original. A move interrupted halfway is finished or reversed at next start |
| Computers on different versions share a Studio | An old app would bring a moved file back. Moves are refused until the server is upgraded, and older apps are told to update before syncing |
| Working offline | Moves wait for a connection in the first version, and say so |
| A Book tab feels too bare without the Series' files | The picker's *Series* section and the side-by-side view. Judge it after phase 3 |
| Separating the master from Format's override, or unifying the checks, changes exported books | Compare exports before and after for every existing book layout |
| Phase 2 breaks habits and tests | It removes the old way in one release instead of leaving both |

## 6. Decisions taken here, to overrule if wrong

1. A Book tab hides the Series' own files; they are one click or one picker section away.
2. The sidebar's Matter page is the master. Format shows it and can override it for the files it makes (4.1). *Asked for by the author, 25 Dec 2026.*
3. Deleted files stay restorable. There is no permanent delete in this plan.
4. Phase 1 comes first even though it is the least visible, because reorganising on top of finding 1 would multiply duplicates.
