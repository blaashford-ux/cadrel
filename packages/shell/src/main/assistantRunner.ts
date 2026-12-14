/**
 * The assistant on this computer (docs/OVERHAUL-PLAN.md section 6, step 6). Jobs live in the Studio's records; this is the part that needs the
 * person's files and their computer:
 *
 *   - **Inputs.** A job given by the person using the app reads files in the Book's (and its Series') Write folder. Only this computer has them, so
 *     while the job waits it adds their text to the job, and a runner elsewhere (Claude Duet through the Studio's connector) can still do the work.
 *   - **Run here.** The built-in runner: the Claude Agent SDK on this computer, with the person's API key. Offered when nobody has picked a job up
 *     within a few minutes, and run on its own when the person turns that on.
 *   - **Accept.** A proposal is written into the Write folder only when the person accepts it, through Write's project-file functions (so what
 *     it replaces is kept in `.cadrel/previous`, and the manuscript is never written).
 *   - **Notes.** An editing skill's proposal is notes on the manuscript. As soon as it arrives they are put in Write's notes panel (through the same
 *     code as Write's own AI reviewers, signed "Assistant · Developmental edit" and so on), because that is where an author works through an edit;
 *     the task stays *In review* until the person accepts it. Sending it back takes out the notes still open. What was placed is remembered on this
 *     computer, so it is done once.
 *
 * Electron-free; the runner itself is passed in (test/assistantRunner.test.ts uses a fake one).
 */
import { ASSISTANT_SKILLS, MANUSCRIPT, manuscriptInput, type AssistantJob, type JobFilter, type JobFile, type JobNote, type JobResult, type Runner } from '@cadrel/kernel';
import fs from 'node:fs';
import path from 'node:path';
import type { PlacedNotes } from '../shared/api';

export type { PlacedNotes };

/** The service's assistant calls, as the person using the app. */
export interface AssistantCalls {
  jobs(f?: JobFilter): Promise<AssistantJob[]>;
  job(id: string, inputs?: boolean): Promise<AssistantJob | null>;
  attachInputs(id: string, inputs: unknown): Promise<AssistantJob>;
  claim(id: string, runner: Runner): Promise<AssistantJob>;
  log(id: string, text: string): Promise<AssistantJob>;
  submit(id: string, result: unknown): Promise<AssistantJob>;
  fail(id: string, reason: string): Promise<AssistantJob>;
  accept(id: string): Promise<unknown>;
}

/** The person's files: a project's Write folder (and its Series'), a file in it, its manuscript, and saving a proposed file. */
export interface AssistantFiles {
  /** The project's Write folder and its parent's (a Book's Series), nearest first; empty when it has none. */
  folders(projectId: string): Promise<string[]>;
  read(folder: string, file: string): Promise<string | null>;
  /**
   * The manuscript, file by file in order: each file's chapters as plain text (the text a note's quote is matched against), headed
   * `## Chapter <n>: <title>`. Empty when the folder has none.
   */
  manuscript(folder: string): Promise<{ file: string; text: string }[]>;
  /** The manuscript files as written (Markdown) and the heading level that starts a chapter, for the checks that read the source. Optional. */
  markdown?(folder: string): Promise<{ file: string; text: string; level: number }[]>;
  save(folder: string, file: string, text: string): Promise<void>;
  /** Puts notes in Write's notes panel for the folder, signed for the skill. Each note is placed or comes back with why not. */
  placeNotes(folder: string, skill: string, notes: JobNote[]): Promise<({ ok: true; id: string } | { ok: false; error: string })[]>;
  /** Takes notes out of the notes panel (those the author has already accepted stay). */
  withdrawNotes(folder: string, ids: string[]): Promise<void>;
}

