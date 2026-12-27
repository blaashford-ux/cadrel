/**
 * The production template (docs/OVERHAUL-PLAN.md section 5): how the Studio makes a Series and its Books, as tasks with phases, dates and the rule
 * that says when each is done. Records and rules over the kernel's async `Db`; nothing here decides who may do what (the service checks first).
 *
 *   - A **template** is data, versioned per Studio. The shipped default lives here (`DEFAULT_PRODUCTION`); a Studio that edits it keeps every
 *     version in `production_template`, and a plan names the exact version it came from (`project_plan`).
 *   - **Planning** a Book works backwards from its target release date: due = release + offset, start = due − duration. A Series has no release
 *     date, so its tasks are laid out forwards from the day it is planned, each after what it waits on. Planning an existing project makes only the
 *     phases that have no tasks yet, so nothing typed by hand is doubled.
 *   - A task's **rule** reads the records (`evaluateRule`, pure). When it is met the task closes itself and says why. A person can reopen it; a task
 *     that was closed by its rule and then reopened by hand is never closed by the rule again.
 *   - A project's **phase** is derived: the first phase with a required task still open. Its **next action** is the open task in that phase that
 *     waits on nothing, soonest due first.
 *   - When work slips, a **re-plan proposal** moves every open planned task and the release date by the same number of days; nothing changes until
 *     it is applied.
 */
import { newRecordId } from './ids';
import type { Ctx } from './catalogue';
import type { Db } from './vault';
import { addDays, daysBetween } from './launch';
import { WorkError, cleanDate, listTasks, TASK_TRACKS, type TaskRecord, type TaskTrack } from './work';
import { notifyStmts } from './notify';

const fail = (code: ConstructorParameters<typeof WorkError>[0], m: string): never => {
  throw new WorkError(code, m);
};
const audit = (c: Ctx, action: string, target: string, detail: unknown) => ({
  sql: 'INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)',
  params: [c.now, c.actor, action, target, JSON.stringify(detail)]
});

// ---- rules (pure) ----------------------------------------------------------------------------------------------------------------

export type Rule =
  | { kind: 'manual' }
  /** A brief of this kind exists (manuscript is the premise; cover the cover direction; launch the marketing brief). */
  | { kind: 'brief'; brief: string }
  /** At least `min` canon entries of this kind (character, place, rule, event, term). */
  | { kind: 'canon'; canon: string; min: number }
  /** A Write manuscript is linked. */
  | { kind: 'manuscript' }
  /** The manuscript has a chapter outline. */
  | { kind: 'outline' }
  /** The draft has reached `min` words, or the Book's word goal when `min` is absent. */
  | { kind: 'words'; min?: number }
  /** An editorial pass of this kind (developmental, line, copy, proof) is closed. */
  | { kind: 'edit_pass'; pass: string }
  /** A continuity check has been handed over with no high-severity finding open. */
  | { kind: 'continuity' }
  | { kind: 'cover_approved' }
  | { kind: 'preflight_clear' }
  /** A sign-off under this label. */
  | { kind: 'approval'; label: string }
  /** At least `min` Market categories linked. */
  | { kind: 'market_links'; min: number }
  /** At least `min` comparable titles linked. */
  | { kind: 'comps'; min: number }
  /** A release plan is live. */
  | { kind: 'release_plan' }
  /** A release plan has been reviewed after launch. */
  | { kind: 'launch_review' }
  /** A project document (blurb, keywords, premise, arc) is written in the Book's or Series' Write folder. */
  | { kind: 'doc'; doc: string }
  /** An export of this format (epub, pdf, docx) is in the Write folder's Exports. */
  | { kind: 'export'; format: string }
  /** The book has its copyright page and its About the author page. */
  | { kind: 'matter' };
export const RULE_KINDS = ['manual', 'brief', 'canon', 'manuscript', 'outline', 'words', 'edit_pass', 'continuity', 'cover_approved', 'preflight_clear', 'approval', 'market_links', 'comps', 'release_plan', 'launch_review', 'doc', 'export', 'matter'] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

/** What the rules read about one Series or Book. The caller gathers it (the shell: from the tree, Write and the Studio's records). */
export interface ProductionFacts {
  briefs: string[];
  canon: Record<string, number>;
  /** Sheets written in the Series' folder, by canon kind: writing one counts as much as making its entry. */
  sheets?: Record<string, number>;
  hasManuscript: boolean;
  /** The matter pages the book has (ids of MATTER_PAGES). */
  matter?: string[];
  hasOutline: boolean;
  words: number;
  /** The Book's word goal, or null. */
  goalWords: number | null;
  /** Editorial pass kinds that are closed. */
  passesClosed: string[];
  continuity: { checked: number; openHigh: number };
  approvedCovers: number;
  preflight: { checked: number; openErrors: number };
  approvals: string[];
  marketLinks: number;
  comps: number;
  /** Release plans: live (approved or launched) and reviewed. */
  releasePlans: { live: number; reviewed: number };
  /** Project documents that are written (see PROJECT_DOCS), by name. */
  docs: string[];
  /** Export formats present in the Write folder's Exports. */
  exports: string[];
}
export const NO_PRODUCTION_FACTS: ProductionFacts = {
  briefs: [], canon: {}, hasManuscript: false, hasOutline: false, words: 0, goalWords: null, passesClosed: [], continuity: { checked: 0, openHigh: 0 },
  approvedCovers: 0, preflight: { checked: 0, openErrors: 0 }, approvals: [], marketLinks: 0, comps: 0, releasePlans: { live: 0, reviewed: 0 }, docs: [], exports: []
};

/**
 * The project documents a `doc` rule can name: where each lives in the Write folder and how many words make it written. The shell reads
 * these files to fill `ProductionFacts.docs`; the tools edit them in place.
 */
export const PROJECT_DOCS: Record<string, { file: string; name: string; minWords: number }> = {
  blurb: { file: 'Marketing/Blurb.md', name: 'blurb', minWords: 30 },
  keywords: { file: 'Marketing/Keywords.md', name: 'keyword set', minWords: 7 },
  premise: { file: 'Premise.md', name: 'premise', minWords: 30 },
  arc: { file: 'Series Arc.md', name: 'series arc', minWords: 50 }
};
const docName = (d: string) => PROJECT_DOCS[d]?.name ?? d;

