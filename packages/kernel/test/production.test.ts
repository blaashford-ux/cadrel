// The production template (docs/OVERHAUL-PLAN.md section 5): the default plans a Series and a Book, dates work back from the release, rules tick tasks
// from the records, the phase is derived, and a slip becomes a re-plan proposal.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PRODUCTION, NO_PRODUCTION_FACTS, PROJECT_DOCS, describeRule, cleanRule, WorkError, applyReplan, cleanBody, closeMetTasks, createPerson, createTask, derivePhase, evaluateRule, getProductionTemplate,
  getProjectPlan, layoutPlan, listNotifications, listTasks, planProject, proposeReplan, saveProductionTemplate, setTaskStatus, slipDays, stageForPhase, type Ctx, type ProductionFacts
} from '../src/index';
import type { Db } from '../src/vault';
import { memoryDb } from './sqlite';

let db: Db, ana: string, bo: string;
let tick = 0;
const at = (actor: string, day = '2026-01-05'): Ctx => ({ studioId: 's1', actor, now: new Date(Date.parse(`${day}T10:00:00Z`) + tick++ * 1000).toISOString() });
const code = async (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof WorkError ? e.code : `other:${(e as Error).message}`));
const facts = (f: Partial<ProductionFacts>): ProductionFacts => ({ ...NO_PRODUCTION_FACTS, ...f });
const required = new Set(DEFAULT_PRODUCTION.tasks.filter((t) => t.required).map((t) => t.key));
beforeEach(async () => {
  db = memoryDb();
  const c = { studioId: 's1', actor: 'system', now: '2026-01-01T09:00:00.000Z' };
  ana = (await createPerson(db, c, { name: 'Ana' })).id;
  bo = (await createPerson(db, c, { name: 'Bo' })).id;
});

describe('the default template', () => {
  it('is a valid template: every dependency earlier and at its level, every phase known', () => {
    expect(cleanBody(DEFAULT_PRODUCTION).tasks.length).toBe(DEFAULT_PRODUCTION.tasks.length);
  });
  it('makes no beta-reading tasks, and the cover track starts from the outline', () => {
    expect(DEFAULT_PRODUCTION.tasks.some((t) => t.track === 'beta')).toBe(false);
    const brief = DEFAULT_PRODUCTION.tasks.find((t) => t.key === 'b.cover_brief')!;
    expect([brief.phase, brief.dependsOn]).toEqual(['outline', ['b.outline_ok']]);
  });
  it('refuses a dependency on a later task, a phase its level lacks, and a repeated key', () => {
    const base = { seriesPhases: [{ key: 'a', name: 'A' }], bookPhases: [{ key: 'b', name: 'B' }] };
    expect(() => cleanBody({ ...base, tasks: [{ key: 'x', title: 'X', level: 'book', phase: 'b', dependsOn: ['y'] }, { key: 'y', title: 'Y', level: 'book', phase: 'b' }] })).toThrow(/earlier/);
    expect(() => cleanBody({ ...base, tasks: [{ key: 'x', title: 'X', level: 'book', phase: 'a' }] })).toThrow(/phase/);
    expect(() => cleanBody({ ...base, tasks: [{ key: 'x', title: 'X', level: 'book', phase: 'b' }, { key: 'x', title: 'Y', level: 'book', phase: 'b' }] })).toThrow(/twice/);
  });
});

describe('laying out a plan', () => {
  it('a Book works backwards from its release date', () => {
    const p = layoutPlan(DEFAULT_PRODUCTION, 'book', { target: '2026-09-01', today: '2026-01-05' });
    const draft = p.find((t) => t.key === 'b.draft')!;
    expect([draft.due, draft.start]).toEqual(['2026-06-03', '2026-04-08']);
    expect(p.find((t) => t.key === 'b.release')).toMatchObject({ due: '2026-09-01', deadline: true });
    expect(p.every((t) => t.key.startsWith('b.'))).toBe(true);
  });
  it('a Book with no date yet has no dates; a Series is laid forwards from today after what each task waits on', () => {
    expect(layoutPlan(DEFAULT_PRODUCTION, 'book', { today: '2026-01-05' }).every((t) => !t.due && !t.start)).toBe(true);
    // too little time: fitting squeezes every date between today and the release (step 16)
    const tight = layoutPlan(DEFAULT_PRODUCTION, 'book', { target: '2026-03-01', today: '2026-01-05', fit: true });
    expect(tight.every((t) => t.start! >= '2026-01-05' && t.due! >= t.start!)).toBe(true);
    const s = layoutPlan(DEFAULT_PRODUCTION, 'series', { today: '2026-01-05' });
    expect(s.find((t) => t.key === 's.premise')).toMatchObject({ start: '2026-01-05', due: '2026-01-08' });
    expect(s.find((t) => t.key === 's.genre')).toMatchObject({ start: '2026-01-08', due: '2026-01-10' });
  });
  it('skipped phases are left out, and dependencies on them dropped', () => {
    const p = layoutPlan(DEFAULT_PRODUCTION, 'book', { target: '2026-09-01', today: '2026-01-05', skipPhases: ['details'] });
    expect(p.some((t) => t.phase === 'details')).toBe(false);
    expect(p.find((t) => t.key === 'b.outline')!.dependsOn).toEqual([]);
  });
});

