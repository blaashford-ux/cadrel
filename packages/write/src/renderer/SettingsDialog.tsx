import { useEffect, useRef, useState } from 'react';
import { defaultAppDefaults, type AppDefaults } from '../shared/appDefaults';
import type { BookDetails } from '../shared/export/model';
import { TitleCopyrightForm } from './bookForms';
import { OutputsForm, TextForm } from './exportForms';
import { Field, Select } from './formParts';
import { TemplateEditor, type ProjectsDraft } from './TemplateEditor';
import { templateErrors, type ProjectsConfig } from '../shared/projects';
import { sanitizeThemeCustom, type ThemeCustom } from '../shared/theme';
import { AppearanceForm } from './AppearanceForm';
import { applyThemeCustom } from './applyTheme';
import { useEscape } from './useEscape';
import { checkBook, checkPrefs, KINDS as CHECK_KINDS, onCheckPrefs, showKind } from './checkPrefs';

type Tab = 'appearance' | 'chapters' | 'title' | 'export' | 'projects';

interface Props {
  /** Saves the settings; resolves false if that was cancelled or failed (the dialog then stays open). */
  onSave(defaults: AppDefaults): Promise<boolean>;
  /** Called before projects are moved to a new Root Folder (the open project must be closed first). False cancels. */
  beforeMove?(): Promise<boolean>;
  onClose(): void;
  /** The file that is open, so it can be left unchecked. */
  file?: string;
}

const LEVELS = [1, 2, 3, 4, 5, 6].map((n) => ({
  value: n,
  label: `Heading ${n}  (${'#'.repeat(n)} Title)${n === 1 ? ' — default' : ''}`
}));

