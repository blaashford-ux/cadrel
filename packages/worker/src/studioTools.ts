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
import { WorkError, pathOf, subtreeIds, visibleTree, getProject, ancestorsOf, mergeItems, type CheckRule, type ProjectTree, type Requirement, type TemplateItem } from '@cadrel/kernel';

export interface StudioToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  readOnly: boolean;
  /** Removes or retires something (a template, a plan item, a check), so a client can ask before it runs. */
  destructive?: boolean;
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
  'You can also shape the launch: launch_templates and launch_checklist_read (turns a pasted checklist into items without saving), launch_template_save and launch_template_archive for the templates plans are made from, and launch_plan_item_add, launch_plan_add_checklist, launch_plan_item_update and launch_plan_item_remove for a plan that exists (a change after a plan was approved shows as “changed since approval” until a person approves it again). ' +
  'preflight_checks, preflight_check_save and preflight_check_remove are the studio’s own Preflight checks: a link or a heading to look for in the EPUB, a catalogue field to be filled in, or something a person confirms by hand. Cadrel ships some; change them rather than adding a duplicate. ' +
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

const NEEDS = ['nothing','cover_approved','preflight_clear','sign_off','arc_readers','launch_brief','campaign_brief','campaign_asset'] as const;
const itemSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    daysFromRelease: { type: 'integer', minimum: -730, maximum: 730, description: 'Negative is before the release date, 0 the day itself, positive after.' },
    key: str('A short name, letters digits and underscores; made from the title when left out.'),
    required: { type: 'boolean' },
    role: str('Who it is for: author, marketing, art, director.'),
    waitsFor: { type: 'array', items: { type: 'string' }, description: 'Keys of earlier items that must be done first.' },
    needs: { type: 'string', enum: [...NEEDS], description: 'What makes it done without anyone ticking it. “nothing” (the default) means someone ticks it.' },
    arcReaders: { type: 'integer', minimum: 1, description: 'With needs “arc_readers”: how many readers must have the file.' },
    signOff: str('With needs “sign_off”: the sign-off’s label.'),
    deadline: { type: 'boolean', description: 'A fixed date that cannot slip silently (the release, the upload).' }
  },
  required: ['title', 'daysFromRelease'], additionalProperties: false
};
const planRef = str('The plan’s id, or part of its name.');
const approvalNote = 'A change to a plan that was approved shows as “changed since approval” until a person approves it again; it never changes an approval.';
const ruleProps = {
  kind: { type: 'string', enum: ['link', 'heading', 'catalogue_field', 'manual'], description: 'link: the EPUB links to one of `values`; heading: a chapter or contents heading contains one of `values`; catalogue_field: the edition has `field` filled in; manual: a person confirms it.' },
  values: { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 100 } },
  atLeast: { type: 'integer', minimum: 1, maximum: 50, description: 'With kind “link”: how many such links are needed (1 by default).' },
  field: { type: 'string', enum: ['isbn', 'asin', 'subtitle', 'series', 'blurb', 'keywords', 'price'] }
};
const writeDef = (name: string, title: string, description: string, properties: Record<string, unknown>, required: string[] = [], needs = 'launch.manage', destructive = false): StudioToolDef => ({ name, title, description, readOnly: false, destructive, module: 'marketing', needs, inputSchema: { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false } });
const readDef = (name: string, title: string, description: string, properties: Record<string, unknown> = {}, required: string[] = [], needs = 'launch.read'): StudioToolDef => ({ name, title, description, readOnly: true, module: 'marketing', needs, inputSchema: { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false } });

