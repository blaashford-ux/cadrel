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
 *
 * Electron-free; the runner itself is passed in (test/assistantRunner.test.ts uses a fake one).
 */
import { ASSISTANT_SKILLS, MANUSCRIPT, type AssistantJob, type JobFilter, type JobFile, type JobResult, type Runner } from '@cadrel/kernel';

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
  /** The manuscript's chapters, in order, as one text; null when the folder has none. */
  manuscript(folder: string): Promise<string | null>;
  save(folder: string, file: string, text: string): Promise<void>;
}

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
  runHere: () => RunHere | null;
  /** The job's brief for a runner (kernel `jobBrief`). */
  brief: (job: AssistantJob) => Promise<Record<string, unknown>>;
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
  /** Jobs whose files were added at this `updatedAt`, so they are not read again until the job changes. */
  private readonly attached = new Map<string, string>();
  private ticking: Promise<void> | null = null;

  constructor(private readonly o: AssistantRunnerOptions) {}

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
    for (const j of mine) {
      if (j.hasInputs && this.attached.get(j.id) === j.updatedAt) continue;
      if (j.hasInputs && !this.attached.has(j.id)) {
        this.attached.set(j.id, j.updatedAt); // added before the app started; leave them
        continue;
      }
      const inputs = await this.inputsFor(j).catch(() => null);
      if (!inputs) continue;
      const after = await calls.attachInputs(j.id, inputs).catch(() => null);
      if (after) {
        this.attached.set(j.id, after.updatedAt);
        changed = true;
      }
    }
    const s = this.o.settings();
    if (s.autoRun && this.o.runHere()) {
      for (const j of mine) if (!this.running.has(j.id) && unclaimed(j, s.unclaimedMinutes, this.now())) void this.run(j.id).catch(() => undefined);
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
        const text = p === MANUSCRIPT ? await this.o.files.manuscript(folder).catch(() => null) : await this.o.files.read(folder, p).catch(() => null);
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
    const runHere = this.o.runHere();
    if (!runHere) throw new Error('To run the assistant here, add an Anthropic API key on the Assistants page.');
    if (this.running.has(jobId)) throw new Error('That is already running here.');
    const before = await calls.job(jobId);
    if (!before) throw new Error('That assistant job is not there.');
    if (before.status === 'queued' && !before.hasInputs) {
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
      return (await calls.job(jobId)) ?? job;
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

  /**
   * Accepts a proposal: writes each proposed file into the project's Write folder (replacing keeps the old copy), then closes the job and its
   * task. Nothing is closed if a file cannot be written.
   */
  async accept(jobId: string): Promise<{ written: string[] }> {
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
    await calls.accept(jobId);
    this.o.changed?.();
    return { written };
  }
}