/** What has been placed for which proposal, kept on this computer. */
export interface PlacedStore {
  get(key: string): PlacedNotes | undefined;
  set(key: string, value: PlacedNotes | undefined): void;
}
export const memoryPlacedStore = (): PlacedStore => {
  const m = new Map<string, PlacedNotes>();
  return { get: (k) => m.get(k), set: (k, v) => void (v ? m.set(k, v) : m.delete(k)) };
};
/** The store kept in a JSON file (the newest 500 proposals), so notes are placed once even across restarts. */
export function jsonPlacedStore(file: string): PlacedStore {
  let m: Map<string, PlacedNotes> | null = null;
  const load = () => {
    if (m) return m;
    try {
      m = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, PlacedNotes>));
    } catch {
      m = new Map();
    }
    return m;
  };
  const save = () => {
    const all = [...load()].slice(-500);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(all)));
    fs.renameSync(`${file}.tmp`, file);
  };
  return {
    get: (k) => load().get(k),
    set: (k, v) => {
      const map = load();
      if (v) map.set(k, v);
      else map.delete(k);
      save();
    }
  };
}
/** One proposal: the job as it was submitted (a job sent back and done again is a new proposal). */
const placedKey = (j: Pick<AssistantJob, 'id' | 'submittedAt'>) => `${j.id}@${j.submittedAt ?? ''}`;

/** What a runner may do with the job it is running. */
export interface RunTools {
  log(text: string): Promise<void>;
  submit(result: JobResult): Promise<void>;
  fail(reason: string): Promise<void>;
}
/** A built-in runner: does the job (claimed already, with its files' text) and ends by submitting or failing it. */
export type RunHere = (job: AssistantJob, brief: Record<string, unknown>, tools: RunTools, signal: AbortSignal) => Promise<void>;

export interface RunnerSettings {
  /** Run a job here on its own when nobody has picked it up in time. */
  autoRun: boolean;
  /** How long a ready job may wait unclaimed before it counts as not picked up (minutes). */
  unclaimedMinutes: number;
}

export interface AssistantRunnerOptions {
  calls: () => AssistantCalls | null;
  me: () => string;
  files: AssistantFiles;
  settings: () => RunnerSettings;
  /** The built-in runner, or null when it cannot run here (no API key). */
  runHere: (skill?: string) => RunHere | null;
  /** The job's brief for a runner (kernel `jobBrief`). */
  brief: (job: AssistantJob) => Promise<Record<string, unknown>>;
  /** Where placed notes are remembered; in memory by default. */
  placed?: PlacedStore;
  now?: () => number;
  /** Something changed that the pages show. */
  changed?: () => void;
}

export const DEFAULT_RUNNER_SETTINGS: RunnerSettings = { autoRun: false, unclaimedMinutes: 3 };

/** Whether a ready job has waited too long for a runner. */
export function unclaimed(job: Pick<AssistantJob, 'status' | 'ready' | 'readySince'>, minutes: number, now: number): boolean {
  if (job.status !== 'queued' || !job.ready || !job.readySince) return false;
  return now - Date.parse(job.readySince) >= minutes * 60_000;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 480);

export class AssistantRunner {
  private readonly running = new Map<string, AbortController>();
  /** Jobs whose files were added once they could start (their `readySince`), so they are not read again until that changes. */
  private readonly attached = new Map<string, string>();
  private ticking: Promise<void> | null = null;

  private readonly store: PlacedStore;

  constructor(private readonly o: AssistantRunnerOptions) {
    this.store = o.placed ?? memoryPlacedStore();
  }

  private now = () => (this.o.now ?? Date.now)();

  /** The jobs this computer is running now. */
  get active(): string[] {
    return [...this.running.keys()];
  }

  /** One pass: add the files to the person's waiting jobs, and run here what nobody picked up when the person asked for that. Never throws. */
  tick(): Promise<void> {
    this.ticking ??= this.pass().catch(() => undefined).finally(() => (this.ticking = null));
    return this.ticking;
  }

