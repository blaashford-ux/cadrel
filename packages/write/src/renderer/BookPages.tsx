import type { AppDefaults } from '../shared/appDefaults';
import { useSaveOnLeave, Tabs, Field, Message } from '@cadrel/ui';
/**
 * Cadrel's Matter and Export pages, shown in Write's own view in place of the editor (the shell asks for them by mode, as it does for
 * Read). Matter: the front and back matter of each Book, as saved sets that any Book can use, or the Book's own. Export: one Book put
 * together from its manuscript, front matter, back matter and cover, with every export setting.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MatterBook } from '../shared/api';
import { MATTER_PAGES } from '@cadrel/kernel';
import { getPath, LEAF_PATHS, setPath, type Overrides } from '../shared/export/layers';
import { defaultBookDetails, type BookDetails } from '../shared/export/model';
import { isSeriesSet, MATTER_KINDS, MATTER_LABEL, MATTER_PATHS, matterFrom, matterOverrides, PAGE_GROUPS, pagePaths, SERIES_SET, type MatterKind, type MatterSet } from '../shared/matterSets';
import { basename } from '../shared/paths';
import { scopedFolders, type WriteScope } from '../shared/scope';
import { BackMatterForm, FrontMatterForm, TitleCopyrightForm } from './bookForms';
import { ProjectDefaultsEditor } from './ProjectDefaultsEditor';
import type { ProjectMeta } from '../shared/projects';
import { BookToolsProvider } from './bookTools';
import { LayerProvider, layerEditor, type LayerEditor } from './layerEditor';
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
 * The manuscript a page works on, which the Series header decides: on a Book's tab that Book's (with a choice only among its own, when it has
 * more than one); on the Series tab none, unless the Series has only one. No page picks another Book for itself.
 */
