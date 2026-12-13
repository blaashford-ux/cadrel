/**
 * The Design bar (saved whole-book looks) and the Editions step of Format (FORMAT-PLAN.md, F1). A design set works like a matter set: named,
 * Studio-wide, linked by a Book and laid under the Book's own choices. Editions are the outputs one Book makes: Kindle, Wide, paperback…
 */
import { useEffect, useState } from 'react';
import { designFrom, type DesignSet } from '../shared/designSets';
import { EDITION_KINDS, EDITION_TEMPLATES, editionFromTemplate, isPrint, outputsFromEditions, PAPERS, type Edition, type EditionKind } from '../shared/export/editions';
import type { BookDetails } from '../shared/export/model';
import { Field, Select, Toggle } from './formParts';
import { TRIM_OPTIONS } from './exportForms';

const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** The Studio's saved design sets. */
export function useDesignSets(reloadKey: unknown): DesignSet[] {
  const [sets, setSets] = useState<DesignSet[]>([]);
  useEffect(() => {
    let live = true;
    void window.cadrelWrite.listDesignSets?.().then((s) => live && setSets(s), () => undefined);
    return () => {
      live = false;
    };
  }, [reloadKey]);
  return sets;
}

export function DesignSetBar({
  file,
  books,
  sets,
  linked,
  current,
  saveFirst,
  locked,
  canManage,
  onChanged
}: {
  file: string;
  /** The Books of the Series with the design set each uses. */
  books: { file: string; design?: { design: string | null } }[];
  sets: DesignSet[];
  linked: DesignSet | undefined;
  /** The Book as the form shows it now, for *Save as a set*. */
  current: BookDetails;
  saveFirst(): Promise<void>;
  locked: boolean;
  /** Whether the person may create, change and delete design sets (`design.manage`); anyone who formats may still pick one. */
  canManage: boolean;
  onChanged(): void;
}) {
  const [naming, setNaming] = useState<null | { mode: 'new' | 'rename'; name: string }>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setNaming(null);
    setConfirmDelete(false);
  }, [file]);
  const api = window.cadrelWrite;
  const users = linked ? books.filter((b) => b.design?.design === linked.id) : [];
  const off = locked || busy;
  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
      onChanged();
    } catch (e) {
      setError(clean(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="matter-bar" aria-label="Design set">
        <span>Look</span>
        <select
          aria-label="Design set"
          disabled={off}
          value={linked?.id ?? ''}
          onChange={(e) => {
            const id = e.target.value || null; // read now: the select is redrawn while the save runs
            void run(async () => (await saveFirst(), void (await api.linkDesign?.(file, id, true))));
          }}
        >
          <option value="">This book’s own</option>
          {sets.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        {linked ? (
          <>
            <span className="muted small">
              “{linked.name}” · used by {users.length} book{users.length === 1 ? '' : 's'} here. Changes below are this book’s own.
            </span>
            {canManage && (
              <button type="button" disabled={off} title="Save this book’s look into the set, so every book using it follows" onClick={() => void run(async () => (await saveFirst(), await api.saveDesignSet?.({ id: linked.id, overrides: designFrom(current) }), void (await api.linkDesign?.(file, linked.id))))}>
                Update the set from this book
              </button>
            )}
            {canManage && (
              <button type="button" disabled={off} onClick={() => setNaming({ mode: 'rename', name: linked.name })}>
                Rename
              </button>
            )}
            <button type="button" disabled={off} title="This book keeps the set’s look as its own; the set is left as it is" onClick={() => void run(async () => (await saveFirst(), void (await api.linkDesign?.(file, null, true))))}>
              Make a copy for this book only
            </button>
            {canManage && (
              <button type="button" className="danger" disabled={off} onClick={() => setConfirmDelete(true)}>
                Delete set
              </button>
            )}
          </>
        ) : (
          canManage && (
            <button type="button" disabled={off} onClick={() => setNaming({ mode: 'new', name: '' })}>
              Save as a set…
            </button>
          )
        )}
      </div>
      {naming && (
        <form
          className="inline matter-name"
          onSubmit={(e) => {
            e.preventDefault();
            const name = naming.name.trim();
            if (!name) return;
            void run(async () => {
              if (naming.mode === 'rename' && linked) await api.saveDesignSet?.({ id: linked.id, name });
              else {
                await saveFirst();
                const saved = await api.saveDesignSet?.({ name, overrides: designFrom(current) });
                if (saved) await api.linkDesign?.(file, saved.id);
              }
              setNaming(null);
            });
          }}
        >
          <input autoFocus aria-label="Set name" placeholder="Name, e.g. “Pulp”" value={naming.name} onChange={(e) => setNaming({ ...naming, name: e.target.value })} />
          <button type="button" onClick={() => setNaming(null)}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!naming.name.trim() || busy}>
            {naming.mode === 'rename' ? 'Rename' : 'Save set'}
          </button>
        </form>
      )}
      {confirmDelete && linked && (
        <div className="banner warn" role="alert">
          Delete “{linked.name}”? {users.length > 0 ? `The ${users.length} book${users.length === 1 ? '' : 's'} using it keep${users.length === 1 ? 's' : ''} its look as ${users.length === 1 ? 'its' : 'their'} own.` : 'No book here uses it.'} Books in other Series that use it go back to their own look.
          <div className="inline">
            <button type="button" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await saveFirst();
                  for (const b of users) await api.linkDesign?.(b.file, null, true);
                  await api.deleteDesignSet?.(linked.id);
                  setConfirmDelete(false);
                })
              }
            >
              Delete set
            </button>
          </div>
        </div>
      )}
      {error && <div className="banner error">{error}</div>}
    </>
  );
}

