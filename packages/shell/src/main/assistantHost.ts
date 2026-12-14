/**
 * The assistant as the pages see it (docs/OVERHAUL-PLAN.md section 6, step 6): giving a task to the assistant, the review of what comes back, and
 * the Assistants page's settings for the runners (Cowork, Claude Duet's connector, and the built-in runner on this computer). Jobs and tokens are
 * in the Studio's records, through the permission-checked service; the API key is in the operating system's store; the rest is in the app's
 * settings. Electron-free; tested in test/assistantRunner.test.ts.
 */
import { ASSISTANT_SKILLS, getProject, subtreeIds, jobBrief, type AssistantJob, type AssistantToken, type Digest, type ProjectTree } from '@cadrel/kernel';
import { AssistantRunner, DEFAULT_RUNNER_SETTINGS, type AssistantCalls, type AssistantFiles, type PlacedStore, type RunHere } from './assistantRunner';
import type { AssistantSettings } from './settings';
import type { AssistantJobView, AssistantPageState } from '../shared/api';

export type { AssistantPageState };

/** Everything the service's assistant namespace offers that the pages use. */
export interface AssistantService extends AssistantCalls {
  check(): Promise<void>;
  mayWorkOn(projectId: string): Promise<{ ok: true } | { ok: false; reason: string }>;
  queue(i: { taskId: string; skill?: string | null; brief?: string }): Promise<AssistantJob>;
  requeue(id: string, note?: string): Promise<AssistantJob>;
  cancel(id: string): Promise<AssistantJob>;
  tokens(): Promise<AssistantToken[]>;
  makeToken(label: string): Promise<{ token: string; record: AssistantToken }>;
  revokeToken(id: string): Promise<void>;
  digest(send?: boolean): Promise<Digest>;
}

export interface AssistantHostOptions {
  service: () => AssistantService | null;
  me: () => string;
  files: AssistantFiles;
  tree: () => Promise<ProjectTree>;
  /** The task, for the brief. */
  task: (id: string) => Promise<{ notes?: string; due?: string | null } | null>;
  settings: () => AssistantSettings;
  saveSettings: (change: (a: AssistantSettings) => void) => void;
  apiKey: { get(): Promise<string | null>; put(key: string): Promise<void>; delete(): Promise<void> };
  /** Makes the built-in runner for a key and model. */
  makeRunner: (apiKey: string, model?: string) => RunHere;
  /** Skills that need no model, run here whether or not there is a key (by skill id). */
  localRunners?: Record<string, RunHere>;
  /** A stand-in runner for tests, used instead of the SDK (and without a key). */
  fakeRunner?: RunHere | null;
  /** The Studio's server, where its records are on one: Claude Duet's connector is there. */
  server: () => string | null;
  /** Whether the person may mark this Series confidential. */
  mayMarkConfidential: (projectId: string) => Promise<boolean>;
  setConfidential: (projectId: string, on: boolean) => Promise<void>;
  /** Where the notes placed in Write are remembered (a file in the app's data); in memory when absent. */
  placed?: PlacedStore;
  changed?: () => void;
  now?: () => number;
}

export class AssistantError extends Error {}

/** The calls the pages may make, by name. */
export const ASSISTANT_CALL_NAMES = ['jobs', 'job', 'mayWorkOn', 'queue', 'runHere', 'stop', 'accept', 'sendBack', 'cancel', 'setSettings', 'setApiKey', 'makeToken', 'revokeToken', 'setConfidential', 'digest'] as const;

const WEEK = 7 * 24 * 3600_000;

export class AssistantHost {
  readonly runner: AssistantRunner;
  private keyCache: { key: string | null } | null = null;

  constructor(private readonly o: AssistantHostOptions) {
    this.runner = new AssistantRunner({
      calls: () => this.o.service(),
      me: () => this.o.me(),
      files: this.o.files,
      settings: () => this.runnerSettings(),
      runHere: (skill) => this.runHere(skill),
      brief: (job) => this.briefOf(job),
      ...(this.o.placed ? { placed: this.o.placed } : {}),
      ...(this.o.now ? { now: this.o.now } : {}),
      ...(this.o.changed ? { changed: this.o.changed } : {})
    });
  }