const BRIEF_NAMES: Record<string, string> = { manuscript: 'premise', edit: 'editorial brief', cover: 'cover brief', art: 'art brief', launch: 'marketing brief', campaign: 'campaign brief' };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Whether a rule is met by the facts. `reason` says why it is done, `missing` what is still wanted; `manual` is never met by the records. Unknown or
 * malformed rules read as manual, so a template from a newer app does not close anything by mistake.
 */
export function evaluateRule(rule: unknown, f: ProductionFacts): { met: boolean; reason: string; missing: string } {
  const r = (rule ?? { kind: 'manual' }) as Rule;
  const no = (missing: string) => ({ met: false, reason: '', missing });
  const yes = (reason: string) => ({ met: true, reason, missing: '' });
  switch (r.kind) {
    case 'brief': {
      const name = BRIEF_NAMES[r.brief] ?? `${r.brief} brief`;
      // the premise is the document written in Develop; a brief is optional, for instructions to someone else
      if (r.brief === 'manuscript' && f.docs.includes('premise')) return yes('The premise is written.');
      return f.briefs.includes(r.brief) ? yes(`The ${name} is written.`) : no(`There is no ${name} yet.`);
    }
    case 'canon': {
      const have = Math.max(f.canon[r.canon] ?? 0, f.sheets?.[r.canon] ?? 0);
      const min = Math.max(1, Number(r.min) || 1);
      const word = r.canon === 'rule' ? 'rule' : r.canon === 'term' ? 'style-sheet term' : r.canon;
      if (r.canon === 'event' && have < min && f.docs.includes('arc')) return yes('The series arc is written.');
      return have >= min ? yes(`${plural(have, word)} in the series bible or its sheets.`) : no(`${have} of ${plural(min, word)} in the series bible.`);
    }
    case 'manuscript':
      return f.hasManuscript ? yes('The manuscript is in Write.') : no('Nothing is written in a linked manuscript yet.');
    case 'outline':
      return f.hasOutline ? yes('The chapter outline is saved.') : no('There is no chapter outline yet.');
    case 'words': {
      const goal = r.min ?? f.goalWords;
      if (!goal) return no('The Book has no word goal yet.');
      return f.words >= goal ? yes(`The draft reached ${f.words.toLocaleString('en')} words.`) : no(`${f.words.toLocaleString('en')} of ${goal.toLocaleString('en')} words.`);
    }
    case 'edit_pass':
      return f.passesClosed.includes(r.pass) ? yes(`The ${r.pass} pass is closed.`) : no(`The ${r.pass} pass is not closed yet.`);
    case 'continuity':
      if (!f.continuity.checked) return no('No continuity check has been handed over.');
      return f.continuity.openHigh ? no(`${plural(f.continuity.openHigh, 'serious continuity finding')} still open.`) : yes('The continuity check is clear.');
    case 'cover_approved':
      return f.approvedCovers > 0 ? yes('The cover is approved.') : no('The cover is not approved yet.');
    case 'preflight_clear':
      if (!f.preflight.checked) return no('The EPUB has not been through Preflight.');
      return f.preflight.openErrors ? no(`${plural(f.preflight.openErrors, 'Preflight error')} still open.`) : yes('Preflight is clear.');
    case 'approval':
      return f.approvals.some((a) => a.toLowerCase() === String(r.label).toLowerCase()) ? yes(`Signed off: “${r.label}”.`) : no(`Needs the sign-off “${r.label}”.`);
    case 'market_links': {
      const min = Math.max(1, Number(r.min) || 1);
      return f.marketLinks >= min ? yes(`${plural(f.marketLinks, 'category', 'categories')} linked from Market.`) : no(`${f.marketLinks} of ${plural(min, 'category', 'categories')} linked from Market.`);
    }
    case 'comps': {
      const min = Math.max(1, Number(r.min) || 1);
      return f.comps >= min ? yes(`${plural(f.comps, 'comp')} linked.`) : no(`${f.comps} of ${plural(min, 'comp')} linked.`);
    }
    case 'release_plan':
      return f.releasePlans.live + f.releasePlans.reviewed > 0 ? yes('The release plan is made.') : no('There is no release plan yet.');
    case 'launch_review':
      return f.releasePlans.reviewed > 0 ? yes('The launch has been reviewed.') : no('The launch has not been reviewed yet.');
    case 'doc':
      return f.docs.includes(r.doc) ? yes(`The ${docName(r.doc)} is written.`) : no(`There is no ${docName(r.doc)} yet.`);
    case 'matter': {
      const missing = (['copyright', 'about'] as const).filter((p) => !(f.matter ?? []).includes(p));
      return missing.length ? no(`Not there yet: ${missing.map((p) => (p === 'about' ? 'About the author' : 'the copyright page')).join(' and ')}.`) : yes('The front and back matter is there.');
    }
    case 'export': {
      const fmt = String(r.format).toUpperCase();
      return f.exports.includes(String(r.format).toLowerCase()) ? yes(`The ${fmt} is exported.`) : no(`There is no ${fmt} export yet.`);
    }
    default:
      return no('');
  }
}

/** A rule in words, for the template editor and a task's panel. */
export function describeRule(rule: unknown): string {
  const r = (rule ?? { kind: 'manual' }) as Rule;
  switch (r.kind) {
    case 'brief': return r.brief === 'manuscript' ? 'When the premise is written' : `When the ${BRIEF_NAMES[r.brief] ?? `${r.brief} brief`} is written`;
    case 'canon': return r.canon === 'event' ? 'When the series arc is written' : `When the series bible has ${plural(Math.max(1, r.min || 1), r.canon)}`;
    case 'manuscript': return 'When a manuscript is linked';
    case 'outline': return 'When the chapter outline is saved';
    case 'words': return r.min ? `When the draft reaches ${r.min.toLocaleString('en')} words` : 'When the draft reaches its word goal';
    case 'edit_pass': return `When the ${r.pass} pass is closed`;
    case 'continuity': return 'When a continuity check is clear';
    case 'cover_approved': return 'When the cover is approved';
    case 'preflight_clear': return 'When Preflight is clear';
    case 'approval': return `When signed off “${r.label}”`;
    case 'market_links': return Math.max(1, r.min || 1) === 1 ? 'When a category is linked' : `When ${plural(r.min, 'category', 'categories')} are linked`;
    case 'comps': return Math.max(1, r.min || 1) === 1 ? 'When a comp is linked' : `When ${plural(r.min, 'comp')} are linked`;
    case 'release_plan': return 'When the release plan is made';
    case 'launch_review': return 'When the launch is reviewed';
    case 'doc': return `When the ${docName(r.doc)} is written`;
    case 'matter': return 'When the copyright and About the author pages are there';
    case 'export': return `When the ${String(r.format).toUpperCase()} is exported`;
    default: return 'Ticked by hand';
  }
}

