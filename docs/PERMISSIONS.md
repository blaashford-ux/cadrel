# Roles and permissions

Cadrel starts with one person, the **Owner**, and lets administrators build whatever role structure the studio needs. The shipped roles are sensible defaults, not a fixed list: every one of them can be edited, copied or deleted (except Owner).

Related: [ARCHITECTURE.md](ARCHITECTURE.md) (vault, Cloudflare), [PLAN.md](PLAN.md) (milestones).

## 1. Principles

1. **Enforced on the server.** The Worker checks every request. The desktop app hides what you cannot do, but hiding is convenience, not security. File downloads and uploads use short-lived signed R2 URLs that are issued only after a permission check; the bucket is private.
2. **Additive and explainable.** Roles only grant. There are no per-person "deny" rules, so *why can she see this?* always has a traceable answer. Restriction comes from scope, confidential projects, and workflow state, which are all visible.
3. **Least privilege by default.** A new person has no role until one is assigned. A new capability, when a module adds one, is Owner-only until an admin places it.
4. **Governance cannot be handed on unless held.** Powers over who can do what (`people.*`, `roles.manage`, `teams.manage`, `studio.settings`, `security.policy`, `workflow.design`, `vault.force`, `confidential.access`, `audit.read`) can be granted only by someone who holds them. Ordinary content powers can be granted by anyone with `roles.manage`, so an Admin who only reads manuscripts can still make someone an Author. Nobody grants a role to themselves, and only an Owner creates or changes Owners.
5. **Everything is audited.** Role edits, assignments, invitations, force-releases of locks, and every read of finance and contract data go in an append-only log.

## 2. The model

```
Person ──┬── Assignment(role, scope, expires?) ──► Role ──► Capabilities
Team ────┘                                              (set of names like file.checkout)
                         │
                         ▼
 Scope:  studio ► project ► subproject ► … ► folder/file   (an assignment applies to its scope and everything below)
```

- **Capability**: a named permission, `area.action` (`file.checkout`, `finance.read`, `canon.approve`). Each module declares its own in its manifest, so new modules extend the list without core changes.
- **Role**: a named set of capabilities, with a description. Roles are data, not code.
- **Assignment**: *this person (or team) has this role at this scope*, optionally until a date. A person can hold many assignments: Author on one series, Editor on another, Series Lead on a third.
- **Team**: a named group (Editors, Art, Launch crew). Assign a role to a team once, and membership decides who has it.
- **Scope**: the studio, a **project** (which includes all its subprojects; a Series and a Book are both just projects), or a single folder or file. The narrower the scope, the narrower the access. Freelancers and guests normally get a role scoped to one book or file, with an expiry.
- **Confidential**: any project can be marked confidential. Studio-wide assignments no longer reach it. Only people assigned at or below that node, plus holders of `confidential.access` (Owner by default), can see it. Its existence is hidden from everyone else, and the assistant (MCP) is disabled on it by default.

### Which projects a person can see

A project is for the people assigned to it. Someone who is not assigned to a project does not see it: not in the Projects tree (Manage series), the Series list, Notes or the Planner, not its manuscripts in Write, and not to the assistant, which is told of no project its person cannot see and cannot be pointed at one by naming its folder.

- **Assigned** means holding any role on the Project, or on a Project above it. A role on a Project (a series) covers its Books; a role on one Book covers that Book only. A role at the whole studio does not assign anyone to a project, and neither does a role on a file.
- **The Project above an assigned Book** is shown as a container so the Book has somewhere to sit; the series' other Books stay hidden.
- **Who sees every project:** whoever holds `confidential.access` at the studio, which is the Owner and an Admin by default. Nobody else needs it to do their work; give it deliberately.
- **Teams and expiry** work as everywhere: a role given to a team counts for its members, and an expired role stops showing the project.
- **Where it is applied.** The rule is one pure function (`projectVisibility` in the kernel). The app applies it to what it shows and to every change to a project, and the assistant's tools apply it too. On this computer the person using the app is the Owner of a Studio they made, so they see everything; the rule bites for a person who is not an Owner or Admin, and for the People page's "Projects they can see" for any person. A Studio that was only joined has its people and roles on its server (M2), so nothing is limited here until the server applies the same rule: this is shaping the interface, not security, in the sense of principle 1.
- **Market categories** are the library's, not a project's, and are not hidden.
- **Tasks, sign-offs and decisions** follow the same rule. A person sees and works on the records of the projects they are assigned to, and no others (a project shown only as the container of a Book they are on does not count). A task or a sign-off can be given **only to someone assigned to its project**: a studio-wide role does not qualify; a role on the project or the series above it does; the Owner and an Admin always qualify. Changing a task's assignee is checked the same way. What a person may do to a record is decided on its project, so a role given on one project lets them work there and nowhere else. A decision that belongs to no project is the studio's and is seen by anyone who may read decisions. The Dashboard, Planner, the project page, the stage gates' task counts and the assistant's tools all read through this.