  private runnerSettings() {
    const a = this.o.settings();
    return { autoRun: a.autoRun === true, unclaimedMinutes: a.unclaimedMinutes ?? DEFAULT_RUNNER_SETTINGS.unclaimedMinutes };
  }

  /** The runner for a job here: a skill that needs no model runs whatever the key; any other needs one (or the test stand-in). */
  private runHere(skill?: string): RunHere | null {
    if (this.o.fakeRunner) return this.o.fakeRunner;
    const own = skill ? this.o.localRunners?.[skill] : undefined;
    if (own) return own;
    const key = this.keyCache?.key;
    return key ? this.o.makeRunner(key, this.o.settings().model) : null;
  }

  private async loadKey(): Promise<string | null> {
    this.keyCache ??= { key: await this.o.apiKey.get().catch(() => null) };
    return this.keyCache.key;
  }

  private async briefOf(job: AssistantJob): Promise<Record<string, unknown>> {
    const tree = await this.o.tree();
    return jobBrief(
      {
        jobs: async () => [],
        job: async () => job,
        claim: async () => job,
        log: async () => job,
        submit: async () => job,
        fail: async () => job,
        task: async (id) => ((await this.o.task(id)) ?? null) as never,
        projectName: async (id) => {
          const p = getProject(tree, id);
          const parent = p?.parentId ? getProject(tree, p.parentId) : null;
          return p ? (parent ? `${parent.name} › ${p.name}` : p.name) : null;
        }
      },
      job
    );
  }

  /** One pass of the runner, and the weekly digest when it is due. Never throws. */
  async tick(): Promise<void> {
    await this.loadKey();
    await this.runner.tick();
    await this.weekly().catch(() => undefined);
  }

  /** Puts the weekly digest in the person's Inbox once a week, unless they turned it off. */
  private async weekly(): Promise<void> {
    const a = this.o.settings();
    if (a.digest === false) return;
    const svc = this.o.service();
    if (!svc) return;
    const now = (this.o.now ?? Date.now)();
    if (a.lastDigest && now - Date.parse(a.lastDigest) < WEEK) return;
    // the first time: start the clock without sending, so the first digest covers a full week
    if (!a.lastDigest) return this.o.saveSettings((s) => void (s.lastDigest = new Date(now).toISOString()));
    await svc.digest(true);
    this.o.saveSettings((s) => void (s.lastDigest = new Date(now).toISOString()));
    this.o.changed?.();
  }

  async state(): Promise<AssistantPageState> {
    const a = this.o.settings();
    const settings = { autoRun: a.autoRun === true, unclaimedMinutes: a.unclaimedMinutes ?? DEFAULT_RUNNER_SETTINGS.unclaimedMinutes, model: a.model ?? '', digest: a.digest !== false };
    const hasKey = !!(await this.loadKey());
    const base = { me: this.o.me(), settings, hasKey, canRunHere: !!this.runHere(), localSkills: Object.keys(this.o.localRunners ?? {}), running: this.runner.active, skills: Object.values(ASSISTANT_SKILLS) };
    const svc = this.o.service();
    const none = { ...base, connector: null, tokens: [], jobs: [], series: [] };
    if (!svc) return { available: false, reason: 'This computer holds no records for this Studio.', ...none };
    try {
      await svc.check();
    } catch (e) {
      return { available: false, reason: e instanceof Error ? e.message : String(e), ...none };
    }
    const tree = await this.o.tree();
    const [tokens, jobs] = await Promise.all([svc.tokens().catch(() => []), svc.jobs({ requestedBy: this.o.me(), status: ['queued', 'claimed', 'submitted', 'failed'] })]);
    const top = tree.projects.filter((p) => !p.parentId && p.status !== 'archived');
    const series = await Promise.all(top.map(async (p) => ({ id: p.id, name: p.name, confidential: p.confidential === true, may: await this.o.mayMarkConfidential(p.id).catch(() => false) })));
    const server = this.o.server();
    return { available: true, ...base, connector: server ? `${server.replace(/\/+$/, '')}/mcp` : null, tokens, jobs: jobs.map(this.view), series };
  }

  /** A job with its notes in Write, where they have been placed. */
  private view = (j: AssistantJob): AssistantJobView => {
    const placed = this.runner.placedFor(j);
    return placed ? { ...j, placed } : j;
  };