export function cleanRule(v: unknown): Rule {
  if (v === undefined || v === null) return { kind: 'manual' };
  const r = v as Record<string, unknown>;
  const kind = r?.kind;
  if (!(RULE_KINDS as readonly unknown[]).includes(kind)) return fail('invalid', `A rule is one of: ${RULE_KINDS.join(', ')}.`);
  const str = (k: string, what: string) => (typeof r[k] === 'string' && (r[k] as string).trim() ? (r[k] as string).trim().slice(0, 80) : fail('invalid', `${what} is needed.`));
  const min = (d: number) => {
    const n = r.min === undefined ? d : Number(r.min);
    return Number.isInteger(n) && n >= 1 && n <= 1_000_000 ? n : fail('invalid', 'A rule’s minimum is a whole number, 1 or more.');
  };
  switch (kind as RuleKind) {
    case 'brief': return { kind: 'brief', brief: str('brief', 'The kind of brief') };
    case 'canon': return { kind: 'canon', canon: str('canon', 'The kind of entry'), min: min(1) };
    case 'words': return r.min === undefined || r.min === null ? { kind: 'words' } : { kind: 'words', min: min(1) };
    case 'edit_pass': return { kind: 'edit_pass', pass: str('pass', 'The kind of pass') };
    case 'approval': return { kind: 'approval', label: str('label', 'The sign-off label') };
    case 'market_links': return { kind: 'market_links', min: min(1) };
    case 'comps': return { kind: 'comps', min: min(1) };
    case 'doc': return { kind: 'doc', doc: str('doc', 'The document') };
    case 'export': {
      const format = str('format', 'The export format').toLowerCase();
      return ['epub', 'pdf', 'docx'].includes(format) ? { kind: 'export', format } : fail('invalid', 'An export is epub, pdf or docx.');
    }
    default: return { kind: kind as Exclude<RuleKind, 'brief' | 'canon' | 'words' | 'edit_pass' | 'approval' | 'market_links' | 'comps' | 'doc' | 'export'> } as Rule;
  }
}

// ---- the template ------------------------------------------------------------------------------------------------------------------

export type PlanLevel = 'series' | 'book';
export interface ProductionPhase {
  key: string;
  name: string;
  /**
   * Book phases only: the workflow stage a planned Book is in while this is its phase (docs/OVERHAUL-PLAN.md 5.4, stages as a by-product). A
   * stage the Book's workflow does not have is ignored, and the Book stays where it is.
   */
  stage?: string;
}
export interface ProductionTask {
  key: string;
  title: string;
  level: PlanLevel;
  phase: string;
  track?: TaskTrack;
  /** For a Book: the due date as days from the release (negative is before). Ignored for a Series. */
  offsetDays: number;
  /** Working days it takes; the start is this many days before it is due. */
  durationDays: number;
  /** A required task holds its phase open until it is done. */
  required: boolean;
  /** Keys of tasks at the same level that must be done first. */
  dependsOn?: string[];
  rule?: Rule;
  notes?: string;
  /** A fixed date (the release itself): a deadline rather than a task. */
  deadline?: boolean;
}
export interface ProductionBody {
  seriesPhases: ProductionPhase[];
  bookPhases: ProductionPhase[];
  tasks: ProductionTask[];
  /** The stage a planned Book moves to once every phase's required tasks are done (a Done stage closes it). */
  doneStage?: string;
}
export interface ProductionTemplate extends ProductionBody {
  key: string;
  name: string;
  /** 0 for the shipped default that no one has edited. */
  version: number;
  createdAt: string | null;
  createdBy: string | null;
}

const T = (key: string, title: string, level: PlanLevel, phase: string, o: Partial<ProductionTask> = {}): ProductionTask => ({ key, title, level, phase, offsetDays: 0, durationDays: 5, required: true, ...o });

