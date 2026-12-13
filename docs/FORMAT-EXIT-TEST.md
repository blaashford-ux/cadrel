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