export function useBookFile(books: ScopeBook[] | null, forBook: string | null | undefined): { file: string | null; own: ScopeBook[]; pick(file: string): void } {
  const [picked, setPicked] = useState<string | null>(null);
  const own = !books ? [] : forBook ? books.filter((b) => b.current) : books.length === 1 ? books : [];
  const file = own.some((b) => b.file === picked) ? picked : own[0]?.file ?? null;
  return { file, own, pick: setPicked };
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
    <Field className="inline-field">
      <span>Manuscript</span>
      <select aria-label="Manuscript" value={file ?? ''} onChange={(e) => onPick(e.target.value)}>
        {books.map((b) => (
          <option key={b.file} value={b.file}>
            {b.label}
            {b.closed ? ' (closed)' : ''}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Offers the book's draft with one button when no manuscript is set (docs/UX-PLAN.md step 16). */
export function OfferDraft({ scope, onSet }: { scope: WriteScope | null; onSet(): void }) {
  const [found, setFound] = useState<{ dir: string; rel: string } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    const api = window.cadrelWrite;
    const folders = scopedFolders(scope) ?? [];
    // a Book's own folder; with no book shown, the only one there is
    const mine = new Set(scope?.links.filter((l) => l.module === 'write' && scope.book && l.bookId === scope.book).map((l) => l.ref));
    const f = scope?.book ? folders.find((x) => mine.has(x.folder)) : folders.length === 1 ? folders[0] : undefined;
    setFound(null);
    if (f && api.matterDraft)
      void (async () => {
        const root = (await api.getProjectsConfig()).root;
        const dir = `${root.replace(/[\\/]+$/, '')}${root.includes('\\') && !root.includes('/') ? '\\' : '/'}${f.folder}`;
        const rel = await api.matterDraft!(dir);
        if (live && rel) setFound({ dir, rel });
      })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [scope]);
  if (!found) return null;
  return (
    <>
      <button type="button" className="primary" onClick={() => void window.cadrelWrite.updateProject(found.dir, { activeManuscript: found.rel, manuscripts: [found.rel] }).then(onSet, (e) => setError(clean(e)))}>
        Use “{found.rel}” as the manuscript
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

export function NoBooks({ what, scope = null, onSet = () => undefined }: { what: string; scope?: WriteScope | null; onSet?(): void }) {
  return (
    <div className="book-page">
      <h2>{what}</h2>
      <p className="muted">No manuscript in this Series yet. Link a Write project to a Book and set a file in it as a manuscript, then come back here.</p>
      <div className="row-actions">
        <OfferDraft scope={scope} onSet={onSet} />
        {window.cadrelScope?.openFiles && <button type="button" onClick={() => void window.cadrelScope!.openFiles!()}>Open Files</button>}
      </div>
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
        <Message tone="warn" role="alert">
          Use “{pendingName}” for this book’s {MATTER_LABEL[kind].toLowerCase()}? Its own {kind} pages are replaced by the set’s.
          <div className="inline">
            <button type="button" onClick={() => setPending(null)}>
              Cancel
            </button>
            <button type="button" className="primary" disabled={busy} onClick={() => void link(pending)}>
              Use the set
            </button>
          </div>
        </Message>
      )}
      {error && <Message tone="error">{error}</Message>}
    </div>
  );
}

/**
 * The forms for one Book. What is typed is the Book's own: a saved set is only what it starts from, and is changed by its own action, which
 * names the books it reaches (docs/UX-PLAN.md step 2).
 */
export function useMatterEditor(layer: LayerEditor | null, link: MatterBook['matter'] | undefined, sets: MatterSet[]) {
  const linked = useMemo(() => {
    const out: Partial<Record<MatterKind, MatterSet>> = {};
    for (const k of MATTER_KINDS) {
      const s = link?.[k] ? sets.find((x) => x.id === link[k] && x.kind === k) : undefined;
      if (s) out[k] = s;
    }
    return out;
  }, [link, sets]);
  const view: BookDetails | null = layer?.details ?? null;
  const set = useCallback((patch: Partial<BookDetails>) => layer?.set(patch), [layer]);
  return { view, set, linked };
}

/** Front and back matter, for every Book in the Series, as sets or each Book's own. */
export function MatterPage({ scope }: { scope: WriteScope | null }) {
  const [version, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);
  const { books, error: booksError, forBook } = useScopeBooks(scope, version);
  const sets = useMatterSets(version);
  const { file, own, pick } = useBookFile(books, forBook);
  const [tab, setTab] = useState<MatterKind>('front');

  if (booksError) return <div className="book-page"><Message tone="error">{booksError}</Message></div>;
  if (!books) return <div className="book-page"><p className="muted">Loading…</p></div>;
  if (books.length === 0 || (forBook && !file)) return <NoBooks what="Front & back matter" scope={scope} onSet={bump} />;
  const series = scope?.project && !forBook && books.length > 1 ? scope.projectName ?? 'Series' : null;
  const book = books.find((b) => b.file === file);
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
      {book ? (
        <>
          <BookPicker books={own} file={file} onPick={pick} />
          {book.only && <p className="muted small">Using {basename(book.file)}, the only manuscript in this folder.</p>}
          <MatterEditor key={`${file}:${version}`} book={book} books={books} sets={sets} tab={tab} setTab={setTab} onChanged={bump} />
          {!series && <StartingValues project={book.file.slice(0, book.file.length - book.rel.length - 1)} />}
        </>
      ) : series ? (
        <>
          <SeriesPages key={`${series}:${version}`} name={series} books={books} sets={sets} onChanged={bump} />
          <p className="muted">Choose a book in the tabs above to edit its pages.</p>
          <StartingValues />
        </>
      ) : (
        <p className="muted">Choose a book in the tabs above to edit its pages.</p>
      )}
    </div>
  );
}

/** What a new book's front and back matter start as (they used to be two tabs of Write's Settings). */
export function StartingValues({ project }: { project?: string }) {
  const [open, setOpen] = useState(false);
  const [defaults, setDefaults] = useState<AppDefaults | null>(null);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open && !defaults) void window.cadrelWrite.getAppDefaults?.().then((d) => (setDefaults(d), setSaved(JSON.stringify(d))), (e) => setError(clean(e)));
  }, [open, defaults]);
  const dirty = !!defaults && JSON.stringify(defaults) !== saved;
  const save = async () => {
    if (!defaults) return;
    try {
      const d = await window.cadrelWrite.setAppDefaults(defaults);
      setDefaults(d);
      setSaved(JSON.stringify(d));
    } catch (e) {
      setError(clean(e));
    }
  };
  const set = (patch: Partial<BookDetails>) => defaults && setDefaults({ ...defaults, book: { ...defaults.book, ...patch } });
  return (
    <details className="starting-values" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Starting values for new books</summary>
      <p className="muted small">Used the first time a book is set up. Books already set up keep their own pages.</p>
      {error && <Message tone="error">{error}</Message>}
      {open && defaults && (
        <>
          <BookToolsProvider>
            <FrontMatterForm template details={defaults.book} set={set} />
            <BackMatterForm template details={defaults.book} set={set} />
          </BookToolsProvider>
          <fieldset className="heading-words">
            <legend>Other headings your pages go by</legend>
            <p className="muted small">A chapter with one of these headings counts as that page, on top of the usual ones. Separate them with commas.</p>
            {MATTER_PAGES.map((p) => (
              <Field key={p.id}>
                <span className="field-label">{p.label}</span>
                <input
                  aria-label={`Other headings for ${p.label}`}
                  defaultValue={(defaults.headingWords?.[p.id] ?? []).join(', ')}
                  placeholder={p.headings.join(', ')}
                  onChange={(e) => setDefaults({ ...defaults, headingWords: { ...defaults.headingWords, [p.id]: e.target.value.split(',').map((w) => w.trim()).filter(Boolean) } })}
                />
              </Field>
            ))}
          </fieldset>
          <div className="page-actions">
            <button type="button" className="primary" disabled={!dirty} onClick={() => void save()}>Save starting values</button>
          </div>
          {project && <ProjectStartingValues path={project} app={defaults} />}
        </>
      )}
    </details>
  );
}