  async call(name: string, args: unknown[]): Promise<unknown> {
    if (!(ASSISTANT_CALL_NAMES as readonly string[]).includes(name)) throw new AssistantError('That is not something the assistant can do.');
    const svc = this.o.service();
    if (!svc) throw new AssistantError('The assistant is not available for this Studio on this computer.');
    const id = () => String(args[0] ?? '');
    switch (name) {
      case 'jobs': {
        const f = (args[0] ?? {}) as { taskId?: unknown; projectIds?: unknown };
        return (await svc.jobs({ ...(typeof f.taskId === 'string' ? { taskId: f.taskId } : {}), ...(Array.isArray(f.projectIds) ? { projectIds: f.projectIds.map(String) } : {}) })).map(this.view);
      }
      case 'job': {
        const j = await svc.job(id());
        return j ? this.view(j) : null;
      }
      case 'mayWorkOn':
        return svc.mayWorkOn(id());
      case 'queue': {
        const i = (args[0] ?? {}) as { taskId?: unknown; skill?: unknown; brief?: unknown };
        const job = await svc.queue({ taskId: String(i.taskId ?? ''), ...(typeof i.skill === 'string' && i.skill ? { skill: i.skill } : {}), ...(typeof i.brief === 'string' ? { brief: i.brief } : {}) });
        void this.runner.tick(); // add its files straight away
        return job;
      }
      case 'runHere':
        await this.loadKey();
        return this.runner.run(id());
      case 'stop':
        return this.runner.stop(id());
      case 'accept':
        return this.runner.accept(id());
      case 'sendBack': {
        const before = await svc.job(id());
        if (before?.status === 'submitted') await this.runner.withdraw(before); // the edit's notes come out of Write; the next attempt leaves its own
        const job = await svc.requeue(id(), typeof args[1] === 'string' ? args[1] : undefined);
        void this.runner.tick();
        return job;
      }
      case 'cancel':
        this.runner.stop(id());
        return svc.cancel(id());
      case 'setSettings': {
        const p = (args[0] ?? {}) as Record<string, unknown>;
        this.o.saveSettings((s) => {
          if (typeof p.autoRun === 'boolean') s.autoRun = p.autoRun || undefined;
          if (typeof p.unclaimedMinutes === 'number' && Number.isFinite(p.unclaimedMinutes)) s.unclaimedMinutes = Math.min(1440, Math.max(0, Math.round(p.unclaimedMinutes)));
          if (typeof p.model === 'string') s.model = /^[A-Za-z0-9._:@/-]{1,100}$/.test(p.model.trim()) ? p.model.trim() : undefined;
          if (typeof p.digest === 'boolean') s.digest = p.digest ? undefined : false;
        });
        void this.runner.tick();
        return this.state();
      }
      case 'setApiKey': {
        const key = typeof args[0] === 'string' ? args[0].trim() : '';
        if (key && !/^[A-Za-z0-9_-]{20,300}$/.test(key)) throw new AssistantError('That does not look like an Anthropic API key.');
        if (key) await this.o.apiKey.put(key);
        else await this.o.apiKey.delete();
        this.keyCache = { key: key || null };
        return this.state();
      }
      case 'makeToken':
        return svc.makeToken(String(args[0] ?? 'Claude Duet'));
      case 'revokeToken':
        return svc.revokeToken(id());
      case 'setConfidential': {
        const tree = await this.o.tree();
        const p = getProject(tree, id());
        if (!p || p.parentId) throw new AssistantError('Only a Series can be marked confidential.');
        if (!(await this.o.mayMarkConfidential(p.id))) throw new AssistantError('Your role does not let you change this Series’ settings.');
        await this.o.setConfidential(p.id, args[1] === true);
        if (args[1] === true) {
          // nothing of a confidential Series stays with the assistant
          const books = new Set(subtreeIds(tree, p.id));
          for (const j of await svc.jobs({ status: ['queued', 'claimed'] })) if (books.has(j.projectId)) await svc.cancel(j.id).catch(() => null);
        }
        this.o.changed?.();
        return this.state();
      }
      case 'digest':
        return svc.digest(false);
    }
    return null;
  }
}