  private async pass(): Promise<void> {
    const calls = this.o.calls();
    if (!calls) return;
    const mine = await calls.jobs({ status: 'queued', requestedBy: this.o.me() });
    let changed = false;
    // The files are read when the job can start (its task waits on nothing), and again whenever what it waited on finished since: a job given
    // when the Book was planned must see the draft as it is when the draft is done, not the empty one it started with.
    for (const j of mine) {
      if (!j.ready) continue;
      const when = j.readySince ?? j.requestedAt;
      if (this.attached.get(j.id) === when) continue;
      const inputs = await this.inputsFor(j).catch(() => null);
      if (!inputs) continue;
      if (await calls.attachInputs(j.id, inputs).catch(() => null)) {
        this.attached.set(j.id, when);
        changed = true;
      }
    }
    // proposals of notes go into Write as soon as they arrive
    for (const j of await calls.jobs({ status: 'submitted', requestedBy: this.o.me() }).catch(() => [])) {
      if (j.result?.notes?.length && !this.store.get(placedKey(j))) {
        if (await this.place(j).catch(() => null)) changed = true;
      }
    }
    const s = this.o.settings();
    if (s.autoRun) {
      for (const j of mine) if (!this.running.has(j.id) && this.o.runHere(j.skill) && unclaimed(j, s.unclaimedMinutes, this.now())) void this.run(j.id).catch(() => undefined);
    }
    if (changed) this.o.changed?.();
  }

  /** The text of the files a job reads, from the project's Write folder, then its Series'. A file that is not there is left out. */
  async inputsFor(job: Pick<AssistantJob, 'projectId' | 'reads' | 'skill'>): Promise<JobFile[]> {
    const folders = await this.o.files.folders(job.projectId);
    const out: JobFile[] = [];
    const reads = job.reads.length ? job.reads : (ASSISTANT_SKILLS[job.skill]?.reads ?? []);
    for (const p of reads) {
      for (const folder of folders) {
        if (p === MANUSCRIPT) {
          const files = (await this.o.files.manuscript(folder).catch(() => [])).filter((f) => f.text.trim());
          if (!files.length) continue;
          for (const f of files) out.push({ path: manuscriptInput(f.file), text: f.text });
          break;
        }
        const text = await this.o.files.read(folder, p).catch(() => null);
        if (text != null && text.trim()) {
          out.push({ path: p, text });
          break;
        }
      }
    }
    return out;
  }

  /**
   * Runs a job here: claims it as Cadrel (so no other runner takes it), adds its files if they are missing, and hands it to the built-in runner.
   * A runner that ends without submitting fails the job, so it never stays *In progress* with nobody on it.
   */
  async run(jobId: string): Promise<AssistantJob> {
    const calls = this.o.calls();
    if (!calls) throw new Error('The assistant is not available for this Studio on this computer.');
    if (this.running.has(jobId)) throw new Error('That is already running here.');
    const before = await calls.job(jobId);
    if (!before) throw new Error('That assistant job is not there.');
    const runHere = this.o.runHere(before.skill);
    if (!runHere) throw new Error('To run the assistant here, add an Anthropic API key on the Assistants page.');
    if (before.status === 'queued') {
      // read the files now: they may have changed since they were added
      const inputs = await this.inputsFor(before).catch(() => []);
      if (inputs.length) await calls.attachInputs(jobId, inputs).catch(() => null);
    }
    const ctl = new AbortController();
    this.running.set(jobId, ctl);
    try {
      const job = await calls.claim(jobId, 'here');
      this.o.changed?.();
      let ended = false;
      const tools: RunTools = {
        log: async (text) => void (await calls.log(jobId, String(text).slice(0, 480)).then(() => this.o.changed?.(), () => undefined)),
        submit: async (result) => {
          await calls.submit(jobId, result);
          ended = true;
        },
        fail: async (reason) => {
          await calls.fail(jobId, reason);
          ended = true;
        }
      };
      try {
        await runHere(job, await this.o.brief(job), tools, ctl.signal);
        if (!ended) await calls.fail(jobId, 'The assistant stopped without a result.');
      } catch (e) {
        if (!ended) await calls.fail(jobId, ctl.signal.aborted ? 'Stopped on this computer.' : `The assistant here stopped: ${errText(e)}`).catch(() => null);
      }
      const after = (await calls.job(jobId)) ?? job;
      // an edit done here goes into Write at once, without waiting for the next pass
      if (after.status === 'submitted' && after.result?.notes?.length) await this.place(after).catch(() => null);
      return after;
    } finally {
      this.running.delete(jobId);
      this.o.changed?.();
    }
  }