/** The shipped default (docs/OVERHAUL-PLAN.md 5.1). Beta reading is a track a person starts, so the template makes no beta tasks. */
export const DEFAULT_PRODUCTION: ProductionTemplate = {
  key: 'default',
  name: 'Series and books',
  version: 0,
  createdAt: null,
  createdBy: null,
  seriesPhases: [
    { key: 'concept', name: 'Concept' },
    { key: 'market', name: 'Market' },
    { key: 'characters', name: 'Characters & world' },
    { key: 'arc', name: 'Series arc' },
    { key: 'look', name: 'Series look' }
  ],
  // Each Book phase names the stage of the shipped workflow (MDEdit's statuses) that goes with it. Launch is still Editing: the Book is
  // only Published (a Done stage, which closes it) once release day is ticked.
  bookPhases: [
    { key: 'details', name: 'Book details', stage: 'planning' },
    { key: 'outline', name: 'Outline', stage: 'planning' },
    { key: 'write', name: 'Write', stage: 'drafting' },
    { key: 'edit', name: 'Edit', stage: 'revising' },
    { key: 'publish', name: 'Publish', stage: 'editing' },
    { key: 'launch', name: 'Launch', stage: 'editing' }
  ],
  doneStage: 'published',
  tasks: [
    // Series
    T('s.premise', 'Series premise', 'series', 'concept', { durationDays: 3, rule: { kind: 'brief', brief: 'manuscript' } }),
    T('s.genre', 'Genre and tropes', 'series', 'concept', { durationDays: 2, dependsOn: ['s.premise'] }),
    T('s.reader', 'Target reader', 'series', 'concept', { durationDays: 1, dependsOn: ['s.premise'] }),
    T('s.length', 'Series length and release cadence', 'series', 'concept', { durationDays: 1, dependsOn: ['s.premise'] }),
    T('s.categories', 'Pick 3–5 categories', 'series', 'market', { durationDays: 2, dependsOn: ['s.genre'], rule: { kind: 'market_links', min: 3 } }),
    T('s.comps', 'Choose 5–10 comps', 'series', 'market', { durationDays: 3, dependsOn: ['s.genre'], rule: { kind: 'comps', min: 5 } }),
    T('s.keywords', 'Keyword set', 'series', 'market', { durationDays: 2, dependsOn: ['s.categories'] }),
    T('s.trends', 'Cover trends note', 'series', 'market', { durationDays: 1, dependsOn: ['s.comps'], required: false }),
    T('s.price', 'Price point', 'series', 'market', { durationDays: 1, dependsOn: ['s.comps'] }),
    T('s.cast', 'Main cast', 'series', 'characters', { durationDays: 5, dependsOn: ['s.premise'], rule: { kind: 'canon', canon: 'character', min: 3 } }),
    T('s.places', 'Settings', 'series', 'characters', { durationDays: 3, dependsOn: ['s.premise'], rule: { kind: 'canon', canon: 'place', min: 1 } }),
    T('s.rules', 'Rules and magic system', 'series', 'characters', { durationDays: 3, dependsOn: ['s.premise'], required: false, rule: { kind: 'canon', canon: 'rule', min: 1 } }),
    T('s.style', 'Style sheet', 'series', 'characters', { durationDays: 1, dependsOn: ['s.cast'], rule: { kind: 'canon', canon: 'term', min: 1 } }),
    T('s.arc', 'Book-by-book arc', 'series', 'arc', { durationDays: 5, dependsOn: ['s.cast', 's.length'], rule: { kind: 'canon', canon: 'event', min: 1 } }),
    T('s.schedule', 'Release schedule', 'series', 'arc', { durationDays: 1, dependsOn: ['s.arc'], notes: 'Sets each Book’s target release date.' }),
    T('s.look', 'Series typography and cover direction', 'series', 'look', { durationDays: 5, dependsOn: ['s.trends'], track: 'cover', rule: { kind: 'brief', brief: 'cover' } }),
    // Book: manuscript track
    T('b.premise', 'Book premise', 'book', 'details', { offsetDays: -175, durationDays: 3, track: 'manuscript', rule: { kind: 'brief', brief: 'manuscript' } }),
    T('b.cast', 'Book-only characters and places', 'book', 'details', { offsetDays: -170, durationDays: 4, track: 'manuscript', required: false, dependsOn: ['b.premise'] }),
    T('b.length', 'Target length', 'book', 'details', { offsetDays: -170, durationDays: 1, track: 'manuscript', dependsOn: ['b.premise'], notes: 'Set the word goal on the Book in Write; the draft task counts towards it.' }),
    T('b.outline', 'Chapter outline', 'book', 'outline', { offsetDays: -155, durationDays: 14, track: 'manuscript', dependsOn: ['b.premise'], rule: { kind: 'outline' } }),
    T('b.outline_ok', 'Outline review sign-off', 'book', 'outline', { offsetDays: -150, durationDays: 3, track: 'manuscript', dependsOn: ['b.outline'], rule: { kind: 'approval', label: 'Outline approved' } }),
    T('b.start', 'Start the manuscript in Write', 'book', 'write', { offsetDays: -148, durationDays: 1, track: 'manuscript', dependsOn: ['b.outline_ok'], rule: { kind: 'manuscript' } }),
    T('b.draft', 'Draft to target words', 'book', 'write', { offsetDays: -90, durationDays: 56, track: 'manuscript', dependsOn: ['b.start', 'b.length'], rule: { kind: 'words' } }),
    T('b.dev', 'Developmental pass', 'book', 'edit', { offsetDays: -75, durationDays: 14, track: 'manuscript', dependsOn: ['b.draft'], rule: { kind: 'edit_pass', pass: 'developmental' } }),
    T('b.revise', 'Revisions', 'book', 'edit', { offsetDays: -62, durationDays: 12, track: 'manuscript', dependsOn: ['b.dev'] }),
    T('b.line', 'Line pass', 'book', 'edit', { offsetDays: -50, durationDays: 12, track: 'manuscript', dependsOn: ['b.revise'], rule: { kind: 'edit_pass', pass: 'line' } }),
    T('b.copy', 'Copy pass', 'book', 'edit', { offsetDays: -40, durationDays: 10, track: 'manuscript', dependsOn: ['b.line'], rule: { kind: 'edit_pass', pass: 'copy' } }),
    T('b.continuity', 'Continuity check', 'book', 'edit', { offsetDays: -40, durationDays: 5, track: 'manuscript', dependsOn: ['b.line'], rule: { kind: 'continuity' } }),
    // Book: cover track, from the outline
    T('b.cover_brief', 'Cover brief', 'book', 'outline', { offsetDays: -140, durationDays: 5, track: 'cover', dependsOn: ['b.outline_ok'], rule: { kind: 'brief', brief: 'cover' } }),
    T('b.cover_concepts', 'Cover concepts and feedback', 'book', 'write', { offsetDays: -110, durationDays: 28, track: 'cover', dependsOn: ['b.cover_brief'] }),
    T('b.cover_ok', 'eBook cover approved', 'book', 'edit', { offsetDays: -60, durationDays: 21, track: 'cover', dependsOn: ['b.cover_concepts'], rule: { kind: 'cover_approved' } }),
    // Book: publish
    T('b.blurb', 'Blurb', 'book', 'publish', { offsetDays: -35, durationDays: 5, track: 'marketing', dependsOn: ['b.dev'], rule: { kind: 'doc', doc: 'blurb' } }),
    T('b.keywords', 'Keywords (7 × 50 characters)', 'book', 'publish', { offsetDays: -33, durationDays: 2, track: 'marketing', dependsOn: ['b.blurb'], rule: { kind: 'doc', doc: 'keywords' } }),
    T('b.categories', 'Categories', 'book', 'publish', { offsetDays: -35, durationDays: 1, track: 'marketing', rule: { kind: 'market_links', min: 1 } }),
    T('b.matter', 'Front and back matter', 'book', 'publish', { offsetDays: -30, durationDays: 2, track: 'manuscript', dependsOn: ['b.copy'], rule: { kind: 'matter' } }),
    T('b.epub', 'EPUB through Preflight', 'book', 'publish', { offsetDays: -21, durationDays: 4, track: 'manuscript', dependsOn: ['b.matter', 'b.continuity'], rule: { kind: 'preflight_clear' } }),
    T('b.print', 'Print PDF', 'book', 'publish', { offsetDays: -21, durationDays: 3, track: 'manuscript', dependsOn: ['b.matter'], required: false, rule: { kind: 'export', format: 'pdf' } }),
    T('b.wrap', 'Print cover wrap', 'book', 'publish', { offsetDays: -14, durationDays: 7, track: 'cover', dependsOn: ['b.cover_ok', 'b.print'], required: false, notes: 'Needs the page count from the print PDF.' }),
    T('b.upload', 'Upload to KDP', 'book', 'publish', { offsetDays: -14, durationDays: 2, track: 'manuscript', dependsOn: ['b.epub', 'b.cover_ok', 'b.keywords', 'b.categories'] }),
    T('b.preorder', 'Pre-order live', 'book', 'publish', { offsetDays: -10, durationDays: 3, track: 'manuscript', dependsOn: ['b.upload'] }),
    // Book: launch
    T('b.launch_brief', 'Marketing brief', 'book', 'launch', { offsetDays: -60, durationDays: 7, track: 'marketing', dependsOn: ['b.outline_ok'], rule: { kind: 'brief', brief: 'launch' } }),
    T('b.launch_plan', 'Pre-launch checklist (ARC, newsletter, ads, social, series page)', 'book', 'launch', { offsetDays: -45, durationDays: 3, track: 'marketing', dependsOn: ['b.launch_brief'], rule: { kind: 'release_plan' }, notes: 'Made as a release plan in Launch; its items carry the checklist.' }),
    T('b.release', 'Release day', 'book', 'launch', { offsetDays: 0, durationDays: 0, track: 'marketing', deadline: true, dependsOn: ['b.preorder'] }),
    T('b.review', 'Post-launch review', 'book', 'launch', { offsetDays: 30, durationDays: 2, track: 'marketing', dependsOn: ['b.release'], required: false, rule: { kind: 'launch_review' } })
  ]
};

