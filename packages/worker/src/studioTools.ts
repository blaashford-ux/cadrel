/**
 * The Launch tools of the Duet connector (Claude Duet and any other remote MCP client), next to the assistant queue's own.
 *
 * The queue's tools (kernel `assistantTools.ts`) let the assistant take a task and send back a proposal. These let it read what it needs to do a
 * task well: how a book is selling and earning (Finance), and the release plans, Market figures, comps and briefs around a launch (Marketing).
 *
 * Nothing here widens anyone's access. Every call runs as the person the token belongs to, through the same service as the app, so each tool needs
 * what the app needs of that person (`royalties.read` for a book's earnings and only the books they may see; `launch.read`, `market.read` and so on
 * for Marketing; `launch.manage` or `market.capture` to write), the assistant must be on for the Studio, and the person's role must hold
 * `assistant.use`. Every call leaves an audit row saying it was made through the assistant, and reads of royalties are logged as the app logs them.
 * The tools only read, apart from two that write what a person then reads and keeps or reverts: a brief draft (a new version, never an overwrite) and
 * a saved market report. Nothing here approves, publishes, pays or changes a figure.
 */
import { PermissionDenied, type StudioService } from '@cadrel/service';
import { WorkError, pathOf, subtreeIds, visibleTree, getProject, ancestorsOf, type ProjectTree } from '@cadrel/kernel';

export interface StudioToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  readOnly: boolean;
  /** Which part of Cadrel it reads, and what the person's role needs to hold (for the instructions and the tests). */
  module: 'marketing';
  needs: string;
}

const str = (description: string) => ({ type: 'string', description });
const asin = { type: 'string', minLength: 10, maxLength: 10, description: 'The book’s ASIN (ten characters).' };
const project = str('The Series or Book, as its id, its name, or a path such as “Series / Book 1”.');

export const STUDIO_INSTRUCTIONS =
  'Launch: launch_plans and launch_outstanding say what is still to do for a release date and why each item is blocked (it is worked out from the studio’s records, so do not tick anything off yourself); arc_status gives ARC counts only, never names or emails; ' +
  'launch_brief_read reads marketing and campaign briefs and launch_brief_draft writes one as a new version, for a person to keep or revert. ' +
  'You cannot approve a plan, change a date, or change an ARC reader: those are people’s decisions, made in Cadrel. A tool that says the person’s role does not allow it is telling you the truth: say so and carry on.';

export const STUDIO_TOOLS: StudioToolDef[] = [
  {
    name: 'launch_plans', title: 'Release plans', module: 'marketing', readOnly: true, needs: 'launch.read',
    description: 'The release plans: each with its book, release date, state, how many days to go, and how many required items are outstanding, late and blocked. `project` limits it to a Book or Series; `state` defaults to open.',
    inputSchema: { type: 'object', properties: { project, state: { type: 'string', enum: ['open', 'draft', 'approved', 'live', 'reviewed', 'cancelled', 'any'] } }, additionalProperties: false }
  },
  {
    name: 'launch_outstanding', title: 'What is still to do for a release', module: 'marketing', readOnly: true, needs: 'launch.read',
    description: 'What is still to do for a release date: each required item not done, soonest first, with its due date, whose it is, whether it is late or blocked, and why. Worked out from the studio’s records. With `all`, every item.',
    inputSchema: { type: 'object', properties: { plan: str('The plan’s id, or part of its name.'), project, all: { type: 'boolean' } }, required: ['plan'], additionalProperties: false }
  },
  {
    name: 'arc_status', title: 'ARC rounds, counts only', module: 'marketing', readOnly: true, needs: 'launch.read',
    description: 'The state of a plan’s ARC rounds: counts only (invited, has the file, reviewed, declined) against the targets, and the ratings count on the book’s page as last captured. It never gives names or emails.',
    inputSchema: { type: 'object', properties: { plan: str('The plan’s id, or part of its name.'), project }, required: ['plan'], additionalProperties: false }
  },
  {
    name: 'launch_brief_read', title: 'Marketing and campaign briefs', module: 'marketing', readOnly: true, needs: 'launch.read',
    description: 'The studio’s marketing and campaign briefs for a project, each with its newest text; give a `brief` id or title to read one with its earlier versions.',
    inputSchema: { type: 'object', properties: { project, brief: str('A brief’s id or part of its title.') }, additionalProperties: false }
  },
  {
    name: 'launch_brief_draft', title: 'Draft a marketing or campaign brief', module: 'marketing', readOnly: false, needs: 'launch.manage',
    description: 'Writes a marketing or campaign brief as a draft: a new brief, or a new version of one you give the id of (it never overwrites: a person can revert to the earlier version). Name the comps it was written against with `comps` (ASINs) and their published figures are pinned as of now. Say what you based it on.',
    inputSchema: {
      type: 'object',
      properties: {
        project,
        title: { type: 'string', minLength: 1, maxLength: 200 },
        kind: { type: 'string', enum: ['launch', 'campaign'] },
        body: { type: 'string', minLength: 1, maxLength: 20000 },
        brief: str('The id of a brief to write a new version of.'),
        note: { type: 'string', maxLength: 500, description: 'What changed, for a new version.' },
        comps: { type: 'array', maxItems: 30, items: { type: 'string', minLength: 10, maxLength: 10 } }
      },
      required: ['project', 'body'], additionalProperties: false
    }
  }
];