  /** Stops a job running here; it fails with that reason and can be sent back. */
  stop(jobId: string): boolean {
    const c = this.running.get(jobId);
    c?.abort();
    return !!c;
  }

  /** What was placed for a job's current proposal, if anything. */
  placedFor(job: Pick<AssistantJob, 'id' | 'submittedAt' | 'status'>): PlacedNotes | null {
    return job.status === 'submitted' || job.status === 'accepted' ? (this.store.get(placedKey(job)) ?? null) : null;
  }

  /**
   * Puts a proposal's notes in Write's notes panel, in the Book's own folder (the manuscript is there). Remembered once placed, whatever came of
   * each note, so it is never done twice; a note whose quote is not in the text is kept with the reason, for the task panel to show.
   */
  async place(job: AssistantJob): Promise<PlacedNotes> {
    const done = this.store.get(placedKey(job));
    if (done) return done;
    const notes = job.result?.notes ?? [];
    const [folder] = await this.o.files.folders(job.projectId);
    if (!folder) throw new Error('This has no Write folder to put the notes in. Give it a manuscript folder first.');
    const results = notes.length ? await this.o.files.placeNotes(folder, job.skill, notes) : [];
    const ids: string[] = [];
    const failed: PlacedNotes['failed'] = [];
    results.forEach((r, i) => {
      if (r.ok) ids.push(r.id);
      else failed.push({ quote: notes[i]!.quote, ...(notes[i]!.body ? { body: notes[i]!.body } : {}), ...(notes[i]!.replacement !== undefined ? { replacement: notes[i]!.replacement } : {}), file: notes[i]!.file, error: r.error });
    });
    const rec: PlacedNotes = { at: new Date(this.now()).toISOString(), folder, files: [...new Set(notes.filter((_, i) => results[i]?.ok).map((n) => n.file))], ids, failed };
    this.store.set(placedKey(job), rec);
    return rec;
  }

  /** Takes a proposal's notes back out of Write (sending it back), so the next attempt starts clean. Notes the author already accepted stay. */
  async withdraw(job: AssistantJob): Promise<void> {
    const rec = this.store.get(placedKey(job));
    if (!rec) return;
    if (rec.ids.length) await this.o.files.withdrawNotes(rec.folder, rec.ids).catch(() => undefined);
    this.store.set(placedKey(job), undefined);
  }

  /**
   * Accepts a proposal: writes each proposed file into the project's Write folder (replacing keeps the old copy), and makes sure its notes are in
   * Write, then closes the job and its task. Nothing is closed if a file cannot be written.
   */
  async accept(jobId: string): Promise<{ written: string[]; notes: number }> {
    const calls = this.o.calls();
    if (!calls) throw new Error('The assistant is not available for this Studio on this computer.');
    const job = await calls.job(jobId);
    if (!job) throw new Error('That assistant job is not there.');
    if (job.status !== 'submitted' || !job.result) throw new Error('There is nothing to accept yet.');
    const files = job.result.files ?? [];
    const written: string[] = [];
    if (files.length) {
      const [folder] = await this.o.files.folders(job.projectId);
      if (!folder) throw new Error('This has no Write folder to put the files in. Give it a manuscript folder first, then accept.');
      for (const f of files) {
        await this.o.files.save(folder, f.path, f.text);
        written.push(f.path);
      }
    }
    const notes = job.result.notes?.length ? (await this.place(job)).ids.length : 0;
    await calls.accept(jobId);
    this.o.changed?.();
    return { written, notes };
  }
}
