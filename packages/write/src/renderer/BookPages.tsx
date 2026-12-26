import { useSaveOnLeave } from '@cadrel/ui';
/**
 * Cadrel's Matter and Export pages, shown in Write's own view in place of the editor (the shell asks for them by mode, as it does for
 * Read). Matter: the front and back matter of each Book, as saved sets that any Book can use, or the Book's own. Export: one Book put
 * together from its manuscript, front matter, back matter and cover, with every export setting.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MatterBook } from '../shared/api';
import { getPath, LEAF_PATHS, setPath, type Overrides } from '../shared/export/layers';
import type { BookDetails } from '../shared/export/model';
import { MATTER_KINDS, MATTER_LABEL, MATTER_PATHS, matterFrom, type MatterKind, type MatterSet } from '../shared/matterSets';
import { basename } from '../shared/paths';
import { scopedFolders, type WriteScope } from '../shared/scope';
import { BackMatterForm, FrontMatterForm, TitleCopyrightForm } from './bookForms';
import { BookToolsProvider } from './bookTools';
import { LayerProvider, type LayerEditor } from './layerEditor';
import { useBookLayers } from './useBookLayers';

const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** A manuscript in the Series, with what to call its Book. */
export interface ScopeBook extends MatterBook {
  label: string;
  closed: boolean;
  /** Its folder belongs to the Book Cadrel is showing. */
  current: boolean;
}