const KEY = /^[a-z0-9][a-z0-9_.-]{0,59}$/;
/** Checks a template body: phases unique per level, task keys unique, a task's phase among its level's, dependencies earlier and at the same level. */
export function cleanBody(raw: unknown): ProductionBody {
  const b = (raw ?? {}) as Partial<ProductionBody>;
  const phases = (v: unknown, what: string, staged: boolean): ProductionPhase[] => {
    if (!Array.isArray(v) || !v.length || v.length > 20) return fail('invalid', `${what} are a list of 1 to 20.`);
    const out = v.map((p) => {
      const key = String((p as ProductionPhase)?.key ?? '');
      const name = String((p as ProductionPhase)?.name ?? '').trim();
      if (!KEY.test(key)) fail('invalid', `“${key}” is not a phase key (lower-case letters, digits, . _ -).`);
      if (!name || name.length > 60) fail('invalid', 'A phase’s name is 1 to 60 characters.');
      const stage = staged ? cleanStageKey((p as ProductionPhase)?.stage, `The stage of “${name}”`) : undefined;
      return { key, name, ...(stage ? { stage } : {}) };
    });
    if (new Set(out.map((p) => p.key)).size !== out.length) fail('invalid', `${what} have a key twice.`);
    return out;
  };
  const seriesPhases = phases(b.seriesPhases, 'Series phases', false);
  const bookPhases = phases(b.bookPhases, 'Book phases', true);
  const doneStage = cleanStageKey(b.doneStage, 'The stage of a finished Book');
  if (!Array.isArray(b.tasks) || b.tasks.length > 200) fail('invalid', 'A template has at most 200 tasks.');
  const seen = new Map<string, PlanLevel>();
  const tasks = (b.tasks as unknown[]).map((x): ProductionTask => {
    const t = (x ?? {}) as Partial<ProductionTask>;
    const key = String(t.key ?? '');
    if (!KEY.test(key)) fail('invalid', `“${key}” is not a task key.`);
    if (seen.has(key)) fail('invalid', `The task key “${key}” is used twice.`);
    const level: PlanLevel = t.level === 'series' ? 'series' : t.level === 'book' ? 'book' : fail('invalid', `“${key}” needs a level: series or book.`);
    const title = String(t.title ?? '').trim();
    if (!title || title.length > 200) fail('invalid', `“${key}” needs a title of 1 to 200 characters.`);
    const phase = String(t.phase ?? '');
    if (!(level === 'series' ? seriesPhases : bookPhases).some((p) => p.key === phase)) fail('invalid', `“${title}” is in a phase its level does not have.`);
    const offsetDays = Number(t.offsetDays ?? 0);
    const durationDays = Number(t.durationDays ?? 0);
    if (!Number.isInteger(offsetDays) || Math.abs(offsetDays) > 1000) fail('invalid', `“${title}”: days from release is a whole number within 1000.`);
    if (!Number.isInteger(durationDays) || durationDays < 0 || durationDays > 365) fail('invalid', `“${title}”: duration is 0 to 365 days.`);
    const dependsOn = [...new Set(Array.isArray(t.dependsOn) ? t.dependsOn.map(String) : [])];
    for (const d of dependsOn) if (seen.get(d) !== level) fail('invalid', `“${title}” waits on “${d}”, which must come earlier in the list at the same level.`);
    const track = t.track ? ((TASK_TRACKS as readonly string[]).includes(t.track) ? t.track : fail('invalid', `“${title}” has an unknown track.`)) : undefined;
    seen.set(key, level);
    return {
      key, title, level, phase, offsetDays, durationDays, required: t.required !== false,
      ...(track ? { track } : {}), ...(dependsOn.length ? { dependsOn } : {}),
      ...(t.rule && (t.rule as Rule).kind !== 'manual' ? { rule: cleanRule(t.rule) } : {}),
      ...(t.notes ? { notes: String(t.notes).slice(0, 2000) } : {}),
      ...(t.deadline ? { deadline: true } : {})
    };
  });
  return { seriesPhases, bookPhases, tasks, ...(doneStage ? { doneStage } : {}) };
}
/** A workflow stage key (as workflow.ts makes them), or nothing. */
function cleanStageKey(v: unknown, what: string): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const k = String(v);
  return /^[a-z0-9][a-z0-9-]{0,39}$/.test(k) ? k : fail('invalid', `${what} is not a stage key.`);
}

/**
 * The stage a planned Book's phase puts it in (docs/OVERHAUL-PLAN.md 5.4): its current phase's stage, or the template's done stage once every
 * phase is done. A template saved before phases had stages borrows the shipped default's for a phase of the same key. Null when nothing is
 * planned, or the phase names no stage.
 */
