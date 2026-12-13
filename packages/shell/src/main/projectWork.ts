/**
 * Tasks, deadlines, approvals and decisions as the pages see them: the records (in the Studio's records file, through the permission-checked
 * service) joined to the project tree (a file) for names and for "this project and its subprojects". Electron-free; tested in
 * test/projectWork.test.ts.
 */
import { ancestorsOf, getProject, kindLabel, subtreeIds } from '@cadrel/kernel';
import { PermissionDenied } from '@cadrel/service';
import type { MineState, PlanState, WorkState } from '../shared/api';
import type { PeopleHost } from './people';
import type { ProjectStages } from './stages';
import type { StudioService } from './studio';
import { localFacts, planLevelOf, throttle, type LocalSources } from './production';

export class WorkError extends Error {}

/** The changes the pages may ask for, by name. A list, so inherited names such as `constructor` are not reachable. */
export const WORK_CALL_NAMES = [
  'createTask', 'updateTask', 'setState', 'addDependency', 'removeDependency', 'requestApproval', 'respond', 'withdraw', 'record',
  // the Planner (docs/OVERHAUL-PLAN.md section 7)
  'setStatus', 'detail', 'checklists', 'comment', 'editComment', 'deleteComment', 'addCheck', 'setCheck', 'removeCheck', 'watch', 'notifications', 'unreadCount', 'markRead',
  // the production template (docs/OVERHAUL-PLAN.md section 5)
  'productionTemplate', 'productionVersions', 'saveProductionTemplate', 'plans', 'previewPlan', 'planProject', 'proposeReplan', 'applyReplan', 'productionState', 'syncProduction'
] as const;
/** Calls that can finish or reopen a task, and so move its Book on to another phase. */
const TASK_MOVES = new Set(['setState', 'setStatus', 'updateTask']);
const NEEDS_PROJECT = new Set(['createTask', 'requestApproval', 'record', 'planProject']);
/** Shared by every ProjectWork, which is made per call: a project's rules are checked against the records at most once a minute unless forced. */
const syncs = throttle<{ taskId: string; title: string; reason: string }[]>(60_000);

export class ProjectWork {
  constructor(private readonly studio: StudioService, private readonly people: PeopleHost, private readonly stages: ProjectStages | null = null, private readonly local: LocalSources | null = null) {}

  private async tree() {
    return this.studio.tree();
  }

  /** What the project's page shows: its own work and its subprojects', each labelled with the project it is on. */
  async state(projectId: string): Promise<WorkState> {
    try {
      return await this.stateOf(projectId);
    } catch (e) {
      if (e instanceof PermissionDenied) return { available: false, reason: 'Your role does not let you see the tasks and sign-offs of this project.' };
      throw e;
    }
  }

  private async stateOf(projectId: string): Promise<WorkState> {
    const work = this.people.work;
    if (!work) return { available: false, reason: 'Tasks and sign-offs for this Studio are managed by its owner.' };
    const tree = await this.tree();
    if (!getProject(tree, projectId)) throw new WorkError('There is no such project.');
    const ids = subtreeIds(tree, projectId);
    const name = (id: string | null) => (id ? getProject(tree, id)?.name ?? '(removed project)' : '');
    const [tasks, approvals, decisions, approved, people, assignable, edit, assign, manage] = await Promise.all([
      work.tasks({ projectIds: ids, state: 'any' }), work.approvals({ projectIds: ids }), work.decisions({ projectIds: ids }), work.approvedLabels(projectId), this.people.peopleList(), this.people.assignable(projectId),
      this.people.mayOn('task.edit', projectId), this.people.mayOn('task.assign', projectId), this.people.mayOn('task.manage', projectId)
    ]);
    return {
      available: true, me: this.people.me, people, assignable, may: { edit, assign, manage }, approved,
      tasks: tasks.map((t) => ({ ...t, projectName: name(t.projectId) })),
      approvals: approvals.map((a) => ({ ...a, projectName: name(a.projectId) })),
      decisions: decisions.map((d) => ({ ...d, projectName: name(d.projectId) }))
    };
  }

  /** The pipeline and the calendar: every live project with its stage, and every task and deadline (finished ones too, so the calendar shows what was done). */
  async plan(): Promise<PlanState> {
    try {
      return await this.planOf();
    } catch (e) {
      if (e instanceof PermissionDenied) return { available: false, reason: 'Your role does not let you see the Studio’s planning.' };
      throw e;
    }
  }

  private async planOf(): Promise<PlanState> {
    const work = this.people.work;
    if (!work) return { available: false, reason: 'Planning for this Studio is managed by its owner.' };
    const tree = await this.tree();
    const live = tree.projects.filter((p) => p.status !== 'archived' && !ancestorsOf(tree, p.id).some((a) => a.status === 'archived'));
    const liveIds = new Set(live.map((p) => p.id));
    const [tasks, people, views] = await Promise.all([work.tasks({ projectIds: [...liveIds], state: 'any' }), this.people.peopleList(), this.stages ? this.stages.views().catch(() => ({})) : Promise.resolve({})]);
    const today = new Date().toISOString().slice(0, 10);
    const shown = tasks.filter((t) => t.state !== 'cancelled');
    const inUse = new Map<string, { id: string; name: string; stages: { key: string; name: string; color: string; category: string }[] }>();
    if (this.stages) for (const w of await this.stages.workflowsInUse([...new Set(live.map((p) => p.workflowId).filter((x): x is string => !!x))])) inUse.set(w.id, { id: w.id, name: w.name, stages: w.stages.map(({ key, name, color, category }) => ({ key, name, color, category })) });
    return {
      available: true, me: this.people.me, today, people,
      workflows: [...inUse.values()],
      projects: live.map((p) => {
        const mine = shown.filter((t) => t.projectId === p.id && t.state === 'open');
        const dated = mine.filter((t) => t.due).map((t) => t.due!).sort();
        return {
          id: p.id, name: p.name, path: ancestorsOf(tree, p.id).map((a) => a.name), kind: kindLabel(tree, p),
          workflowId: p.workflowId, stage: (views as Record<string, { stage: { key: string } | null }>)[p.id]?.stage?.key ?? null,
          openTasks: mine.filter((t) => t.kind === 'task').length, late: mine.filter((t) => t.due && t.due < today).length, nextDue: dated[0] ?? null
        };
      }),
      tasks: shown.map((t) => ({ ...t, projectName: getProject(tree, t.projectId)?.name ?? '(removed project)' }))
    };
  }