/** The manuscripts of every Write project linked to the Series (the Book's first), or null while loading. */
export function useScopeBooks(scope: WriteScope | null, reloadKey: unknown) {
  const [books, setBooks] = useState<ScopeBook[] | null>(null);
  /** The Book the list was made for (null: all of the Series' Books), so a page can tell the list has caught up with the header. */
  const [forBook, setForBook] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const api = window.cadrelWrite;
    const folders = scopedFolders(scope);
    if (!folders || !api.matterBooks) {
      setBooks(folders ? [] : null);
      return;
    }
    void (async () => {
      try {
        const root = (await api.getProjectsConfig()).root;
        const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/';
        const bookFolders = new Set(scope?.links.filter((l) => l.module === 'write' && scope.book && l.bookId === scope.book).map((l) => l.ref));
        const out: ScopeBook[] = [];
        for (const f of folders) {
          const list = await api.matterBooks!(`${root.replace(/[\\/]+$/, '')}${sep}${f.folder}`).catch(() => [] as MatterBook[]);
          for (const b of list) out.push({ ...b, label: list.length > 1 ? `${f.label} · ${b.title || basename(b.file)}` : f.label === 'Series' ? b.title || basename(b.file) : f.label, closed: f.closed, current: bookFolders.has(f.folder) });
        }
        out.sort((a, b) => Number(b.current) - Number(a.current));
        if (live) {
          setBooks(out);
          setForBook(scope?.book ?? null);
          setError(null);
        }
      } catch (e) {
        if (live) setError(clean(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [scope, reloadKey]);
  return { books, error, forBook };
}

/**
 * The manuscript a page works on: the Book chosen in Cadrel's Series header (the page follows it when it changes), else the one the person
 * picked here, else the first. Returns the file and a way to pick another.
 */
export function useBookFile(books: ScopeBook[] | null, forBook: string | null | undefined): readonly [string | null, (file: string) => void, boolean] {
  const [file, setFile] = useState<string | null>(null);
  /** A Book is chosen in the header but none of the manuscripts listed belongs to it: never quietly work on another Book's file. */
  const [missing, setMissing] = useState(false);
  const followed = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!books) return;
    if (forBook !== undefined && followed.current !== forBook) {
      followed.current = forBook;
      const mine = forBook ? books.find((b) => b.current) : undefined;
      setMissing(!!forBook && !mine);
      return void setFile(mine ? mine.file : forBook ? null : books[0]?.file ?? null);
    }
    if (file && !books.some((b) => b.file === file)) setFile(null);
    else if (!file && !missing) setFile(books[0]?.file ?? null);
  }, [books, forBook, file, missing]);
  return [file, (f: string) => (setMissing(false), setFile(f)), missing] as const;
}

/** The Studio's saved sets. */
export function useMatterSets(reloadKey: unknown) {
  const [sets, setSets] = useState<MatterSet[]>([]);
  useEffect(() => {
    let live = true;
    void window.cadrelWrite.listMatterSets?.().then((s) => live && setSets(s), () => undefined);
    return () => {
      live = false;
    };
  }, [reloadKey]);
  return sets;
}

export function BookPicker({ books, file, onPick }: { books: ScopeBook[]; file: string | null; onPick(file: string): void }) {
  if (books.length < 2) return null;
  return (
    <label className="field inline-field">
      <span>Book</span>
      <select aria-label="Book" value={file ?? ''} onChange={(e) => onPick(e.target.value)}>
        {books.map((b) => (
          <option key={b.file} value={b.file}>
            {b.label}
            {b.closed ? ' (closed)' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

export function NoBooks({ what }: { what: string }) {
  return (
    <div className="book-page">
      <h2>{what}</h2>
      <p className="muted">No manuscript in this Series yet. Link a Write project to a Book and set a file in it as a manuscript, then come back here.</p>
    </div>
  );
}

/**
 * Which set a Book uses for one kind of matter. Choosing a set replaces the Book's own pages of that kind, so that is asked first, with
 * the way to keep them (save them as a set) right there.
 */
export function MatterChooser({
  book,
  kind,
  sets,
  disabled,
  before,
  onChanged
}: {
  book: { file: string; matter: MatterBook['matter'] };
  kind: MatterKind;
  sets: MatterSet[];
  disabled?: boolean;
  /** Runs before the link changes (to save unsaved edits). */
  before?(): Promise<void>;
  onChanged(): void;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = book.matter[kind];
  const mine = sets.filter((s) => s.kind === kind);
  const link = async (id: string | null, copy = false) => {
    setBusy(true);
    setError(null);
    try {
      await before?.();
      await window.cadrelWrite.linkMatter?.(book.file, kind, id, copy);
      setPending(null);
      onChanged();
    } catch (e) {
      setError(clean(e));
    } finally {
      setBusy(false);
    }
  };
  const choose = (v: string) => {
    if (v === '') return void link(null, true); // back to its own: keep the set's pages, so nothing visible changes
    if (current === null) return setPending(v); // the Book's own pages would be replaced: ask
    void link(v);
  };
  const pendingName = mine.find((s) => s.id === pending)?.name;
  return (
    <div className="matter-chooser">
      <select aria-label={`${MATTER_LABEL[kind]} for ${basename(book.file)}`} value={pending ?? current ?? ''} disabled={disabled || busy} onChange={(e) => choose(e.target.value)}>
        <option value="">This book’s own</option>
        {mine.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
        {current && !mine.some((s) => s.id === current) && <option value={current}>(a deleted set)</option>}
      </select>
      {pending && (
        <div className="banner warn" role="alert">
          Use “{pendingName}” for this book’s {MATTER_LABEL[kind].toLowerCase()}? Its own {kind} pages are replaced by the set’s.
          <div className="inline">
            <button type="button" onClick={() => setPending(null)}>
              Cancel
            </button>
            <button type="button" className="primary" disabled={busy} onClick={() => void link(pending)}>
              Use the set
            </button>
          </div>
        </div>
      )}
      {error && <div className="banner error">{error}</div>}
    </div>
  );
}

/** The forms for one Book, where the fields of a linked set edit the set (a draft until saved) and everything else edits the Book. */
export function useMatterEditor(layer: LayerEditor | null, link: MatterBook['matter'] | undefined, sets: MatterSet[]) {
  const [drafts, setDrafts] = useState<Partial<Record<MatterKind, Overrides>>>({});
  const linked = useMemo(() => {
    const out: Partial<Record<MatterKind, MatterSet>> = {};
    for (const k of MATTER_KINDS) {
      const s = link?.[k] ? sets.find((x) => x.id === link[k] && x.kind === k) : undefined;
      if (s) out[k] = s;
    }
    return out;
  }, [link, sets]);
  /** Fields that edit a set: those of a linked kind the Book does not set itself. */
  const setPathOf = useMemo(() => {
    const m = new Map<string, MatterKind>();
    if (layer) for (const k of MATTER_KINDS) if (linked[k]) for (const p of MATTER_PATHS[k]) if (!layer.isOwn(p)) m.set(p, k);
    return m;
  }, [layer, linked]);
  const view: BookDetails | null = useMemo(() => {
    if (!layer) return null;
    const d = structuredClone(layer.details) as unknown as Record<string, unknown>;
    for (const [p, k] of setPathOf) {
      const o = drafts[k] ?? linked[k]!.overrides;
      if (p in o) setPath(d, p, structuredClone(o[p]));
    }
    return d as unknown as BookDetails;
  }, [layer, drafts, linked, setPathOf]);

  const set = useCallback(
    (patch: Partial<BookDetails>) => {
      if (!layer || !view) return;
      const next = { ...view, ...patch } as BookDetails;
      layer.edit((d) => {
        for (const p of LEAF_PATHS) if (!setPathOf.has(p)) setPath(d as unknown as Record<string, unknown>, p, structuredClone(getPath(next, p)));
        d.title = next.title;
        d.subtitle = next.subtitle;
        d.marked = next.marked;
      });
      const changed: Partial<Record<MatterKind, Overrides>> = {};
      for (const [p, k] of setPathOf) {
        const v = getPath(next, p);
        if (JSON.stringify(v) !== JSON.stringify(getPath(view, p))) changed[k] = { ...(changed[k] ?? drafts[k] ?? linked[k]!.overrides), [p]: structuredClone(v) };
      }
      if (Object.keys(changed).length) setDrafts((cur) => ({ ...cur, ...changed }));
    },
    [layer, view, setPathOf, drafts, linked]
  );
  const setsDirty = MATTER_KINDS.some((k) => drafts[k] && JSON.stringify(drafts[k]) !== JSON.stringify(linked[k]?.overrides));
  const saveSets = async () => {
    for (const k of MATTER_KINDS) {
      const d = drafts[k];
      const s = linked[k];
      if (d && s && JSON.stringify(d) !== JSON.stringify(s.overrides)) await window.cadrelWrite.saveMatterSet?.({ id: s.id, overrides: d });
    }
    setDrafts({});
  };
  return { view, set, linked, setsDirty, saveSets, discard: () => setDrafts({}) };
}

/** Front and back matter, for every Book in the Series, as sets or each Book's own. */
export function MatterPage({ scope }: { scope: WriteScope | null }) {
  const [version, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);
  const { books, error: booksError, forBook } = useScopeBooks(scope, version);
  const sets = useMatterSets(version);
  const [file, setFile] = useBookFile(books, forBook);
  const [tab, setTab] = useState<MatterKind>('front');

  if (booksError) return <div className="book-page"><div className="banner error">{booksError}</div></div>;
  if (!books) return <div className="book-page"><p className="muted">Loading…</p></div>;
  if (books.length === 0 || !file) return <NoBooks what="Front & back matter" />;
  const book = books.find((b) => b.file === file)!;
  return (
    <div className="book-page matter-page" aria-label="Front and back matter">
      <header className="book-page-head">
        <div>
          <h2>Front &amp; back matter</h2>
          <p className="muted small">
            Save the pages before and after the story as sets and use them in any Book. Changing a set changes every Book that uses it; a
            Book can still change a page for itself.
          </p>
        </div>
      </header>
      <section aria-label="Which sets each book uses">
        <h4>Books in this Series</h4>
        <table className="matter-table">
          <thead>
            <tr>
              <th>Book</th>
              <th>Front matter</th>
              <th>Back matter</th>
            </tr>
          </thead>
          <tbody>
            {books.map((b) => (
              <tr key={b.file} className={b.file === file ? 'current' : ''}>
                <td>
                  <button type="button" className="link" onClick={() => setFile(b.file)}>
                    {b.label}
                  </button>
                </td>
                {MATTER_KINDS.map((k) => (
                  <td key={k}>
                    <MatterChooser book={b} kind={k} sets={sets} disabled={b.closed} onChanged={bump} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <MatterEditor key={`${file}:${version}`} book={book} books={books} sets={sets} tab={tab} setTab={setTab} onChanged={bump} />
    </div>
  );
}

function MatterEditor({
  book,
  books,
  sets,
  tab,
  setTab,
  onChanged
}: {
  book: ScopeBook;
  books: ScopeBook[];
  sets: MatterSet[];
  tab: MatterKind;
  setTab(k: MatterKind): void;
  onChanged(): void;
}) {
  const { loaded, layer, dirty, error: loadError, save: saveLayer } = useBookLayers(book.file);
  const ed = useMatterEditor(layer, loaded?.matter ?? book.matter, sets);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const anyDirty = dirty || ed.setsDirty;
  const set = ed.linked[tab];

  const run = async (job: () => Promise<void>, after = true) => {
    setBusy(true);
    setError(null);
    try {
      await job();
      // the page is rebuilt from what the action wrote: nothing on screen may be saved over it
      if (after) (drop(), onChanged());
    } catch (e) {
      setError(clean(e));
    } finally {
      setBusy(false);
    }
  };
  const saveAll = async () => {
    if (dirty) await saveLayer();
    await ed.saveSets();
  };
  // another book, another tool or the window closing: what was changed here is saved, not dropped
  const drop = useSaveOnLeave(anyDirty && !book.closed, () => saveAll().catch(() => undefined));

  if (loadError) return <div className="banner error">{loadError}</div>;
  if (!layer || !ed.view) return <p className="muted">Loading…</p>;
  const locked = book.closed;

  return (
    <section className="matter-editor" aria-label={`Matter of ${book.label}`}>
      <div className="matter-editor-head">
        <h3>{book.label}</h3>
        <span className="muted small">{basename(book.file)}</span>
      </div>
      <div className="subtabs" role="tablist">
        {MATTER_KINDS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            {MATTER_LABEL[k]}
          </button>
        ))}
      </div>
      <MatterSetBar
        book={{ file: book.file, matter: loaded?.matter ?? book.matter }}
        books={books}
        kind={tab}
        sets={sets}
        linked={set}
        current={ed.view}
        saveFirst={saveAll}
        locked={locked || busy}
        onChanged={onChanged}
      />
      {locked && <div className="banner info">This Book is closed, so its matter can’t be changed here.</div>}
      {error && <div className="banner error">{error}</div>}
      <fieldset className="matter-forms" disabled={locked}>
        <BookToolsProvider>
          <LayerProvider value={layer}>
            {tab === 'front' && (
              <>
                <TitleCopyrightForm details={ed.view} set={ed.set} />
                <FrontMatterForm details={ed.view} set={ed.set} />
              </>
            )}
            {tab === 'back' && <BackMatterForm details={ed.view} set={ed.set} />}
          </LayerProvider>
        </BookToolsProvider>
      </fieldset>
      <div className="page-actions">
        {anyDirty && <span className="muted small">{ed.setsDirty && set ? `Saving changes the set for every book that uses it.` : 'Unsaved changes'}</span>}
        <button type="button" disabled={!anyDirty || busy} onClick={() => (drop(), ed.discard(), onChanged())}>
          Discard
        </button>
        <button type="button" className="primary" disabled={!anyDirty || busy || locked} onClick={() => void run(saveAll)}>
          Save
        </button>
      </div>
    </section>
  );
}

/**
 * Which set a Book uses for one kind of matter, and what can be done with it: rename, copy for this Book only, delete (Books of the
 * Series that use it keep a copy), or save the Book's own pages as a new set.
 */
export function MatterSetBar({
  book,
  books,
  kind,
  sets,
  linked,
  current,
  saveFirst,
  locked,
  onChanged
}: {
  book: { file: string; matter: MatterBook['matter'] };
  /** The Books of the Series, to count and protect the set's users. */
  books: { file: string; matter: MatterBook['matter'] }[];
  kind: MatterKind;
  sets: MatterSet[];
  linked: MatterSet | undefined;
  /** The Book as the form shows it now, for *Save as a set*. */
  current: BookDetails;
  saveFirst(): Promise<void>;
  locked: boolean;
  onChanged(): void;
}) {
  const [naming, setNaming] = useState<null | { mode: 'new' | 'rename'; name: string }>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setNaming(null);
    setConfirmDelete(false);
  }, [kind, book.file]);
  const set = linked;
  const users = set ? books.filter((b) => b.matter[kind] === set.id) : [];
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
  const off = locked || busy;
  return (
    <>
      <div className="matter-bar">
        <span>Uses</span>
        <MatterChooser book={book} kind={kind} sets={sets} disabled={off} before={saveFirst} onChanged={onChanged} />
        {set ? (
          <>
            <span className="muted small">
              Editing the set “{set.name}” · used by {users.length} book{users.length === 1 ? '' : 's'} here
            </span>
            <button type="button" disabled={off} onClick={() => setNaming({ mode: 'rename', name: set.name })}>
              Rename
            </button>
            <button type="button" disabled={off} title="This book keeps the set’s pages as its own; the set is left as it is" onClick={() => void run(async () => (await saveFirst(), void (await window.cadrelWrite.linkMatter?.(book.file, kind, null, true))))}>
              Make a copy for this book only
            </button>
            <button type="button" className="danger" disabled={off} onClick={() => setConfirmDelete(true)}>
              Delete set
            </button>
          </>
        ) : (
          <button type="button" disabled={off} onClick={() => setNaming({ mode: 'new', name: '' })}>
            Save as a set…
          </button>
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
              if (naming.mode === 'rename' && set) await window.cadrelWrite.saveMatterSet?.({ id: set.id, name });
              else {
                await saveFirst();
                const saved = await window.cadrelWrite.saveMatterSet?.({ kind, name, overrides: matterFrom(kind, current) });
                if (saved) await window.cadrelWrite.linkMatter?.(book.file, kind, saved.id);
              }
              setNaming(null);
            });
          }}
        >
          <input autoFocus aria-label="Set name" placeholder={`Name, e.g. “Standard ${kind} matter”`} value={naming.name} onChange={(e) => setNaming({ ...naming, name: e.target.value })} />
          <button type="button" onClick={() => setNaming(null)}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!naming.name.trim() || busy}>
            {naming.mode === 'rename' ? 'Rename' : 'Save set'}
          </button>
        </form>
      )}
      {confirmDelete && set && (
        <div className="banner warn" role="alert">
          Delete “{set.name}”? {users.length > 0 ? `The ${users.length} book${users.length === 1 ? '' : 's'} using it keep${users.length === 1 ? 's' : ''} its pages as ${users.length === 1 ? 'its' : 'their'} own.` : 'No book here uses it.'} Books in other Series that use it go back to their own pages.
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
                  for (const b of users) await window.cadrelWrite.linkMatter?.(b.file, kind, null, true);
                  await window.cadrelWrite.deleteMatterSet?.(set.id);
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
