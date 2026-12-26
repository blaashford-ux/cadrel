import { useEffect, useMemo, useState } from 'react';
import type { AppDefaults } from '../shared/appDefaults';
import { localDate, sanitizeGoal, withBaseline } from '../shared/progress';
import { goalFor, withGoal, type ProjectMeta, type ProjectsConfig } from '../shared/projects';
import { ProjectDefaultsEditor } from './ProjectDefaultsEditor';
import { Field, NumberField, TextArea, Toggle } from './formParts';
import { useEscape } from './useEscape';

type Tab = 'general' | 'goal' | 'defaults';

interface Props {
  path: string;
  config: ProjectsConfig | null;
  onClose(): void;
  /** The project's metadata was saved. */
  onChanged(meta: ProjectMeta): void;
}

/** Project settings: status and notes, the word-count goal, and export defaults. */
export function ProjectSettingsDialog({ path, config, onClose, onChanged }: Props) {
  const [meta, setMeta] = useState<ProjectMeta | null>(null);
  const [initial, setInitial] = useState('');
  const [app, setApp] = useState<AppDefaults | null>(null);
  const [tab, setTab] = useState<Tab>('general');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [goalOn, setGoalOn] = useState(false);
  const today = localDate(new Date());

  useEffect(() => {
    let live = true;
    void Promise.all([window.cadrelWrite.getProjectMeta(path), window.cadrelWrite.getAppDefaults()])
      .then(([m, a]) => {
        if (!live) return;
        if (!m) return setError('That folder is not a project.');
        setMeta(m);
        setInitial(JSON.stringify(m));
        setGoalOn(goalFor(m) !== null);
        setApp(a);
      })
      .catch((e) => live && setError(String(e)));
    return () => {
      live = false;
    };
  }, [path]);

  const dirty = meta !== null && JSON.stringify(meta) !== initial;
  const requestClose = () => (dirty ? setConfirmDiscard(true) : onClose());
  useEscape(() => (confirmDiscard ? setConfirmDiscard(false) : requestClose()));

  const template = useMemo(() => config?.templates.find((t) => t.id === meta?.templateId) ?? null, [config, meta?.templateId]);

  if (!meta || !app) {
    return (
      <div className="modal-backdrop">
        <div className="modal wide" role="dialog" aria-label="Project settings">
          <h3>Project settings</h3>
          {error ? <div className="banner error">{error}</div> : <p className="muted">Loading…</p>}
          <div className="modal-actions">
            <button onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    );
  }

  const patch = (p: Partial<ProjectMeta>) => setMeta({ ...meta, ...p });
  const goal = goalFor(meta);
  const fileName = meta.activeManuscript ? meta.activeManuscript.split('/').pop() : null;
  const setGoal = (g: Partial<NonNullable<ProjectMeta['goal']>>) =>
    setMeta(withGoal(meta, { targetWords: 80000, startDate: today, targetDate: null, ...goal, ...g }));
  const save = async () => {
    if (saving) return;
    let finalGoal = goal;
    if (!goalOn) finalGoal = null;
    else {
      finalGoal = sanitizeGoal(goal, today);
      if (!finalGoal) {
        setTab('goal');
        return setError('Enter a target word count above zero, and a deadline that is not before the start date.');
      }
    }
    setSaving(true);
    setError(null);
    try {
      if (finalGoal) {
        // the burn-down's starting point stays as it was unless the start date, deadline or target changed
        const [now, rec] = await Promise.all([window.cadrelWrite.getProjectMeta(path).catch(() => null), window.cadrelWrite.recordProgress(path).catch(() => null)]);
        finalGoal = withBaseline(now ? goalFor(now) : null, finalGoal, rec?.progress ?? null, rec?.total ?? null);
      }
      const saved = await window.cadrelWrite.updateProject(path, {
        notes: meta.notes,
        archived: meta.archived,
        ...(({ goal: g, manuscriptGoals }) => ({ goal: g, manuscriptGoals }))(withGoal(meta, finalGoal)),
        excludedFolders: meta.excludedFolders,
        overrides: meta.overrides
      });
      onChanged(saved);
      onClose();
    } catch (e) {
      setError(`Could not save: ${e instanceof Error ? e.message : e}`);
      setSaving(false);
    }
  };

  const addMissing = async () => {
    if (!template) return;
    try {
      const added = await window.cadrelWrite.addMissingTemplateParts(path, template.id);
      setInfo(added.length ? `Added: ${added.join(', ')}` : 'Nothing was missing.');
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    }
  };

  return (
    <div className="modal-backdrop">
      <form
        className="modal wide book-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Project settings"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h3>Project settings — {meta.name}</h3>
        <div className="subtabs" role="tablist">
          {(
            [
              ['general', 'General'],
              ['goal', 'Goal'],
              ['defaults', 'Export defaults']
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        <div className="dialog-body">
          {error && <div className="banner error">{error}</div>}
          {info && <div className="banner info">{info}</div>}

          {tab === 'general' && (
            <section>
              {meta.stage && (
                <p className="muted small">
                  Stage: <strong>{meta.stage.name}</strong>. Cadrel sets this from the project’s workflow, on the Projects page.
                </p>
              )}
              {/* inside Cadrel a project's notes are its Notes (docs/UX-PLAN.md D4) */}
              {!window.cadrelScope && <TextArea label="Notes" value={meta.notes} onChange={(v) => patch({ notes: v })} rows={4} placeholder="Anything worth remembering about this project" />}
              <Toggle label="Archived" checked={meta.archived} onChange={(v) => patch({ archived: v })} hint="Archived projects are tucked away on the Projects home." />
              <p className="muted small">
                Made from the “{meta.templateName}” template on {new Date(meta.createdAt).toLocaleDateString()}.
              </p>
              <div className="row-actions">
                <button type="button" onClick={() => void addMissing()} disabled={!template} title={template ? '' : 'The template this project was made from no longer exists'}>
                  Add missing template folders
                </button>
                {window.cadrelWrite.capabilities.folderPicker && (
                  <button type="button" onClick={() => window.cadrelWrite.reveal(path)}>
                    Show in File Explorer
                  </button>
                )}
              </div>
            </section>
          )}

          {tab === 'goal' && (
            <section>
              <p className="muted small">
                {fileName ? (
                  <>
                    This goal is for the active manuscript, <strong>{fileName}</strong>. Right-click another file and choose “Active Manuscript” to give that one its own goal.
                  </>
                ) : (
                  'Word counts and goals follow the active manuscript. Right-click a file and choose “Active Manuscript” to set a goal for it; each manuscript keeps its own goal and progress.'
                )}
              </p>
              {fileName && (
                <>
                  <Toggle label="Set a word-count goal" checked={goalOn} onChange={(v) => (setGoalOn(v), v && !goal && setGoal({}))} />
                  {goalOn && goal && (
                    <>
                      <NumberField label="Target" value={goal.targetWords} min={1} max={10_000_000} step={1} unit="words" onChange={(v) => setGoal({ targetWords: Math.round(v) })} />
                      <Field label="Start date" type="date" value={goal.startDate} onChange={(v) => v && setGoal({ startDate: v })} hint="Words already written before this day don’t count as progress." />
                      <Field label="Finish by (optional)" type="date" value={goal.targetDate ?? ''} onChange={(v) => setGoal({ targetDate: v || null })} hint="With a deadline you’ll see the words per day you need." />
                    </>
                  )}
                </>
              )}
            </section>
          )}

          {tab === 'defaults' && (
            <ProjectDefaultsEditor
              app={{ chapterLevel: app.chapterLevel, book: app.book }}
              value={{ chapterLevel: meta.overrides.chapterLevel, book: meta.overrides.book }}
              onChange={(v) => patch({ overrides: { chapterLevel: v.chapterLevel, book: v.book } })}
            />
          )}
        </div>
        <div className="modal-actions">
          {confirmDiscard ? (
            <>
              <span className="muted">Discard your changes?</span>
              <button type="button" onClick={() => setConfirmDiscard(false)}>
                Keep editing
              </button>
              <button type="button" className="danger" onClick={onClose}>
                Discard
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={requestClose}>
                Cancel
              </button>
              <button type="submit" className="primary" disabled={!dirty || saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