export const isStudioTool = (name: string): boolean => STUDIO_TOOLS.some((t) => t.name === name);

type As = ReturnType<StudioService['as']>;
export interface StudioToolContext {
  as: As;
  personId: string;
  /** The project tree as the Studio keeps it (whole; what the person sees is worked out here). */
  tree(): Promise<ProjectTree>;
  /** Names the connection in the audit log. */
  agent: string;
}

/** Throws an Error with a message meant for the AI (the connector hands it back as a tool result). */
const refuse = (m: string): never => {
  throw new Error(m);
};
const text = (a: Record<string, unknown>, k: string): string | undefined => (typeof a[k] === 'string' && (a[k] as string).trim() ? (a[k] as string).trim() : undefined);

/** Runs one Finance or Marketing tool as the person. */
export async function runStudioTool(c: StudioToolContext, name: string, a: Record<string, unknown>): Promise<unknown> {
  const { as } = c;
  const def = STUDIO_TOOLS.find((t) => t.name === name);
  if (!def) throw new Error(`There is no tool called ${name}.`);

  // The assistant is on for the Studio and this person's role holds assistant.use, before anything is read.
  await as.assistant.check();
  if (!(await as.canOn('assistant.use'))) throw new PermissionDenied('assistant.use', 'your role does not include using the assistant');
  const note = (target: string) => as.assistant.note(name, c.agent, target);

  /** The tree as this person sees it: a project they are not on is not found, whatever its name. */
  const seen = async (): Promise<ProjectTree> => {
    const t = await c.tree();
    return visibleTree(t, await as.visibleProjects(t));
  };
  const resolveProject = (t: ProjectTree, ref: string): string => {
    if (getProject(t, ref)) return ref;
    const want = ref.split('/').map((s) => s.trim().toLowerCase());
    const hits = t.projects.filter((p) => {
      const path = [...ancestorsOf(t, p.id), p].map((x) => x.name.toLowerCase());
      return path.length >= want.length && want.every((w, i) => path[path.length - want.length + i] === w);
    });
    if (hits.length === 1) return hits[0]!.id;
    return refuse(hits.length ? `There is more than one project “${ref}”. Use a fuller path or the id.` : `There is no project “${ref}” that you can see. Use the book’s id or its path, such as “Series / Book 1”.`);
  };
  const idsOf = (t: ProjectTree) => (text(a, 'project') ? subtreeIds(t, resolveProject(t, text(a, 'project')!)) : undefined);
  const people = async () => as.people.list().catch(() => [{ id: c.personId, name: 'me' }]);
  const nameOf = (list: { id: string; name: string }[], id: string | null) => (!id ? undefined : id === c.personId ? 'me' : list.find((p) => p.id === id)?.name ?? id);

  const findPlan = async (ref: string) => {
    const direct = await as.launch.plan(ref).catch(() => null);
    if (direct) return direct;
    const t = await seen();
    const plans = await as.launch.plans({ projectIds: idsOf(t) });
    const hits = plans.filter((p) => p.name.toLowerCase().includes(ref.trim().toLowerCase()));
    if (hits.length !== 1) return refuse(hits.length ? `More than one plan matches “${ref}”. Use its id (launch_plans shows them).` : `There is no plan “${ref}”, or your role cannot see it. Use launch_plans.`);
    return (await as.launch.plan(hits[0]!.id))!;
  };
  const findBrief = async (ref: string) => {
    const direct = await as.briefs.get(ref).catch(() => null);
    if (direct && (direct.kind === 'launch' || direct.kind === 'campaign')) return direct;
    const all = [...(await as.briefs.list({ kind: 'launch' })), ...(await as.briefs.list({ kind: 'campaign' }))].filter((b) => b.title.toLowerCase().includes(ref.trim().toLowerCase()));
    if (all.length !== 1) return refuse(all.length ? `More than one brief matches “${ref}”. Use its id.` : `There is no marketing or campaign brief “${ref}”, or your role cannot see it.`);
    return all[0]!;
  };

  switch (name) {
    case 'launch_plans': {
      const t = await seen();
      const plans = await as.launch.plans({ projectIds: idsOf(t), state: (a.state as never) ?? 'open' });
      await note('*');
      return Promise.all(
        plans.map(async (p) => {
          const v = (await as.launch.plan(p.id))!;
          const req = v.items.filter((i) => i.item.required);
          return { id: p.id, name: p.name, book: pathOf(t, p.projectId), releaseDate: p.releaseDate, state: p.state, daysToRelease: v.daysToRelease, outstanding: v.outstanding.length, late: req.filter((i) => i.status === 'late').length, blocked: req.filter((i) => i.status === 'blocked').length, changedSinceApproval: v.changedSinceApproval || undefined, targets: p.targets };
        })
      );
    }
    case 'launch_outstanding': {
      const v = await findPlan(String(a.plan ?? ''));
      const names = await people();
      await note(v.plan.id);
      const rows = (a.all ? v.items : v.outstanding).map((i) => ({ item: i.task.title, key: i.item.key, status: i.status, due: i.task.due, daysLate: i.status === 'late' ? i.daysLate : undefined, assignedTo: nameOf(names, i.task.assigneeId), required: i.item.required, why: i.reasons.length ? i.reasons : undefined }));
      return { plan: v.plan.name, releaseDate: v.plan.releaseDate, daysToRelease: v.daysToRelease, state: v.plan.state, counts: v.counts, items: rows };
    }
    case 'arc_status': {
      const v = await findPlan(String(a.plan ?? ''));
      const rounds = await as.launch.campaigns(v.plan.id);
      await note(v.plan.id);
      return Promise.all(
        rounds.map(async (k) => {
          const x = await as.launch.crossCheck(k.id);
          return { round: k.name, readers: k.counts.byState, haveTheFile: k.counts.withFile, wanted: k.targetReaders || undefined, markedReviewed: k.counts.reviewed, reviewsHopedFor: k.reviewTarget || undefined, fileVersion: k.fileVersion ?? undefined, reportedByTheStudio: x.reported, measuredRatingsCount: x.measured ? { ratings: x.measured.ratings, capturedAt: x.measured.capturedAt } : 'no figure published' };
        })
      );
    }
    case 'launch_brief_read': {
      const t = await seen();
      if (text(a, 'brief')) {
        const b = await findBrief(text(a, 'brief')!);
        const names = await people();
        await note(b.id);
        return { id: b.id, kind: b.kind, title: b.title, book: pathOf(t, b.projectId), version: b.current.n, brief: b.current.body, writtenBy: nameOf(names, b.current.writtenBy), earlier: (await as.briefs.versions(b.id)).filter((v) => v.n !== b.current.n).map((v) => ({ version: v.n, brief: v.body, note: v.note || undefined })) };
      }
      const ids = idsOf(t);
      const all = [...(await as.briefs.list({ kind: 'launch', projectIds: ids })), ...(await as.briefs.list({ kind: 'campaign', projectIds: ids }))];
      await note('*');
      return all.map((b) => ({ id: b.id, kind: b.kind, title: b.title, book: pathOf(t, b.projectId), version: b.current.n, brief: b.current.body }));
    }
    case 'launch_brief_draft': {
      const t = await seen();
      const projectId = resolveProject(t, String(a.project ?? ''));
      const body = String(a.body ?? '');
      let id: string;
      let version: number;
      if (text(a, 'brief')) {
        const b = await findBrief(text(a, 'brief')!);
        const r = await as.briefs.revise(b.id, { body, note: text(a, 'note'), basedOn: b.current.n });
        id = r.id;
        version = r.current.n;
      } else {
        if (!text(a, 'title')) refuse('A new brief needs a title.');
        const r = await as.briefs.create({ projectId, kind: a.kind === 'campaign' ? 'campaign' : 'launch', title: text(a, 'title')!, body });
        id = r.id;
        version = 1;
      }
      const comps = Array.isArray(a.comps) ? (a.comps as unknown[]).filter((x): x is string => typeof x === 'string') : [];
      if (comps.length) await as.marketing.pinComps(id, version, comps.map((code) => ({ asin: code.toUpperCase() })));
      await note(id);
      return { brief: id, version, comps: comps.length, note: 'A person reads it and keeps it or goes back to the earlier version in Cadrel.' };
    }
    default:
      throw new Error(`There is no tool called ${name}.`);
  }
}

/** Whether an error is one the AI can read and act on (a refusal or a mistake it can correct), as opposed to a fault. */
export const isToolError = (e: unknown): e is Error => e instanceof PermissionDenied || e instanceof WorkError || e instanceof Error;