export function stageForPhase(body: Pick<ProductionBody, 'bookPhases' | 'doneStage'>, view: Pick<PhaseView, 'current' | 'complete'>): string | null {
  if (view.complete) return body.doneStage ?? (body.bookPhases.some((p) => p.stage) ? null : DEFAULT_PRODUCTION.doneStage ?? null);
  if (!view.current) return null;
  const phase = body.bookPhases.find((p) => p.key === view.current!.key);
  if (phase?.stage) return phase.stage;
  if (body.bookPhases.some((p) => p.stage)) return null; // the template chose its stages and left this phase without one
  return DEFAULT_PRODUCTION.bookPhases.find((p) => p.key === view.current!.key)?.stage ?? null;
}

interface TemplateRow { key: string; version: number; name: string; body: string; createdAt: string; createdBy: string }
const TCOLS = 'key, version, name, body, created_at AS createdAt, created_by AS createdBy';
const fromRow = (r: TemplateRow): ProductionTemplate => ({ key: r.key, name: r.name, version: r.version, createdAt: r.createdAt, createdBy: r.createdBy, ...(JSON.parse(r.body) as ProductionBody) });

/** The Studio's template: its newest saved version, else the shipped default. `version` picks an older one (a plan's). */
export async function getProductionTemplate(db: Db, c: Pick<Ctx, 'studioId'>, version?: number, key = 'default'): Promise<ProductionTemplate> {
  if (version === 0) return DEFAULT_PRODUCTION;
  const r = version === undefined
    ? await db.first<TemplateRow>(`SELECT ${TCOLS} FROM production_template WHERE studio_id = ? AND key = ? ORDER BY version DESC LIMIT 1`, [c.studioId, key])
    : await db.first<TemplateRow>(`SELECT ${TCOLS} FROM production_template WHERE studio_id = ? AND key = ? AND version = ?`, [c.studioId, key, version]);
  return r ? fromRow(r) : version === undefined ? DEFAULT_PRODUCTION : fail('not-found', 'That version of the production template is not there.');
}
export async function listProductionVersions(db: Db, c: Pick<Ctx, 'studioId'>, key = 'default'): Promise<{ version: number; name: string; createdAt: string; createdBy: string }[]> {
  return db.all('SELECT version, name, created_at AS createdAt, created_by AS createdBy FROM production_template WHERE studio_id = ? AND key = ? ORDER BY version DESC', [c.studioId, key]);
}
/** Saves an edited template as a new version. `basedOn` is the version the editor started from; a newer one saved meanwhile is a conflict. */
export async function saveProductionTemplate(db: Db, c: Ctx, i: { name?: string; body: unknown; basedOn: number }): Promise<ProductionTemplate> {
  const current = await getProductionTemplate(db, c);
  if (current.version !== i.basedOn) fail('conflict', 'Someone saved the production template meanwhile. Open it again to see their change.');
  const body = cleanBody(i.body);
  const name = String(i.name ?? current.name).trim().slice(0, 100) || current.name;
  const version = current.version + 1;
  try {
    await db.batch([
      { sql: 'INSERT INTO production_template (studio_id, key, version, name, body, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)', params: [c.studioId, current.key, version, name, JSON.stringify(body), c.now, c.actor] },
      audit(c, 'production.template', current.key, { version, tasks: body.tasks.length })
    ]);
  } catch (e) {
    if (/UNIQUE|PRIMARYKEY/i.test(String((e as Error)?.message ?? e))) fail('conflict', 'Someone saved the production template meanwhile. Open it again to see their change.');
    throw e;
  }
  return getProductionTemplate(db, c);
}

// ---- planning (pure) -----------------------------------------------------------------------------------------------------------

export interface PlannedTask { key: string; title: string; phase: string; track: TaskTrack | null; start: string | null; due: string | null; required: boolean; deadline: boolean; dependsOn: string[]; rule: Rule | null; notes: string }

/**
 * The tasks a plan would make. A Book with a target date works backwards from it; a Book with no date yet gets no dates. A Series is laid out forwards
 * from `today`, each task starting when what it waits on is due. `skipPhases` leaves out phases (those that already have tasks).
 */
export function layoutPlan(t: ProductionBody, level: PlanLevel, o: { target?: string | null; today: string; skipPhases?: string[]; /** Squeeze the schedule into the days left, so no date is past on the day it is made. */ fit?: boolean }): PlannedTask[] {
  const skip = new Set(o.skipPhases ?? []);
  const items = t.tasks.filter((x) => x.level === level && !skip.has(x.phase));
  const keys = new Set(items.map((x) => x.key));
  const finish = new Map<string, string>();
  const lead = leadDays(t, level, o.skipPhases);
  const left = level === 'book' && o.target ? Math.round((Date.parse(o.target) - Date.parse(o.today)) / 86_400_000) : 0;
  const squeeze = o.fit && lead > left && left > 0 ? left / lead : 1;
  return items.map((x) => {
    let start: string | null = null;
    let due: string | null = null;
    if (level === 'book' && o.target) {
      due = addDays(o.target, Math.round(x.offsetDays * squeeze));
      start = addDays(o.target, Math.round((x.offsetDays - x.durationDays) * squeeze));
    } else if (level === 'series') {
      start = (x.dependsOn ?? []).map((d) => finish.get(d)).filter((d): d is string => !!d).sort().pop() ?? o.today;
      due = addDays(start, x.durationDays);
      finish.set(x.key, due);
    }
    return { key: x.key, title: x.title, phase: x.phase, track: x.track ?? null, start, due, required: x.required, deadline: !!x.deadline, dependsOn: (x.dependsOn ?? []).filter((d) => keys.has(d)), rule: x.rule ?? null, notes: x.notes ?? '' };
  });
}

/** How many days before the release a Book's plan has to begin. */
export function leadDays(t: ProductionBody, level: PlanLevel, skipPhases: string[] = []): number {
  const skip = new Set(skipPhases);
  return Math.max(0, ...t.tasks.filter((x) => x.level === level && !skip.has(x.phase)).map((x) => x.durationDays - x.offsetDays));
}

/** Phases that already have a task (planned or typed by hand): planning an existing project leaves them alone. */
export function phasesWithTasks(tasks: Pick<TaskRecord, 'phase' | 'state'>[]): string[] {
  return [...new Set(tasks.map((t) => t.phase).filter((p): p is string => !!p))];
}

// ---- phase and next action (pure) -------------------------------------------------------------------------------------------------