describe('planning a project', () => {
  it('makes every Book task with its dates, dependencies, rule and assignee, and records the plan', async () => {
    const r = await planProject(db, at(ana), { projectId: 'book1', level: 'book', target: '2026-09-01', assignee: ana, assignees: { cover: bo } });
    const tasks = await listTasks(db, at(ana), { projectId: 'book1', state: 'any' });
    expect(r.created).toBe(tasks.length);
    expect(tasks.length).toBe(DEFAULT_PRODUCTION.tasks.filter((t) => t.level === 'book').length);
    const outline = tasks.find((t) => t.templateKey === 'b.outline')!;
    expect(outline).toMatchObject({ phase: 'outline', track: 'manuscript', assigneeId: ana, rule: { kind: 'outline' }, due: '2026-03-30' });
    expect(outline.dependsOn).toEqual([tasks.find((t) => t.templateKey === 'b.premise')!.id]);
    expect(tasks.find((t) => t.templateKey === 'b.cover_ok')!.assigneeId).toBe(bo);
    expect(tasks.find((t) => t.templateKey === 'b.release')!.kind).toBe('deadline');
    expect(await getProjectPlan(db, at(ana), 'book1')).toMatchObject({ level: 'book', templateVersion: 0, targetDate: '2026-09-01' });
    // Bo hears once, not once per task.
    expect((await listNotifications(db, at(bo), bo)).map((n) => n.text)).toEqual(['planned 4 tasks for you']);
  });
  it('planning again, or planning a Book that already has tasks, makes only the phases with none', async () => {
    await createTask(db, at(ana), { projectId: 'book2', title: 'My own outline', phase: 'outline' });
    const r = await planProject(db, at(ana), { projectId: 'book2', level: 'book', target: '2026-09-01' });
    const tasks = await listTasks(db, at(ana), { projectId: 'book2' });
    expect(tasks.filter((t) => t.phase === 'outline').map((t) => t.title)).toEqual(['My own outline']);
    expect((await planProject(db, at(ana), { projectId: 'book2', level: 'book' })).created).toBe(0);
    expect(r.created).toBeGreaterThan(20);
  });
});

describe('rules', () => {
  it('each kind reads its fact and says why in words', () => {
    expect(evaluateRule({ kind: 'outline' }, facts({ hasOutline: true }))).toMatchObject({ met: true, reason: 'The chapter outline is saved.' });
    expect(evaluateRule({ kind: 'words' }, facts({ words: 40000, goalWords: 80000 }))).toMatchObject({ met: false, missing: '40,000 of 80,000 words.' });
    expect(evaluateRule({ kind: 'words' }, facts({ words: 81000, goalWords: 80000 })).met).toBe(true);
    expect(evaluateRule({ kind: 'canon', canon: 'character', min: 3 }, facts({ canon: { character: 2 } })).met).toBe(false);
    expect(evaluateRule({ kind: 'approval', label: 'Outline approved' }, facts({ approvals: ['outline APPROVED'] })).met).toBe(true);
    expect(evaluateRule({ kind: 'preflight_clear' }, facts({ preflight: { checked: 1, openErrors: 2 } })).missing).toBe('2 Preflight errors still open.');
    expect(evaluateRule({ kind: 'manual' }, facts({ hasOutline: true })).met).toBe(false);
    expect(evaluateRule({ kind: 'from-the-future' }, facts({})).met).toBe(false);
  });
  it('a project document or an export closes the publishing tasks', () => {
    expect(evaluateRule({ kind: 'doc', doc: 'blurb' }, facts({ docs: ['blurb'] }))).toMatchObject({ met: true, reason: 'The blurb is written.' });
    expect(evaluateRule({ kind: 'doc', doc: 'keywords' }, facts({ docs: ['blurb'] }))).toMatchObject({ met: false, missing: 'There is no keyword set yet.' });
    expect(evaluateRule({ kind: 'export', format: 'pdf' }, facts({ exports: ['epub', 'pdf'] })).reason).toBe('The PDF is exported.');
    expect(describeRule({ kind: 'export', format: 'epub' })).toBe('When the EPUB is exported');
    expect(cleanRule({ kind: 'export', format: 'PDF' })).toEqual({ kind: 'export', format: 'pdf' });
    expect(() => cleanRule({ kind: 'export', format: 'mobi' })).toThrow(/epub, pdf or docx/);
    expect(cleanRule({ kind: 'doc', doc: 'blurb' })).toEqual({ kind: 'doc', doc: 'blurb' });
    const t = (k: string) => DEFAULT_PRODUCTION.tasks.find((x) => x.key === k)!.rule;
    expect([t('b.blurb'), t('b.keywords'), t('b.print')]).toEqual([{ kind: 'doc', doc: 'blurb' }, { kind: 'doc', doc: 'keywords' }, { kind: 'export', format: 'pdf' }]);
    expect(PROJECT_DOCS.blurb!.file).toBe('Marketing/Blurb.md');
  });
  it('a met rule closes its task with the reason, tells the watchers, and leaves a task reopened by hand alone', async () => {
    await planProject(db, at(ana), { projectId: 'b', level: 'book', target: '2026-09-01', assignee: bo });
    const closed = await closeMetTasks(db, at(ana), 'b', facts({ hasOutline: true, briefs: ['manuscript'] }));
    expect(closed.map((x) => x.title).sort()).toEqual(['Book premise', 'Chapter outline']);
    const outline = (await listTasks(db, at(ana), { projectId: 'b', state: 'any' })).find((t) => t.templateKey === 'b.outline')!;
    expect([outline.status, outline.doneReason]).toEqual(['done', 'The chapter outline is saved.']);
    expect((await listNotifications(db, at(bo), bo)).some((n) => n.kind === 'done' && n.text.includes('Chapter outline'))).toBe(true);
    await setTaskStatus(db, at(bo), outline.id, 'todo');
    expect(await closeMetTasks(db, at(ana), 'b', facts({ hasOutline: true, briefs: ['manuscript'] }))).toEqual([]);
  });
});

