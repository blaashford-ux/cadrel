import { Modal } from '@cadrel/ui';
import { applyOverrides, diffOverrides, getPath } from '../shared/export/layers';
import { useSaveOnLeave } from '@cadrel/ui';
/**
 * Cadrel's Format page: one Book made into its final form. The manuscript, its front and back matter, its cover and every export
 * setting are edited on the left, in the order a book is put together; the right shows the EPUB as it will be, page by page, with its
 * Contents, and follows each change. The EPUB, print PDF and DOCX are made from the last step.
 */
import { describeElements, summarizeElements, type ElementSummary } from '../shared/fences';
import { BlockBar, pick, reselect, StructurePanel, type Picked } from './previewNav';
import { FRAME_CSS, useEpubFonts } from './previewFrame';
import { DEVICES, themeCss, THEMES, type PreviewDevice, type PreviewTheme } from './previewDevices';
import { DesignControls } from './DesignStep';
import { fixFor, type Fix, type FixStep } from './problemFixes';
import { PrintPreview } from './PrintPreview';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toolbar } from '@cadrel/ui';
import type { ArtCoverChoice, ExportPlan, ExportProgress, ExportResult, LoremResult } from '../shared/api';
import { LOREM_CHAPTER_WORDS, LOREM_MAX_WORDS, LOREM_MIN_WORDS, clampLoremWords, loremChapterCount } from '../shared/export/lorem';
import { splitChapters } from '../shared/chapters';
import type { BookDetails } from '../shared/export/model';
import type { EpubPreview, PreviewKind } from '../shared/export/preview';
import { MATTER_KINDS, PAGE_GROUPS, pagePaths, MATTER_LABEL, MATTER_PATHS, type MatterKind } from '../shared/matterSets';
import { basename } from '../shared/paths';
import type { WriteScope } from '../shared/scope';
import { countWords } from '../shared/words';
import { BackMatterForm, FrontMatterForm, TitleCopyrightForm } from './bookForms';
import { BookPicker, NoBooks, OfferDraft, useBookFile, useMatterEditor, useMatterSets, useScopeBooks, type ScopeBook } from './BookPages';
import { BookToolsProvider } from './bookTools';
import { ExportOutcome } from './ExportDialog';
import { FontControls, KINDS, More, OutputsForm, TextForm } from './exportForms';
import { fontService } from './fontService';
import { applyEditions, DesignSetBar, INGRAM_NOTE, EditionList, OWN_FIELDS, EditionPicker, FormatAs, NO_SESSION, useDesignSets, type FormatAsSession } from './DesignEditions';
import type { Edition } from '../shared/export/editions';
import { Field, Select, Toggle } from './formParts';
import { setChapterOverride } from '../shared/export/printFixes';
import { LayerProvider, LayerTag, SettingsReview } from './layerEditor';
import { useBookLayers } from './useBookLayers';
import { FileLockBar } from './FileLockBar';
import { useFileLocks } from './useFileLocks';
import type { FileLock } from '../shared/api';

const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

type Step = FixStep;
const STEPS: { id: Step; label: string; hint: string }[] = [
  { id: 'book', label: 'Manuscript & cover', hint: 'What the book is made from' },
  { id: 'front', label: 'Front matter', hint: 'Title page, copyright, dedication' },
  { id: 'back', label: 'Back matter', hint: 'The pages after the story' },
  { id: 'design', label: 'Design', hint: 'The look: headings, fonts, paragraphs' },
  { id: 'editions', label: 'Editions', hint: 'Kindle, wide, paperback, Word…' },
  { id: 'export', label: 'Export', hint: 'Check and make the files' }
];

/** The pages a kind of matter adds, in a few words. */
export function matterSummary(kind: MatterKind, d: BookDetails): string {
  const pages =
    kind === 'front'
      ? ['Title page', 'Copyright page', d.dedication.enabled && 'Dedication', d.epigraph.enabled && 'Epigraph']
      : [
          d.back.links.enabled && 'Continue the story',
          d.back.alsoBy.enabled && 'Also by',
          d.back.community.enabled && 'Community',
          d.back.patreon.enabled && 'Patreon',
          d.back.about.enabled && 'About the author',
          d.back.custom.enabled && (d.back.custom.heading || 'Custom page')
        ];
  const on = pages.filter(Boolean) as string[];
  return on.length ? on.join(' · ') : 'No pages';
}

/** Where each step looks in the preview. */
function focusFor(step: Step, p: EpubPreview | null): string | null {
  const first = (k: PreviewKind) => p?.pages.find((x) => x.kind === k)?.id ?? null;
  if (step === 'book') return first('cover') ?? 'title';
  if (step === 'front') return 'title';
  if (step === 'back') return first('back');
  if (step === 'design') return first('chapter');
  if (step === 'export') return 'nav';
  return null;
}

export function FormatPage({ scope, chapterLevel, dirtyFiles, saveFile }: { scope: WriteScope | null; chapterLevel: number; dirtyFiles: Set<string>; saveFile(file: string): Promise<boolean> }) {
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const { books, error, forBook } = useScopeBooks(scope, version);
  // after a save only the sets are read again: the Book's own settings are already as saved, and reading them again would redraw the page
  const [setsVersion, setSetsVersion] = useState(0);
  const sets = useMatterSets(`${version}:${setsVersion}`);
  const designSets = useDesignSets(`${version}:${setsVersion}`);
  const refreshSets = useCallback(() => setSetsVersion((v) => v + 1), []);
  const { file, own, pick } = useBookFile(books, forBook);

  if (error) return <div className="book-page"><div className="banner error">{error}</div></div>;
  if (!books) return <div className="book-page"><p className="muted">Loading…</p></div>;
  if (books.length === 0) return <NoBooks what="Format" scope={scope} onSet={bump} />;
  if (!file) {
    return (
      <div className="book-page">
        <h2>Format</h2>
        <p className="muted">{forBook ? `${scope?.bookName ?? 'This book'} has no manuscript set in Write yet. Link a Write project to it and set a file as its manuscript.` : 'Choose a book in the tabs above to format it.'}</p>
        {forBook && <OfferDraft scope={scope} onSet={bump} />}
      </div>
    );
  }
  const book = books.find((b) => b.file === file)!;
  return (
    <BookFormat
      key={file}
      book={book}
      books={books}
      sets={sets}
      designSets={designSets}
      version={version}
      onChanged={bump}
      onSaved={refreshSets}
      picker={<BookPicker books={own} file={file} onPick={pick} />}
      chapterLevel={chapterLevel}
      manuscriptDirty={dirtyFiles.has(file)}
      saveManuscript={() => saveFile(file)}
    />
  );
}