export interface PhaseView {
  /** The phase the project is in: the first with a required task open. Null when every phase is done (or nothing is planned). */
  current: ProductionPhase | null;
  phases: { key: string; name: string; open: number; done: number; required: number }[];
  /** The open task in the current phase that waits on nothing, soonest due first; else the soonest open task anywhere. */
  next: TaskRecord | null;
  /** Every phase's required tasks are done. */
  complete: boolean;
}
export function derivePhase(phases: ProductionPhase[], tasks: TaskRecord[], requiredKeys: Set<string>): PhaseView {
  const live = tasks.filter((t) => t.state !== 'cancelled' && !t.parentId);
  const isRequired = (t: TaskRecord) => (t.templateKey ? requiredKeys.has(t.templateKey) : false);
  const rows = phases.map((p) => {
    const mine = live.filter((t) => t.phase === p.key);
    return { key: p.key, name: p.name, open: mine.filter((t) => t.state === 'open').length, done: mine.filter((t) => t.state === 'done').length, required: mine.filter((t) => isRequired(t) && t.state === 'open').length };
  });
  const planned = live.some((t) => phases.some((p) => p.key === t.phase));
  const at = rows.find((r) => r.required > 0) ?? null;
  const open = live.filter((t) => t.state === 'open');
  const ready = (t: TaskRecord) => t.dependsOn.every((d) => tasks.find((x) => x.id === d)?.state !== 'open');
  const byDue = (a: TaskRecord, b: TaskRecord) => (a.due ?? '9999') .localeCompare(b.due ?? '9999') || a.createdAt.localeCompare(b.createdAt);
  const inPhase = at ? open.filter((t) => t.phase === at.key) : [];
  const next = inPhase.filter(ready).sort(byDue)[0] ?? inPhase.sort(byDue)[0] ?? open.filter(ready).sort(byDue)[0] ?? null;
  return { current: at ? phases.find((p) => p.key === at.key)! : null, phases: rows, next, complete: planned && !at };
}

// ---- re-planning (pure) -----------------------------------------------------------------------------------------------------------

export interface ReplanChange { taskId: string; title: string; from: { start: string | null; due: string | null }; to: { start: string | null; due: string | null } }
export interface ReplanProposal { from: string | null; to: string; shiftDays: number; changes: ReplanChange[] }

/**
 * How many days the plan has slipped: a forward pass from today through what each open task waits on. A task that cannot start before today
 * (it is late, or what it waits on is late) finishes `duration` days after it can start; the most any task overruns its due date is the slip.
 */
export function slipDays(tasks: TaskRecord[], today: string): number {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const finish = new Map<string, string>();
  const visiting = new Set<string>();
  const finishOf = (t: TaskRecord): string => {
    if (finish.has(t.id)) return finish.get(t.id)!;
    if (t.state !== 'open') return t.doneAt?.slice(0, 10) ?? today;
    if (visiting.has(t.id)) return today;
    visiting.add(t.id);
    const after = t.dependsOn.map((d) => byId.get(d)).filter((d): d is TaskRecord => !!d && d.state === 'open').map(finishOf);
    const duration = t.start && t.due ? Math.max(0, daysBetween(t.start, t.due)) : 0;
    const earliest = [today, ...after].sort().pop()!;
    const plannedStart = t.start ?? earliest;
    const begin = plannedStart > earliest ? plannedStart : earliest;
    const f = addDays(begin, duration);
    finish.set(t.id, f);
    visiting.delete(t.id);
    return f;
  };
  let slip = 0;
  for (const t of tasks) if (t.state === 'open' && t.due) slip = Math.max(slip, daysBetween(t.due, finishOf(t)));
  return slip;
}

/** Moves every open dated task by the same number of days as the release moves from `from` to `to`. Done and cancelled tasks are not touched. */
export function proposeReplan(tasks: TaskRecord[], from: string | null, to: string): ReplanProposal {
  cleanDate(to, 'The release date');
  const shiftDays = from ? daysBetween(from, to) : 0;
  const changes = tasks
    .filter((t) => t.state === 'open' && (t.start || t.due) && shiftDays !== 0)
    .map((t) => ({ taskId: t.id, title: t.title, from: { start: t.start, due: t.due }, to: { start: t.start && addDays(t.start, shiftDays), due: t.due && addDays(t.due, shiftDays) } }));
  return { from, to, shiftDays, changes };
}

// ---- plans (records) -------------------------------------------------------------------------------------------------------------

export interface ProjectPlan { projectId: string; level: PlanLevel; templateKey: string; templateVersion: number; targetDate: string | null; createdAt: string; createdBy: string; updatedAt: string }
const PCOLS = 'project_id AS projectId, level, template_key AS templateKey, template_version AS templateVersion, target_date AS targetDate, created_at AS createdAt, created_by AS createdBy, updated_at AS updatedAt';
export async function getProjectPlan(db: Db, c: Pick<Ctx, 'studioId'>, projectId: string): Promise<ProjectPlan | null> {
  return db.first<ProjectPlan>(`SELECT ${PCOLS} FROM project_plan WHERE studio_id = ? AND project_id = ?`, [c.studioId, projectId]);
}
export async function listProjectPlans(db: Db, c: Pick<Ctx, 'studioId'>, projectIds?: string[]): Promise<ProjectPlan[]> {
  if (projectIds && !projectIds.length) return [];
  const where = projectIds ? ` AND project_id IN (${projectIds.map(() => '?').join(',')})` : '';
  return db.all<ProjectPlan>(`SELECT ${PCOLS} FROM project_plan WHERE studio_id = ?${where}`, [c.studioId, ...(projectIds ?? [])]);
}

/**
 * Plans a Series or Book: makes the template's tasks for the phases that have none yet, in one batch, with their dates and dependencies, and records the
 * plan. Planning a project already planned adds only what is missing and keeps its template version unless `target` changes it. `assignees` maps a
 * track to the person who gets its tasks (say, the cover artist for `cover`), and `assignee` is everyone else's.
 */