### How a request is decided

`can(actor, capability, resource)` is one pure function used by the Worker, the desktop app and the tests:

1. Collect the actor's current assignments (direct and through teams), dropping expired ones.
2. Find assignments whose scope is the resource or an ancestor of it, and whose role contains the capability.
3. If the resource or an ancestor is confidential, keep only assignments at or below that confidential node (or the actor holding `confidential.access`).
4. Apply **workflow state**: the file's or record's current state may make it read-only or limit which transitions this role may perform.
5. For file edits the vault adds the **lock** rule on top: only the holder of a check-out can change that file, and `vault.force` is the only way to break the lock.
6. Return allow or deny **with the reason** (`allowed by Editor on Book 3 via team Editors`). The same function powers the admin **Explain access** tool.

### Who decides, and when the app asks

The server checks every call it receives; nothing the app decides can widen that. What the app *offers* (a greyed button, a page it does not list) it decides itself, from a snapshot of the person's own access:

- When a Studio is opened, and again only when the Studio's access counter (`access_version`) moves, the app asks for `accessSnapshot`: the assignments that apply to this person, the roles those give, their teams, and the projects they can see. It holds nothing about anyone else.
- `can`, `canOn`, `canAt`, `explain` and `visibleProjects` are then answered in the app by `AccessEvaluator` (`packages/service/src/evaluate.ts`), the same code the server runs for its own checks, so the two cannot disagree. `service/test/evaluate.test.ts` checks that they give the same answer for every default role at the Studio, on a book and on a series.
- The clock is read at each decision, so a role with an end date stops applying while the app is open. A role change made while someone is in the Studio reaches them within a few seconds, the time the access counter is trusted for.
- A Studio server from before the snapshot answers `accessSnapshot` with "not something the Studio does"; the app then asks the server each question, as it did before.
- On the server, a request works out the person's access once and reuses it for every check it makes; a check for anything but a read discards it.

Records that hang off a project (tasks, sign-offs, decisions, workflows) are read with the capability held on a project or anywhere (`work` in the evaluator), not only at the whole Studio: a role given on one series does not hold at the Studio.

## 3. Starting out

1. The Worker is deployed with a one-time **setup code** (a secret).
2. On first launch, **Create studio** asks for the code, the studio name and your name. You become the **Owner**, the code is destroyed, and the default roles are created.
3. You invite people (email invitation, or a link) and assign roles. Nothing else is needed to be productive: the defaults cover a working studio.
4. Anything beyond the defaults is done on **People & access** (below): Members, Invitations, Access by series, Roles, Teams, Security and the Audit log, on one page. Each person also shows a **Studio role** (Owner, Admin, Finance, Member or Guest): Owner, Admin and Finance are those roles held at the whole Studio; Member and Guest are the person's kind. It is a view of the records above, not another layer of rules ([OVERHAUL-PLAN.md](OVERHAUL-PLAN.md) section 8).

Before a server exists, the local vault runs the same model with you as the only Owner, so the role editor can be built and used from M1.

### Sign-in and invitations

Cadrel has no passwords, no emailed sign-in links and no sessions. **A device is a key.** Each computer or phone makes its own key pair when it joins a Studio; the Studio's server keeps only the public half and checks the signature on every request (a request is also refused if it is old or has been seen before). So "signing in" is *joining once*, and a person is whoever holds an accepted key.