/** What this folder's books start from where it differs from the app's own (it used to be two tabs of Project settings). */
function ProjectStartingValues({ path, app }: { path: string; app: AppDefaults }) {
  const [overrides, setOverrides] = useState<ProjectMeta['overrides'] | null>(null);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void window.cadrelWrite.getProjectMeta?.(path).then((m) => live && m && (setOverrides(m.overrides), setSaved(JSON.stringify(m.overrides))), () => undefined);
    return () => {
      live = false;
    };
  }, [path]);
  if (!overrides) return null;
  const dirty = JSON.stringify(overrides) !== saved;
  const save = async () => {
    try {
      const m = await window.cadrelWrite.updateProject(path, { overrides });
      setOverrides(m.overrides);
      setSaved(JSON.stringify(m.overrides));
    } catch (e) {
      setError(clean(e));
    }
  };
  return (
    <section aria-label="Starting values in this folder">
      <h4>Where books in this folder start differently</h4>
      {error && <Message tone="error">{error}</Message>}
      <BookToolsProvider>
        <ProjectDefaultsEditor tabs={['front', 'back']} app={{ chapterLevel: app.chapterLevel, book: app.book }} value={{ chapterLevel: overrides.chapterLevel, book: overrides.book }} onChange={(v) => setOverrides({ ...overrides, chapterLevel: v.chapterLevel, book: v.book })} />
      </BookToolsProvider>
      <div className="page-actions">
        <button type="button" className="primary" disabled={!dirty} onClick={() => void save()}>Save for this folder</button>
      </div>
    </section>
  );
}

/** The front or back set the Series' usual format goes with, offered here: a format never changes a Book's matter by itself. */
function SuggestedSet({ file, kind, sets, linked, locked, use }: { file: string; kind: MatterKind; sets: MatterSet[]; linked: MatterSet | undefined; locked: boolean; use(id: string): void }) {
  const [profile, setProfile] = useState<{ name: string; front: string | null; back: string | null } | null>(null);
  useEffect(() => {
    let live = true;
    void window.cadrelWrite.defaultFormatProfile?.(file).then((p) => live && setProfile(p), () => undefined);
    return () => {
      live = false;
    };
  }, [file]);
  const suggested = profile && sets.find((s) => s.id === profile[kind] && s.kind === kind);
  if (!suggested || linked) return null;
  return (
    <p className="muted small">
      The {profile!.name} format suggests the set “{suggested.name}” for this. <button type="button" disabled={locked} onClick={() => use(suggested.id)}>Use it</button>
    </p>
  );
}

