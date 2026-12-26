import { askName, askConfirm } from '@cadrel/ui';
/**
 * The Design bar (saved whole-book looks) and the Editions step of Format (FORMAT-PLAN.md, F1). A design set works like a matter set: named,
 * Studio-wide, linked by a Book and laid under the Book's own choices. Editions are the outputs one Book makes: Kindle, Wide, paperback…
 */
import { useEffect, useState } from 'react';
import { designFrom, type DesignSet } from '../shared/designSets';
import { CHANNELS, EDITION_KINDS, EDITION_TEMPLATES, EDITION_TEMPLATES as TEMPLATES, editionFromTemplate, isPrint, outputsFromEditions, PAPERS, type Edition, type EditionKind } from '../shared/export/editions';
import type { BookDetails } from '../shared/export/model';
import { profileInputFromBook, type FormatProfile, type ProfilePlan } from '../shared/formatProfiles';
import { ProfileThumb } from './ProfileThumb';
import { Field, Select, Toggle } from './formParts';
import { TRIM_OPTIONS, trimOptionsFor } from './exportForms';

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
const CHANNEL_LABEL: Record<(typeof CHANNELS)[number], string> = { kdp: 'Amazon KDP', apple: 'Apple Books', kobo: 'Kobo', google: 'Google Play Books', bn: 'Barnes & Noble Press', d2d: 'Draft2Digital', universal: 'Any store (wide)' };
export const INGRAM_NOTE = 'Cadrel doesn’t make IngramSpark print files (they need PDF/X). Use a KDP paperback or hardcover edition, or convert the PDF with another tool.';

export { applyEditions } from '../shared/export/applyEditions';

/** What one edition may say differently from the book, besides its matter. */
export const OWN_FIELDS: [path: string, label: string][] = [['title', 'Title'], ['author', 'Author or pen name'], ['export.epub.description', 'Description']];

/** Makes or opens the edition's cover in Art (docs/UX-PLAN.md step 22). Only inside Cadrel, where Art is. */
function CoverButton({ file, editionId }: { file: string; editionId: string }) {
  const host = (window as unknown as { cadrelScope?: { coverFor?(file: string, editionId: string): Promise<boolean>; openCover?(file: string, editionId: string): Promise<void> } }).cadrelScope;
  const [has, setHas] = useState(false);
  useEffect(() => void host?.coverFor?.(file, editionId).then(setHas, () => undefined), [host, file, editionId]);
  if (!host?.openCover) return null;
  return (
    <button type="button" onClick={() => void host.openCover!(file, editionId)}>
      {has ? 'Open cover' : 'Create cover'}
    </button>
  );
}

export function EditionList({ editions, onChange, locked, file }: { editions: Edition[]; onChange(next: Edition[]): void; locked: boolean; file?: string }) {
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
            {e.kind === 'ebook' && <Select label="Store" value={e.channel} options={CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] }))} onChange={(v) => patch(e.id, { channel: v as Edition['channel'] })} />}
            {(isPrint(e.kind) || e.kind === 'word') && <Select label={e.kind === 'word' ? 'Page size' : 'Trim size'} value={e.trim || '5.5x8.5'} options={e.kind === 'hardcover' ? trimOptionsFor('hardcover') : TRIM_OPTIONS} onChange={(v) => patch(e.id, { trim: v })} />}
            {isPrint(e.kind) && <Select label="Paper" value={e.paper} options={PAPERS.map((p) => ({ value: p, label: PAPER_LABEL[p] }))} onChange={(v) => patch(e.id, { paper: v })} />}
          </div>
          {isPrint(e.kind) && <Toggle label="Images run to the page edge (bleed)" checked={e.bleed} onChange={(v) => patch(e.id, { bleed: v })} />}
          {isPrint(e.kind) && file && <CoverButton file={file} editionId={e.id} />}
          {e.kind === 'ebook' && e.channel === 'kdp' && <p className="muted small">Made for Kindle: a plain-border stylesheet, no links to other stores.</p>}
          {e.kind === 'hardcover' && <p className="muted small">KDP case-laminate hardcover: 75 to 550 pages, in KDP’s hardcover sizes.</p>}
          {e.kind === 'largePrint' && <p className="muted small">Large print: 16 pt type, looser lines, and “Large Print Edition” on the title and copyright pages.</p>}
          <details>
            <summary>This edition’s own title, author or description{OWN_FIELDS.some(([p]) => p in e.overrides) ? ' (overridden)' : ''}</summary>
            <p className="muted small">Leave a box empty to use the book’s, from Book details.</p>
            {OWN_FIELDS.map(([p, label]) => (
              <Field
                key={p}
                label={label}
                value={String(e.overrides[p] ?? '')}
                onChange={(v) => patch(e.id, { overrides: v ? { ...e.overrides, [p]: v } : Object.fromEntries(Object.entries(e.overrides).filter(([k]) => k !== p)) })}
              />
            ))}
          </details>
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
    </span>
  );
}