- **The owner's first key** is set when the Studio is built (the Studio Manager, in Settings → Server). A linked phone is a second owner device.
- **An invitation is a single-use code**, made on People & access → Invitations (or by an owner device), shown once, kept by the Studio only as a hash, and valid for a lifetime the Studio sets (7 days by default; see Security policy). It names a person and, optionally, a role, one project and an end date. People & access makes the person a Member or a Guest and gives the series role (with its end date) as the invitation is made, so it is waiting when they join. Opening the link in Cadrel (or Cadrel Reader for a Beta Reader) makes a key on that device and joins it. An invitation that names no role gives no access until the owner gives a role per project.
- **Another device for the same person** needs a new invitation (or, for the owner, *Link a phone*). A lost or stolen device is removed from People (or Settings → Server, the Studio Manager, for an owner device); its key then stops working at once.
- **Email is optional and only carries invitations.** The Studio can email an invitation itself through Cloudflare Email Service (a beta, Workers Paid, a domain onboarded there); otherwise the owner copies the link or opens their own mail app. Nothing is emailed for sign-in, because there is no sign-in to email.

## 4. Default roles

Defaults are created as ordinary roles marked "default". Each has **Reset to default** (like MDEdit's project templates). When a later version adds a capability, a default role that has not been edited receives the sensible new capability automatically; an edited one does not, and the admin is shown a "new capabilities to review" list instead.

**Legend:** `M` manage (create, edit, configure) · `A` approve / decide · `W` write · `C` comment and respond only · `R` read · `—` none. "Own" roles (Author, Editor, Artist, Guest) apply within the books or files they are assigned; the others apply across the scope they are given (usually the studio).

| Area | Owner | Admin | Director | Series Lead | Author | Editor | Art Dir | Artist | Marketing | Analyst | Finance | Formatter | Guest | Beta Reader |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| People, teams, roles | M | M | R | — | — | — | — | — | — | — | — | — | — | — |
| Security policy, studio settings | M | M | — | — | — | — | — | — | — | — | — | — | — | — |
| Audit log | R | R | R | — | — | — | — | — | — | — | — | — | — | — |
| Force check-out (`vault.force`) | A | A | — | — | — | — | — | — | — | — | — | — | — | — |
| Confidential projects (`confidential.access`) | A | A | — | — | — | — | — | — | — | — | — | — | — | — |
| Catalogue: IP, series, books, editions | M | M | M | W | R | R | R | R | R | R | R | R | — | — |
| Workflow design (states, transitions) | M | M | M | — | — | — | — | — | — | — | — | — | — | — |
| Tasks and deadlines | M | M | M | M | W | W | M | W | M | W | W | — | W | — |
| Manuscripts | M | R | R | A | W | W | R | — | R | — | — | R | C | — |
| Beta reading (only the chapters switched on) | M | — | — | — | — | — | — | — | — | — | — | — | — | C |
| Editorial passes and queries | M | R | A | A | C | M | — | — | — | — | — | — | C | — |
| Canon / series bible | M | R | R | A | W | W | R | R | R | — | — | — | — | — |
| Assets, art, covers | M | R | A | A | C | R | M | W | R | R | — | R | C | — |
| Preflight | M | R | R | R | R | W | W | R | R | — | — | R | — | — |
| Launch and marketing | M | R | A | C | R | — | C | C | M | R | — | — | — | — |
| Market research | M | R | R | R | R | — | R | R | W | M | — | — | — | — |
| Sales (aggregates) | M | R | R | R | R | — | — | — | R | R | R | — | — | — |
| Royalties, payments, payouts | M | R | R | — | R | — | — | — | — | — | M | — | — | — |
| Contracts, credits, rights, revenue shares, costs | M | R | M | — | R | — | — | — | — | — | M | — | — | — |
| Format: design, editions, export | M | M | — | — | — | W | — | — | — | — | — | W | — | — |
| Assistant (MCP) | W | W | W | W | W | W | W | W | W | W | W | — | — | — |

Notes on the defaults:
- **Tasks, sign-offs and decisions** use the Tasks and deadlines row: Read sees them; Write (`task.edit`) makes and changes tasks assigned to you, asks for sign-offs and records decisions; Manage-level roles can also hand work to others (`task.assign`), reach anyone's task and withdraw anyone's request (`task.manage`). Answering a sign-off is not a capability: only the people it names can, whatever they hold. Decisions can be added by anyone who may write them and never changed or removed by anyone.
- **The production template** (docs/OVERHAUL-PLAN.md section 5): reading it, a project's plan and phase, and a re-plan proposal need `task.read` on the project; **planning** a Series or Book and **applying a re-plan** need `task.manage` there, and everyone the plan gives tasks to must be assigned to the project; asking for the rules to tick tasks needs `task.edit` there (any task the rules close is closed for the facts, not by the person). Saving the template needs `workflow.design`.
- **Moving a project between stages** (`project.stage`) is part of the Tasks and deadlines row, and a move can also name roles in its gate; the workflow, not this table, says which.
- **Owner** holds every capability, including ones modules add later, and cannot be restricted. There must always be at least one Owner.
- **Admin** runs the studio's setup (people, roles, security, workflows, vault) and **can see everything**, including finance, contracts and confidential projects. It differs from Owner only in that it cannot create or change Owners and cannot be given more than the Owner holds. Because Admin reads all data, reads of finance and contract data are logged for admins too.
- **Author** sees royalties for their *own* books only (agreements wait for M7). "Own" is a live author or co-author **credit** (as themselves or under a pen name they hold) or contribution on the book, so a book written together by several people shows to each of them. See *Finance and My Books* below.
- **Finance and My Books.** The *Royalties, payments, payouts* row governs the Finance module and the Finance sections of a book's page in My Books. In a Studio with a server, the publisher's Cadrel **publishes each book's figures month by month** to the Studio (after a KDP report is imported, or from My Books → *Publish earnings to authors*; needs `royalties.manage`), and the server decides who reads which book: whoever manages royalties, and Admin and Director (who hold `royalties.read` and `catalogue.edit`), read every book; anyone else holding `royalties.read` (an Author) reads only the books they are credited on, and every read is logged. Each published month holds one book alone, so a co-author never receives another book's figures. An Author's Finance page shows **only the charts and analysis and the Month view**, over their own books, read-only: no splits, payments, payouts, imports or rate overrides. The assistant on this computer (Cowork, Claude Code, any local MCP client) never reaches these figures. Claude Duet, through the Studio's remote connector, reads them read-only as the person who made its token: `finance_books`, `finance_royalties` and the other Finance tools need `royalties.read` and give exactly the books that person may see (an Author, only the books they wrote), the Studio's assistant switch and `assistant.use` must both be on, and each read is logged as the app logs it. An Author's My Books page still shows no Finance sections.
- **Canon** (the series bible, as records): anyone holding `canon.read` on the series or on a book in it reads the series' canon, and `canon.propose` on a book lets a person propose changes and run a continuity check of it. `canon.approve` (Series Lead, Owner) approves or rejects a proposal and implies the right to propose. Nothing becomes canon except through an approved proposal, and a fact is never edited: a change supersedes it. Dismissing, accepting or fixing a continuity finding belongs to whoever may change the manuscript (`manuscript.write` on the book) or approve canon; accepting one only *proposes* a canon change. The assistant can read canon, propose, and raise findings, and can do nothing else.
- **Guest** is the freelancer role (a Cadrel account with a narrow, expiring grant on specific books or files, no studio-wide visibility, no people directory, no assistant).
- **Beta Reader** is invited to the Studio like anyone else and has **no access until it is given a project**: a Beta Reader role on a project shows that project's *active manuscript* and nothing else of it (no tasks, briefs, canon, assets). Which **chapters** they see is switched per manuscript by the author (right-click the active manuscript in Write → *Manage Beta Read…*); the server builds the text from the switched-on chapters only, so a chapter that is off, and any chapter added later until it is switched on, never leaves the server. They hold `beta.read` and `beta.comment`, not `manuscript.read`, so they cannot reach the manuscript or its versions through the vault, only through that filtered view; their notes are kept apart from the author's until the author's Write takes them in.
- Two things the matrix cannot show: **workflow state** can narrow any cell (a manuscript in *Approved* is read-only to Authors and Editors), and **data cards** can restrict individual metadata fields (for example only Marketing edits blurb and keywords).

## 5. Flexible by design: what admins can configure

**Settings → People & Roles**
- **Roles**: create, copy, rename, delete; edit capabilities in a grouped checklist (by module, with plain-language descriptions); see **who holds this role**.
- **Assignments**: person or team × role × scope × optional expiry. Bulk assign to a team.
- **Teams**: create, manage membership.
- **Explain access**: pick a person and a book or file; see exactly which assignment allows or blocks each action.
- **View as**: preview the app as a role or person (read-only) before assigning.
- **Capability review**: capabilities added by new modules or versions that no role yet contains.

**People & access → Security** (owner, and anyone holding `studio.settings`). Only what the Studio can enforce is on the page; each row says where.

| Setting | Default | Enforced by |
|---|---|---|
| Invitation lifetime | 7 days (1 to 30) | the Studio's server, when an invitation is made (one already made keeps the date it was given) |
| Guest access ends after | not set (1 to 365 days) | the server: used when an invitation limited to one project names no end date of its own |
| Stale check-out warning | 7 days (1 to 90) | shown on the Files page, to the holder and to anyone who may force a release; **a lock is never released automatically** |
| The assistant | On | the Studio's service: when off, the assistant's record, editorial and project tools refuse for everyone, whatever their role holds |

Settings that are already controlled elsewhere, listed here so they are not looked for twice:

| Setting | Where it lives |
|---|---|
| Who may invite | the capability `people.invite` (Owner, Admin by default); change it in the role editor |
| Who may force a release | the capability `vault.force`; a typed reason, the data-loss confirmation and an audit entry are always required, and the holder is told by the check-out bar |
| Devices | People (members) and Settings → Server, the Studio Manager (owner devices): remove one and its key stops working |
| Confidential projects | optional per project; the assistant is off on them |
| Which AI tools may create or edit files | Settings → MCP, on each computer |
| Audit retention | kept indefinitely |

**Not planned**, because Cadrel's sign-in is a device key and these belong to a different design: a second factor, a session length, single sign-on, a revocable refresh token. Also **not built**: deleting a departed person's cached local copies on their computer the next time it connects (a person's computer keeps what it already has; remove access and revoke the device, and treat files already on a machine as theirs to have had).

## 6. Guardrails

- A person with `roles.manage` can grant any ordinary role, but only governance capabilities they hold themselves, and never to themselves. Unknown capabilities are refused.
- The last Owner cannot be removed, demoted or expired.
- Removing a capability from a role takes effect on the next request; there is no cached permission beyond a short token lifetime (minutes).
- Deleting a role needs it to be unassigned, or an explicit replacement role chosen.
- Reading finance, contract and revenue-share data is logged, not only writing it.
- Invitations, grants and role changes notify the person affected and are visible to Owners.

## 7. Data model (D1 and the desktop cache)

`person` (with its membership `kind`: employee, contractor or guest, folded in since one database is one studio), `pen_name` and `pen_name_person`, `team`, `team_member`, `role(id, studio_id, name, description, template_key, all_caps)`, `role_capability(role_id, capability)`, `capability_seen(capability)` (what the capability review has shown), `assignment(id, subject_kind person | team, subject_id, role_id, scope_kind, scope_id, expires_at, granted_by, granted_at)` (built: migration `0004_people_roles.sql`), `node.confidential`, `invite`, `device_session`, `policy(key, value)`, `audit(at, actor, action, target, detail)`, and `workflow_transition_role(transition_id, role_id)` so each transition says which roles may perform it.

## 8. Tests

- A table-driven matrix test: every default role × every capability × representative resources, checked against this document's table.
- Property tests: no sequence of admin actions lets a person gain a capability the granter lacked; the last Owner is protected; expired and removed assignments deny; adding a confidential flag never widens access.
- `explain()` and `can()` must agree for every case.
- Two-client scenarios against the Worker running locally (Miniflare): author vs editor, guest isolation, force release, revoked access.

### The assistant's queue

Giving a task to the assistant, running, reviewing and accepting its work all go through the Studio's service and are checked at each step: the person needs `assistant.use` on the task's project, the Studio's *assistant* policy must be on, and the project must not be in a **confidential** Series. A job runs with the permissions of the person who gave the task, whichever runner takes it. A proposal may only hold the files its skill writes (or files under `Assistant/`), and nothing is written until that person accepts. Marking a Series confidential needs `catalogue.edit` on it or `security.policy`, and cancels its waiting jobs. Claude Duet's connector on the Studio's server takes a per-person token (`Authorization: Bearer`): only its hash is stored, it acts as its person and no more, and the person can revoke it.

### Audit log

Every change the server makes writes a row to `audit` (when, who, what, to what, and a JSON detail). People & access → Audit log reads it through `people.audit`, which needs `audit.read` (Owner and Admin). Rows cannot be changed or removed from the app.