  /** Work that waits on the person using the app, across every project: their open tasks, and the sign-offs they are asked for. */
  async mine(): Promise<MineState> {
    try {
      return await this.mineOf();
    } catch (e) {
      if (e instanceof PermissionDenied) return { available: false, tasks: [], approvals: [], reviews: [] };
      throw e;
    }
  }

  private async mineOf(): Promise<MineState> {
    const work = this.people.work;
    if (!work) return { available: false, tasks: [], approvals: [], reviews: [] };
    const tree = await this.tree();
    const name = (id: string) => getProject(tree, id)?.name ?? '(removed project)';
    const [tasks, approvals, reviewing] = await Promise.all([work.tasks({ assigneeId: this.people.me }), work.waitingForMe(), work.tasks({ reviewerId: this.people.me })]);
    return {
      available: true,
      tasks: tasks.filter((t) => getProject(tree, t.projectId)).map((t) => ({ ...t, projectName: name(t.projectId) })),
      approvals: approvals.filter((a) => getProject(tree, a.projectId)).map((a) => ({ ...a, projectName: name(a.projectId) })),
      reviews: reviewing.filter((t) => t.status === 'in_review' && getProject(tree, t.projectId)).map((t) => ({ ...t, projectName: name(t.projectId) }))
    };
  }

  async call(name: string, args: unknown[]): Promise<unknown> {
    if (!(WORK_CALL_NAMES as readonly string[]).includes(name)) throw new WorkError('That is not something the tasks page can do.');
    const work = this.people.work;
    if (!work) throw new WorkError('Tasks and sign-offs for this Studio are managed by its owner.');
    if (NEEDS_PROJECT.has(name)) {
      const projectId = (args[0] as { projectId?: unknown } | undefined)?.projectId;
      const p = typeof projectId === 'string' ? getProject(await this.tree(), projectId) : undefined;
      if (!p) throw new WorkError('There is no such project.');
      if (p.status === 'archived') throw new WorkError('That project is archived. Restore it first.');
    }
    if (name === 'syncProduction') {
      const closed = await this.sync(String(args[0]), true);
      await this.followStage(String(args[0])).catch(() => false);
      return closed;
    }
    if (name === 'productionState') return this.production(String(args[0]), args[1] === true);
    const r = await (work as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name]!(...args);
    // What is already done closes as soon as the plan is made, and the Book's stage goes where its phase is.
    if (name === 'planProject') {
      const projectId = String((args[0] as { projectId: string }).projectId);
      await this.sync(projectId, true).catch(() => null);
      await this.followStage(projectId).catch(() => false);
    }
    // A task done (or reopened) can change its Book's phase, and so its stage.
    if (TASK_MOVES.has(name)) {
      const projectId = (r as { projectId?: unknown } | null)?.projectId;
      if (typeof projectId === 'string') await this.followStage(projectId).catch(() => false);
    }
    return r;
  }

  /** Puts a planned Book in the stage its phase calls for (docs/OVERHAUL-PLAN.md 5.4). Returns whether it moved. */
  async followStage(projectId: string, known?: { stage: string | null }): Promise<boolean> {
    const work = this.people.work;
    if (!work || !this.stages) return false;
    const tree = await this.tree();
    if (planLevelOf(tree, projectId) !== 'book') return false;
    const stage = known ? known.stage : (await work.production(projectId, 'book')).stage;
    return this.stages.follow(projectId, stage);
  }

  /** Closes the project's planned tasks whose rule is now met (throttled unless forced). Null when it was checked a moment ago. */
  async sync(projectId: string, force = false): Promise<{ taskId: string; title: string; reason: string }[] | null> {
    const work = this.people.work;
    if (!work) return null;
    const tree = await this.tree();
    if (!getProject(tree, projectId)) throw new WorkError('There is no such project.');
    const local = this.local ? await localFacts(tree, projectId, this.local) : undefined;
    return syncs(`${this.people.me}|${projectId}`, () => work.syncProduction(projectId, local), force);
  }

  /** Where a Series or Book stands in production, after closing what the work has finished. A role that may not tick tasks still sees where it stands. */
  async production(projectId: string, force = false) {
    const work = this.people.work;
    if (!work) throw new WorkError('Tasks and sign-offs for this Studio are managed by its owner.');
    const tree = await this.tree();
    const closed = await this.sync(projectId, force).catch((e) => (e instanceof PermissionDenied ? null : Promise.reject(e)));
    const view = await work.production(projectId, planLevelOf(tree, projectId));
    const moved = await this.followStage(projectId, view).catch(() => false);
    return { ...view, closed: closed ?? [], stageMoved: moved };
  }
}