function BookFormat({
  book,
  books,
  sets,
  designSets,
  version,
  onChanged,
  onSaved,
  picker,
  chapterLevel,
  manuscriptDirty,
  saveManuscript
}: {
  book: ScopeBook;
  books: ScopeBook[];
  sets: ReturnType<typeof useMatterSets>;
  designSets: ReturnType<typeof useDesignSets>;
  version: number;
  /** Matter links changed: read everything again. */
  onChanged(): void;
  /** Settings were saved: read the sets again. */
  onSaved(): void;
  picker: React.ReactNode;
  chapterLevel: number;
  manuscriptDirty: boolean;
  saveManuscript(): Promise<boolean>;
}) {
  const file = book.file;
  const { loaded, layer, dirty, error: loadError, save: saveLayer } = useBookLayers(file, version);
  const ed = useMatterEditor(layer, loaded?.matter ?? book.matter, sets);
  const view = ed.view;
  const [step, setStep] = useState<Step>('book');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // what the person may do here: format (`format.edit`) and manage design sets (`design.manage`); everything until the Studio says otherwise
  const [caps, setCaps] = useState({ edit: true, export: true, design: true });
  useEffect(() => void window.cadrelWrite.formatCaps?.().then(setCaps, () => undefined), []);
  // editions: the saved list, or one per output until the person changes it
  const [editionsDraft, setEditionsDraft] = useState<Edition[] | null>(null);
  useEffect(() => setEditionsDraft(null), [file, version]);
  const editions = editionsDraft ?? loaded?.editions ?? [];
  const editionsDirty = editionsDraft !== null && JSON.stringify(editionsDraft) !== JSON.stringify(loaded?.editions ?? []);
  const [formatAs, setFormatAs] = useState<FormatAsSession>(NO_SESSION);
  const [previewEdition, setPreviewEdition] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'ebook' | 'print'>('ebook');
  const anyDirty = dirty || editionsDirty;
  const locked = book.closed || !caps.edit;
  // zero setup: a Book with no settings yet takes its Series' default profile (or Classic) on its first visit
  const [firstSetup, setFirstSetup] = useState<{ profile: string; undo: string | null } | null>(null);
  const triedFirst = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded || loaded.exists || locked || triedFirst.current === file || !window.cadrelWrite.firstFormatVisit) return;
    triedFirst.current = file;
    window.cadrelWrite.firstFormatVisit(file).then(
      (r) => {
        if (!r) return;
        setFirstSetup(r);
        onChanged();
      },
      () => undefined
    );
  }, [loaded, locked, file, onChanged]);

  // ---- the live preview ---------------------------------------------------------------------
  const [preview, setPreview] = useState<{ preview: EpubPreview | null; errors: string[]; warnings: string[] } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const seq = useRef(0);
  const viewKey = view ? JSON.stringify(view) : '';
  // an eBook edition is previewed as it will be made (the Kindle edition with its plain-border stylesheet and no other store's links)
  const previewEd = editions.find((e) => e.id === previewEdition) ?? editions[0];
  const ebookEd = previewEd?.kind === 'ebook' ? previewEd : undefined;
  const ebookKey = ebookEd ? JSON.stringify(ebookEd) : '';
  useEffect(() => {
    if (!view || !window.cadrelWrite.previewExport) return;
    const n = ++seq.current;
    setPreviewBusy(true);
    const t = setTimeout(() => {
      window.cadrelWrite.previewExport!(file, view, ebookEd).then(
        (r) => n === seq.current && (setPreview(r), setPreviewBusy(false)),
        (e) => n === seq.current && (setPreview({ preview: null, errors: [clean(e)], warnings: [] }), setPreviewBusy(false))
      );
    }, 300);
    return () => clearTimeout(t);
  }, [file, viewKey, manuscriptDirty, ebookKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [focus, setFocus] = useState<{ id: string | null; n: number }>({ id: null, n: 0 });
  const goTo = (id: string | null) => setFocus((f) => ({ id, n: f.n + 1 }));
  const pick = (s: Step) => {
    setStep(s);
    goTo(focusFor(s, preview?.preview ?? null));
  };
  const runFix = (f: Fix) => ('step' in f ? pick(f.step) : layer?.edit(f.edit));
  // the first time there is something to show, show where the step is
  const shownOnce = useRef(false);
  useEffect(() => {
    if (preview?.preview && !shownOnce.current) {
      shownOnce.current = true;
      goTo(focusFor(step, preview.preview));
    }
  }, [preview]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveAll = useCallback(async () => {
    if (dirty) await saveLayer();
    if (editionsDirty && editionsDraft) {
      await window.cadrelWrite.saveEditions?.(file, editionsDraft);
      setEditionsDraft(null);
    }
  }, [dirty, saveLayer, ed, editionsDirty, editionsDraft, file]);
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await saveAll();
      onSaved();
    } catch (e) {
      setError(clean(e));
    } finally {
      setSaving(false);
    }
  };

  // another book, another tool or the window closing: what was changed here is saved, not dropped
  useSaveOnLeave(anyDirty && !locked, () => saveAll().then(onSaved, () => undefined));

  if (loadError) return <div className="book-page"><div className="banner error">{loadError}</div></div>;
  if (!layer || !view) return <div className="book-page"><p className="muted">Loading…</p></div>;
  const link = loaded?.matter ?? book.matter;

  return (
    <div className="format-page" aria-label="Format">
      <header className="format-head">
        <div className="format-title">
          <h2>Format</h2>
          <span className="muted small">
            {view.title || 'Untitled'} · {basename(file)}
          </span>
        </div>
        {picker}
        <FormatAs session={formatAs} setSession={setFormatAs} file={file} books={books} current={view} bookSetup={{ design: loaded?.design?.design ?? null, front: link.front, back: link.back, editions }} designs={designSets} saveFirst={saveAll} locked={locked} canManage={caps.design} onChanged={onChanged} />
        <span className="spacer" />
        {anyDirty && <span className="muted small">Unsaved changes</span>}
        <button type="button" disabled={!anyDirty || saving} onClick={() => (setEditionsDraft(null), onChanged())}>
          Discard
        </button>
        <button type="button" className="primary" disabled={!anyDirty || saving || locked} onClick={() => void save()}>
          Save
        </button>
      </header>
      {firstSetup && (
        <div className="banner">
          Set up with the <strong>{firstSetup.profile}</strong> profile: its design, matter and editions. Choose <em>Format as…</em> to use another.
          {firstSetup.undo && (
            <button
              type="button"
              onClick={() =>
                void window.cadrelWrite.undoFormat?.(file, firstSetup.undo!).then(
                  () => (setFirstSetup(null), onChanged()),
                  (e) => setError(clean(e))
                )
              }
            >
              Undo
            </button>
          )}
        </div>
      )}
      {error && <div className="banner error">{error}</div>}
      {book.closed && <div className="banner info">This Book is closed, so its formatting can’t be changed here.</div>}
      {!book.closed && !caps.edit && <div className="banner info">Your role can look at this Book’s format but not change it.</div>}
      <div className="format-body">
        <aside className="format-panel">
          <nav className="format-steps" role="tablist" aria-label="Format steps">
            {STEPS.map((s, i) => (
              <button key={s.id} type="button" role="tab" aria-selected={step === s.id} className={step === s.id ? 'active' : ''} onClick={() => pick(s.id)}>
                <span className="step-n">{i + 1}</span>
                <span className="step-text">
                  <span className="step-label">{s.label}</span>
                  <span className="step-hint">{s.id === 'front' || s.id === 'back' ? matterSummary(s.id, view) : s.hint}</span>
                </span>
              </button>
            ))}
          </nav>
          <fieldset className="format-step" disabled={locked}>
            <BookToolsProvider>
              <LayerProvider value={layer}>
                {step === 'book' && <BookStep file={file} rel={book.rel} details={view} edit={layer.edit} chapterLevel={chapterLevel} manuscriptDirty={manuscriptDirty} saveManuscript={saveManuscript} coverSrc={preview?.preview?.pages.find((p) => p.kind === 'cover')?.html ?? null} />}
                {(step === 'front' || step === 'back') && view && (
                  <MatterStep kind={step} view={view} editions={editions} linked={ed.linked[step]?.name} kept={loaded?.kept} onChange={(next) => (setEditionsDraft(next), layer.edit((d) => applyEditions(d, next)))} />
                )}
                {step === 'design' && (
                  <>
                    <DesignSetBar file={file} books={books} sets={designSets} linked={designSets.find((x) => x.id === loaded?.design?.design)} current={view} saveFirst={saveAll} locked={locked} canManage={caps.design} onChanged={onChanged} />
                    <FontControls details={view} edit={layer.edit} />
                    <DesignControls details={view} edit={layer.edit} preview={preview?.preview ?? null} onShow={goTo} canManageFonts={caps.design} />
                    <More label="Body text">
                      <TextForm details={view} edit={layer.edit} quotesOnly />
                      <OutputsForm details={view} edit={layer.edit} only={['epub']} heading="Ebook text" noCover noToggle noFonts />
                    </More>
                  </>
                )}
                {step === 'editions' && (
                  <>
                    <EditionList
                      file={file}
                      editions={editions}
                      locked={locked}
                      onChange={(next) => {
                        setEditionsDraft(next);
                        layer.edit((d) => applyEditions(d, next));
                      }}
                    />
                    <p className="muted small">Page settings for the print and Word editions (their fonts are in Design). Choose Print above the preview to see the pages.</p>
                    <OutputsForm details={view} edit={layer.edit} only={['pdf', 'docx']} heading="Print and Word pages" noToggle noFonts />
                  </>
                )}
                {step === 'export' && (
                  <ExportStep file={file} details={view} editions={editions} layer={layer} saveAll={saveAll} manuscriptDirty={manuscriptDirty} saveManuscript={saveManuscript} previewErrors={preview?.errors ?? []} onDone={onSaved} onFix={runFix} />
                )}
              </LayerProvider>
            </BookToolsProvider>
          </fieldset>
          <div className="format-nav">
            {STEPS.findIndex((s) => s.id === step) > 0 && (
              <button type="button" onClick={() => pick(STEPS[STEPS.findIndex((s) => s.id === step) - 1].id)}>
                ← Back
              </button>
            )}
            <span className="spacer" />
            {step !== 'export' && (
              <button type="button" onClick={() => pick(STEPS[STEPS.findIndex((s) => s.id === step) + 1].id)}>
                Next: {STEPS[STEPS.findIndex((s) => s.id === step) + 1].label} →
              </button>
            )}
          </div>
        </aside>
        <div className="format-preview-wrap">
          <div className="subtabs preview-mode" role="tablist" aria-label="Preview">
            <button type="button" role="tab" aria-selected={previewMode === 'ebook'} className={previewMode === 'ebook' ? 'active' : ''} onClick={() => setPreviewMode('ebook')}>
              eBook
            </button>
            <button type="button" role="tab" aria-selected={previewMode === 'print'} className={previewMode === 'print' ? 'active' : ''} onClick={() => setPreviewMode('print')}>
              Print
            </button>
          </div>
          {previewMode === 'ebook' ? (
            <PreviewPane file={file} result={preview} busy={previewBusy} focus={focus} onJump={goTo} onFix={runFix} extra={<EditionPicker editions={editions} value={previewEdition} onChange={setPreviewEdition} />} />
          ) : (
            <PrintPreview file={file} details={view} editions={editions} edit={layer.edit} edition={previewEdition} onEdition={setPreviewEdition} />
          )}
        </div>
      </div>
    </div>
  );
}