export { EDITION_KINDS };

// ---- Format as…: one picker for a profile ------------------------------------------------------


const templateName = (id: string) => TEMPLATES.find((t) => t.id === id)?.name ?? id;

/** What a profile is made of, in a line. */
export const profileSummary = (p: FormatProfile, designs: DesignSet[]): string =>
  [p.design ? `${designs.find((d) => d.id === p.design)?.name ?? 'a design set'} design` : 'your own design', p.editions.length ? p.editions.map(templateName).join(', ') : 'no editions'].join(' · ');

/** What the Format as… panel shows; kept by the page, which redraws from scratch while it reads the Book again after an apply. */
export interface FormatAsSession {
  open: boolean;
  done: { plan: ProfilePlan; undo: string | null } | null;
}
export const NO_SESSION: FormatAsSession = { open: false, done: null };

export function FormatAs({
  file,
  books,
  current,
  bookSetup,
  designs,
  saveFirst,
  locked,
  canManage,
  onChanged,
  session,
  setSession
}: {
  session: FormatAsSession;
  setSession(s: FormatAsSession): void;
  file: string;
  /** The Series' Books, for applying a profile to the others. */
  books: { file: string; label: string; closed: boolean }[];
  /** The Book's details as they look now, for the pictures. */
  current: BookDetails;
  /** The Book's design, matter links and editions, for saving them as a profile. */
  bookSetup: { design: string | null; front: string | null; back: string | null; editions: Edition[] };
  designs: DesignSet[];
  saveFirst(): Promise<void>;
  locked: boolean;
  canManage: boolean;
  onChanged(): void;
}) {
  const api = window.cadrelWrite;
  const { open, done } = session;
  const setOpen = (o: boolean) => setSession({ ...session, open: o });
  const setDone = (d: FormatAsSession['done']) => setSession({ ...session, done: d });
  const [profiles, setProfiles] = useState<FormatProfile[]>([]);
  const [chosen, setChosen] = useState<string>('');
  const [plan, setPlan] = useState<ProfilePlan | null>(null);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [others, setOthers] = useState<{ id: string; message: string | null } | null>(null);
  const otherBooks = books.filter((b) => b.file !== file && !b.closed);
  const reload = async (pick?: string) => {
    const list = await api.listFormatProfiles!();
    setProfiles(list);
    setChosen((c) => pick ?? (list.some((p) => p.id === c) ? c : list[0]?.id ?? ''));
  };
  useEffect(() => {
    if (!open || !api.listFormatProfiles) return;
    let live = true;
    void Promise.all([api.listFormatProfiles(), api.defaultFormatProfile?.(file)]).then(([list, def]) => {
      if (!live) return;
      setProfiles(list);
      setChosen((c) => c || def?.id || list[0]?.id || '');
    }, (e) => live && setError(clean(e)));
    return () => {
      live = false;
    };
  }, [open, file]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setPlan(null);
    setReplace(false);
    if (!open || !chosen || !api.planFormatProfile) return;
    let live = true;
    void api.planFormatProfile(file, chosen).then((p) => live && setPlan(p), (e) => live && setError(clean(e)));
    return () => {
      live = false;
    };
  }, [open, chosen, file]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!api.listFormatProfiles) return null;
  const profile = profiles.find((p) => p.id === chosen);
  const nothing = plan && plan.links.length === 0 && plan.addedEditions.length === 0;
  const need = plan && plan.replacedFields.length > 0 && !replace;
  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(clean(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" disabled={locked} aria-expanded={open} onClick={() => setSession({ open: !open, done: null })}>
        Format as…
      </button>
      {open && (
        <section className="format-as banner" aria-label="Format as">
          <div className="inline">
            <label>
              Profile{' '}
              <select aria-label="Profile" value={chosen} onChange={(e) => (setChosen(e.target.value), setDone(null))}>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            {profile && <span className="muted small">{profileSummary(profile, designs)}</span>}
            <span className="spacer" />
            <button type="button" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
          <div className="profile-strip" role="group" aria-label="Profiles">
            {profiles.map((p) => (
              <button key={p.id} type="button" className="profile-card" aria-pressed={p.id === chosen} aria-label={`Use ${p.name}`} onClick={() => (setChosen(p.id), setDone(null))}>
                <ProfileThumb file={file} details={current} profile={p} designs={designs} />
                {p.name}
              </button>
            ))}
          </div>
          {canManage && profile && (
            <div className="profile-manage">
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(async () => reload((await api.saveFormatProfile!({ name: `${profile.name} copy`, design: profile.design, front: profile.front, back: profile.back, editions: profile.editions })).id))}
              >
                Duplicate
              </button>
              {!profile.builtin && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void askName({ title: 'Rename the profile', value: profile.name, action: 'Rename' }).then((name) => {
                      if (name && name !== profile.name) void run(async () => reload((await api.saveFormatProfile!({ id: profile.id, name })).id));
                    })}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    title="Books that used it keep the sets it linked"
                    onClick={async () => (await askConfirm({ title: 'Delete profile', body: `Delete the profile “${profile.name}”? Books already formatted with it keep their settings.`, action: 'Delete' })) && void run(async () => (await api.deleteFormatProfile!(profile.id), await reload()))}
                  >
                    Delete
                  </button>
                </>
              )}
              <input aria-label="New profile name" placeholder="Name for a new profile" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <button
                type="button"
                disabled={busy || !newName.trim()}
                title="Saves this Book’s look, matter and editions as a profile other Books can use"
                onClick={() => void run(async () => (await reload((await api.saveFormatProfile!(profileInputFromBook(newName.trim(), bookSetup))).id), setNewName('')))}
              >
                Save this Book’s setup as a profile
              </button>
            </div>
          )}
          {plan && !done && (
            <div aria-live="polite">
              {nothing ? (
                <p>This Book already has everything “{plan.profile.name}” sets: nothing would change.</p>
              ) : (
                <ul>
                  {plan.links.map((l) => (
                    <li key={l.kind}>
                      {l.kind === 'design' ? 'Look' : l.kind === 'front' ? 'Front matter' : 'Back matter'}: {l.from ? `${l.from} → ` : ''}“{l.to}”
                    </li>
                  ))}
                  {plan.addedEditions.map((e) => (
                    <li key={e.id}>Add edition: {e.name}</li>
                  ))}
                </ul>
              )}
              {plan.missing.length > 0 && <p className="muted small">Left out because it no longer exists: {plan.missing.join(', ')}.</p>}
              {plan.replacedFields.length > 0 && (
                <label className="toggle">
                  <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
                  <span>
                    Replace {plan.replacedFields.length} look setting{plan.replacedFields.length === 1 ? '' : 's'} this Book set itself ({plan.replacedFields.slice(0, 4).join(', ')}
                    {plan.replacedFields.length > 4 ? '…' : ''})
                  </span>
                </label>
              )}
              <div className="inline">
                <button
                  type="button"
                  className="primary"
                  disabled={busy || !!nothing || !!need}
                  onClick={() =>
                    void run(async () => {
                      await saveFirst();
                      setSession({ open: true, done: await api.applyFormatProfile!(file, chosen, replace) });
                      onChanged();
                    })
                  }
                >
                  Apply
                </button>
                {canManage && profile && (
                  <button type="button" disabled={busy} title="Books added to this Series start from this profile" onClick={() => void run(async () => (await api.setDefaultFormatProfile!(file, chosen), setOthers({ id: chosen, message: null })))}>
                    Make it this Series’ default
                  </button>
                )}
                {others?.id === chosen && others.message === null && otherBooks.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const done: string[] = [];
                        const asked: string[] = [];
                        for (const b of otherBooks) {
                          try {
                            await api.applyFormatProfile!(b.file, chosen, false);
                            done.push(b.label);
                          } catch {
                            asked.push(b.label); // it would replace look settings that Book set itself: apply it there, where the choice is shown
                          }
                        }
                        setOthers({ id: chosen, message: `Applied to ${done.length} other book${done.length === 1 ? '' : 's'}.${asked.length ? ` ${asked.join(', ')} ${asked.length === 1 ? 'has' : 'have'} look settings of their own: open ${asked.length === 1 ? 'it' : 'each'} and use Format as… to choose.` : ''}` });
                      })
                    }
                  >
                    Apply to the other {otherBooks.length} book{otherBooks.length === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            </div>
          )}
          {done && (
            <p role="status">
              Applied “{done.plan.profile.name}”{done.plan.addedEditions.length ? `, with ${done.plan.addedEditions.length} new edition${done.plan.addedEditions.length === 1 ? '' : 's'}` : ''}.{' '}
              {done.undo && (
                <button type="button" disabled={busy} onClick={() => void run(async () => (await api.undoFormat!(file, done.undo!), setSession({ open: true, done: null }), onChanged()))}>
                  Undo
                </button>
              )}
            </p>
          )}
          {others?.message && <p role="status">{others.message}</p>}
          {error && <div className="banner error">{error}</div>}
        </section>
      )}
    </>
  );
}