STUDIO_TOOLS.push(
  readDef('launch_templates', 'Release templates', 'The release templates plans are made from, each with its version and every item: the days from the release date it falls on (negative is before), who it is for, what it waits for, and what makes it done by itself. Cadrel ships Ebook launch, Series launch and Prelaunch checklist; the studio may have changed or added to them.'),
  readDef('launch_checklist_read', 'Read a pasted checklist', 'Reads a pasted prelaunch checklist (one item a line, with timing like “2 weeks before launch”, “launch day” or “30 days after”, or under a heading that carries the timing) into launch items, and says what it had to guess. It saves nothing: look the result over, correct it, then use launch_template_save or launch_plan_add_checklist.', { checklist: { type: 'string', minLength: 1, maxLength: 20000 } }, ['checklist']),
  writeDef('launch_template_save', 'Make or change a release template', 'Makes a release template, or changes one as a new version (plans already made keep the version they were made from). Give the items, or a pasted `checklist` to read them from. With `template` set it revises that template: `mode` “add” (the default) adds the new items to it and skips ones with the same title; “replace” swaps all its items for these. Without `template` it makes a new one named `name`.', { template: str('The id or name of the template to change.'), name: { type: 'string', minLength: 1, maxLength: 100 }, items: { type: 'array', maxItems: 60, items: itemSchema }, checklist: { type: 'string', maxLength: 20000 }, mode: { type: 'string', enum: ['add', 'replace'] }, note: { type: 'string', maxLength: 500, description: 'What changed, for a new version.' } }),
  writeDef('launch_template_archive', 'Retire a release template', 'Takes a release template out of the list a plan is made from. Plans already made from it are not changed.', { template: { type: 'string' } }, ['template'], 'launch.manage', true),
  writeDef('launch_plan_item_add', 'Add an item to a release plan', `Adds one item to a release plan that is already made: a task due that many days from the release date, in the Planner like the rest. ${approvalNote}`, { plan: planRef, project, item: itemSchema, assignTo: str('A person’s name or id to give it to.') }, ['plan', 'item']),
  writeDef('launch_plan_add_checklist', 'Add a pasted checklist to a plan', `Reads a pasted checklist (as launch_checklist_read does) and adds each item to a release plan that is already made. Items whose title the plan already has are skipped. ${approvalNote}`, { plan: planRef, project, checklist: { type: 'string', minLength: 1, maxLength: 20000 } }, ['plan', 'checklist']),
  writeDef('launch_plan_item_update', 'Change an item of a release plan', `Changes an open item of a release plan: its title, how many days from the release date it is due, whether it is required, who it is for, what makes it done, or what it waits for. Give only what changes. ${approvalNote}`, { plan: planRef, project, item: str('The item’s key (launch_outstanding with all shows them).'), title: { type: 'string', minLength: 1, maxLength: 200 }, daysFromRelease: { type: 'integer', minimum: -730, maximum: 730 }, required: { type: 'boolean' }, role: str('Who it is for.'), waitsFor: { type: 'array', items: { type: 'string' }, description: 'Replaces the keys of the items it waits for.' }, needs: { type: 'string', enum: [...NEEDS] }, arcReaders: { type: 'integer', minimum: 1 }, signOff: str('The sign-off’s label.') }, ['plan', 'item']),
  writeDef('launch_plan_item_remove', 'Remove an item from a release plan', `Takes an item out of a release plan: its task is cancelled and no longer counts. An item already done cannot be removed. ${approvalNote}`, { plan: planRef, project, item: str('The item’s key.') }, ['plan', 'item'], 'launch.manage', true),
  readDef('preflight_checks', 'The studio’s Preflight checks', 'The studio’s own Preflight checks, run with every EPUB check after the store’s rules: each with what it looks for, its grade (error, warning, suggestion), and whether it is on. An error keeps a launch plan’s “Preflight clear” item from being met. Cadrel ships some (community links, Also by page, About the author, preorder posts, launch newsletter).', {}, [], 'preflight.read'),
  writeDef('preflight_check_save', 'Add or change a Preflight check', 'Adds a Preflight check, or changes one (give `check`, its key, id or name; give only what changes). Use it to turn a prelaunch requirement into a check: for example a link to Discord or Patreon in the back matter (kind link, values [“discord”,“patreon.com”]), an Also by heading, or a manual check for something only a person can confirm. Prefer changing a shipped check to adding a copy.', { check: { type: 'string' }, name: { type: 'string', minLength: 1, maxLength: 120 }, description: { type: 'string', maxLength: 500 }, grade: { type: 'string', enum: ['error', 'warning', 'suggestion'] }, on: { type: 'boolean' }, ...ruleProps }, [], 'launch.manage'),
  writeDef('preflight_check_remove', 'Remove a Preflight check', 'Takes a Preflight check away (a shipped one too; it is not put back). Runs already made keep what it found. To stop a check without removing it, use preflight_check_save with on false.', { check: { type: 'string' } }, ['check'], 'launch.manage', true)
);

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