const seriesSetName = (series: string) => `${SERIES_SET}${series}`;

/**
 * The Series tab's own pages (docs/UX-PLAN.md step 2). They are kept as a set named after the Series: a Book that takes them says *From the
 * Series*, and *This book's own* gives it a copy to change. Nothing changes for a Book until it is asked to.
 */
export function SeriesPages({ name, books, sets, onChanged }: { name: string; books: ScopeBook[]; sets: MatterSet[]; onChanged(): void }) {
  const [tab, setTab] = useState<MatterKind>('front');
  const [draft, setDraft] = useState<Overrides | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = sets.find((s) => s.kind === tab && s.name === seriesSetName(name));
  const base = useMemo(() => defaultBookDetails({ title: '', author: '' }), []);
  const seriesLayer = set ? layerEditor({ inherited: base, state: { overrides: draft ?? set.overrides }, scope: 'project', onChange: (s) => setDraft(matterOverrides(tab, s.overrides)) }) : null;
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(set?.overrides);
  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
      drop();
      onChanged();
    } catch (e) {
      setError(clean(e));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (set && draft) await window.cadrelWrite.saveMatterSet?.({ id: set.id, overrides: draft });
  };
  const drop = useSaveOnLeave(dirty, () => save().catch(() => undefined));
  const create = () => run(async () => void (await window.cadrelWrite.saveMatterSet?.({ kind: tab, name: seriesSetName(name), overrides: matterFrom(tab, base) })));
  return (
    <section className="matter-editor" aria-label={`Pages of the Series`}>
      <h3>{name}: the Series’ pages</h3>
      <Tabs className="subtabs" label="Matter" items={MATTER_KINDS.map((k) => ({ id: k, label: MATTER_LABEL[k] }))} value={tab} onChange={(k) => void (async () => (await save(), setDraft(null), setTab(k), dirty && onChanged()))()} />
      {error && <Message tone="error">{error}</Message>}
      {!set ? (
        <p>
          The Series has no {MATTER_LABEL[tab].toLowerCase()} of its own yet. <button type="button" className="primary" disabled={busy} onClick={() => void create()}>Write the Series’ {MATTER_LABEL[tab].toLowerCase()}</button>
        </p>
      ) : (
        <>
          <ul className="series-matter-books" aria-label="Which books have their own version of a page">
            {books.map((b) => {
              const from = b.matter[tab] === set.id;
              const own = PAGE_GROUPS[tab].filter((g) => b.own?.includes(g.label)).map((g) => g.label);
              return (
                <li key={b.file}>
                  <strong>{b.label}</strong> <span className={from && !own.length ? 'chip ok' : 'chip'}>{from ? (own.length ? `From the Series, but its own: ${own.join(', ')}` : 'From the Series') : b.matter[tab] ? 'Uses another set' : 'This book’s own'}</span>
                </li>
              );
            })}
          </ul>
          <p className="muted small">To change what a Book uses, go to its tab above.</p>
          <BookToolsProvider>
            <LayerProvider value={seriesLayer!}>
              {tab === 'front' ? <FrontMatterForm details={seriesLayer!.details} set={seriesLayer!.set} /> : <BackMatterForm details={seriesLayer!.details} set={seriesLayer!.set} />}
            </LayerProvider>
          </BookToolsProvider>
          <div className="page-actions">
            {dirty && <span className="muted small">Saving changes every Book that is From the Series.</span>}
            <button type="button" className="primary" disabled={!dirty || busy} onClick={() => void run(save)}>Save</button>
          </div>
        </>
      )}
    </section>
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
  const anyDirty = dirty;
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
  };
  // another book, another tool or the window closing: what was changed here is saved, not dropped
  const drop = useSaveOnLeave(anyDirty && !book.closed, () => saveAll().catch(() => undefined));

  if (loadError) return <Message tone="error">{loadError}</Message>;
  if (!layer || !ed.view) return <p className="muted">Loading…</p>;
  const locked = book.closed;

  return (
    <section className="matter-editor" aria-label={`Matter of ${book.label}`}>
      <div className="matter-editor-head">
        <h3>{book.label}</h3>
        <span className="muted small">{basename(book.file)}</span>
      </div>
      <Tabs className="subtabs" label="Matter" items={MATTER_KINDS.map((k) => ({ id: k, label: MATTER_LABEL[k] }))} value={tab} onChange={setTab} />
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
      {set && (
        <ul className="series-pages" aria-label="Where each page comes from">
          {PAGE_GROUPS[tab].map((g) => {
            const paths = pagePaths(tab, g.prefix);
            const own = paths.some((p) => layer.isOwn(p));
            return (
              <li key={g.id}>
                <strong>{g.label}</strong> <span className={own ? 'chip' : 'chip ok'}>{own ? 'This book’s own' : isSeriesSet(set) ? 'From the Series' : 'From the set'}</span>{' '}
                {own ? (
                  <button type="button" disabled={locked || busy} aria-label={`Go back to the Series’ ${g.label}`} onClick={() => layer.reset([...paths])}>{isSeriesSet(set) ? 'Go back to the Series’' : 'Go back to the set’s'}</button>
                ) : (
                  <span className="muted small">Type below to change it for this book.</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <SuggestedSet file={book.file} kind={tab} sets={sets} linked={set} locked={locked || busy} use={(id) => void run(async () => (await saveAll(), void (await window.cadrelWrite.linkMatter?.(book.file, tab, id))))} />
      {locked && <Message tone="info">This Book is closed, so its matter can’t be changed here.</Message>}
      {error && <Message tone="error">{error}</Message>}
      <fieldset className="matter-forms" disabled={locked}>
        <BookToolsProvider>
          <LayerProvider value={layer}>
            {tab === 'front' && (
              <>
                <TitleCopyrightForm details={ed.view} set={ed.set} kept={loaded?.kept} />
                <FrontMatterForm details={ed.view} set={ed.set} />
              </>
            )}
            {tab === 'back' && <BackMatterForm details={ed.view} set={ed.set} />}
          </LayerProvider>
        </BookToolsProvider>
      </fieldset>
      <div className="page-actions">
        {anyDirty && <span className="muted small">Unsaved changes</span>}
        <button type="button" disabled={!anyDirty || busy} onClick={() => (drop(), onChanged())}>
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
  const [confirmUpdate, setConfirmUpdate] = useState(false);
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
              Starts from the set “{set.name}” · used by {users.length} book{users.length === 1 ? '' : 's'} here. What you type is this book’s own.
            </span>
            <button type="button" disabled={off} onClick={() => setConfirmUpdate(true)}>
              Update the set from these pages…
            </button>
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
      {confirmUpdate && set && (
        <div className="notice" role="alertdialog" aria-label="Update the set">
          Saving these pages into “{set.name}” changes it for {users.length ? users.map((u) => ('label' in u ? String(u.label) : basename(u.file))).join(', ') : 'no book here'}. A page a book has of its own stays as it is.{' '}
          <button type="button" onClick={() => setConfirmUpdate(false)}>Cancel</button>{' '}
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await saveFirst();
                await window.cadrelWrite.saveMatterSet?.({ id: set.id, overrides: matterFrom(kind, current) });
                await window.cadrelWrite.linkMatter?.(book.file, kind, set.id);
                setConfirmUpdate(false);
              })
            }
          >
            Update the set
          </button>
        </div>
      )}
      {confirmDelete && set && (
        <Message tone="warn" role="alert">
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
        </Message>
      )}
      {error && <Message tone="error">{error}</Message>}
    </>
  );
}