export async function planProject(db: Db, c: Ctx, i: { fit?: boolean; projectId: string; level: PlanLevel; target?: string | null; assignee?: string | null; assignees?: Partial<Record<TaskTrack, string | null>> }): Promise<{ plan: ProjectPlan; created: number }> {
  if (!i?.projectId) fail('invalid', 'A project is needed.');
  if (i.level !== 'series' && i.level !== 'book') fail('invalid', 'A plan is for a series or a book.');
  const target = i.level === 'book' ? cleanDate(i.target, 'The release date') : null;
  const existing = await getProjectPlan(db, c, i.projectId);
  const template = await getProductionTemplate(db, c, existing?.templateVersion);
  const tasks = await listTasks(db, c, { projectId: i.projectId, state: 'any' });
  const planned = layoutPlan(template, i.level, { target, today: c.now.slice(0, 10), skipPhases: phasesWithTasks(tasks), fit: !!i.fit });
  const ids = new Map(planned.map((p) => [p.key, newRecordId()]));
  const who = (p: PlannedTask) => (p.track && i.assignees?.[p.track] !== undefined ? i.assignees[p.track] : i.assignee) || null;
  const stmts = planned.flatMap((p) => {
    const id = ids.get(p.key)!;
    const assignee = who(p);
    return [
      { sql: 'INSERT INTO task (id, studio_id, project_id, kind, title, notes, assignee_id, due, state, status, priority, start, estimate_days, phase, track, reporter_id, template_key, rule, created_at, created_by, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', params: [id, c.studioId, i.projectId, p.deadline && p.due ? 'deadline' : 'task', p.title, p.notes, assignee, p.due, 'open', 'todo', 'normal', p.deadline ? null : p.start, null, p.phase, p.track, c.actor, p.key, p.rule ? JSON.stringify(p.rule) : null, c.now, c.actor, c.now, c.actor] },
      ...p.dependsOn.map((d) => ({ sql: 'INSERT INTO task_dependency (task_id, depends_on_id) VALUES (?, ?)', params: [id, ids.get(d)!] })),
      ...(assignee ? [{ sql: 'INSERT OR IGNORE INTO task_watcher (task_id, person_id) VALUES (?, ?)', params: [id, assignee] }] : [])
    ];
  });
  const assigned = new Map<string, number>();
  for (const p of planned) {
    const a = who(p);
    if (a) assigned.set(a, (assigned.get(a) ?? 0) + 1);
  }
  const firstOf = (person: string) => ids.get(planned.find((p) => who(p) === person)!.key)!;
  const planRow = existing
    ? { sql: 'UPDATE project_plan SET target_date = ?, updated_at = ?, updated_by = ? WHERE studio_id = ? AND project_id = ?', params: [i.level === 'book' ? target ?? existing.targetDate : null, c.now, c.actor, c.studioId, i.projectId] }
    : { sql: 'INSERT INTO project_plan (studio_id, project_id, level, template_key, template_version, target_date, created_at, created_by, updated_at, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)', params: [c.studioId, i.projectId, i.level, template.key, template.version, target, c.now, c.actor, c.now, c.actor] };
  await db.batch([
    ...stmts,
    ...[...assigned].flatMap(([person, n]) => notifyStmts(c, [person], 'assigned', firstOf(person), `planned ${n} task${n === 1 ? '' : 's'} for you`)),
    planRow,
    audit(c, 'production.plan', i.projectId, { level: i.level, target, version: template.version, created: planned.length })
  ]);
  return { plan: (await getProjectPlan(db, c, i.projectId))!, created: planned.length };
}

/** Applies a re-plan: the release date and every open task's dates move as proposed. A task changed meanwhile keeps the change (it is skipped). */
export async function applyReplan(db: Db, c: Ctx, projectId: string, p: ReplanProposal): Promise<ProjectPlan> {
  const plan = (await getProjectPlan(db, c, projectId)) ?? fail('not-found', 'That project has no plan yet.');
  if (plan.level !== 'book') fail('invalid', 'Only a Book has a release date.');
  if ((plan.targetDate ?? null) !== (p.from ?? null)) fail('conflict', 'The release date changed meanwhile. Look at the proposal again.');
  const to = cleanDate(p.to, 'The release date')!;
  const tasks = new Map((await listTasks(db, c, { projectId, state: 'open' })).map((t) => [t.id, t]));
  const changes = (p.changes ?? []).filter((x) => {
    const t = tasks.get(x.taskId);
    return t && t.start === x.from.start && t.due === x.from.due;
  });
  await db.batch([
    { sql: 'UPDATE project_plan SET target_date = ?, updated_at = ?, updated_by = ? WHERE studio_id = ? AND project_id = ?', params: [to, c.now, c.actor, c.studioId, projectId] },
    ...changes.map((x) => ({ sql: 'UPDATE task SET start = ?, due = ?, updated_at = ?, updated_by = ? WHERE id = ? AND studio_id = ?', params: [cleanDate(x.to.start), cleanDate(x.to.due), c.now, c.actor, x.taskId, c.studioId] })),
    audit(c, 'production.replan', projectId, { from: plan.targetDate, to, moved: changes.length })
  ]);
  return (await getProjectPlan(db, c, projectId))!;
}

/**
 * Closes every open planned task whose rule the facts now meet, and says why. A task that was closed by its rule once and then reopened by a person
 * keeps its `done_reason` and is left alone: the person's word stands. A rule closes a task even if what it waits on is open, since the work is there.
 * Returns the tasks it closed.
 */
export async function closeMetTasks(db: Db, c: Ctx, projectId: string, facts: ProductionFacts): Promise<{ taskId: string; title: string; reason: string }[]> {
  const open = (await listTasks(db, c, { projectId, state: 'open' })).filter((t) => t.rule && !t.doneReason);
  const closed = open.map((t) => ({ t, r: evaluateRule(t.rule, facts) })).filter((x) => x.r.met);
  if (!closed.length) return [];
  const watchers = await db.all<{ taskId: string; personId: string }>(`SELECT task_id AS taskId, person_id AS personId FROM task_watcher WHERE task_id IN (${closed.map(() => '?').join(',')})`, closed.map((x) => x.t.id));
  await db.batch(closed.flatMap(({ t, r }) => [
    { sql: "UPDATE task SET state = 'done', status = 'done', done_at = ?, done_reason = ?, updated_at = ?, updated_by = ? WHERE id = ? AND studio_id = ? AND state = 'open'", params: [c.now, r.reason, c.now, c.actor, t.id, c.studioId] },
    ...notifyStmts(c, watchers.filter((w) => w.taskId === t.id).map((w) => w.personId), 'done', t.id, `“${t.title}” is done: ${r.reason}`),
    audit(c, 'task.done', t.id, { from: t.status, to: 'done', rule: (t.rule as Rule).kind, reason: r.reason })
  ]));
  return closed.map(({ t, r }) => ({ taskId: t.id, title: t.title, reason: r.reason }));
}