/** What an item of a template or plan is given as. */
interface ItemInput { title: string; daysFromRelease: number; key?: string; required?: boolean; role?: string; waitsFor?: string[]; needs?: (typeof NEEDS)[number]; arcReaders?: number; signOff?: string; deadline?: boolean }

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

  // ---- templates, plan items and Preflight checks (kept in step with the local MCP server's launch tools) ----------------------------
  const requirementOf = (i: Pick<ItemInput, 'needs' | 'arcReaders' | 'signOff'>): Requirement | undefined => {
    switch (i.needs) {
      case undefined: return undefined;
      case 'nothing': return { kind: 'manual' };
      case 'cover_approved': return { kind: 'cover_approved' };
      case 'preflight_clear': return { kind: 'preflight_clear' };
      case 'sign_off': return { kind: 'approval', label: i.signOff || 'Ready to publish' };
      case 'arc_readers': return { kind: 'arc', minReaders: i.arcReaders ?? 10 };
      case 'launch_brief': return { kind: 'brief', briefKind: 'launch' };
      case 'campaign_brief': return { kind: 'brief', briefKind: 'campaign' };
      case 'campaign_asset': return { kind: 'asset_request' };
      default: return refuse(`“${String(i.needs)}” is not something an item can wait for. Use one of: ${NEEDS.join(', ')}.`);
    }
  };
  const needsOf = (r: Requirement): string => (r.kind === 'manual' ? 'nothing' : r.kind === 'approval' ? `sign_off (${r.label})` : r.kind === 'arc' ? `arc_readers (${r.minReaders})` : r.kind === 'brief' ? `${r.briefKind}_brief` : r.kind === 'asset_request' ? 'campaign_asset' : r.kind);
  const templateItem = (i: ItemInput): TemplateItem => ({ key: i.key ?? '', title: i.title, offsetDays: i.daysFromRelease, required: i.required !== false, ...(i.role ? { role: i.role } : {}), ...(i.waitsFor?.length ? { dependsOn: i.waitsFor } : {}), requirement: requirementOf(i) ?? { kind: 'manual' }, ...(i.deadline ? { deadline: true } : {}) });
  const showItem = (i: TemplateItem) => ({ key: i.key, title: i.title, daysFromRelease: i.offsetDays, required: i.required, role: i.role, waitsFor: i.dependsOn, needs: needsOf(i.requirement ?? { kind: 'manual' }), deadline: i.deadline || undefined });
  const withKeys = (items: TemplateItem[]): TemplateItem[] => {
    const used = new Set<string>(items.map((x) => x.key).filter(Boolean));
    return items.map((x) => {
      if (x.key) return x;
      const base = x.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30).replace(/_+$/, '') || 'item';
      let k = base;
      for (let n = 2; used.has(k); n++) k = `${base}_${n}`;
      used.add(k);
      return { ...x, key: k };
    });
  };
  const findTemplate = async (ref: string) => {
    const all = await as.launch.templates();
    const hit = all.find((t) => t.id === ref) ?? all.find((t) => t.key === ref) ?? all.find((t) => t.name.toLowerCase() === ref.trim().toLowerCase());
    if (hit) return hit;
    const like = all.filter((t) => t.name.toLowerCase().includes(ref.trim().toLowerCase()));
    if (like.length === 1) return like[0]!;
    return refuse(like.length ? `More than one template matches “${ref}”. Use its id (launch_templates shows them).` : `There is no template “${ref}”. Use launch_templates.`);
  };
  const ruleOf = (r: { kind?: unknown; values?: unknown; atLeast?: unknown; field?: unknown }): CheckRule | undefined => {
    const values = Array.isArray(r.values) ? (r.values as string[]) : [];
    switch (r.kind) {
      case undefined: return undefined;
      case 'link': return { type: 'link_host', hosts: values, ...(typeof r.atLeast === 'number' && r.atLeast > 1 ? { min: r.atLeast } : {}) };
      case 'heading': return { type: 'heading', texts: values };
      case 'catalogue_field': return { type: 'book_field', field: r.field as never };
      case 'manual': return { type: 'manual' };
      default: return refuse('A check’s kind is link, heading, catalogue_field or manual.');
    }
  };
  const showCheck = (c: { id: string; key: string; name: string; description: string; rule: CheckRule; grade: string; enabled: boolean; shipped: boolean }) => ({
    id: c.id, key: c.key, name: c.name, description: c.description || undefined, grade: c.grade, on: c.enabled, shipped: c.shipped || undefined,
    kind: c.rule.type === 'link_host' ? 'link' : c.rule.type === 'heading' ? 'heading' : c.rule.type === 'book_field' ? 'catalogue_field' : 'manual',
    values: c.rule.type === 'link_host' ? c.rule.hosts : c.rule.type === 'heading' ? c.rule.texts : undefined,
    atLeast: c.rule.type === 'link_host' ? c.rule.min : undefined,
    field: c.rule.type === 'book_field' ? c.rule.field : undefined
  });
  const findCheck = async (ref: string) => {
    const all = await as.preflight.checks();
    const hit = all.find((x) => x.id === ref || x.key === ref) ?? all.find((x) => x.name.toLowerCase() === ref.trim().toLowerCase());
    return hit ?? refuse(`There is no check “${ref}”. Use preflight_checks.`);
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
    case 'launch_templates':
      await note('*');
      return (await as.launch.templates()).map((t) => ({ id: t.id, name: t.name, shipped: t.key ?? undefined, version: t.version, items: t.items.map(showItem) }));
    case 'launch_checklist_read': {
      const r = await as.launch.parseChecklist(String(a.checklist ?? ''));
      return { items: r.items.map(showItem), notes: r.notes };
    }
    case 'launch_template_save': {
      const read = text(a, 'checklist') ? await as.launch.parseChecklist(text(a, 'checklist')!) : null;
      const given = withKeys([...(Array.isArray(a.items) ? (a.items as ItemInput[]).map(templateItem) : []), ...(read?.items ?? [])]);
      if (given.length === 0 && !text(a, 'name')) refuse('Give the items, or a checklist to read them from.');
      if (!text(a, 'template')) {
        if (!text(a, 'name')) refuse('A new template needs a name.');
        if (given.length === 0) refuse('A new template needs items.');
        const t = await as.launch.createTemplate({ name: text(a, 'name')!, items: given });
        await note(t.id);
        return { template: t.id, name: t.name, version: t.version, items: t.items.map(showItem), notes: read?.notes };
      }
      const t = await findTemplate(text(a, 'template')!);
      const merged = a.mode === 'replace' ? { items: given, skipped: [] as string[] } : mergeItems(t.items, given);
      const r = await as.launch.reviseTemplate(t.id, { items: merged.items, name: text(a, 'name'), note: text(a, 'note'), basedOn: t.version });
      await note(r.id);
      return { template: r.id, name: r.name, version: r.version, items: r.items.map(showItem), skippedBecauseTheyWereThere: merged.skipped.length ? merged.skipped : undefined, notes: read?.notes };
    }
    case 'launch_template_archive': {
      const t = await findTemplate(String(a.template ?? ''));
      await as.launch.archiveTemplate(t.id);
      await note(t.id);
      return { archived: t.name };
    }
    case 'launch_plan_item_add': {
      const v = await findPlan(String(a.plan ?? ''));
      let assigneeId: string | null = null;
      if (text(a, 'assignTo')) {
        const names = await people();
        const want = text(a, 'assignTo')!.toLowerCase();
        const p = names.find((x) => x.id === text(a, 'assignTo')) ?? names.find((x) => x.name.toLowerCase() === want);
        if (!p) refuse(`There is no person “${text(a, 'assignTo')}”.`);
        assigneeId = p!.id;
      }
      const i = (a.item ?? {}) as ItemInput;
      const added = await as.launch.addItem(v.plan.id, { title: i.title, offsetDays: i.daysFromRelease, key: i.key, required: i.required, role: i.role, dependsOn: i.waitsFor, requirement: requirementOf(i), deadline: i.deadline, assigneeId });
      await note(v.plan.id);
      return { plan: v.plan.name, added: { key: added.key, title: i.title, daysFromRelease: added.offsetDays, needs: needsOf(added.requirement) } };
    }
    case 'launch_plan_add_checklist': {
      const v = await findPlan(String(a.plan ?? ''));
      const read = await as.launch.parseChecklist(String(a.checklist ?? ''));
      const have = new Set(v.items.map((i) => i.task.title.trim().toLowerCase()));
      const added: string[] = [];
      const skipped: string[] = [];
      for (const i of read.items) {
        if (have.has(i.title.trim().toLowerCase())) {
          skipped.push(i.title);
          continue;
        }
        const { key: _k, dependsOn: _d, ...rest } = i;
        await as.launch.addItem(v.plan.id, rest);
        have.add(i.title.trim().toLowerCase());
        added.push(i.title);
      }
      await note(v.plan.id);
      return { plan: v.plan.name, added, skippedBecauseThePlanHadThem: skipped.length ? skipped : undefined, notes: read.notes };
    }
    case 'launch_plan_item_update': {
      const v = await findPlan(String(a.plan ?? ''));
      const r = await as.launch.updateItem(v.plan.id, String(a.item ?? ''), { title: text(a, 'title'), offsetDays: typeof a.daysFromRelease === 'number' ? a.daysFromRelease : undefined, required: typeof a.required === 'boolean' ? a.required : undefined, role: text(a, 'role'), dependsOn: Array.isArray(a.waitsFor) ? (a.waitsFor as string[]) : undefined, requirement: requirementOf(a as unknown as ItemInput) });
      await note(v.plan.id);
      return { plan: v.plan.name, item: { key: r.key, daysFromRelease: r.offsetDays, required: r.required, role: r.role || undefined, needs: needsOf(r.requirement) } };
    }
    case 'launch_plan_item_remove': {
      const v = await findPlan(String(a.plan ?? ''));
      await as.launch.removeItem(v.plan.id, String(a.item ?? ''));
      await note(v.plan.id);
      return { plan: v.plan.name, removed: String(a.item) };
    }
    case 'preflight_checks':
      await note('*');
      return (await as.preflight.checks()).map(showCheck);
    case 'preflight_check_save': {
      let rule = ruleOf(a);
      const given = { name: text(a, 'name'), description: text(a, 'description'), grade: a.grade as never, enabled: typeof a.on === 'boolean' ? a.on : undefined };
      if (text(a, 'check')) {
        const c = await findCheck(text(a, 'check')!);
        if (!rule && (a.values || a.field || a.atLeast)) {
          // no kind given: the values, field or count change the check's own kind
          const kind = c.rule.type === 'link_host' ? 'link' : c.rule.type === 'heading' ? 'heading' : c.rule.type === 'book_field' ? 'catalogue_field' : null;
          if (!kind) refuse('That check is confirmed by hand, so it has no values to change. Give a kind to change what it looks for.');
          rule = ruleOf({ kind: kind as never, values: (a.values as string[]) ?? (c.rule.type === 'link_host' ? c.rule.hosts : c.rule.type === 'heading' ? c.rule.texts : undefined), atLeast: (a.atLeast as number) ?? (c.rule.type === 'link_host' ? c.rule.min : undefined), field: text(a, 'field') ?? (c.rule.type === 'book_field' ? c.rule.field : undefined) });
        }
        const r = await as.preflight.updatePreflightCheck(c.id, { ...given, rule });
        await note(r.id);
        return showCheck(r);
      }
      if (!given.name || !rule) refuse('A new check needs a name and a kind.');
      const r = await as.preflight.createPreflightCheck({ ...given, name: given.name!, rule: rule! });
      await note(r.id);
      return showCheck(r);
    }
    case 'preflight_check_remove': {
      const c = await findCheck(String(a.check ?? ''));
      await as.preflight.archivePreflightCheck(c.id);
      await note(c.id);
      return { removed: c.name };
    }
    default:
      throw new Error(`There is no tool called ${name}.`);
  }
}

/** Whether an error is one the AI can read and act on (a refusal or a mistake it can correct), as opposed to a fault. */
export const isToolError = (e: unknown): e is Error => e instanceof PermissionDenied || e instanceof WorkError || e instanceof Error;
