# Cadrel overhaul: one Series, one pipeline, less to manage

**Status: agreed (12 Dec 2026), with the decisions in section 12. Steps 1 to 7 are built; see the "as built" notes under section 10. Stages now follow phases and the Workflow Builder is under the production template (the last note there).** Read with [UI-MODEL.md](UI-MODEL.md) (scope, and the frame as it is today), [PERMISSIONS.md](PERMISSIONS.md), [STUDIOS.md](STUDIOS.md) and [PLAN.md](PLAN.md).

## 1. What is wrong today

The parts are mostly built. The trouble is how they're put together. Cadrel grew one milestone at a time (Editorial, Canon, Art, Preflight, Launch, Market and Finance), and each milestone added its own page to the rail. So the app is laid out by **department**. It isn't laid out by **the job you're doing**.

| Symptom | Cause in the code |
|---|---|
| 20 destinations in the rail (Home, My Books, Dashboard, Planner, Editing, Canon, Art, Preflight, Launch, Projects, Files, Notes, Write, Read, Market, Finance, Extensions, People, Admin, Settings) | `Rail.tsx`: each milestone added a page |
| It's not clear what to do next on a book | Stage is a label you move by hand (`workflow.ts`: Planning → Drafting → Revising → Editing → Published). Nothing links a stage to the work that finishes it |
| Tools don't feel like they belong to the project | Scope arrived late (UI-MODEL Phase 1–5) and was **retro-fitted** as a filter and a per-page *Project / Everything* toggle. Every page still starts from "the whole Studio" |
| Easy to drift into another project | The scope button in the rail switches Project from any page; Home and the Projects tree change the selection too |
| The Planner is a stage pipeline plus a calendar | `task` is `{title, assignee, due, open/done}`. It has no status flow, priority, phase, comments, subtasks, board or timeline |
| People management is in five places | `People.tsx`, `PeopleRoles.tsx` (inside Settings), `ProjectPeople.tsx` (on a project), `Admin.tsx`, `StudioManager.tsx` |
| Market and Finance scope is the wrong way round | Market can be toggled to a Project (it should be global). Finance can be toggled to a Project (it should be the Studio's) |
| Managing the tool is extra work | Templates, workflows, stages, gates, approvals, briefs and launch plans are each set up separately. Release plans (M6) make tasks, but only for launch |

## 2. The idea

> **You open a Series and Cadrel walks you through making it, book by book. Cadrel already knows the steps, makes the tasks, marks them done when the work exists, and hands whatever it can to the assistant.**

Three rules follow:

1. **The Series is the workspace.** Once you're inside a Series, everything you see belongs to it. You can switch between its Books in one click. You can't switch to another Series from inside it. You leave through the Studio home.
2. **The work is the process.** The left-hand navigation follows the order a book is made in (Develop → Outline → Write → Edit → Beta → Cover → Publish → Launch). Each step is a tool and a set of tasks.
3. **Cadrel does the bookkeeping.** Tasks come from a template. Status comes from the records (an outline exists, the edit pass is approved, the cover is approved, Preflight is clear). A Book's stage comes from its tasks. You never move a card just to record that work you already did is done.

## 3. The three levels of the app

```
Global      Market research (the whole library, every Studio's captures you can see)
            Account: your profile, your Studios, your settings
  Studio    Series list (portfolio) · My work (inbox) · Finance · People & access · Studio settings
    Series  Overview · Planner · Develop · Outline · Write · Edit · Beta · Cover & Art · Publish · Launch · Files · Notes
      Book  the same tools, narrowed to one Book (toggle)
```

| Area | Scope | Why |
|---|---|---|
| **Market** | **Global**, not tied to a Studio or a Series | Research happens before a Series exists and across Series. Anything you want to *keep* is saved into a Series (see 6.1) |
| **Finance** | **Studio** (all Series' books together). Filters by Series or Book are allowed, but it has no per-Series mode | Money is the business's, not a project's |
| **People & access** | **Studio**, one place | Works like any business SaaS (section 8) |
| **Everything else** | **Series**, with a **Series / This Book** toggle | Production work |

A **standalone novel is a Series with one Book**. The Book switcher hides itself, and nothing else changes (this is already decided in UI-MODEL).

## 4. The new shell

### 4.1 Studio home (outside any Series)

- **Series list**: a card for each Series showing its open Books, the phase each is in, the next deadline, what's late, and the next release date. *New series* is here.
- **My work**: everything assigned to me across the Studio (tasks, reviews, sign-offs, mentions), grouped by Series. This is the only cross-Series view of tasks, and clicking an item opens it *inside* its Series.
- Rail at this level: **Series**, **My work**, **Market**, **Finance**, **People & access**, **Settings**. That's six items, not twenty.

### 4.2 Inside a Series

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│ ◀ Studio   DRAGON RIDER  │ Series │ Book 1 ✓ │ Book 2 ● │ Book 3 │ + Book │  [Series ⇄ Book] │
├────────────┬─────────────────────────────────────────────────────────────────────┤
│ Overview   │                                                                     │
│ Planner    │   the tool                                                          │
│ ────────── │                                                                     │
│ Develop    │                                                                     │
│ Outline    │                                                                     │
│ Write      │                                                                     │
│ Edit       │                                                                     │
│ Beta       │                                                                     │
│ Cover & Art│                                                                     │
│ Publish    │                                                                     │
│ Launch     │                                                                     │
│ ────────── │                                                                     │
│ Files      │                                                                     │
│ Notes      │                                                                     │
└────────────┴─────────────────────────────────────────────────────────────────────┘
```

- **Book tabs** across the top: the series level, then each Book with a marker for its phase. Closed Books go behind a *Show published* chevron. Clicking a tab changes the Book scope and nothing else, so you stay in the same tool.
- **Series ⇄ Book toggle**: one control in the header that every tool obeys. It's remembered per tool, and it defaults sensibly (Develop → Series, Write → Book, Planner → Series).
- Each nav item shows a **badge** for open tasks assigned to me in that phase, plus a dot when something is waiting on me.
- **◀ Studio** is the only way out. A Series is a place you go into.

### 4.3 What each tool is (old pages folded in)

| Tool | Series level | Book level | Made from today's |
|---|---|---|---|
| **Overview** | Series health: Books by phase, the next three things to do, late items, release dates, the assistant's suggestions | The Book's progress through the pipeline as a checklist, with the **next action** as a button | Projects page, Dashboard, Home, Glance |
| **Planner** | Board, list, timeline and calendar of every task in the Series | The same, filtered to the Book | Planner, Launch plan items, `task` |
| **Develop** | Series premise, characters, world, style sheet, canon, **market research for this Series** (saved comps, categories, keywords, notes) | Book premise, Book-only characters and places | Write's series folder, Canon, Associations, Market's per-project mode |
| **Outline** | Series arc (books as acts) | Chapter outline, beats, story bible | Write files + premise-to-outline skill |
| **Write** | (all manuscripts, read-only overview) | The manuscript editor | Write module |
| **Edit** | Continuity across Books | Dev / line / copy passes, queries, decisions, compare | Editing, Editing desk, Canon continuity |
| **Beta** | Reader pool for the Series | Rounds: who reads which chapters, their notes, a summary | Write's Manage Beta Read, Read tab, Reader invitations |
| **Cover & Art** | Series look (typography, branding, templates) | Brief → concepts → feedback → approved eBook and print covers | Art, Cover Designer |
| **Publish** | Series page copy, series metadata | Blurb, keywords, categories, front and back matter, EPUB / DOCX / print PDF, **Preflight**, final cover check | Write's Book Details and export, Preflight, blurb/keyword skills |
| **Launch** | Series marketing calendar, read-through | Pre-launch checklist, ARC, campaign assets, release day, post-launch review | Launch |
| **Files** | The Series' files (vault) | The Book's files | Files |
| **Notes** | Notes and comments on the Series | Notes on the Book | Notes |

What disappears as a separate page: **My Books** (published Books are Books in their Series; sales live in Finance, and a "Published" Book's Overview shows its listing and sales), **Dashboard** (Studio home + Series Overview), **Canon / Editing / Preflight / Art / Launch** as top-level pages (they become tools inside the Series), **Projects** (the Series list and the Series Overview). **Read** (beta reading of other Studios) moves under the Studio switcher as *Shared with me*.

## 5. The production process (the backbone)

### 5.1 Phases

A **production template** describes how the Studio makes a Series and its Books. It's data, versioned, and editable in Studio settings, and it ships with a good default. It replaces the stage list as the main idea: a Book's *phase* is **derived** from which tasks are done.

**Series phases** (once per Series, before Book 1 and kept up as you go)

| Phase | Default tasks (✱ = done automatically when the record exists) | Assistant can do it |
|---|---|---|
| Concept | Series premise ✱, genre and tropes, target reader, series length and release cadence | Series Developer skill |
| Market | Pick 3–5 categories ✱ (linked from Market), 5–10 comps ✱, keyword set ✱, cover trends note, price point | market tools + summary |
| Characters & world | Main cast ✱, settings ✱, rules/magic system, style sheet ✱ | character-designer, location-designer |
| Series arc | Book-by-book arc ✱, release schedule (sets each Book's target date) | premise-to-outline at series level |
| Series look | Series typography and cover direction ✱ | — |

**Book phases** (for each Book, generated when the Book is added with a target release date)

| Phase | Default tasks | Runs alongside |
|---|---|---|
| 1. Book details | Book premise ✱, Book-only characters and places, target length | |
| 2. Outline | Chapter outline ✱, outline review sign-off ✱ | **Cover** starts here |
| 3. Write | Draft to target words ✱ (progress from the word count), chapter milestones | Cover concepts; **Beta** can start |
| 4. Edit | Developmental pass ✱, revisions, line pass ✱, copy pass ✱, continuity check ✱ | Cover final ✱; Blurb draft |
| 5. Publish | Blurb ✱, keywords ✱ (7 × 50), categories ✱, front/back matter, EPUB ✱, print PDF ✱, final cover (eBook + print) ✱, Preflight clear ✱, upload to KDP, pre-order live | |
| 6. Launch | Pre-launch checklist (ARC, newsletter, ads, social, series page update), release day, post-launch review at +30 days ✱ | |

**Beta reading is its own track, not a phase.** It opens as soon as the draft has started, and any number of rounds can run at any time after that, alongside writing or editing (early chapters while drafting, the whole book after an edit). Each round is: choose readers and chapters → open round ✱ → collect notes → triage notes ✱ (all resolved). Rounds never block the Edit or Publish phases, and the template doesn't create them automatically. *Start a beta round* is offered from the Beta tool, the Write tool and the Overview once a draft exists.

The **cover track** runs in parallel from the outline: brief (when the outline is approved) → concepts → feedback → approved eBook cover → print wrap once the page count is known from the print PDF. These are ordinary tasks with dependencies, so they show on the timeline beside the manuscript track.

### 5.2 How a task knows it's done

Each template task can carry a **completion rule** that reads the records. The release-plan code already does this for launch (`evaluateItem` in `kernel/launch.ts`: `cover_approved`, `preflight_clear`, `approval`, `brief`, `arc`). That idea grows into one shared rule set:

`file_exists(kind)`, `words_at_least(target)`, `edit_pass_approved(kind)`, `notes_resolved`, `cover_approved(format)`, `preflight_clear`, `approval(label)`, `beta_round_closed`, `export_made(format)`, `market_links(min)`, `manual`.

When the rule is met, the task closes itself and says why ("Done: Outline.md saved 3 Dec by Blake"). You can still close a task by hand or reopen it.

### 5.3 How dates work

- Adding a Book asks for one thing: **target release date** (or "no date yet"). The template works backwards (as release plans already do) to set every task's due date. Durations come from the template and are adjustable.
- When something slips, Cadrel **proposes** a re-plan: the dependent tasks move, and you see old and new dates before accepting. This reuses the existing date-change proposal from `launch.ts`.
- The Series' release cadence (from the arc) proposes the next Book's date.

### 5.4 Stages become a by-product

The existing workflow, gates and stage moves keep working underneath, so nothing stored breaks. But a Book's displayed phase is now computed from its tasks (the earliest phase with open required tasks). The Workflow Builder moves into Studio settings → *Production template*, as an advanced option. Gates become "required tasks in this phase".

## 6. Taking work off your plate

This is the test for every screen: **does this make the user do bookkeeping?** If it does, Cadrel should do it instead.

1. **One-step starts.** *New series* asks for a name and a one-line idea, then opens Develop with the Series Developer ready to run. *Add book* asks for a title and a release date, then makes the folder, manuscript, outline file, tasks, dates and cover brief.
2. **The next action is always one click.** Overview's top card is "Next: *Write the chapter outline* → [Open Outline] [Ask the assistant]".
3. **The assistant as a team member.** A task can be assigned to **Assistant**. Assigning it **starts it straight away** (decided) and runs the matching skill with the Series/Book scope already set (series-developer, premise-to-outline, beat-to-draft, outline-to-blurb, outline-to-keywords, the three edit passes, continuity check, format-for-kdp, preflight review). The result comes back as a **proposal to review** (a task in *In review* assigned to you), never as a finished change. That matches the existing rule that the assistant proposes and people decide.
   **Runners.** Cadrel doesn't run the model itself. It puts the task in an **assistant queue** that its MCP server exposes (`assistant_queue`, `assistant_claim`, `assistant_submit`). A task carries its skill, its Series/Book scope, and the files to read and write. Whatever runner is connected claims it at once:
   - **Claude Cowork** (preferred): a Cowork scheduled task or session connected to Cadrel's MCP server claims queued tasks and runs the skill with Cadrel's tools. Cadrel pings it when a task is queued, so work starts within seconds, not at the next schedule.
   - **Claude Duet** (Anthropic's proactive agent): Duet runs on its own cloud computer, watches the tools connected to it and picks up work without being asked. It has no public API, so Cadrel cannot push to it; Duet *pulls*, through a connector. Cadrel's MCP server today runs over stdio on the user's computer, which a cloud agent cannot reach, so the queue is also served as a **remote MCP connector by the Studio's own Worker** (HTTP, authorised per person like every other Studio request; scoped to the assistant queue, read-only Finance and Marketing tools, and the Launch and Preflight tools, all as the person and only for the Series they may see; nothing else of the Studio is reachable). Duet then sees queued tasks, claims them, reads what it needs through Cadrel's tools and submits a proposal. Duet already asks before significant actions, which matches *the assistant proposes, people decide*. For heavy jobs (an edit pass over a whole manuscript, KDP formatting) Duet can start a Claude Code session on the user's computer through Remote Control, where the skills and the Projects folder are, and that session uses the local MCP server as Cowork does.
   - **Built-in fallback:** the Claude Agent SDK run from Cadrel's main process with the user's API key, for when no external runner is connected.
   A claimed task shows *In progress — Assistant (Cowork)* with a live log. A task nobody claims within a few minutes says so and offers *Run here*. Results always come back as a proposal in *In review*. The AI-access security policy and confidential Series still apply: a confidential Series' tasks are never queued.
4. **Status from records** (5.2) and **dates from the template** (5.3).
5. **Market research saves into the Series.** In global Market, *Save to series…* on a category, comp, keyword set or analysis links it to a Series. It then shows in that Series' Develop → Market, and the matching tasks tick themselves.
6. **A weekly digest** on Studio home: what moved, what's late, what's next week, and which proposals are waiting for you. It's computed, so there's nothing to write.
7. **No setup to get going.** The default production template, default roles and the series/book folder templates are right for a solo author on day one. Everything configurable lives in Studio settings, out of the way.

### 6.1 Market, specifically

Market stays one global module (the library is shared, and captures already sync across Studios on request). The per-project toggle goes. In its place:

- **Save to series** (category, comp, keyword set, report) → a link, as `ProjectLink` already allows.
- Develop → **Market** in a Series shows only what was saved there, plus live figures for those categories and comps, and a button to *Open in Market* for more research.

## 7. Planner: a better Jira for books

### 7.1 What a task is

| Field | Today | New |
|---|---|---|
| Title, notes, assignee, due | ✓ | ✓ (notes become a rich description) |
| Status | open / done / cancelled | **To do → In progress → In review → Done**, plus **Blocked** and **Cancelled**. Statuses are set per Studio |
| Series / Book | `project_id` | ✓, plus **phase** and **track** (manuscript, cover, marketing) |
| Priority | — | Urgent / High / Normal / Low |
| Start date, estimate | — | for the timeline and capacity |
| Reporter, watchers | — | ✓ |
| Subtasks | — | parent task (one level) and a checklist |
| Dependencies | ✓ | ✓ (drawn on the timeline) |
| Labels | — | ✓ |
| Comments, activity | — | threaded comments with @mentions; activity from the audit log |
| Attachments / links | — | link to a file, manuscript chapter, asset, note or Market item; **Open tool** jumps to it |
| Completion rule, template key | — | 5.2 |
| Reviewer | approvals separate | *In review* names reviewer(s); approving moves to Done. Approvals stay as the gate record |

### 7.2 Views

- **Board** (columns by status; swimlanes by Book, phase or assignee; drag to change status)
- **List** (grouped, sortable, inline edit, bulk edit)
- **Timeline** (Gantt by Book and track, with dependencies and the release-date marker; drag to reschedule, which makes a re-plan proposal)
- **Calendar** (exists today; kept)
- **My work** (Studio level; see 4.1)
- **Saved filters** ("Late on Book 2", "Cover track", "Waiting for me to review")

### 7.3 Notifications

These go in an inbox in the app, with email optional (the Studio's invitation email already sends through Cloudflare Email Service): assigned to you, mentioned, due tomorrow, late, review requested, a task you're waiting on is done, a proposal from the assistant. A digest setting keeps it calm. STUDIOS.md lists "tasks do not notify anyone" as not built; this builds it.

## 8. People & access: one place, enterprise-style

**Studio → People & access** holds all of it, with these tabs:

| Tab | Contents (replaces) |
|---|---|
| **Members** | Everyone in the Studio, with their membership type (member, guest, beta reader), the Series they're on, last active and devices. Add to Series, change role, suspend, remove (`People.tsx`, `PeopleRoles.tsx`) |
| **Invitations** | Invite **by email, anyone, inside or outside the Studio**, with a Studio role and/or Series/Book roles and an optional expiry. Pending invitations: resend, new link, cancel. Bulk invite. (`People.tsx`) |
| **Roles** | Built-in and custom roles with a capability checklist grouped by area, *who holds this*, copy, reset to default (`PeopleRoles.tsx`) |
| **Teams** | Groups; give a team a role on a Series once |
| **Access by Series** | A matrix of Series/Books × people/teams × role, editable inline (`ProjectPeople.tsx` moves here; the Series Overview shows a read-only "People on this Series" card with a link) |
| **Explain access / View as** | Already in the permission model; given a screen |
| **Audit** | Filterable log (who did what, when) |
| **Security** | Invitation lifetime, guest expiry, assistant on/off (`SecurityPolicy.tsx`) |

Rules stay as in PERMISSIONS.md (additive roles, scope inheritance, confidential Series, server-enforced). What changes:

- **Two layers, as in SaaS RBAC:** a **Studio role** (Owner, Admin, Member, Guest, Billing/Finance) decides what you can reach at Studio level (People, Finance, settings). **Series roles** (Series Lead, Author, Editor, Artist, Marketing, Beta Reader, Viewer) decide what you can do inside a Series. The existing capability matrix maps onto these with no change to `can()`.
- **Invite by email, then accept.** The key-based join stays (it's the security model). The invitation email carries the link, and an accepted invitation shows the person's name and the access they were given. External people (freelancers, beta readers) are **guests**: they see only the Series/Books they're given, and their access can expire on a date.
- **Studio Manager** (building the server) moves to Settings → *Server*, because it's infrastructure, not people.

## 9. Data changes (additive only, as the Studio server requires)

New migrations (0026+); nothing is removed or renamed:

- `task`: add `status` (key), `priority`, `start`, `estimate_days`, `phase`, `track`, `parent_id`, `reporter_id`, `template_key`, `rule` (JSON), `position`. `state` stays as the closed/open view of `status`.
- `task_status` (per-Studio list with a category: todo/active/review/done/blocked), `task_comment`, `task_watcher`, `task_label`, `task_link` (to a file/record), `saved_filter`.
- `notification(person, kind, target, read_at)` and a per-person preference.
- `production_template` + `template_task` (versioned like launch templates; launch templates become the *Launch* phase of the default).
- `book_plan(book, template_version, target_date)`: which template version a Book was planned from.
- Kernel: `rules.ts` (completion rules, pure), `production.ts` (generate, derive phase, re-plan proposal), and `work.ts` extended. Server revision raised and API added to (STUDIOS.md: the schema only grows).

Existing data: open tasks become *To do*, done ones *Done*. Existing launch plans keep their items. Each existing Book gets a plan generated **only for phases that have no tasks yet**, and this is shown as a proposal first. Stage labels stay visible until a Book has a plan.

## 10. Build order

Each step ships as a release and leaves the app usable. **Step 1 is the biggest visible change and needs no data change.**

| Step | What ships | Exit test |
|---|---|---|
| **1. The new frame** | Studio home (Series list, My work), the Series workspace with Book tabs and the Series⇄Book toggle, the new nav grouping today's pages under it (Editing → Edit, Art → Cover & Art, Preflight + export → Publish …). Market loses its project toggle and gains *Save to series*. Finance loses its project toggle. Old rail removed. | You can't reach another Series from inside one; every tool shows only this Series/Book; Market and Finance are unscoped |
| **2. People & access** | One page, tabs as in 8, email invitations as the main path, guests with expiry, the Access-by-Series matrix | Invite an outside editor to one Book for 30 days, from one screen |
| **3. Planner core** | Task fields, statuses, board, list, comments, mentions, subtasks, labels, notifications inbox | The Planner replaces any outside tracker for one Book |
| **4. Production template** | Default template, *Add book* generating tasks and dates, completion rules, derived phase, Overview's next action, re-plan proposals, timeline view | A new Book goes from premise to "Publish" with no task typed by hand and every task ticked by the work itself |
| **5. Tools reshaped to the process** | Develop (series bible + saved market research), Outline as its own tool, Beta as its own tool, Publish bringing blurb/keywords/matter/exports/Preflight/final cover into one checklist, Launch's pre-launch checklist from the template | Each phase can be finished without leaving its tool |
| **6. Assistant as a team member** | Assistant queue in the MCP server; Cowork runner; the queue as a remote MCP connector on the Studio's Worker for Claude Duet; built-in Agent SDK fallback; tasks start the moment they're assigned; results land as proposals in *In review*; weekly digest | A Book's blurb, keywords and first edit pass arrive as review tasks without being asked for in chat |
| **7. Clean-up** | Remove the folded-away pages and dead code paths, update docs (UI-MODEL, PLAN, PERMISSIONS), migrate the clickable mock | No page left that isn't reachable from the new frame |

### Step 1 as built

- **Two rails.** Inside a Series: Overview, Planner, Develop, Write, Edit, Cover & Art, Publish, Launch, then Files and Notes, then Market. Outside: Series (the Studio home), My Books, Market, Finance, Read (for a member), Extensions, then People and Admin for administrators. Profile and Settings are at the foot of both. The page ids are unchanged (`canon` is Develop, `editing` is Edit, `art` is Cover & Art, `preflight` is Publish), so links and remembered pages keep working. `SERIES_PAGES` in `shared/api.ts` says which pages are inside a Series.
- **The Series header** (`SeriesBar.tsx`): *◀ Studio*, the Series' name, a *Series* tab and one tab per open Book (published Books behind *Show published*), and *+ Book*, which opens the Overview's Add book dialog. A standalone novel shows just its Book. The rail's scope button and its native menu are gone, so the only way to another Series is the Studio's Series list.
- **Write sits below the header.** `moduleBounds` takes the header's height (`SERIES_BAR_HEIGHT`, 44 px) off the top of a module view on a Series page. Market and Finance, being Studio pages, still fill the height.
- **Overview** is the Projects page focused on the Series or Book in scope, with no tree. Choosing a Book on its Books card changes the tab. Managing series (create, move, archive, delete) is still on the Projects page, reached by *Manage series* on the Series list.
- **The Series list** (the Studio home) lists the Series with their Books, what is waiting on you, and *Pick up where you left off*. Opening a Series (or a task or note in one) sets the scope and shows its Overview. A Series page with no Series in scope goes back to the Series list.
- **No Project / Everything switches.** A page inside a Series always shows that Series and Book; a Studio page (My Books, the Dashboard) always shows the Studio. **Market is global**: it no longer narrows to the open Series and has no switch. Finance was never narrowed.
- **Tests.** `seriesFrame.test.tsx` (the rails, the header, what a page shows) and `layout.test.ts`. The Electron end-to-end tests were updated: the scope test now opens a Series from the list, checks the tabs, the rail, Write's position below the header, and that there is no way to another Series from inside; the Market test now checks Market is global; the pages test checks there is no switch.

Left for later steps: Outline and Beta as tools (step 5), the Dashboard folded into the Series list and Overview (done in step 7), *Save to series* from Market (step 5), and Market's now-unused scope code (removed in step 7).

### Step 2 as built

- **One page, *People & access*** (`People.tsx`), with tabs **Members**, **Invitations**, **Access by series**, **Roles**, **Teams**, **Security** and **Audit log**. The rail entry is renamed to match. The Security policy moved here from Admin.
- **Studio role** (`studioRoles.ts`). Each person shows one Studio role: Owner, Admin, Finance, Member or Guest. It is not a new record. Owner, Admin and Finance are those shipped roles held at the whole Studio; Member and Guest are the person's kind (a guest is someone from outside). Changing it in the person's details gives the new role first and takes the old ones away after, so the server's last-Owner rule refuses a change that would leave no Owner. Roles on a Series or Book are never touched.
- **Invitations bring access with them.** As well as name and email, an invitation now says **Member** or **Guest**, and optionally a **series**, a **role** on it and an **end date**. The role is given as the invitation is made, so it is waiting when the person joins; the end date makes it lapse. This is the step's exit test: an outside editor on one series until a date, from one screen. (Giving a role on one Book is done from the person's details or the Access grid, since a book role is rarer.)
- **Access by series** is a grid of people and teams against the Studio's series. A cell shows every role the person holds on the series or on one of its books (marked with the book's name and end date). Roles are removed with ×, and given on the series from the cell's **+**. Owners show *all*.
- **The Overview's people card is read only**, with *Manage access in People & access*, which opens the Access tab. Access is changed in one place.
- **Audit log.** The server's audit table is now readable: `people.audit` in the service (needs `audit.read`, which Owners and Admins hold), newest first, a page of 50 at a time, filtered by person, by area (the start of the action name) or by date. The Worker revision is 14. The tab shows readable rows, names in place of ids, and *Load older entries*.
- **Tests.** `studioRoles.test.ts` (reading and changing a Studio role), `peopleAccess.test.tsx` (the tabs, the grid, an invitation with access and an end date, the Studio role chips, the audit log), `service/test/people.test.ts` (who may read the audit log, its order, filters and paging). The Electron tests pass unchanged apart from the rail's label.

Not done in this step, and why: **Studio Manager** stayed in Admin; step 7 moved it to Settings → Server. **Bulk invite** and **resend** wait for the Planner's notifications (step 3), which bring email to more than invitations. **View as** is still the *Explain* and *Sees* panels in a person's details.

### Step 3 as built

- **Data** (database step 26, server revision 15; only additions). `task` gains `status`, `priority`, `start`, `estimate_days`, `phase`, `track`, `parent_id`, `reporter_id`, `reviewer_id` and `position`. New tables: `task_label`, `task_check` (checklist), `task_comment` (threaded one level, with the people it mentions), `task_watcher` and `notification`. A task made before this has no status and reads as To do, Done or Cancelled from its `state`; `state` is still written as the open/done/cancelled view of the status, so everything that reads it (gates, counts, the calendar) is unchanged. The new tables are in the lists that move a Studio's records to its server and back it up.
- **Statuses** are To do, In progress, In review, Blocked, Done and Cancelled (`TASK_STATUSES` in `kernel/work.ts`). Done still waits for what a task depends on. **They are fixed for now**, not set per Studio as section 7.1 says; a per-Studio list is a table and an editor on top of this, and waits until the production template (step 4) shows which statuses people actually add.
- **Priorities** Urgent, High, Normal, Low; **tracks** manuscript, cover, beta, marketing; **phase** is free text until step 4 brings the template's phases. **Subtasks** go one level deep, in the same Series or Book. **Labels** are lower-case, at most 20 a task.
- **Notifications** (`kernel/notify.ts`, `kernel/planner.ts`) are written in the same batch as the change that causes them, and never to the person who made it: *assigned* (a task is given to you), *mentioned* (@Name in a comment, matched to the Studio's people by whole name, longest first), *review* (a task you review moves to In review), *comment* (on a task you watch), *done* (a task you watch is finished), *unblocked* (a task yours waits on is finished), *status* (your task is sent back from review or marked Blocked). You watch a task you make, are given, comment on or are mentioned in. *Due tomorrow* and *late* are not stored: the Inbox works them out from your open tasks each time, so they never pile up. Email for notifications is not built yet; it comes with the digest setting.
- **Who may** (service): reading, commenting and watching need `task.read` where the task is. Changing a task, its checklist and labels is as before (`task.edit` for your own, `task.manage` for anyone's, `task.assign` to give it, or a review, to someone else). **A reviewer may answer a review** (to Done, or back to In progress or To do) without owning the task. Only a comment's author edits it; its author or `task.manage` removes it. Notifications are only ever one's own.
- **The Planner** (`Planner.tsx`, `TaskPanel.tsx`, `plannerModel.ts`) has **Board**, **List**, **Calendar** and **Stages** (the old pipeline). The Board has status columns, drag a card to move it, swimlanes by Book, person, phase or track, a quick add in To do, and cards with priority, labels, due date, subtasks, checklist progress and the assignee. The List sorts by any column, changes status and assignee in place, and changes several tasks at once. Filters: search, whose, priority, label, subtasks, finished; a filter can be **saved as a view** (kept on this computer, per Studio). A task opens in a **panel** with every field, the description, subtasks, checklist, what it waits on, watching, comments (@ offers people as you type; replies one level deep) and its activity from the audit log. The Calendar now opens the task, not its project.
- **Inbox** (new page, at the foot of both rails with an unread count): what is due or late, then notifications newest first; opening one marks it read and opens its task. *Waiting on you* on the Series page now also lists reviews asked of you.
- **Tests**: `kernel/test/planner.test.ts`, the Planner cases in `service/test/work.test.ts`, `shell/test/plannerModel.test.ts`, `shell/test/plannerViews.test.tsx`, and a Planner end-to-end test (a task made on the Board, changed in its panel, and still there after a restart).

Not in this step: per-Studio statuses (above), notification email and the digest, links from a task to a file/asset/note with *Open tool* (step 5, with the tools), and the Timeline (step 4, which brings the dates to draw).

### Step 4 as built

- **Data** (database step 27, server revision 16; only additions). `production_template` keeps each version a Studio saves (the shipped default lives in the app as version 0 and is not stored). `project_plan` records which template version a Series or Book was planned from and a Book's target release date. `task` gains `template_key` (the template task it came from), `rule` (what closes it, copied from the template so a later edit changes no plan already made) and `done_reason`. Both tables are in the lists that move a Studio's records to its server and back it up. The section 9 sketch had a separate `template_task` table and `book_plan`; the tasks live in the template's body (a template is read and saved whole, like a release template) and one `project_plan` serves a Series and a Book.
- **The default template** (`DEFAULT_PRODUCTION` in `kernel/production.ts`) is section 5.1: five Series phases (Concept, Market, Characters & world, Series arc, Series look) with 16 tasks, and six Book phases (Book details, Outline, Write, Edit, Publish, Launch) with 28 tasks on the manuscript, cover and marketing tracks. **The cover track starts from the outline** (the cover brief waits on the outline sign-off). **Beta reading makes no tasks**: it is a track a person starts once a draft exists (step 5 brings the Beta tool). The release plans in Launch stay as they are; the Book's *Pre-launch checklist* task is ticked when a release plan is made, and its items carry the checklist.
- **Dates.** A Book's tasks work back from its target release date: due = release + the task's offset, start = due − its duration. A Book with no date yet gets its tasks without dates. A Series has no release date, so its tasks are laid out forwards from the day it is planned, each starting when what it waits on is due.
- **Completion rules** (`evaluateRule`, pure): `brief(kind)`, `canon(kind, min)`, `manuscript`, `outline`, `words` (to the Book's goal in Write), `edit_pass(kind)`, `continuity`, `cover_approved`, `preflight_clear`, `approval(label)`, `market_links(min)`, `comps(min)`, `release_plan`, `launch_review`, and `manual`. An unknown rule reads as manual, so a template from a newer app closes nothing by mistake. Section 5.2's `notes_resolved`, `beta_round_closed` and `export_made` wait for the tools that make those records (step 5 added `export` and `doc`; see below).
- **Ticked by the work.** The Studio's server reads its own records (briefs, the series bible, editorial passes, continuity, covers, Preflight, sign-offs, release plans); the app sends what only the computer knows: whether the Book's Write folder is linked, its words and goal, whether it has an outline with something in it (50 words or more), and the Market categories and comps linked to the Book or its Series. A met rule closes the task with its reason ("The chapter outline is saved."), tells the people watching it, and does so even if what it waits on is still open, because the work is there. **A person can reopen it, and a task closed by its rule and then reopened by hand is never closed by the rule again.** The check runs when a Series or Book's Overview opens (at most once a minute per person and project, for the free Cloudflare allowance), right after a plan is made, and whenever the Overview reloads after a change.
- **Phase and next action** (`derivePhase`). A project's phase is the first phase with a required task still open; its next action is the open task in that phase that waits on nothing, soonest due first. The Overview's **Production** card shows the phases (done, current, still to come, with counts), *Next:* (which opens the task), the release date, and what the work just ticked.
- **Re-plan.** `slipDays` is a forward pass from today: a late task starts today and takes its duration, pushing what waits on it. When the work is behind, the card says by how many days and offers **Re-plan…**; *Change date…* does the same for a date you choose. The proposal lists every open task's old and new due date, done tasks keep theirs, and nothing moves until it is applied. Applying is refused if the date changed meanwhile, and a task someone changed meanwhile keeps their change.
- **Add book** asks for a **target release date** and plans the Book's tasks with it (on by default; they go to the person adding it). A new project whose kind is *Series* can plan its Series tasks the same way. A Book or Series without a plan shows **Plan this book…** on its Overview: a preview of every task with its phase, track and dates, who gets the tasks and who gets the cover tasks. **Planning an existing project makes only the phases that have no tasks yet**, so nothing typed by hand is doubled; existing Books are never planned without being asked.
- **The Planner's Timeline** (new tab): every dated task as a bar from its start to its due date, by Book and then by track, today's line, each Book's release date, and a line from each task to what waits on it. A bar opens its task. The task panel says what will tick a task ("When the chapter outline is saved, this ticks itself") or why it was ticked.
- **Admin → Production template**: the Book and Series tasks in a table (title, phase, track, days from release, duration, required, and what ticks it). Adding, changing and removing tasks and saving makes a **new version**; Books already planned keep theirs. A save made from an older version is refused, so two administrators cannot overwrite each other.
- **Who may** (service, in the `work` calls): reading the template, a project's plan, phase and a re-plan proposal needs `task.read` there; planning and applying a re-plan need `task.manage` there (a Series Lead or above), and everyone a plan gives tasks to must be assigned to the project; asking for the rules to be checked needs `task.edit` there; saving the template needs `workflow.design`.
- **Tests**: `kernel/test/production.test.ts` (the template is valid, layout both ways, planning only the empty phases, every rule, closing and not re-closing, phase and next action, slip, re-plan and its conflict, versions), the production cases in `service/test/work.test.ts`, `shell/test/production.test.ts` (what the computer knows, throttling, the Timeline's layout), `shell/test/productionViews.test.tsx` (the card, planning with a preview, the re-plan, the Timeline tab, the editor), and the end-to-end test that is this step's exit test: a Book added from the Overview with a release date gets its 28 tasks and dates, an outline written in its folder ticks *Chapter outline* by itself, and the Timeline draws it.

Not in this step: **stages are not yet derived from phases** (since done; see *Stages from phases* at the end of this section). The workflow, gates and stage moves are unchanged and still shown on a Book's Overview; section 5.4's "gates become required tasks" and moving the Workflow Builder under the template wait for step 7's clean-up, once phases have been used on real Books. The Series' release cadence proposing the next Book's date waits for the Series arc to be a record. Per-Studio statuses still wait (step 3). Changing who a plan's tasks go to by role (say, every cover task to the Studio's cover artist) is a choice in the plan dialog for the cover track only; more tracks follow when the assistant takes tasks (step 6).

### Step 5 as built

- **No data change.** The database stays at step 27 and the server at revision 16; nothing needs upgrading. Two completion rules are new (`kernel/production.ts`): `doc(name)`, met when a project document has enough words, and `export(format)`, met when an EPUB, PDF or DOCX is in the Write folder's Exports. `PROJECT_DOCS` names the documents and where each lives in a Book's or Series' Write folder: the blurb (`Marketing/Blurb.md`, 30 words), the keyword set (`Marketing/Keywords.md`, 7 words), the premise (`Premise.md`) and the series arc (`Series Arc.md`). These are where Write's own file kinds already put them, so the assistant's skills and Write's Book Details read the same files. The default template now closes *Blurb* and *Keywords* on `doc` and *Print PDF* on `export pdf`; Books already planned keep the rules they were planned with. A project's production state now carries its own tasks, so every tool can list its part of the plan.
- **Documents, edited where the phase is** (`shell/main/projectDocs.ts`, `window.cadrel.docs`): list, read, save and *new outline* over the Book's or Series' linked Write folder, through Write's project-file functions. The same safety holds as for the assistant: the manuscript and exports are never written, a save keeps the old copy in `.cadrel/previous`, and *create* never overwrites. A project with no Write folder is offered one (the `novel` template for a Book, `series` for a Series). Saving a document asks the plan to check at once, so its task closes as you save.
- **Every tool has its checklist** (`PhaseTools.tsx`): the planned tasks of the tool's phases or tracks, in date order, each saying what will close it or why it closed. A manual step is ticked there; a title opens the task in the Planner; *Check now* runs the rules without waiting. Develop lists *Book details* for a Book, or *Concept*, *Market* and *Characters & world* for the Series. Outline lists *Outline* (or the Series' *Series arc*), Edit lists *Edit* on the manuscript track (its own **Checklist** tab), Cover & Art lists the Book's cover track (or the *Series look*), Publish lists *Publish*, and Launch lists *Launch*.
- **Develop** opens on a new first tab: the checklist, the briefs (the premise is the Manuscript brief, which closes the premise task), the premise document, and, for the Series, the **Market research** saved to it (categories by name and comps, each removable from this Series only, and *Open Market*). The canon tabs follow, renamed *Series bible*.
- **Outline is its own tool** (`Outline.tsx`, page `outline`, between Develop and Write). For a Book: its outline files, edited in place; *New outline* starts `Outline.md` (or `Outline 2.md`) from a three-act skeleton; and the **Outline approved** sign-off is asked for and seen on the page. For the Series: the series arc document.
- **Beta is its own tool** (`Beta.tsx`, page `beta`, after Edit), not tied to editing: a round can start any time after the draft. A round is a task on the Book's beta track, so it has a due date and shows in the Planner, with one checklist line per reader. Readers are the people assigned to the Book; *Invite a reader* opens People & access (an outside reader is invited as a Guest on the Series, step 2). What readers read and the notes they leave stay in Write (*Manage Beta Read*), which *Choose chapters in Write* opens.
- **Publish** brings its parts together above Preflight: the checklist, **Sales copy** (the blurb, and the seven keyword boxes with a 50-character check per line), and the **Exports** in the Book's folder with *Export from Write* (front and back matter are part of Write's Export). The print cover wrap is the cover track's task on Cover & Art.
- **Launch** shows its checklist, and *Plan a release* starts from the Book's target release date, so the pre-launch checklist (a release plan from a Launch template) is laid out from the same day as the production plan.
- **Market: Save to series.** A category's page (Analysis) and a book's page each have **Save to *Series*** when Market runs inside Cadrel with a Series open. The scope bridge gains `save(module, ref)`. The shell takes it only from Market's own view, only for a category or an ASIN, and only for the Series in scope; any other view is refused. What is saved counts for the Series' *Pick 3–5 categories* and *Choose 5–10 comps* tasks and for every Book's *Categories*, and is listed in Develop.
- **Tests**: the new rules in `kernel/test/production.test.ts`; `shell/test/projectDocs.test.ts` (listing, the safety of saves, the outline skeleton, what the rules read, through the Book's link); `shell/test/phaseTools.test.tsx` (the checklist, a document edited in place, a folder made, the Outline tool with its sign-off, a beta round, the Market research); the Develop tab in `canonPage.test.tsx`; and the end-to-end test that is this step's exit test. In it, a Book added with a date has its outline started and written in Outline, its sign-off asked for there, and its blurb and keywords written in Publish. Each of those tasks closes by itself, with the work's own reason. A beta round starts in Beta, and Develop, Cover & Art and Launch each show their own checklist. The scope test also checks that only Market may save to a Series.

Not in this step: **the sign-off is answered from the Inbox** (whoever is asked answers it; if that is you, it is one click there). **The final cover** is still made in the Cover Designer, which Cover & Art opens (front and back matter and Export have since become their own tools; see below). Section 5.2's `notes_resolved` and `beta_round_closed` rules are not added, because beta rounds are not template tasks and editorial notes already close their pass. **Write's own Book Details** still edits the title page, dedication and back matter; inside Cadrel, step 7 sends those to Format instead (see below).

### Step 6 as built

- **The queue** (`kernel/assistant.ts`, database step 28, server revision 17). A task given to the assistant becomes a **job**; the task itself stays with the person who gave it, so the work is still theirs to review. A job is *queued*, then *claimed* by a runner, then *submitted* (or *failed*), and finally *accepted* or *cancelled*. It can be claimed once its task waits on nothing still open, so a Book's first edit pass starts when the draft is done, the blurb when the edit pass is accepted, and the keywords after the blurb. Each **skill** says which files it reads and which it may write (`ASSISTANT_SKILLS`). A proposal may only hold those files or files under `Assistant/`, and **nothing is written to anyone's folder until they accept**. Submitting moves the task to *In review* with the person who asked and tells them in the Inbox. Closing or reassigning the task takes it back from the assistant.
- **Who can use it.** Every step is checked in the service: `assistant.use` on the task's project, the Studio's *assistant* policy, and **confidential Series**. On a confidential Series the assistant is off for it and everything under it, and marking a Series confidential cancels its waiting jobs. Marking needs `catalogue.edit` on it, or `security.policy`.
- **Where it runs.** The queue's tools (`assistant_queue`, `assistant_claim`, `assistant_log`, `assistant_submit`, `assistant_fail`) are defined once (`kernel/assistantTools.ts`) and served in two places:
  - The remote connector also serves read-only Finance and Marketing tools (`STUDIO_READ_TOOLS` in the same file: `finance_*`, `business_shares`, `business_credits`, `marketing_*`). They run as the token's person through the service, so roles, royalty-read logging and the Studio's assistant switch all apply; the local MCP server does not serve them.
  - **Cowork**, through Cadrel's own MCP server, with a queue resource that pings when new work is ready and the `run_assistant_queue` prompt.
  - **Claude Duet**, through the Studio's Worker at `POST /mcp`, as a remote MCP connector. **Decision 12 (resolved): the connector is authorised by a per-person token made in Cadrel** (Assistant → Claude Duet → *Make a token*). It is shown once; only its hash is kept; it acts with that person's permissions and no more; it can be revoked at any time.
  - **On this computer**, the built-in fallback (`shell/main/assistantRunner.ts`, `agentRunner.ts`): Cadrel attaches each job's files from the Book's folder (then the Series'), and with *Run tasks nobody has picked up* on, runs a job no other runner has claimed after a few minutes. It uses the Claude Agent SDK with the person's own API key (kept encrypted), no file or shell tools, and only the queue's log, submit and fail tools. The model is the SDK's default unless one is chosen in settings. *Run here* on a task runs it at once.
- **Tasks start the moment they're assigned.** Planning a Book (*Add book*, *Plan this book…*) gives the assistant the blurb, the keywords and the developmental edit by default (`DEFAULT_ASSISTANT_KEYS`; a checkbox turns it off). Any task can be given to it from the task panel's assignee (*Assistant (start now)*).
- **Every edit by the assistant is notes in Write.** The developmental, line and copy edits, and the continuity and formatting checks, propose no document: each finding is a **note on the manuscript** that quotes the exact text it is about, as a comment or a suggested rewording (`JobNote`; an edit with no notes is refused, a check may find nothing). The manuscript is given to the runner file by file (`@manuscript/<file>`) as Write's plain text of each chapter, which is what a quote must match. As soon as the proposal arrives, Cadrel puts the notes in **Write's notes panel** on the person's computer, through the same code as Write's own AI reviewers (`addNotes`), signed *Assistant · Developmental edit* (or *Line edit*, *Copy edit*, *Continuity check*, *Format for KDP*) and tagged with the editing pass, beside everyone else's notes. A note whose quote is not in the text is not lost: the task panel lists it with the reason. What was placed is remembered on that computer (`placed-notes.json`) so it is done once. Sending the edit back takes its notes that the author has not accepted back out of Write; accepting it closes the task and leaves the notes for the author to work through.
- **Files are read when the job can start.** A job's files are added once its task waits on nothing, and again whenever what it waited on finishes, so an edit given when the Book is planned works on the finished draft, not the empty one there was then. *Run here* reads them afresh.
- **Reviewing a proposal** is in the task panel (`AssistantBox.tsx`): what it is waiting on, whether anyone has picked it up, the runner's log while it works, then the summary and each proposed file, with **Accept and save the file** (the file is written to the Book's folder and the task is done) or **Send back…** with a note (the job runs again). For an edit it says how many notes are in Write and on which files, with *Open in Write* and **Accept the edit**. A failed job can be tried again or taken back. Board cards and List rows show *Assistant · queued*, the runner while it works (*Assistant (Cowork)*), *Assistant · to review* or *Assistant · stuck*.
- **Weekly digest.** Once a week the Inbox gets *Your week*: tasks done, proposals to review, what is late and what is due in the next seven days. It can be turned off.
- **The Assistant page** gains a *How the assistant works* section at the top: Cowork (with the prompt to give it), Claude Duet (the connector's address and tokens), this computer (the key, running unclaimed jobs, the model), confidential Series and the digest.
- **Tests**: `kernel/test/assistant.test.ts`, `service/test/assistant.test.ts`, `mcp/test/assistant.test.ts`, `worker/test/connector.test.ts`, `shell/test/assistantRunner.test.ts` (inputs, running unclaimed work, accepting writes the file, a runner that stops fails its job, confidential, the digest), the task panel and Inbox in `plannerViews.test.tsx`, and the end-to-end exit test. In it a Book is added with the assistant on and its three tasks are queued; once the draft is done, the developmental edit comes back for review by itself as notes in the Book's notes panel in Write (one at each chapter, signed *Assistant · Developmental edit*), reviewed and accepted from its task; then the blurb (reviewed and accepted from the Planner, which writes `Marketing/Blurb.md`), then the keywords, each with a proposal in the Inbox. Nothing is asked for in chat.

Not in this step: the Agent SDK runner is exercised in tests with a stand-in runner, never a real model.

### Front and back matter, and Format, as their own tools (after step 5)

Asked for after step 5: front and back matter split off as things that are saved and used again, and Export its own tool putting together the front matter, back matter, cover and manuscript, with every setting it had.

- **Where they live.** Two items in the Series rail, **Matter** and **Format** (first built as *Export*; see below), after Cover & Art and before Publish, which is the order a Book is finished. Both are Write's own view in another mode, the way Read already was (`writeMode` is now `write | read | matter | format`). The editor stays mounted underneath, so open files and unsaved edits are untouched. They are Write's because the forms, the export pipeline and the settings layers are Write's; the shell only names the page. Publish links to both from its Exports card.
- **Matter sets** (`write/src/shared/matterSets.ts`, `write/electron/matterSets.ts`). A set is named and is *front* or *back*. Front holds the copyright page's wording (publisher, the notices, extra lines), the dedication and the epigraph. Back holds every back page: continue the story, also by, community, Patreon, about the author, and a custom page. The title, subtitle, author, copyright year, edition and ISBN are never in a set. Sets are kept Studio-wide in Write's data folder (`matter-sets.json`, like saved text blocks), so any Book in any Series can use them.
- **How a Book uses one.** The Book's settings file (`<stem>.export.json`) gains `matter: { front, back }`, written only when a set is used. The settings layers become app, then project, then the **linked sets**, then the Book's own (`defaultsFor` in `write/electron/module.ts`). Export, the omnibus and Book Details therefore all read a set without knowing about it, and the field tags say *From matter set*. Choosing a set drops the Book's own fields of that kind, so the set shows through; the page asks first. *Make a copy for this book only* keeps the set's pages as the Book's own and unlinks it. *Save as a set…* turns the Book's own pages into a set and links it. Deleting a set first copies it into every Book of the Series using it. A Book linked to a set that no longer exists falls back to its own.
- **The Matter page** lists every Book in the Series with its front and back set, and edits one Book below. Fields of a linked set edit the set, which reaches every Book using it ("used by N books here"); everything else, including a field the Book changed for itself, edits the Book.
- **Format** (`write/src/renderer/FormatPage.tsx`, page `format`) replaced the first Export page. It takes one Book from its manuscript to its files, with a live **EPUB preview** beside the settings:
  - **Six steps** on the left, in the order a book is finished: *Manuscript & cover* (the file, the ebook cover with a thumbnail, and the chapters to include), *Front matter* (title page, copyright, dedication, epigraph), *Back matter*, *Ebook style* (chapter headings, quotes, scene breaks, fonts, size, paragraphs, drop caps), *Print & Word* (the paperback PDF's and DOCX's own page settings), and *Export* (the title readback, output folder, where each setting comes from, then the run and its results). The front and back steps carry the same set bar as Matter: which set, *Save as a set…*, *Make a copy for this book only*, *Rename*, *Delete set*. A linked set's fields edit the set. Each step's subtitle in the list says what it adds ("Title page · Copyright page · Dedication").
  - **The preview** is the EPUB, document by document in reading order: cover, front matter, the Contents page, chapters, back matter. It uses the EPUB's own stylesheet and the bundled fonts the EPUB embeds. The bodies come from the same functions `buildEpub` writes (`coverBodyHtml`, `chapterBodyHtml`, `tocListHtml` in `shared/export/epub.ts`; `shared/export/preview.ts` puts them together), so the preview and the file cannot disagree. It is made in Write's main process (`export:preview`, `previewExport` in `electron/export/run.ts`) from the manuscript on disk and the form's **unsaved** settings, a moment after each change. It is drawn in a shadow root, so the book's styles and the app's do not mix. The Contents page's links move the preview; *Go to…* jumps to any page; each step shows its part (the title page, the first back page, the first chapter, the Contents); and Phone, E-reader and Tablet change the page width. A missing title or author is shown as a problem above the preview rather than stopping it.
  - Settings are saved with **Save** at the top (or before an export). After a save only the sets are read again, so the page keeps its place.
  - The Export dialog is Write's own again (no inline mode); its results list is shared as `ExportOutcome`. `OutputsForm` takes `only`, `heading` and `noCover`, so Format can split the ebook from print and Word.
- Export and the matter channels reach any manuscript in the Root Folder, not only the open project, because the pages work across a Series' Books. The editor's own file channels are unchanged. Reader blocks the new channels.
- **Tests**: `write/electron/matterSets.test.ts` (the fields of each kind, the store, a Book linked, saved, detached with a copy); `write/electron/export/preview.test.ts` (the preview's pages in order, its chapter bodies identical to the EPUB's, unsaved settings, the cover); `write/src/renderer/BookPages.test.tsx` (Matter and Format over a stand-in bridge with the real preview: asking before a set replaces a Book's pages, a set edited for every Book, *Save as a set*, *Make a copy*, the preview's pages and Contents links, an unsaved change reaching the preview, the export from the last step); and an end-to-end test in `shell.e2e.test.ts`. In it, one Book's back matter becomes a set, the other Book takes it, the set is edited once and both Books read it. Then Format previews the Book's pages, follows an author typed on the Front matter step, and makes the EPUB.

### Step 7 as built

- **The Dashboard is gone** (`Dashboard.tsx`, its page id and its route). Nothing on it was lost: the studio cards are *The studio at a glance*, folded under your own work on the Series list (`Home.tsx`, using `Glance`); the projects table is **Manage series**; the writing table is Write's own Projects screen; Market's capture controls (*Reconnect*, *Quit … and reconnect*, *Force disconnect*) are on the Series list's Market card. A remembered `dashboard` page falls back to the Series list (`settings.ts`'s `isPage`).
- **The Studio Manager is in Settings → Server**, shown to the owner and Admins (`Settings.tsx`); Admin keeps the production template, workflows and templates. Every "Admin → Studio Manager" in the app's own words (People, *not connected*, the Worker's upgrade message) now says Settings → Server.
- **Market's scope code is removed.** `ScopeProvider`, `useMarketScope`, the *No categories are assigned* banner and the per-view filtering are gone; `market-desktop/src/renderer/scope.ts` keeps only the bridge's type for *Save to series*. The views read the library directly, so every category list offers *All categories* (and *Uncategorised* in the Library and Queue).
- **Write's duplicates inside Cadrel.** Write's own *Export…*, *Book Details…* (the title page, dedication and back matter) and Ctrl+E open the **Format** page through a new, narrow bridge call (`goToFormat`, IPC `shell:writeGoToFormat`, answered only for Write's view). Write on its own keeps its dialogs; Write's home and project switcher were already hidden inside Cadrel by step 1.
- **Docs**: UI-MODEL.md opens with *The frame today*; PLAN.md and PERMISSIONS.md say where the Dashboard's parts and the Studio Manager went; the clickable mock (`docs/mocks/ui-model.html`) is the new frame, with the two rails, the Series header and its Book tabs, Manage series, and Market global.
- **Exit test** (`shell/test/shell.e2e.test.ts`, *Step 7 exit*): clicks every rail button outside a Series and inside one (with its Book), follows *Manage series* and the header's *Studio* button, and checks that every page in `PAGES` was reached. *Read* is the one page not reached, on purpose: it is on the rail only for a member of someone else's Studio, and an owner asking for it is shown Write.

### Stages from phases, and the Workflow Builder under the template (after step 7)

Section 5.4, done once asked for rather than waiting for phases to be tried on real Books.

- **Each Book phase names a stage** (`ProductionPhase.stage`), and the template names the stage of a finished Book (`doneStage`). The shipped template: Book details and Outline → Planning, Write → Drafting, Edit → Revising, Publish and Launch → Editing, every phase done → Published. Launch stays Editing because Published is a Done stage, which closes the Book and hides it from the scope, and the Book is not finished until release day is ticked. A template saved before this borrows the shipped stage for a phase of the same key; one that chose its own leaves a phase without a stage where it is. `stageForPhase` (kernel) works it out; the service's production view carries it as `stage`.
- **A planned Book's stage follows its phase** (`ProjectStages.follow`, called by `ProjectWork` whenever a Book's production state is read, its rules are synced, it is planned, or one of its tasks is finished, reopened or changed). The move skips the workflow's gates: for a planned Book the gates are the required tasks of each phase, which is what the Book's phase already waits on. A stage the Book's workflow does not have is ignored. Unplanned Books keep their workflow, gates and moves by hand exactly as before.
- **By hand**, a planned Book can only be put on hold, closed (a Done stage), or taken back out of either, on the Stage card in Manage series and through the MCP `studio_stage` tool; any other move says the Book follows its phases. While on hold or closed it stays put; taken out, the next look puts it in its phase's stage. Through the hand moves the workflow's gates still apply.
- **Admin → Production template** has, for Books, a *Stage of a Book in each phase* table (the stages of the workflow new Books start in, plus *stays where it is*), and under it **Advanced: stages and workflows**, which is the Workflow Builder, no longer a card of its own on Admin.
- Stored data is unchanged: the two fields live in the template's JSON body, and a project's stage is the same field it always was. No server upgrade.
- **Tests**: `kernel/test/production.test.ts` (*stages follow phases*), `shell/test/stages.test.ts` (*a planned Book follows its phases*: past a gate it could not pass by hand, on hold and back, closed when finished; an unplanned Book keeps its gates), and the e2e *Admin: the production template gives each Book phase its stage*.

Still to come: the Series' release cadence proposing the next Book's date, and per-Studio statuses (see step 4).

## 11. Constraints and risks I've checked

- **Write and Market are separate native views** stacked above the shell page (UI-MODEL §8). The new header with Book tabs must be drawn by the shell *above* those views, and the native view resized to sit below it. The scope already reaches them read-only (`window.cadrelScope`), so a Book tab click already moves Write.
- **Write's `App.tsx` is ~1,800 lines** with its own home, tree and Book Details. Step 1 hides its home and project switcher inside Cadrel. Step 5 moves Book Details (blurb, keywords) into Publish. The editor itself isn't touched.
- **Members can't change the project tree** today (only the owner can). Adding a Book with generated tasks has to go through the server for an Admin/Series Lead. That's an addition to the server API, flagged in step 4.
- **The free Cloudflare allowance.** Notifications and the board must use the existing "ask the change counter first" pattern, not polling.
- **Market's `Project | All` toggle and Finance scoping** were decided and built differently (UI-MODEL decisions 6 and §4). This plan reverses them on purpose, as asked.

## 12. Decisions

1. **Default production template:** as in 5.1. **Beta reading is a separate track**, open any time after the draft starts and unconnected to editing. **The cover starts at the outline.**
2. **Studio roles:** Owner / Admin / Member / Guest / Finance at Studio level; the production roles inside a Series.
3. **Assistant tasks start straight away**, through Cowork (and Duet) where possible, with a built-in fallback (section 6, item 3).
4. **Order:** the new frame (step 1) first.

**Duet** is Claude Duet, Anthropic's proactive agent. It connects through a remote MCP connector served by the Studio's Worker (section 6, item 3).
5. **The Duet connector is authorised by a per-person token made in Cadrel** (decided in step 6): only its hash is kept, it acts with its person's permissions, and it can be revoked.