/** File → Settings: how chapters are split, and what new books start with. */
export function SettingsDialog({ onSave, beforeMove, onClose, file }: Props) {
  const [prefs, setPrefs] = useState(checkPrefs);
  useEffect(() => onCheckPrefs(() => setPrefs(checkPrefs())), []);
  const [defaults, setDefaults] = useState<AppDefaults | null>(null);
  const [initial, setInitial] = useState('');
  const [config, setConfig] = useState<ProjectsConfig | null>(null);
  const [pdraft, setPdraft] = useState<ProjectsDraft | null>(null);
  const [pInitial, setPinitial] = useState('');
  const [projectCount, setProjectCount] = useState(0);
  const [tab, setTab] = useState<Tab>(window.cadrelWrite.capabilities.reader ? 'appearance' : 'chapters');
  // Theme colours: shown on the page as they are changed, and put back to the saved ones if the dialog closes without saving.
  const [theme, setTheme] = useState<ThemeCustom | undefined>(undefined);
  const [themeInitial, setThemeInitial] = useState('');
  const [themeManaged, setThemeManaged] = useState(false);
  const savedTheme = useRef<ThemeCustom | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    void window.cadrelWrite.getPrefs().then((p) => {
      if (!live) return;
      savedTheme.current = p.themeCustom;
      setTheme(p.themeCustom);
      setThemeManaged(p.themeManaged === true);
      setThemeInitial(JSON.stringify(p.themeCustom ?? null));
    });
    window.cadrelWrite
      .getAppDefaults()
      .then((d) => {
        if (!live) return;
        setDefaults(d);
        setInitial(JSON.stringify(d));
      })
      .catch((e) => live && setError(String(e)));
    void Promise.all([window.cadrelWrite.getProjectsConfig(), window.cadrelWrite.listProjects()])
      .then(([c, l]) => {
        if (!live) return;
        const draft: ProjectsDraft = { rootFolder: c.rootFolder, templates: c.templates, defaultTemplateId: c.defaultTemplateId, reopenLast: c.reopenLast, moveProjects: false };
        setConfig(c);
        setPdraft(draft);
        setPinitial(JSON.stringify(draft));
        setProjectCount(l.projects.length);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => () => applyThemeCustom(savedTheme.current), []);
  const changeTheme = (next: ThemeCustom | undefined) => {
    setTheme(next);
    applyThemeCustom(next);
  };
  const themeDirty = JSON.stringify(theme ?? null) !== themeInitial;
  const projectsDirty = pdraft !== null && JSON.stringify(pdraft) !== pInitial;
  const projectErrors = pdraft ? pdraft.templates.flatMap((t) => templateErrors(t).map((e) => `${t.name || '(unnamed)'}: ${e}`)) : [];
  const dirty = (defaults !== null && JSON.stringify(defaults) !== initial) || projectsDirty || themeDirty;
  // First time through: the default Root Folder was never saved (and may not exist yet), so Save must work without a change.
  const needsSetup = config !== null && (!config.setupDone || !config.rootExists);
  const requestClose = () => (dirty ? setConfirmDiscard(true) : onClose());
  useEscape(() => (confirmDiscard ? setConfirmDiscard(false) : requestClose()));

  const save = async () => {
    if (!defaults || saving) return;
    setSaving(true);
    setError(null);
    if (projectErrors.length) {
      setError('Fix the template problems first (Projects tab).');
      setTab('projects');
      setSaving(false);
      return;
    }
    if ((projectsDirty || needsSetup) && pdraft && config) {
      const newRoot = pdraft.rootFolder ?? config.defaultRoot;
      try {
        if (pdraft.moveProjects && newRoot !== config.root) {
          if (beforeMove && !(await beforeMove())) return setSaving(false);
          await window.cadrelWrite.setProjectsConfig({ rootFolder: pdraft.rootFolder }); // creates the folder
          const r = await window.cadrelWrite.moveProjects(newRoot);
          if (r.failed.length) setError(`Some projects couldn’t be moved: ${r.failed.map((f) => `${f.name} (${f.error})`).join('; ')}`);
        }
        await window.cadrelWrite.setProjectsConfig({
          rootFolder: needsSetup ? newRoot : pdraft.rootFolder, // saves the default too, and creates the folder
          templates: pdraft.templates,
          defaultTemplateId: pdraft.defaultTemplateId,
          reopenLast: pdraft.reopenLast,
          ...(needsSetup ? { setupDone: true } : {}),
        });
      } catch (e) {
        setError(`Could not save the project settings: ${e instanceof Error ? e.message : e}`);
        setSaving(false);
        return;
      }
    }
    const ok = await onSave(defaults);
    if (ok) {
      if (themeDirty) {
        const saved = sanitizeThemeCustom(theme);
        window.cadrelWrite.setPrefs({ themeCustom: saved });
        savedTheme.current = saved;
      }
      onClose();
    }
    else setSaving(false);
  };

  if (!defaults) {
    return (
      <div className="modal-backdrop">
        <div className="modal wide" role="dialog" aria-label="Settings">
          <h3>Settings</h3>
          {error ? <div className="banner error">{error}</div> : <p className="muted">Loading…</p>}
          {error && (
            <div className="modal-actions">
              <button onClick={onClose}>Close</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const book = defaults.book;
  const setBook = (patch: Partial<BookDetails>) => setDefaults({ ...defaults, book: { ...book, ...patch } });
  const editBook = (fn: (d: BookDetails) => void) => {
    const next = structuredClone(book);
    fn(next);
    setDefaults({ ...defaults, book: next });
  };
  const levelChanged = initial !== '' && (JSON.parse(initial) as AppDefaults).chapterLevel !== defaults.chapterLevel;

  return (
    <div className="modal-backdrop">
      <form
        className="modal wide book-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h3>Settings</h3>
        <div className="subtabs" role="tablist">
          {(
            [
              ['chapters', 'Chapters'],
              ['appearance', 'Appearance'],
              ['title', 'Title & copyright'],
              ['export', 'Export'],
              ['projects', 'Projects']
            ] as const
          ).filter(([k]) => (window.cadrelWrite.capabilities.reader ? k === 'appearance' : k !== 'projects' || window.cadrelWrite.capabilities.manageProjects)).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>

        <div className="dialog-body">
          {error && <div className="banner error">{error}</div>}

          {tab === 'appearance' &&
            (themeManaged ? (
              <p className="muted">Colours are set for all of Cadrel in Cadrel’s Settings (the gear at the bottom of the left rail), so Write, Market and Home always match.</p>
            ) : (
              <AppearanceForm custom={theme} onChange={changeTheme} />
            ))}

          {tab === 'chapters' && (
            <section aria-label="Checking">
              <h4>Checking</h4>
              {CHECK_KINDS.map((k) => (
                <label key={k.kind} className="check"><input type="checkbox" checked={!prefs.hidden.includes(k.kind)} onChange={(e) => showKind(k.kind, e.target.checked)} /> Show {k.label.toLowerCase()}</label>
              ))}
              {file && <label className="check"><input type="checkbox" checked={!prefs.off.includes(file)} onChange={(e) => checkBook(file, e.target.checked)} /> Check the book that is open</label>}
              <p className="muted small">These take effect at once, on this computer.</p>
            </section>
          )}
          {tab === 'chapters' && (
            <section>
              <h4>Chapter headings</h4>
              <p className="muted small">
                Each heading of this level starts a new chapter, and the editor shows one chapter at a time. Text above the first one is shown as a
                “preamble”. Deeper headings stay inside their chapter; export treats them as sub-headings.
              </p>
              <Select<number>
                label="A chapter starts at"
                value={defaults.chapterLevel}
                options={LEVELS}
                onChange={(v) => setDefaults({ ...defaults, chapterLevel: v })}
                hint="Applies to every folder and to exports. Your files are never changed by this setting."
              />
              {levelChanged && (
                <div className="banner warn" role="status">
                  Changing this re-splits your open files. If any have unsaved edits you’ll be asked to save or discard them first.
                </div>
              )}
            </section>
          )}

          {tab === 'title' && (
            <p className="muted small">
              These are the starting values for each <em>new</em> book, i.e. a file the first time you export it or open its Book Details. Books you
              have already set up keep their own details. The starting front and back matter is on the Matter page.
            </p>
          )}
          {tab === 'title' && <TitleCopyrightForm template details={book} set={setBook} />}

          {tab === 'projects' &&
            (config && pdraft ? (
              <TemplateEditor config={config} draft={pdraft} setDraft={setPdraft} app={defaults} projectCount={projectCount} showRoot={window.cadrelWrite.capabilities.folderPicker} />
            ) : (
              <p className="muted">Loading…</p>
            ))}

          {tab === 'export' && (
            <>
              <p className="muted small">The starting export choices for each new book. You can still change them per book in the Export window.</p>
              <section>
                <h4>Save to</h4>
                <Field
                  label="Output folder"
                  value={book.export.outputDir}
                  onChange={(v) => editBook((d) => void (d.export.outputDir = v))}
                  hint="A relative name is created beside each manuscript."
                />
              </section>
              <OutputsForm template details={book} edit={editBook} />
              <TextForm template details={book} edit={editBook} />
            </>
          )}
        </div>

        <div className="modal-actions">
          {confirmDiscard ? (
            <div className="confirm-row" key="confirm">
              <span className="muted">Discard your changes?</span>
              <button type="button" onClick={() => setConfirmDiscard(false)}>
                Keep editing
              </button>
              <button type="button" className="danger" onClick={onClose}>
                Discard
              </button>
            </div>
          ) : (
            <div className="confirm-row" key="normal">
              <button type="button" onClick={() => setDefaults(defaultAppDefaults())} title="Put every setting back to how the app first shipped (nothing is saved until you press Save)">
                Reset all
              </button>
              <button type="button" onClick={requestClose}>
                Cancel
              </button>
              <button type="submit" className="primary" disabled={saving || !(dirty || needsSetup)}>
                Save
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