// ---- step 1: what the book is made from -----------------------------------------------------------

function BookStep({ file, rel, details, edit, chapterLevel, manuscriptDirty, saveManuscript, coverSrc }: { file: string; rel: string; details: BookDetails; edit(fn: (d: BookDetails) => void): void; chapterLevel: number; manuscriptDirty: boolean; saveManuscript(): Promise<boolean>; coverSrc: string | null }) {
  const [chapters, setChapters] = useState<{ title: string; words: number }[] | null>(null);
  const [elements, setElements] = useState<ElementSummary | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const api = window.cadrelWrite;
    (api.readBookText ? api.readBookText(file) : api.readFile(file).then((f) => f.text))
      .then((text) => live && setElements(summarizeElements(text)))
      .catch(() => undefined);
    (api.readBookText ? api.readBookText(file) : api.readFile(file).then((f) => f.text))
      .then((text) => live && setChapters(splitChapters(text, chapterLevel).chapters.filter((c) => !c.isPreamble).map((c) => ({ title: c.title, words: countWords(c.raw) }))))
      .catch((e) => live && setReadError(clean(e)));
    return () => {
      live = false;
    };
  }, [file, chapterLevel, manuscriptDirty]);
  const e = details.export;
  const excluded = new Set(e.excludedChapters);
  const setIncluded = (title: string, on: boolean) =>
    edit((d) => void (d.export.excludedChapters = on ? d.export.excludedChapters.filter((t) => t !== title) : [...new Set([...d.export.excludedChapters, title])]));
  const cover = coverSrc?.match(/src="([^"]+)"/)?.[1];
  return (
    <>
      <section>
        <h4>Manuscript</h4>
        <p>
          <code className="path">{rel}</code>
        </p>
        {elements && describeElements(elements).length > 0 && (
          <p className="elements-summary">
            <strong>Book elements:</strong> {describeElements(elements).join(', ')}.
            {elements.noAlt > 0 && <span className="warn-text"> {elements.noAlt === 1 ? '1 picture has' : `${elements.noAlt} pictures have`} no alt text: open the manuscript and describe {elements.noAlt === 1 ? 'it' : 'them'} in the square brackets.</span>}
            {elements.art > 0 && <span> Pictures from Art print their approved version.</span>}
          </p>
        )}
        {manuscriptDirty && (
          <div className="banner warn">
            The manuscript has unsaved edits; the book is made from the saved file.{' '}
            <button type="button" onClick={() => void saveManuscript()}>
              Save it now
            </button>
          </div>
        )}
      </section>
      <section className="format-cover">
        <h4>Cover</h4>
        <div className="inline">
          {cover ? <img className="cover-thumb" src={cover} alt="The cover" /> : <div className="cover-thumb empty">No cover</div>}
          <div>
            <div className="inline">
              <button
                type="button"
                onClick={async () => {
                  const p = await window.cadrelWrite.pickCoverImage();
                  if (!p) return;
                  // added to Art first, where there is one: the cover is then something Art knows
                  const id = await window.cadrelWrite.addArtCover?.(file, p);
                  edit((d) => void (d.export.epub.coverImage = id ? `art:${id}` : p));
                }}
              >
                {e.epub.coverImage ? 'Change…' : 'Choose…'}
              </button>
              <ArtCoverPicker file={file} current={e.epub.coverImage} onPick={(src) => edit((d) => void (d.export.epub.coverImage = src))} />
              {e.epub.coverImage && (
                <button type="button" onClick={() => edit((d) => void (d.export.epub.coverImage = ''))}>
                  Remove
                </button>
              )}
            </div>
            {e.epub.coverImage && <div className="muted small path">{/^art:/i.test(e.epub.coverImage) ? 'From Art' : basename(e.epub.coverImage)}</div>}
            {!e.epub.coverImage && <ApprovedCover file={file} />}
            <p className="muted small">The ebook cover; it opens the EPUB. Choose a file, or a picture from Art (it need not be exported). The EPUB always gets a JPEG, because Amazon will not take a PNG: a PNG is converted when the files are made. The paperback cover is uploaded to KDP on its own.</p>
          </div>
        </div>
      </section>
      <section>
        <h4>Chapters</h4>
        {readError && <div className="banner error">{readError}</div>}
        {chapters && (
          <>
            <div className="inline">
              <button type="button" onClick={() => edit((d) => void (d.export.excludedChapters = []))}>
                Include all
              </button>
              <span className="muted small">
                {chapters.filter((c) => !excluded.has(c.title)).length} of {chapters.length} in the book
              </span>
            </div>
            <div className="chapter-list" role="group" aria-label="Chapters to include">
              {chapters.map((c, i) => (
                <div className="chapter-row" key={`${i}-${c.title}`}>
                  <label className="toggle">
                    <input type="checkbox" checked={!excluded.has(c.title)} onChange={(ev) => setIncluded(c.title, ev.target.checked)} />
                    <span>
                      {c.title || '(untitled)'} <span className="muted small">· {c.words.toLocaleString()} words</span>
                    </span>
                  </label>
                  {!excluded.has(c.title) && c.title && <ChapterOverrideEditor title={c.title} details={details} edit={edit} />}
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </>
  );
}

/** One chapter's print exceptions: a heading picture of its own, no drop cap, where it starts, left out of the Contents, no running head. */
function ChapterOverrideEditor({ title, details, edit }: { title: string; details: BookDetails; edit(fn: (d: BookDetails) => void): void }) {
  const o = details.export.chapterOverrides.find((x) => x.title === title);
  const count = o ? Object.keys(o).length - 1 : 0;
  const set = (patch: Parameters<typeof setChapterOverride>[2]) => edit((d) => setChapterOverride(d, title, patch));
  return (
    <details className="chapter-ov">
      <summary>Print exceptions{count > 0 ? ` (${count})` : ''}</summary>
      <div className="chapter-ov-body">
        <Toggle label="No drop cap on this chapter" checked={!!o?.noDropCap} onChange={(v) => set({ noDropCap: v })} />
        <Toggle label="No running head on this chapter" checked={!!o?.noRunningHead} onChange={(v) => set({ noRunningHead: v })} />
        <Toggle label="Leave it out of the Contents" checked={!!o?.hideFromContents} onChange={(v) => set({ hideFromContents: v })} />
        <Select
          label="Starts"
          value={o?.start ?? ''}
          options={[
            { value: '', label: 'As the book does' },
            { value: 'recto', label: 'On a right-hand page' },
            { value: 'next', label: 'On the next page' }
          ]}
          onChange={(v) => set({ start: v as '' | 'recto' | 'next' })}
        />
        <Field label="Heading picture" value={o?.image ?? ''} placeholder="art:dragon-1" onChange={(v) => set({ image: v.trim() })} hint="A picture from Art above this chapter’s heading, instead of the book’s." />
      </div>
    </details>
  );
}

// ---- last step: check, then make the files ---------------------------------------------------------

function ExportStep({ file, details, editions, layer, saveAll, manuscriptDirty, saveManuscript, previewErrors, onDone, onFix }: { file: string; details: BookDetails; editions: Edition[]; layer: Parameters<typeof SettingsReview>[0]['layer']; saveAll(): Promise<void>; manuscriptDirty: boolean; saveManuscript(): Promise<boolean>; previewErrors: string[]; onDone(): void; onFix(f: Fix): void }) {
  const [confirmed, setConfirmed] = useState(false);
  const [plan, setPlan] = useState<ExportPlan | null>(null);
  const [phase, setPhase] = useState<'form' | 'running' | 'done'>('form');
  const [progress, setProgress] = useState<ExportProgress[]>([]);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [askDirty, setAskDirty] = useState(false);
  const [checkIn, setCheckIn] = useState(() => remembered('format.checkInAfterExport') === '1');
  const [filed, setFiled] = useState<string[]>([]);
  const edit = layer.edit;
  useEffect(() => {
    const t = setTimeout(() => void window.cadrelWrite.planExport(file, details, editions).then(setPlan, () => setPlan(null)), 250);
    return () => clearTimeout(t);
  }, [file, details.title, details.export.outputDir, details.export.outputs.epub, details.export.outputs.pdf, details.export.outputs.docx, JSON.stringify(editions.map((e) => [e.id, e.name, e.kind]))]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => window.cadrelWrite.onExportProgress?.((p) => setProgress((prev) => [...prev, p])), []);
  useEffect(() => setConfirmed(false), [details.title, details.subtitle, details.author]);

  const outputPaths = useMemo(() => (plan ? plan.outputs.filter((o) => o.exists).map((o) => o.path) : []), [plan]);
  const problems = [...previewErrors];
  if (plan ? plan.outputs.length === 0 : !KINDS.some((k) => details.export.outputs[k])) problems.push('Choose at least one output (Editions).');

  const start = async (saveFirst: boolean) => {
    setAskDirty(false);
    if (saveFirst && !(await saveManuscript())) return;
    setProgress([]);
    setResult(null);
    setFiled([]);
    setPhase('running');
    try {
      await saveAll();
      const made = await window.cadrelWrite.runExport(file);
      setResult(made);
      setFiled(checkIn ? await checkInMade(made.outputs.map((o) => o.path)) : []);
    } catch (e) {
      setResult({ ok: false, errors: [clean(e)], warnings: [], outputs: [] });
    }
    setPhase('done');
    onDone();
  };

  if (phase === 'running')
    return (
      <section aria-live="polite">
        <h4>Making the files…</h4>
        <ul className="progress-list">
          {progress.slice(-8).map((p, i, arr) => (
            <li key={i} className={i === arr.length - 1 ? 'now' : 'done'}>
              {p.message}
            </li>
          ))}
          {progress.length === 0 && <li className="now">Starting…</li>}
        </ul>
        <button type="button" onClick={() => window.cadrelWrite.cancelExport()}>
          Cancel
        </button>
      </section>
    );
  if (phase === 'done' && result)
    return (
      <section aria-live="polite">
        <ExportOutcome result={result} fixes={(m) => <FixButton message={m} onFix={onFix} />} />
        {filed.length > 0 && (
          <ul className="plan" aria-label="Checked in">
            {filed.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
        <FormatFiles manuscript={file} outputs={result.outputs.map((o) => o.path)} saveManuscript={saveManuscript} refreshKey={`${phase}:${filed.length}`} />
        <p className="muted small">The EPUB passes the built-in structure check; run it through Kindle Previewer or KDP’s uploader to confirm KDP is happy.</p>
        <button type="button" onClick={() => setPhase('form')}>
          Back to the checks
        </button>
      </section>
    );
  return (
    <>
      {overrideNotes(editions).map((n) => <p key={n} className="notice">{n}.</p>)}
      <section className="readback" aria-label="Confirm title and author">
        <h4>Check these are exactly right</h4>
        <dl>
          <dt>Title</dt>
          <dd>{details.title || <span className="bad">(missing)</span>}</dd>
          <dt>Subtitle</dt>
          <dd>{details.subtitle || <span className="muted">(none)</span>}</dd>
          <dt>Author</dt>
          <dd>{details.author || <span className="bad">(missing)</span>}</dd>
        </dl>
        <Toggle label="Title, subtitle and author are exactly as they should appear" checked={confirmed} onChange={setConfirmed} />
      </section>
      <section>
        <h4>
          Save to <LayerTag path="export.outputDir" />
        </h4>
        <div className="inline">
          <input className="grow" aria-label="Output folder" value={details.export.outputDir} onChange={(ev) => edit((d) => void (d.export.outputDir = ev.target.value))} />
          <button
            type="button"
            onClick={async () => {
              const p = await window.cadrelWrite.pickFolder();
              if (p) edit((d) => void (d.export.outputDir = p));
            }}
          >
            Browse…
          </button>
        </div>
        <p className="muted small">A relative name is made beside the manuscript.</p>
        {plan && plan.outputs.length > 0 && (
          <ul className="plan" aria-label="Files that will be written">
            {plan.outputs.map((o) => (
              <li key={o.path}>
                {o.edition && <strong>{o.edition}: </strong>}
                <code className="path">{o.path}</code> {o.exists && <span className="warn-text">(replaces the existing file)</span>}
              </li>
            ))}
          </ul>
        )}
        {plan?.outputs.some((o) => o.kind === 'pdf') && <p className="muted small ingram-note">{INGRAM_NOTE}</p>}
      </section>
      <FormatFiles manuscript={file} outputs={outputPaths} saveManuscript={saveManuscript} refreshKey={phase} />
      <SettingsReview layer={layer} />
      <LoremPages file={file} hasPrint={!!plan?.outputs.some((o) => o.kind === 'pdf')} saveAll={saveAll} />
      {problems.length > 0 && (
        <div className="banner error" role="alert">
          {problems.map((p) => (
            <div key={p}>
              {p} <FixButton message={p} onFix={onFix} />
            </div>
          ))}
        </div>
      )}
      {window.cadrelWrite.fileLock && (
        <Toggle
          label="Check the new files in to the Studio when they are made"
          checked={checkIn}
          onChange={(v) => {
            setCheckIn(v);
            remember('format.checkInAfterExport', v ? '1' : '0');
          }}
        />
      )}
      {askDirty ? (
        <div className="confirm-row">
          <span className="muted">The manuscript has unsaved changes.</span>
          <button type="button" onClick={() => setAskDirty(false)}>
            Cancel
          </button>
          <button type="button" onClick={() => void start(false)}>
            Export saved version
          </button>
          <button type="button" className="primary" onClick={() => void start(true)}>
            Save and export
          </button>
        </div>
      ) : (
        <button type="button" className="primary" disabled={problems.length > 0 || !confirmed} title={!confirmed ? 'Confirm the title, subtitle and author first' : undefined} onClick={() => (manuscriptDirty ? setAskDirty(true) : void start(false))}>
          Export {plan && plan.outputs.length ? (plan.outputs.length === 1 ? (plan.outputs[0].edition ?? plan.outputs[0].kind.toUpperCase()) : `${plan.outputs.length} editions`) : KINDS.filter((k) => details.export.outputs[k]).map((k) => k.toUpperCase()).join(', ')}
        </button>
      )}
    </>
  );
}

/** The choice made last time, kept on this computer. */
function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // a choice that cannot be remembered still works
  }
}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Checks in the files an export just made, where the files are kept in a Studio's vault. A file made for the first time is taken into the vault by its
 * next look at the folder (a few seconds), so one the vault does not hold yet is asked about again for a while. Returns one line for each file:
 * what was done, or why not (a file someone else holds is not touched; one that is not in the vault is left for the check-out bar).
 */
export async function checkInMade(paths: string[], pause = 1500): Promise<string[]> {
  const api = window.cadrelWrite.fileLock;
  if (!api) return [];
  return Promise.all(paths.map((f) => checkInOne(api, f, pause)));
}

async function checkInOne(api: NonNullable<typeof window.cadrelWrite.fileLock>, f: string, pause: number): Promise<string> {
  const lines: string[] = [];
  {
    const name = basename(f);
    try {
      let st = await api.state(f);
      for (let i = 0; i < 8 && st.kind === 'unmanaged'; i++) {
        await wait(pause);
        st = await api.state(f);
      }
      if (st.kind === 'unmanaged') lines.push(`${name}: not in the Studio’s vault (a PDF or Word file outside a project, or the vault is off), so not checked in.`);
      else if (st.kind === 'mine') {
        const done = await api.checkIn(f, 'Exported from Format');
        lines.push(`${name}: checked in${done.kind === 'free' ? ` (version ${done.version})` : ''}.`);
      } else if (st.kind === 'other') lines.push(`${name}: checked out by ${st.by}, so not checked in.`);
      else lines.push(`${name}: already checked in.`);
    } catch (e) {
      lines.push(`${name}: could not be checked in (${clean(e)}).`);
    }
  }
  return lines[0]!;
}

/**
 * Check out and check in from the Format page, where the files are kept in a Studio's vault: the manuscript, and the EPUB an export made. A file is
 * read-only until it is checked out, and a check-in is what makes a version, so a finished EPUB can be checked in here, beside the export that made it.
 * Nothing is shown for a file the vault does not hold.
 */
function FormatFiles({ manuscript, outputs, saveManuscript, refreshKey }: { manuscript: string; outputs: string[]; saveManuscript(): Promise<boolean>; refreshKey: unknown }) {
  const api = window.cadrelWrite.fileLock;
  const files = useMemo(() => [...new Set([manuscript, ...outputs])], [manuscript, outputs]);
  const locks = useFileLocks(api, files);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ file: string; message: string } | null>(null);
  useEffect(() => void locks.refresh(), [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!api) return null;
  const act = async (file: string, job: (a: NonNullable<typeof api>) => Promise<FileLock>, before?: () => Promise<boolean>) => {
    setBusy(true);
    setProblem(null);
    try {
      if (before && !(await before())) throw new Error('Saving the file failed, so it was not checked in.');
      await locks.act(file, () => job(api));
    } catch (e) {
      setProblem({ file, message: clean(e) });
      void locks.refresh(file);
    }
    setBusy(false);
  };
  const shown = files.filter((f) => {
    const l = locks.lock(f);
    return l && l.kind !== 'unmanaged';
  });
  if (shown.length === 0) return null;
  return (
    <section className="format-files" aria-label="Check out and check in">
      <h4>Check out and check in</h4>
      {shown.map((f) => (
        <FileLockBar
          key={f}
          lock={locks.lock(f)!}
          name={basename(f)}
          busy={busy}
          error={problem?.file === f ? problem.message : null}
          onCheckOut={(keep) => void act(f, (a) => a.checkOut(f, { keepChanges: keep }))}
          onCheckIn={(comment) => void act(f, (a) => a.checkIn(f, comment), f === manuscript ? saveManuscript : undefined)}
          onUndo={() => void act(f, (a) => a.undoCheckOut(f))}
          onRelease={api.release ? (reason) => void act(f, (a) => a.release!(f, reason)) : undefined}
        />
      ))}
    </section>
  );
}

/**
 * "From Art…" beside the cover's Choose button: the pictures in Art that could be this book's cover, as they stand there (they need not have been
 * exported). Picking one stores `art:<assetId>`, which the preview and the export read from Art: its approved version, else the newest.
 */
/** "About the author is overridden for Kindle": every page an edition says differently from the Book. */
export function overrideNotes(editions: Edition[]): string[] {
  const groups = MATTER_KINDS.flatMap((k) => PAGE_GROUPS[k].map((g) => ({ ...g, paths: pagePaths(k, g.prefix) })));
  return editions.flatMap((e) => [...OWN_FIELDS.filter(([p]) => p in e.overrides).map(([, label]) => `${label} is overridden for ${e.name}`), ...groups.filter((g) => g.paths.some((p) => p in e.overrides)).map((g) => `${g.label} is overridden for ${e.name}`)]);
}

const MATTER_FIELDS = new Set([...MATTER_PATHS.front, ...MATTER_PATHS.back]);
const heading = (path: string) => (path.startsWith('back.') ? path.split('.')[1]! : path.split('.')[0]!).replace(/([A-Z])/g, ' $1').toLowerCase();

/**
 * Format's front and back matter steps. The pages belong to the Book and are written in Matter; here they are read, and one export
 * (an edition, or all of them) can be given its own words. Nothing on this step changes the Book, its Series or a saved set.
 */
function MatterStep({ kind, view, editions, linked, kept, onChange }: { kind: MatterKind; view: BookDetails; editions: Edition[]; linked?: string; kept?: boolean; onChange(next: Edition[]): void }) {
  const [target, setTarget] = useState('');
  const chosen = target === 'all' ? editions : editions.filter((e) => e.id === target);
  const shown = chosen[0] ? applyOverrides(view, chosen[0].overrides) : view;
  const set = (patch: Partial<BookDetails>) => {
    if (!chosen.length) return;
    const changed = Object.fromEntries(Object.entries(diffOverrides(view, { ...shown, ...patch })).filter(([p]) => MATTER_FIELDS.has(p)));
    const ids = new Set(chosen.map((e) => e.id));
    const own = Object.fromEntries(Object.entries(changed).filter(([p]) => MATTER_PATHS[kind].includes(p)));
    const rest = (r: Record<string, unknown> = {}) => Object.fromEntries(Object.entries(r).filter(([p]) => !MATTER_PATHS[kind].includes(p)));
    onChange(editions.map((e) => (ids.has(e.id) ? { ...e, overrides: { ...rest(e.overrides), ...own }, base: { ...rest(e.base), ...Object.fromEntries(Object.keys(own).map((p) => [p, e.base?.[p] ?? getPath(view, p)])) } } : e)));
  };
  const overridden = editions.flatMap((e) => {
    const pages = [...new Set(Object.keys(e.overrides).filter((p) => MATTER_PATHS[kind].includes(p)).map(heading))];
    return pages.length ? [{ edition: e, pages }] : [];
  });
  return (
    <>
      <h3>{MATTER_LABEL[kind]}</h3>
      <p className="muted small">These are the Book’s own pages{linked ? `, from the set “${linked}”` : ''}. Write them on the Matter page.</p>
      {window.cadrelScope?.openMatter && <button type="button" onClick={() => void window.cadrelScope!.openMatter!()}>Edit in Matter</button>}
      {editions.length > 0 && (
        <label className="field">
          <span className="field-label">Override for this export only</span>
          <select aria-label="Override for" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">No: show the Book’s pages</option>
            {editions.length > 1 && <option value="all">Every edition</option>}
            {editions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </label>
      )}
      {overridden.map(({ edition, pages }) => (
        <p key={edition.id} className="notice">
          Overridden for {edition.name}: {pages.join(', ')}.{' '}
          {Object.entries(edition.base ?? {}).some(([p, was]) => MATTER_PATHS[kind].includes(p) && JSON.stringify(was) !== JSON.stringify(getPath(view, p))) && <strong>The Book’s page is newer than this override. </strong>}
          <button type="button" onClick={() => onChange(editions.map((e) => (e.id === edition.id ? { ...e, overrides: Object.fromEntries(Object.entries(e.overrides).filter(([p]) => !MATTER_PATHS[kind].includes(p))), base: Object.fromEntries(Object.entries(e.base ?? {}).filter(([p]) => !MATTER_PATHS[kind].includes(p))) } : e)))}>Remove override</button>
        </p>
      ))}
      <fieldset className="format-matter" disabled={!chosen.length}>
        {kind === 'front' ? (
          <>
            <TitleCopyrightForm details={shown} set={set} kept={kept} />
            <FrontMatterForm details={shown} set={set} />
          </>
        ) : (
          <BackMatterForm details={shown} set={set} />
        )}
      </fieldset>
    </>
  );
}

/** What the files get when no cover is chosen here: the one approved in Art, if there is one. */
function ApprovedCover({ file }: { file: string }) {
  const [version, setVersion] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    void window.cadrelWrite.artCovers?.(file).then((all) => live && setVersion(all.find((c) => c.approved && c.kind === 'cover')?.version ?? null), () => undefined);
    return () => {
      live = false;
    };
  }, [file]);
  return version === null ? null : <div className="muted small">Using the cover approved in Art, version {version}.</div>;
}

function ArtCoverPicker({ file, current, onPick }: { file: string; current: string; onPick(src: string): void }) {
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<ArtCoverChoice[] | null>(null);
  const api = window.cadrelWrite;
  useEffect(() => {
    if (!open || choices) return;
    let live = true;
    void api.artCovers?.(file).then((c) => live && setChoices(c), () => live && setChoices([]));
    return () => {
      live = false;
    };
  }, [open, choices, file]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!api.artCovers) return null;
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        From Art…
      </button>
      {open && (
        <Modal backdrop={null} className="art-cover-picker" aria-label="Pictures in Art">
          {!choices && <p className="muted small">Looking in Art…</p>}
          {choices && choices.length === 0 && <p className="muted small">Art has no PNG or JPEG pictures for this book’s project yet, or this book is not linked to a project in the Studio.</p>}
          {choices && choices.length > 0 && (
            <ul className="art-cover-list">
              {choices.map((c) => (
                <li key={c.assetId}>
                  <ArtCoverTile file={file} choice={c} selected={current.toLowerCase() === `art:${c.assetId}`.toLowerCase()} onPick={() => (onPick(`art:${c.assetId}`), setOpen(false))} />
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
    </>
  );
}

function ArtCoverTile({ file, choice, selected, onPick }: { file: string; choice: ArtCoverChoice; selected: boolean; onPick(): void }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void window.cadrelWrite.artCoverPicture?.(file, choice.assetId).then((p) => live && setSrc(p.dataUrl), () => undefined);
    return () => {
      live = false;
    };
  }, [file, choice.assetId]);
  return (
    <button type="button" className={`art-cover-tile${selected ? ' selected' : ''}`} aria-pressed={selected} onClick={onPick}>
      {src ? <img src={src} alt="" /> : <span className="art-cover-blank">{choice.format.toUpperCase()}</span>}
      <span className="art-cover-name">{choice.name}</span>
      <span className="muted small">
        {choice.kind} · v{choice.version} · {choice.approved ? 'approved' : 'not approved'}
        {choice.width && choice.height ? ` · ${choice.width}×${choice.height}` : ''}
      </span>
    </button>
  );
}

/**
 * A page count from Lorem Ipsum, for the paperback cover in Art: the book laid out in print with stand-in text (chapters of 2,500 words) in place of
 * the manuscript, between its real front and back matter. Makes no files. The page counts go to Art, which sizes the wrap and spine from them.
 */
function LoremPages({ file, hasPrint, saveAll }: { file: string; hasPrint: boolean; saveAll(): Promise<void> }) {
  const [words, setWords] = useState('80000');
  const [mine, setMine] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LoremResult | null>(null);
  useEffect(() => {
    let live = true;
    void window.cadrelWrite.readBookText?.(file).then((t) => live && setMine(countWords(t)), () => undefined);
    return () => {
      live = false;
    };
  }, [file]);
  const target = clampLoremWords(Number(words.replace(/[,\s]/g, '')));
  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      await saveAll();
      setResult(await window.cadrelWrite.runLorem!(file, target));
    } catch (e) {
      setResult({ ok: false, errors: [clean(e)], warnings: [], words: 0, chapters: 0, outputs: [] });
    }
    setBusy(false);
  };
  if (!window.cadrelWrite.runLorem) return null;
  return (
    <section className="lorem-pages" aria-label="Page count from Lorem Ipsum">
      <h4>Page count for the cover</h4>
      <p className="muted small">
        No manuscript yet, or no wish to lay the whole book out? Fill the book with Lorem Ipsum to a word count, in chapters of {LOREM_CHAPTER_WORDS.toLocaleString()} words, to get its page count with your front and back matter. Art uses it to size the paperback wrap and spine. No files are made.
      </p>
      <div className="inline">
        <label>
          Words{' '}
          <input inputMode="numeric" aria-label="Words of Lorem Ipsum" value={words} onChange={(ev) => setWords(ev.target.value)} disabled={busy} />
        </label>
        {mine ? (
          <button type="button" disabled={busy} onClick={() => setWords(String(mine))}>
            Use this book’s {mine.toLocaleString()}
          </button>
        ) : null}
        <button type="button" disabled={busy || !hasPrint} title={!hasPrint ? 'Add a print edition (Editions) first' : undefined} onClick={() => void run()}>
          {busy ? 'Counting pages…' : 'Count pages'}
        </button>
      </div>
      <p className="muted small">
        {target.toLocaleString()} words is {loremChapterCount(target)} chapter{loremChapterCount(target) === 1 ? '' : 's'} ({LOREM_MIN_WORDS.toLocaleString()} to {LOREM_MAX_WORDS.toLocaleString()} words allowed).
      </p>
      {result && (
        <div aria-live="polite">
          {result.errors.length > 0 && (
            <div className="banner error" role="alert">
              {result.errors.map((m) => (
                <div key={m}>{m}</div>
              ))}
            </div>
          )}
          {result.outputs.length > 0 && (
            <>
              <ul className="plan" aria-label="Page counts">
                {result.outputs.map((o) => (
                  <li key={o.editionId ?? o.path}>
                    <strong>{o.edition ?? 'Print PDF'}:</strong> {o.pages?.toLocaleString() ?? '?'} pages{o.spec ? ` (${o.spec.trim} in, ${o.spec.paper} paper)` : ''}
                  </li>
                ))}
              </ul>
              <p className="muted small">
                {result.chapters} chapters of Lorem Ipsum, {result.words.toLocaleString()} words. Sent to Art. It stands until you next export the real book, which replaces it with the true count.
              </p>
            </>
          )}
          {result.warnings.map((m) => (
            <p key={m} className="warn-text small">
              {m}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}

// ---- the preview ------------------------------------------------------------------------------

function PreviewFrame({ preview, device, theme, focus, onFocus, selected, onPick, scale }: { preview: EpubPreview; device: PreviewDevice; theme: PreviewTheme; focus: { id: string | null; n: number }; onFocus(id: string): void; selected: Picked | null; onPick(chapterId: string, b: number, fromClick: boolean): void; scale: number }) {
  const host = useRef<HTMLDivElement>(null);
  useEpubFonts(preview.fonts);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    root.innerHTML =
      `<style>${FRAME_CSS}\n${preview.css}\n${themeCss(theme, device)}\n.epub-page { zoom: ${scale}; }\n.epub-sel { outline: 2px solid rgba(42,109,244,.9); outline-offset: 2px; background: rgba(42,109,244,.08); }</style>` +
      preview.pages
        .map((p) => `<div class="page-tag">${p.label.replace(/[<>&]/g, '')}</div><section class="epub-page${p.kind === 'chapter' || p.kind === 'cover' ? '' : ' short'}" data-kind="${p.kind}" id="page-${p.id}" aria-label="${p.label.replace(/[<>&"]/g, '')}"><div class="epub-body">${p.html}</div></section>`)
        .join('');
  }, [preview, theme, device, scale]);
  // links in the Contents page move the preview, not the window
  useEffect(() => {
    const root = host.current?.shadowRoot;
    if (!root) return;
    const onClick = (ev: Event) => {
      const el = ev.target as Element | null;
      const a = el?.closest?.('a');
      const href = a?.getAttribute('href') ?? '';
      if (!a) {
        // a click on a block selects it, so "Edit in Write" can find it in the manuscript
        const page = el?.closest?.('.epub-page[id^="page-"]');
        const chapter = page?.getAttribute('data-kind') === 'chapter' ? page.id.slice('page-'.length) : null;
        const blk = el?.closest?.('[data-b]');
        const head = el?.closest?.('h1.chapter');
        if (chapter && (blk || head)) onPick(chapter, blk ? Number(blk.getAttribute('data-b')) : -1, true);
        return;
      }
      ev.preventDefault();
      if (href.startsWith('#page-')) onFocus(href.slice('#page-'.length));
    };
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
  }, [preview, onFocus, onPick]);
  // the selected block is outlined
  useEffect(() => {
    const root = host.current?.shadowRoot;
    if (!root) return;
    root.querySelectorAll('.epub-sel').forEach((x) => x.classList.remove('epub-sel'));
    if (!selected) return;
    const page = root.getElementById(`page-${selected.chapterId}`);
    const el = selected.b < 0 ? page?.querySelector('h1.chapter') : page?.querySelector(`[data-b="${selected.b}"]`);
    el?.classList.add('epub-sel');
  }, [selected, preview, scale]);
  useEffect(() => {
    const root = host.current?.shadowRoot;
    if (!root || !focus.id) return;
    root.querySelectorAll('.epub-page.focus').forEach((x) => x.classList.remove('focus'));
    const target = root.getElementById(`page-${focus.id}`);
    if (!target) return;
    target.classList.add('focus');
    // Scroll the preview's own scroller and nothing else: scrollIntoView would also move the page around it (the steps and the header).
    const scroller = host.current?.closest('.preview-scroll') as HTMLElement | null;
    const from = (target.previousElementSibling ?? target) as HTMLElement;
    if (scroller) scroller.scrollTo?.({ top: Math.max(0, scroller.scrollTop + from.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8), behavior: 'smooth' });
  }, [focus, preview]);
  return (
    <div className={`device-frame device-${device.id}`} data-theme={theme.id} style={{ ['--bezel' as string]: `${device.bezel}px`, ['--bezel-colour' as string]: device.bezelColour, ['--bezel-radius' as string]: `${device.radius}px`, width: device.width + device.bezel * 2 }}>
      <div ref={host} className="preview-pages" style={{ ['--page-w' as string]: `${device.width}px` }} />
    </div>
  );
}

/** The button that resolves a problem, when its sentence is one Format knows how to fix. */
function FixButton({ message, onFix }: { message: string; onFix(f: Fix): void }) {
  const f = fixFor(message);
  return f ? (
    <button type="button" className="link-button" onClick={() => onFix(f)}>
      {f.label}
    </button>
  ) : null;
}

export function PreviewPane({ file, result, busy, focus, onJump, onFix, extra }: { file: string; onFix(f: Fix): void; extra?: React.ReactNode; result: { preview: EpubPreview | null; errors: string[]; warnings: string[] } | null; busy: boolean; focus: { id: string | null; n: number }; onJump(id: string | null): void }) {
  const [deviceId, setDevice] = useState<PreviewDevice['id']>('kindle');
  const [themeId, setTheme] = useState<PreviewTheme['id']>('light');
  const device = DEVICES.find((d) => d.id === deviceId)!;
  const theme = THEMES.find((t) => t.id === themeId)!;
  const p = result?.preview ?? null;
  const onFocus = useCallback((id: string) => onJump(id), [onJump]);
  const [sel, setSel] = useState<Picked | null>(null);
  const [structure, setStructure] = useState(false);
  const [scale, setScale] = useState(1);
  // the manuscript changed: the selected block is the one with the same words, wherever it now is (or nothing, if its words changed)
  useEffect(() => {
    setSel((cur) => (cur && p?.outline ? reselect(p.outline, cur) : cur));
  }, [p?.outline]); // eslint-disable-line react-hooks/exhaustive-deps
  const onPick = useCallback(
    (chapterId: string, b: number, fromClick: boolean) => {
      setSel(pick(p?.outline, chapterId, b));
      if (!fromClick) onJump(chapterId);
    },
    [p, onJump]
  );
  const contents = useMemo(() => p?.pages ?? [], [p]);
  return (
    <section className="format-preview" aria-label="EPUB preview">
      <Toolbar className="preview-bar">
        <strong>EPUB preview</strong>
        {extra}
        {p && (
          <span className="muted small">
            {p.chapters} chapter{p.chapters === 1 ? '' : 's'} · {p.words.toLocaleString()} words
          </span>
        )}
        {busy && <span className="muted small">Updating…</span>}
        <span className="spacer" />
        <select aria-label="Go to page" value="" onChange={(e) => e.target.value && onJump(e.target.value)}>
          <option value="">Go to…</option>
          {contents.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
        <div className="subtabs device-tabs" role="tablist" aria-label="Screen">
          {DEVICES.map((d) => (
            <button key={d.id} type="button" role="tab" aria-selected={deviceId === d.id} className={deviceId === d.id ? 'active' : ''} onClick={() => setDevice(d.id)}>
              {d.label}
            </button>
          ))}
        </div>
        <div className="subtabs" role="group" aria-label="Reader text size (this preview only)" title="Reader text size, for this preview only. The book keeps its own size.">
          <button type="button" aria-label="Smaller text" disabled={scale <= 0.8} onClick={() => setScale(Math.max(0.8, Math.round((scale - 0.1) * 10) / 10))}>
            A−
          </button>
          <button type="button" aria-label="Larger text" disabled={scale >= 1.6} onClick={() => setScale(Math.min(1.6, Math.round((scale + 0.1) * 10) / 10))}>
            A+
          </button>
        </div>
        <button type="button" className={structure ? 'active small' : 'small'} aria-pressed={structure} onClick={() => setStructure(!structure)}>
          Structure
        </button>
        <div className="subtabs theme-tabs" role="radiogroup" aria-label="Reading theme">
          {THEMES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={themeId === t.id} className={themeId === t.id ? 'active' : ''} onClick={() => setTheme(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </Toolbar>
      {result && (result.errors.length > 0 || result.warnings.length > 0) && (
        <div className="preview-notes">
          {result.errors.map((e) => (
            <div key={e} className="bad small">
              {e} <FixButton message={e} onFix={onFix} />
            </div>
          ))}
          {result.warnings.map((w) => (
            <div key={w} className="muted small">
              {w} <FixButton message={w} onFix={onFix} />
            </div>
          ))}
        </div>
      )}
      <BlockBar file={file} picked={sel} onClear={() => setSel(null)} />
      <div className="preview-with-structure">
      {structure && p && <StructurePanel outline={p.outline} selected={sel} onPick={(c, b) => onPick(c, b, false)} />}
      <div className="preview-scroll">
        {p ? <PreviewFrame preview={p} device={device} theme={theme} focus={focus} onFocus={onFocus} selected={sel} onPick={onPick} scale={scale} /> : <p className="muted preview-empty">{result ? 'Nothing to show yet.' : 'Putting the book together…'}</p>}
      </div>
      </div>
    </section>
  );
}