describe('phase and next action', () => {
  it('the phase is the first with a required task open; the next action waits on nothing', async () => {
    await planProject(db, at(ana), { projectId: 'b', level: 'book', target: '2026-09-01' });
    let tasks = await listTasks(db, at(ana), { projectId: 'b', state: 'any' });
    let v = derivePhase(DEFAULT_PRODUCTION.bookPhases, tasks, required);
    expect([v.current?.key, v.next?.templateKey, v.complete]).toEqual(['details', 'b.premise', false]);
    await closeMetTasks(db, at(ana), 'b', facts({ briefs: ['manuscript'] }));
    tasks = await listTasks(db, at(ana), { projectId: 'b', state: 'any' });
    const length = tasks.find((t) => t.templateKey === 'b.length')!;
    await setTaskStatus(db, at(ana), length.id, 'done');
    tasks = await listTasks(db, at(ana), { projectId: 'b', state: 'any' });
    v = derivePhase(DEFAULT_PRODUCTION.bookPhases, tasks, required);
    // Book-only characters is not required, so the Book has moved on to its outline.
    expect([v.current?.key, v.next?.templateKey]).toEqual(['outline', 'b.outline']);
  });
  it('nothing planned is not complete', () => {
    expect(derivePhase(DEFAULT_PRODUCTION.bookPhases, [], required)).toMatchObject({ current: null, complete: false, next: null });
  });
});

describe('re-planning', () => {
  it('a late task pushes what waits on it, and the slip is the most any task overruns', async () => {
    await planProject(db, at(ana, '2026-01-05'), { projectId: 'b', level: 'book', target: '2026-09-01' });
    const tasks = await listTasks(db, at(ana), { projectId: 'b', state: 'any' });
    expect(slipDays(tasks, '2026-01-05')).toBe(0);
    // The premise (3 days' work) was due 2026-03-10. Started on 2026-03-20 it finishes on the 23rd, so the chain behind it has slipped 13 days.
    expect(slipDays(tasks, '2026-03-20')).toBe(13);
  });
  it('a proposal moves open tasks and the date together; applying it is refused if the date moved meanwhile', async () => {
    await planProject(db, at(ana), { projectId: 'b', level: 'book', target: '2026-09-01' });
    await closeMetTasks(db, at(ana), 'b', facts({ briefs: ['manuscript'] }));
    let tasks = await listTasks(db, at(ana), { projectId: 'b', state: 'any' });
    await setTaskStatus(db, at(ana), tasks.find((t) => t.templateKey === 'b.length')!.id, 'done');
    tasks = await listTasks(db, at(ana), { projectId: 'b', state: 'any' });
    const p = proposeReplan(tasks, '2026-09-01', '2026-09-15');
    expect(p.shiftDays).toBe(14);
    expect(p.changes.length).toBe(tasks.length - 2);
    expect(p.changes.find((x) => x.title === 'Release day')!.to.due).toBe('2026-09-15');
    await applyReplan(db, at(ana), 'b', p);
    expect((await getProjectPlan(db, at(ana), 'b'))!.targetDate).toBe('2026-09-15');
    const after = await listTasks(db, at(ana), { projectId: 'b', state: 'any' });
    expect(after.find((t) => t.templateKey === 'b.draft')!.due).toBe('2026-06-17');
    expect(after.find((t) => t.templateKey === 'b.length')!.due).toBe(tasks.find((t) => t.templateKey === 'b.length')!.due);
    expect(await code(applyReplan(db, at(ana), 'b', p))).toBe('conflict');
  });
});