// ---- editions ---------------------------------------------------------------------------------

const KIND_LABEL: Record<EditionKind, string> = { ebook: 'eBook', paperback: 'Paperback', hardcover: 'Hardcover', largePrint: 'Large print', word: 'Word' };
const PAPER_LABEL: Record<(typeof PAPERS)[number], string> = { white: 'White', cream: 'Cream', colourStandard: 'Colour (standard)', colourPremium: 'Colour (premium)' };
export const INGRAM_NOTE = 'Cadrel doesn’t make IngramSpark print files (they need PDF/X). Use a KDP paperback or hardcover edition, or convert the PDF with another tool.';

/** The Book's details with its outputs and page sizes following a list of editions (the export code still reads these fields). */
export function applyEditions(d: BookDetails, editions: readonly Edition[]): void {
  d.export.outputs = outputsFromEditions(editions);
  const print = editions.find((e) => isPrint(e.kind) && e.trim);
  if (print) d.export.pdf.trim = print.trim;
  const word = editions.find((e) => e.kind === 'word' && e.trim);
  if (word) d.export.docx.trim = word.trim;
}

export function EditionList({ editions, onChange, locked }: { editions: Edition[]; onChange(next: Edition[]): void; locked: boolean }) {
  const [template, setTemplate] = useState(EDITION_TEMPLATES[0].id);
  const patch = (id: string, change: Partial<Edition>) => onChange(editions.map((e) => (e.id === id ? { ...e, ...change } : e)));
  const add = (t = EDITION_TEMPLATES.find((x) => x.id === template)!) => onChange([...editions, editionFromTemplate(t, editions)]);
  return (
    <section>
      <h4>Editions</h4>
      <p className="muted small">One Book, many editions: each has its own ISBN and, for print, trim and paper. Export makes every edition listed here.</p>
      {editions.length === 0 && <div className="banner warn">No editions: nothing will be made. Add one below.</div>}
      {editions.map((e) => (
        <div className="output-block edition" key={e.id} aria-label={`Edition ${e.name}`}>
          <div className="inline">
            <strong>{KIND_LABEL[e.kind]}</strong>
            <Field label="Name" value={e.name} onChange={(v) => patch(e.id, { name: v })} />
            <button type="button" disabled={locked} onClick={() => onChange([...editions, editionFromTemplate({ ...e, id: e.id }, editions)])}>
              Duplicate
            </button>
            <button type="button" className="danger" disabled={locked} onClick={() => onChange(editions.filter((x) => x.id !== e.id))}>
              Remove
            </button>
          </div>
          <div className="row3">
            <Field label="ISBN" value={e.isbn} onChange={(v) => patch(e.id, { isbn: v })} hint={isPrint(e.kind) && !e.isbn ? 'Optional: KDP assigns its own.' : undefined} />
            {(isPrint(e.kind) || e.kind === 'word') && <Select label={e.kind === 'word' ? 'Page size' : 'Trim size'} value={e.trim || '5.5x8.5'} options={TRIM_OPTIONS} onChange={(v) => patch(e.id, { trim: v })} />}
            {isPrint(e.kind) && <Select label="Paper" value={e.paper} options={PAPERS.map((p) => ({ value: p, label: PAPER_LABEL[p] }))} onChange={(v) => patch(e.id, { paper: v })} />}
          </div>
          {isPrint(e.kind) && <Toggle label="Images run to the page edge (bleed)" checked={e.bleed} onChange={(v) => patch(e.id, { bleed: v })} />}
        </div>
      ))}
      <div className="inline">
        <select aria-label="Edition to add" disabled={locked} value={template} onChange={(e) => setTemplate(e.target.value)}>
          {EDITION_TEMPLATES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
          <option value="ingram" disabled>
            IngramSpark print (not available)
          </option>
        </select>
        <button type="button" disabled={locked} onClick={() => add()}>
          Add edition
        </button>
      </div>
      <p className="muted small">{INGRAM_NOTE}</p>
    </section>
  );
}

/** Which edition the preview stands for. Ebook editions show the EPUB; print editions show the ebook until the print preview arrives. */
export function EditionPicker({ editions, value, onChange }: { editions: Edition[]; value: string | null; onChange(id: string): void }) {
  if (editions.length < 2) return null;
  const chosen = editions.find((e) => e.id === value) ?? editions[0];
  return (
    <span className="edition-picker">
      <select aria-label="Edition" value={chosen.id} onChange={(e) => onChange(e.target.value)}>
        {editions.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
      {chosen.kind !== 'ebook' && <span className="muted small">The page preview for {KIND_LABEL[chosen.kind].toLowerCase()} editions comes with print; this shows the ebook.</span>}
    </span>
  );
}

export { EDITION_KINDS };