describe('the Studio’s template', () => {
  it('saving makes a new version; a plan keeps the version it came from; a stale save is a conflict', async () => {
    await planProject(db, at(ana), { projectId: 'old', level: 'book', target: '2026-09-01' });
    const body = { ...DEFAULT_PRODUCTION, tasks: DEFAULT_PRODUCTION.tasks.filter((t) => t.key !== 'b.print' && t.key !== 'b.wrap') };
    const v1 = await saveProductionTemplate(db, at(ana), { body, basedOn: 0 });
    expect(v1.version).toBe(1);
    expect((await getProductionTemplate(db, at(ana))).tasks.some((t) => t.key === 'b.print')).toBe(false);
    expect(await code(saveProductionTemplate(db, at(ana), { body, basedOn: 0 }))).toBe('conflict');
    await planProject(db, at(ana), { projectId: 'new', level: 'book', target: '2026-09-01' });
    expect((await getProjectPlan(db, at(ana), 'new'))!.templateVersion).toBe(1);
    expect((await getProjectPlan(db, at(ana), 'old'))!.templateVersion).toBe(0);
    expect((await listTasks(db, at(ana), { projectId: 'new' })).some((t) => t.templateKey === 'b.print')).toBe(false);
  });

  describe('stages follow phases (docs/OVERHAUL-PLAN.md 5.4)', () => {
    const phase = (key: string) => ({ current: DEFAULT_PRODUCTION.bookPhases.find((p) => p.key === key)!, complete: false });
    it('a Book’s phase gives its stage, and a finished one the done stage', () => {
      expect(['details', 'outline', 'write', 'edit', 'publish', 'launch'].map((k) => stageForPhase(DEFAULT_PRODUCTION, phase(k)))).toEqual(['planning', 'planning', 'drafting', 'revising', 'editing', 'editing']);
      expect(stageForPhase(DEFAULT_PRODUCTION, { current: null, complete: true })).toBe('published');
      expect(stageForPhase(DEFAULT_PRODUCTION, { current: null, complete: false })).toBeNull(); // nothing planned
    });
    it('a template saved before phases had stages borrows the shipped ones; one that chose its own keeps them, a phase left out included', () => {
      const old = { bookPhases: DEFAULT_PRODUCTION.bookPhases.map(({ key, name }) => ({ key, name })) };
      expect(stageForPhase(old, phase('write'))).toBe('drafting');
      expect(stageForPhase(old, { current: null, complete: true })).toBe('published');
      const own = { bookPhases: DEFAULT_PRODUCTION.bookPhases.map((p) => (p.key === 'write' ? { key: p.key, name: p.name } : { ...p, stage: 'custom' })) };
      expect(stageForPhase(own, phase('edit'))).toBe('custom');
      expect(stageForPhase(own, phase('write'))).toBeNull();
      expect(stageForPhase(own, { current: null, complete: true })).toBeNull();
    });
    it('the template keeps a stage on each Book phase and the done stage, checks their keys, and drops a stage from a Series phase', () => {
      const body = cleanBody({ ...DEFAULT_PRODUCTION, seriesPhases: DEFAULT_PRODUCTION.seriesPhases.map((p) => ({ ...p, stage: 'drafting' })) });
      expect(body.bookPhases.map((p) => p.stage)).toEqual(['planning', 'planning', 'drafting', 'revising', 'editing', 'editing']);
      expect(body.doneStage).toBe('published');
      expect(body.seriesPhases.every((p) => !('stage' in p))).toBe(true);
      expect(() => cleanBody({ ...DEFAULT_PRODUCTION, doneStage: 'Not A Key!' })).toThrow(/not a stage key/);
      expect(cleanBody({ ...DEFAULT_PRODUCTION, doneStage: '' }).doneStage).toBeUndefined();
    });
  });
});

describe('tasks that watch what is actually written (B2, B3, B5)', () => {
  it('the premise task is met by the premise document, and the arc by the series arc', () => {
    expect(evaluateRule({ kind: 'brief', brief: 'manuscript' }, facts({ docs: ['premise'] })).met).toBe(true);
    expect(evaluateRule({ kind: 'canon', canon: 'event', min: 1 }, facts({ docs: ['arc'] })).met).toBe(true);
    expect(evaluateRule({ kind: 'canon', canon: 'character', min: 1 }, facts({ docs: ['arc'] })).met).toBe(false);
  });
});
