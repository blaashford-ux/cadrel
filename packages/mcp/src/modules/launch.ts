import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { WorkError, ProjectError, ancestorsOf, getProject, mergeItems, parseChecklist, pathOf, subtreeIds, type CheckRule, type ProjectTree, type Requirement, type TemplateItem } from '@cadrel/kernel';
import { PermissionDenied, type StudioService } from '@cadrel/service';
import type { Studio } from '@cadrel/studio';
import { agentFromClient } from '@cadrel/write/mcp/server';
import type { McpModule } from '../server.js';
import { STUDIO_HINT } from '@cadrel/write/src/shared/agent/tools';

export const LAUNCH_INSTRUCTIONS =
  'These tools are for the studio\'s release plans and the Market figures behind them. launch_plans lists the plans; launch_outstanding says what is still to do for a release date, with whose it is and why each item is blocked (it is worked out from the studio\'s records, so do not tick anything off yourself). ' +
  'arc_status gives counts only (never names or emails). market_figures and market_comps give published figures with the date each was captured: always say that date. launch_brief_read and launch_brief_draft read and write marketing and campaign briefs (a draft is a new version a person reads and keeps or reverts), and report_save keeps a market report. ' +
  'You can also shape the launch itself: launch_templates and launch_checklist_read (turns a pasted checklist into items without saving), launch_template_save and launch_template_archive for the templates plans are made from, and launch_plan_item_add, launch_plan_add_checklist, launch_plan_item_update and launch_plan_item_remove for a plan that exists (a change after a plan was approved shows as "changed since approval" until a person approves it again). ' +
  'preflight_checks, preflight_check_save and preflight_check_remove are the studio\'s own Preflight checks: a link or a heading to look for in the EPUB, a catalogue field to be filled in, or something a person confirms by hand. Cadrel ships some; change them rather than adding a duplicate. ' +
  'You cannot approve a plan, apply a change of date, change an ARC reader, or publish figures: those are people\'s decisions, made in Cadrel. Say whether a figure is measured (from a capture) or reported (typed by the studio), and never say a change caused a movement in rank.';

export interface LaunchToolOptions {
  service: StudioService;
  personId: string;
  studio: Studio;
}

const reply = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] });
const failure = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] });
async function guarded<T>(job: () => Promise<T>) {
  try {
    return reply(await job());
  } catch (e) {
    if (e instanceof PermissionDenied || e instanceof WorkError || e instanceof ProjectError) return failure(e.message);
    if (e instanceof Error && /^(There is|That |More than|The Studio|Quote)/.test(e.message)) return failure(e.message);
    throw e;
  }
}

export function launchModule(o: LaunchToolOptions): McpModule {
  return { id: 'launch', title: 'Launch and market', instructions: LAUNCH_INSTRUCTIONS, register: (server) => registerLaunchTools(server, o) };
}

export function registerLaunchTools(server: McpServer, o: LaunchToolOptions): void {
  const as = () => o.service.as(o.personId);
  const agent = () => agentFromClient(server.server.getClientVersion()?.name).agentName;
  const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
  const writes = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
  const allowed = async () => {
    if (!(await as().canOn('assistant.use'))) throw new PermissionDenied('assistant.use', 'your role does not include using the assistant');
    await as().assistant.check(); // and the Studio has not turned the assistant off (its security policy)
  };
  const viaAssistant = async (tool: string, target: string) => as().assistant.note(tool, agent(), target);
  const people = async () => as().people.list().catch(() => [{ id: o.personId, name: 'me' }]);
  const nameOf = (list: { id: string; name: string }[], id: string | null) => (!id ? undefined : id === o.personId ? 'me' : list.find((p) => p.id === id)?.name ?? id);
  const resolveProject = (t: ProjectTree, ref: string): string => {
    if (getProject(t, ref)) return ref;
    const want = ref.split('/').map((s) => s.trim().toLowerCase());
    const hits = t.projects.filter((p) => {
      const path = [...ancestorsOf(t, p.id), p].map((x) => x.name.toLowerCase());
      return path.length >= want.length && want.every((w, i) => path[path.length - want.length + i] === w);
    });
    if (hits.length === 1) return hits[0]!.id;
    throw new Error(hits.length ? `There is more than one project "${ref}". Use a fuller path or the id.` : `There is no project "${ref}". Use studio_projects to see the names.${STUDIO_HINT}`);
  };
  const findPlan = async (ref: string, project?: string) => {
    const direct = await as().launch.plan(ref).catch(() => null);
    if (direct) return direct;
    const { tree } = await o.studio.read();
    const ids = project ? subtreeIds(tree, resolveProject(tree, project)) : undefined;
    const plans = await as().launch.plans({ projectIds: ids });
    const hits = plans.filter((p) => p.name.toLowerCase().includes(ref.trim().toLowerCase()));
    if (hits.length !== 1) throw new Error(hits.length ? `More than one plan matches "${ref}". Use its id (launch_plans shows them).` : `There is no plan "${ref}", or your role cannot see it. Use launch_plans.`);
    return (await as().launch.plan(hits[0]!.id))!;
  };

  server.registerTool(
    'launch_plans',
    {
      description: 'The release plans: each with its book, release date, state, how many days to go, and how many required items are outstanding, late and blocked. `project` limits it to a book or series.',
      inputSchema: { project: z.string().optional(), state: z.enum(['open', 'draft', 'approved', 'live', 'reviewed', 'cancelled', 'any']).optional() },
      annotations: readOnly
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const { tree } = await o.studio.read();
        const ids = a.project ? subtreeIds(tree, resolveProject(tree, a.project)) : undefined;
        const plans = await as().launch.plans({ projectIds: ids, state: a.state ?? 'open' });
        return Promise.all(
          plans.map(async (p) => {
            const v = (await as().launch.plan(p.id))!;
            const req = v.items.filter((i) => i.item.required);
            return { id: p.id, name: p.name, book: pathOf(tree, p.projectId), releaseDate: p.releaseDate, state: p.state, daysToRelease: v.daysToRelease, outstanding: v.outstanding.length, late: req.filter((i) => i.status === 'late').length, blocked: req.filter((i) => i.status === 'blocked').length, changedSinceApproval: v.changedSinceApproval || undefined, targets: p.targets };
          })
        );
      })
  );

  server.registerTool(
    'launch_outstanding',
    {
      description: 'What is still to do for a release date: each required item not done, soonest first, with its due date, whose it is, whether it is late or blocked, and why in words. This is computed from the studio\'s records (the cover, Preflight, sign-offs, requests, briefs, ARC readers). With `all` it lists every item.',
      inputSchema: { plan: z.string().describe('The plan\'s id, or part of its name.'), project: z.string().optional(), all: z.boolean().optional() },
      annotations: readOnly
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const v = await findPlan(a.plan, a.project);
        const names = await people();
        const rows = (a.all ? v.items : v.outstanding).map((i) => ({ item: i.task.title, key: i.item.key, status: i.status, due: i.task.due, daysLate: i.status === 'late' ? i.daysLate : undefined, assignedTo: nameOf(names, i.task.assigneeId), required: i.item.required, why: i.reasons.length ? i.reasons : undefined }));
        return { plan: v.plan.name, releaseDate: v.plan.releaseDate, daysToRelease: v.daysToRelease, state: v.plan.state, counts: v.counts, items: rows };
      })
  );

  server.registerTool(
    'arc_status',
    {
      description: 'The state of a plan\'s ARC rounds: counts only (invited, has the file, reviewed, declined) against the targets, the reviews the studio reports, and the ratings count on the book\'s page as last captured. It never gives names or emails.',
      inputSchema: { plan: z.string(), project: z.string().optional() },
      annotations: readOnly
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const v = await findPlan(a.plan, a.project);
        const rounds = await as().launch.campaigns(v.plan.id);
        return Promise.all(
          rounds.map(async (k) => {
            const x = await as().launch.crossCheck(k.id);
            return { round: k.name, readers: k.counts.byState, haveTheFile: k.counts.withFile, wanted: k.targetReaders || undefined, markedReviewed: k.counts.reviewed, reviewsHopedFor: k.reviewTarget || undefined, fileVersion: k.fileVersion ?? undefined, reportedByTheStudio: x.reported, measuredRatingsCount: x.measured ? { ratings: x.measured.ratings, capturedAt: x.measured.capturedAt } : 'no figure published' };
          })
        );
      })
  );

  server.registerTool(
    'market_figures',
    {
      description: 'Published Market figures for a book: price, rank, ratings count and average, each with the time it was captured. `asin` is the book\'s ASIN. Say when a figure was captured. A rank is a position in a store, not sales.',
      inputSchema: { asin: z.string().length(10), from: z.string().optional().describe('An ISO date or time.'), to: z.string().optional(), limit: z.number().int().min(1).max(500).optional() },
      annotations: readOnly
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const figs = await as().marketing.figures({ asin: a.asin, from: a.from, to: a.to, limit: a.limit ?? 200 });
        return figs.map((f) => ({ capturedAt: f.capturedAt, title: f.title || undefined, price: f.price ?? undefined, rank: f.rank ?? undefined, ratings: f.ratings ?? undefined, ratingAvg: f.ratingAvg ?? undefined }));
      })
  );

  server.registerTool(
    'market_comps',
    {
      description: 'The comps a marketing or campaign brief was written against: each with its role, and the figures the brief saw (as of their capture dates and how old they were), and whether a newer figure has been published since. With `project`, lists the studio\'s comp sets instead.',
      inputSchema: { brief: z.string().optional(), project: z.string().optional() },
      annotations: readOnly
    },
    (a) =>
      guarded(async () => {
        await allowed();
        if (a.brief) {
          const b = await findBrief(a.brief);
          const comps = await as().marketing.briefComps(b.id, b.current.n);
          const out = [];
          for (const c of comps) {
            const latest = await as().marketing.latest(c.asin).catch(() => null);
            out.push({ asin: c.asin, role: c.role, note: c.note || undefined, seen: c.figure ? { capturedAt: c.figure.capturedAt, ageDaysWhenToday: c.ageDays, rank: c.figure.rank ?? undefined, price: c.figure.price ?? undefined, ratings: c.figure.ratings ?? undefined, title: c.figure.title || undefined } : 'no figure had been published', newerFigure: latest && c.figure && latest.capturedAt > c.figure.capturedAt ? { capturedAt: latest.capturedAt, rank: latest.rank ?? undefined } : undefined });
          }
          return { brief: b.title, version: b.current.n, comps: out };
        }
        const { tree } = await o.studio.read();
        const ids = a.project ? subtreeIds(tree, resolveProject(tree, a.project)) : undefined;
        return (await as().marketing.compSets({ projectIds: ids })).map((s) => ({ id: s.id, name: s.name, book: pathOf(tree, s.projectId), asins: s.asins, note: s.note || undefined }));
      })
  );

  const findBrief = async (ref: string) => {
    const direct = await as().briefs.get(ref).catch(() => null);
    if (direct && (direct.kind === 'launch' || direct.kind === 'campaign')) return direct;
    const all = [...(await as().briefs.list({ kind: 'launch' })), ...(await as().briefs.list({ kind: 'campaign' }))].filter((b) => b.title.toLowerCase().includes(ref.trim().toLowerCase()));
    if (all.length !== 1) throw new Error(all.length ? `More than one brief matches "${ref}". Use its id.` : `There is no marketing or campaign brief "${ref}", or your role cannot see it.`);
    return all[0]!;
  };

  server.registerTool(
    'launch_brief_read',
    {
      description: 'The studio\'s marketing and campaign briefs for a project, each with its newest text; give a `brief` id or title to read one with its earlier versions.',
      inputSchema: { project: z.string().optional(), brief: z.string().optional() },
      annotations: readOnly
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const { tree } = await o.studio.read();
        if (a.brief) {
          const b = await findBrief(a.brief);
          const names = await people();
          return { id: b.id, kind: b.kind, title: b.title, book: pathOf(tree, b.projectId), version: b.current.n, brief: b.current.body, writtenBy: nameOf(names, b.current.writtenBy), earlier: (await as().briefs.versions(b.id)).filter((v) => v.n !== b.current.n).map((v) => ({ version: v.n, brief: v.body, note: v.note || undefined })) };
        }
        const ids = a.project ? subtreeIds(tree, resolveProject(tree, a.project)) : undefined;
        const all = [...(await as().briefs.list({ kind: 'launch', projectIds: ids })), ...(await as().briefs.list({ kind: 'campaign', projectIds: ids }))];
        return all.map((b) => ({ id: b.id, kind: b.kind, title: b.title, book: pathOf(tree, b.projectId), version: b.current.n, brief: b.current.body }));
      })
  );

  server.registerTool(
    'launch_brief_draft',
    {
      description: 'Writes a marketing or campaign brief as a draft: a new brief, or a new version of one you give the id of (it never overwrites: a person can revert to the earlier version). Name the comps it was written against with `comps` (ASINs) and their published figures are pinned as of now. Say what you based it on.',
      inputSchema: {
        project: z.string().describe('The book, as its id, name or path.'),
        title: z.string().min(1).max(200).optional(),
        kind: z.enum(['launch', 'campaign']).optional(),
        body: z.string().min(1).max(20000),
        brief: z.string().optional().describe('The id of a brief to write a new version of.'),
        note: z.string().max(500).optional().describe('What changed, for a new version.'),
        comps: z.array(z.string().length(10)).max(30).optional()
      },
      annotations: writes
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const { tree } = await o.studio.read();
        const projectId = resolveProject(tree, a.project);
        let id: string;
        let version: number;
        if (a.brief) {
          const b = await findBrief(a.brief);
          const r = await as().briefs.revise(b.id, { body: a.body, note: a.note, basedOn: b.current.n });
          id = r.id;
          version = r.current.n;
        } else {
          if (!a.title) throw new Error('A new brief needs a title.');
          const r = await as().briefs.create({ projectId, kind: a.kind ?? 'launch', title: a.title, body: a.body });
          id = r.id;
          version = 1;
        }
        if (a.comps?.length) await as().marketing.pinComps(id, version, a.comps.map((asin) => ({ asin })));
        await viaAssistant('launch_brief_draft', id);
        return { brief: id, version, comps: a.comps?.length ?? 0, note: 'A person reads it and keeps it or goes back to the earlier version in Cadrel.' };
      })
  );

  server.registerTool(
    'report_save',
    {
      description: 'Keeps a market report (a category, keyword or cover/blurb comparison) so people can read it later. `asOf` is the day its figures are as of. A saved report is never edited; save a new one. Put what you measured in `payload`, and say in it what you did not.',
      inputSchema: { project: z.string(), kind: z.enum(['category', 'keyword', 'cover_blurb']), title: z.string().min(1).max(200), asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), payload: z.record(z.string(), z.unknown()) },
      annotations: writes
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const { tree } = await o.studio.read();
        const r = await as().marketing.saveReport({ projectId: resolveProject(tree, a.project), kind: a.kind, title: a.title, asOf: a.asOf, payload: a.payload });
        await viaAssistant('report_save', r.id);
        return { report: r.id, asOf: r.asOf };
      })
  );

  // ---- shaping templates and plans ---------------------------------------------------------------------------------------------
  const NEEDS = ['nothing', 'cover_approved', 'preflight_clear', 'sign_off', 'arc_readers', 'launch_brief', 'campaign_brief', 'campaign_asset'] as const;
  const itemShape = z.object({
    title: z.string().min(1).max(200),
    daysFromRelease: z.number().int().min(-730).max(730).describe('Negative is before the release date, 0 the day itself, positive after.'),
    key: z.string().max(40).optional().describe('A short name, letters digits and underscores; made from the title when left out.'),
    required: z.boolean().optional(),
    role: z.string().max(40).optional().describe('Who it is for: author, marketing, art, director.'),
    waitsFor: z.array(z.string()).optional().describe('Keys of earlier items that must be done first.'),
    needs: z.enum(NEEDS).optional().describe('What makes it done without anyone ticking it. "nothing" (the default) means someone ticks it.'),
    arcReaders: z.number().int().min(1).optional().describe('With needs "arc_readers": how many readers must have the file.'),
    signOff: z.string().max(100).optional().describe('With needs "sign_off": the sign-off\'s label.'),
    deadline: z.boolean().optional().describe('A fixed date that cannot slip silently (the release, the upload).')
  });
  type ItemInput = z.infer<typeof itemShape>;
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
    const all = await as().launch.templates();
    const hit = all.find((t) => t.id === ref) ?? all.find((t) => t.key === ref) ?? all.find((t) => t.name.toLowerCase() === ref.trim().toLowerCase());
    if (hit) return hit;
    const like = all.filter((t) => t.name.toLowerCase().includes(ref.trim().toLowerCase()));
    if (like.length === 1) return like[0]!;
    throw new Error(like.length ? `More than one template matches "${ref}". Use its id (launch_templates shows them).` : `There is no template "${ref}". Use launch_templates.`);
  };

  server.registerTool(
    'launch_templates',
    {
      description: 'The release templates plans are made from, each with its version and every item: the days from the release date it falls on (negative is before), who it is for, what it waits for, and what makes it done by itself. Cadrel ships Ebook launch, Series launch and Prelaunch checklist; the studio may have changed or added to them.',
      inputSchema: {},
      annotations: readOnly
    },
    () =>
      guarded(async () => {
        await allowed();
        return (await as().launch.templates()).map((t) => ({ id: t.id, name: t.name, shipped: t.key ?? undefined, version: t.version, items: t.items.map(showItem) }));
      })
  );

  server.registerTool(
    'launch_checklist_read',
    {
      description: 'Reads a pasted prelaunch checklist (one item a line, with timing like "2 weeks before launch", "launch day" or "30 days after", or under a heading that carries the timing) into launch items, and says what it had to guess. It saves nothing: look the result over, correct it, then use launch_template_save or launch_plan_add_checklist.',
      inputSchema: { checklist: z.string().min(1).max(20000) },
      annotations: readOnly
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const r = await as().launch.parseChecklist(a.checklist);
        return { items: r.items.map(showItem), notes: r.notes };
      })
  );

  server.registerTool(
    'launch_template_save',
    {
      description: 'Makes a release template, or changes one as a new version (plans already made keep the version they were made from). Give the items, or a pasted `checklist` to read them from. With `template` set it revises that template: `mode` "add" (the default) adds the new items to it and skips ones with the same title; "replace" swaps all its items for these. Without `template` it makes a new one named `name`.',
      inputSchema: {
        template: z.string().optional().describe('The id or name of the template to change.'),
        name: z.string().min(1).max(100).optional(),
        items: z.array(itemShape).max(60).optional(),
        checklist: z.string().max(20000).optional(),
        mode: z.enum(['add', 'replace']).optional(),
        note: z.string().max(500).optional().describe('What changed, for a new version.')
      },
      annotations: writes
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const read = a.checklist ? await as().launch.parseChecklist(a.checklist) : null;
        const given = withKeys([...(a.items ?? []).map(templateItem), ...(read?.items ?? [])]);
        if (given.length === 0 && !a.name) throw new Error('Give the items, or a checklist to read them from.');
        if (!a.template) {
          if (!a.name) throw new Error('A new template needs a name.');
          if (given.length === 0) throw new Error('A new template needs items.');
          const t = await as().launch.createTemplate({ name: a.name, items: given });
          await viaAssistant('launch_template_save', t.id);
          return { template: t.id, name: t.name, version: t.version, items: t.items.map(showItem), notes: read?.notes };
        }
        const t = await findTemplate(a.template);
        const merged = (a.mode ?? 'add') === 'replace' ? { items: given, skipped: [] as string[] } : mergeItems(t.items, given);
        const r = await as().launch.reviseTemplate(t.id, { items: merged.items, name: a.name, note: a.note, basedOn: t.version });
        await viaAssistant('launch_template_save', r.id);
        return { template: r.id, name: r.name, version: r.version, items: r.items.map(showItem), skippedBecauseTheyWereThere: merged.skipped.length ? merged.skipped : undefined, notes: read?.notes };
      })
  );

  server.registerTool(
    'launch_template_archive',
    {
      description: 'Takes a release template out of the list a plan is made from. Plans already made from it are not changed.',
      inputSchema: { template: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const t = await findTemplate(a.template);
        await as().launch.archiveTemplate(t.id);
        await viaAssistant('launch_template_archive', t.id);
        return { archived: t.name };
      })
  );

  const planItemRow = (i: { item: { key: string; offsetDays: number; required: boolean; role: string; requirement: Requirement }; task: { title: string; due: string | null } }) => ({ key: i.item.key, title: i.task.title, due: i.task.due, daysFromRelease: i.item.offsetDays, required: i.item.required, role: i.item.role || undefined, needs: needsOf(i.item.requirement) });
  const planItemTools = (what: string) => `A change to a plan that was approved shows as "changed since approval" until a person approves it again; it never changes ${what}.`;

  server.registerTool(
    'launch_plan_item_add',
    {
      description: `Adds one item to a release plan that is already made: a task due that many days from the release date, in the Planner like the rest. ${planItemTools('an approval')}`,
      inputSchema: { plan: z.string().describe('The plan\'s id, or part of its name.'), project: z.string().optional(), item: itemShape, assignTo: z.string().optional().describe('A person\'s name or id to give it to.') },
      annotations: writes
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const v = await findPlan(a.plan, a.project);
        let assigneeId: string | null = null;
        if (a.assignTo) {
          const names = await people();
          const p = names.find((x) => x.id === a.assignTo) ?? names.find((x) => x.name.toLowerCase() === a.assignTo!.trim().toLowerCase());
          if (!p) throw new Error(`There is no person "${a.assignTo}". Use studio_people.`);
          assigneeId = p.id;
        }
        const i = a.item;
        const added = await as().launch.addItem(v.plan.id, { title: i.title, offsetDays: i.daysFromRelease, key: i.key, required: i.required, role: i.role, dependsOn: i.waitsFor, requirement: requirementOf(i), deadline: i.deadline, assigneeId });
        await viaAssistant('launch_plan_item_add', v.plan.id);
        return { plan: v.plan.name, added: { key: added.key, title: i.title, daysFromRelease: added.offsetDays, needs: needsOf(added.requirement) } };
      })
  );

  server.registerTool(
    'launch_plan_add_checklist',
    {
      description: `Reads a pasted checklist (as launch_checklist_read does) and adds each item to a release plan that is already made. Items whose title the plan already has are skipped. ${planItemTools('an approval')}`,
      inputSchema: { plan: z.string(), project: z.string().optional(), checklist: z.string().min(1).max(20000) },
      annotations: writes
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const v = await findPlan(a.plan, a.project);
        const read = await as().launch.parseChecklist(a.checklist);
        const have = new Set(v.items.map((i) => i.task.title.trim().toLowerCase()));
        const added: string[] = [];
        const skipped: string[] = [];
        for (const i of read.items) {
          if (have.has(i.title.trim().toLowerCase())) {
            skipped.push(i.title);
            continue;
          }
          const { key: _k, dependsOn: _d, ...rest } = i;
          await as().launch.addItem(v.plan.id, rest);
          have.add(i.title.trim().toLowerCase());
          added.push(i.title);
        }
        await viaAssistant('launch_plan_add_checklist', v.plan.id);
        return { plan: v.plan.name, added, skippedBecauseThePlanHadThem: skipped.length ? skipped : undefined, notes: read.notes };
      })
  );

  server.registerTool(
    'launch_plan_item_update',
    {
      description: `Changes an open item of a release plan: its title, how many days from the release date it is due, whether it is required, who it is for, what makes it done, or what it waits for. Give only what changes. ${planItemTools('an approval')}`,
      inputSchema: {
        plan: z.string(),
        project: z.string().optional(),
        item: z.string().describe('The item\'s key (launch_outstanding with all shows them).'),
        title: z.string().min(1).max(200).optional(),
        daysFromRelease: z.number().int().min(-730).max(730).optional(),
        required: z.boolean().optional(),
        role: z.string().max(40).optional(),
        waitsFor: z.array(z.string()).optional().describe('Replaces the keys of the items it waits for.'),
        needs: z.enum(NEEDS).optional(),
        arcReaders: z.number().int().min(1).optional(),
        signOff: z.string().max(100).optional()
      },
      annotations: writes
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const v = await findPlan(a.plan, a.project);
        const r = await as().launch.updateItem(v.plan.id, a.item, { title: a.title, offsetDays: a.daysFromRelease, required: a.required, role: a.role, dependsOn: a.waitsFor, requirement: requirementOf(a) });
        await viaAssistant('launch_plan_item_update', v.plan.id);
        return { plan: v.plan.name, item: { key: r.key, daysFromRelease: r.offsetDays, required: r.required, role: r.role || undefined, needs: needsOf(r.requirement) } };
      })
  );

  server.registerTool(
    'launch_plan_item_remove',
    {
      description: `Takes an item out of a release plan: its task is cancelled and no longer counts. An item already done cannot be removed. ${planItemTools('an approval')}`,
      inputSchema: { plan: z.string(), project: z.string().optional(), item: z.string().describe('The item\'s key.') },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const v = await findPlan(a.plan, a.project);
        await as().launch.removeItem(v.plan.id, a.item);
        await viaAssistant('launch_plan_item_remove', v.plan.id);
        return { plan: v.plan.name, removed: a.item };
      })
  );

  // ---- the studio's own Preflight checks ----------------------------------------------------------------------------------------
  const ruleShape = {
    kind: z.enum(['link', 'heading', 'catalogue_field', 'manual']).describe('link: the EPUB links to one of `values`; heading: a chapter or contents heading contains one of `values`; catalogue_field: the edition has `field` filled in; manual: a person confirms it.'),
    values: z.array(z.string().min(1).max(100)).max(20).optional(),
    atLeast: z.number().int().min(1).max(50).optional().describe('With kind "link": how many such links are needed (1 by default).'),
    field: z.enum(['isbn', 'asin', 'subtitle', 'series', 'blurb', 'keywords', 'price']).optional()
  };
  const ruleOf = (a: { kind?: 'link' | 'heading' | 'catalogue_field' | 'manual'; values?: string[]; atLeast?: number; field?: string }): CheckRule | undefined => {
    switch (a.kind) {
      case undefined: return undefined;
      case 'link': return { type: 'link_host', hosts: a.values ?? [], ...(a.atLeast && a.atLeast > 1 ? { min: a.atLeast } : {}) };
      case 'heading': return { type: 'heading', texts: a.values ?? [] };
      case 'catalogue_field': return { type: 'book_field', field: a.field as never };
      case 'manual': return { type: 'manual' };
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
    const all = await as().preflight.checks();
    const hit = all.find((c) => c.id === ref || c.key === ref) ?? all.find((c) => c.name.toLowerCase() === ref.trim().toLowerCase());
    if (!hit) throw new Error(`There is no check "${ref}". Use preflight_checks.`);
    return hit;
  };

  server.registerTool(
    'preflight_checks',
    {
      description: 'The studio\'s own Preflight checks, run with every EPUB check after the store\'s rules: each with what it looks for, its grade (error, warning, suggestion), and whether it is on. An error keeps a launch plan\'s "Preflight clear" item from being met. Cadrel ships some (community links, Also by page, About the author, preorder posts, launch newsletter).',
      inputSchema: {},
      annotations: readOnly
    },
    () =>
      guarded(async () => {
        await allowed();
        return (await as().preflight.checks()).map(showCheck);
      })
  );

  server.registerTool(
    'preflight_check_save',
    {
      description: 'Adds a Preflight check, or changes one (give `check`, its key, id or name; give only what changes). Use it to turn a prelaunch requirement into a check: for example a link to Discord or Patreon in the back matter (kind link, values ["discord","patreon.com"]), an Also by heading, or a manual check for something only a person can confirm. Prefer changing a shipped check to adding a copy.',
      inputSchema: { check: z.string().optional(), name: z.string().min(1).max(120).optional(), description: z.string().max(500).optional(), grade: z.enum(['error', 'warning', 'suggestion']).optional(), on: z.boolean().optional(), ...ruleShape, kind: ruleShape.kind.optional() },
      annotations: writes
    },
    (a) =>
      guarded(async () => {
        await allowed();
        let rule = ruleOf(a);
        if (a.check) {
          const c = await findCheck(a.check);
          if (!rule && (a.values || a.field || a.atLeast)) {
            // no kind given: the values, field or count change the check's own kind
            const kind = c.rule.type === 'link_host' ? 'link' : c.rule.type === 'heading' ? 'heading' : c.rule.type === 'book_field' ? 'catalogue_field' : null;
            if (!kind) throw new Error('That check is confirmed by hand, so it has no values to change. Give a kind to change what it looks for.');
            rule = ruleOf({ kind, values: a.values ?? (c.rule.type === 'link_host' ? c.rule.hosts : c.rule.type === 'heading' ? c.rule.texts : undefined), atLeast: a.atLeast ?? (c.rule.type === 'link_host' ? c.rule.min : undefined), field: a.field ?? (c.rule.type === 'book_field' ? c.rule.field : undefined) });
          }
          const r = await as().preflight.updatePreflightCheck(c.id, { name: a.name, description: a.description, grade: a.grade, enabled: a.on, rule });
          await viaAssistant('preflight_check_save', r.id);
          return showCheck(r);
        }
        if (!a.name || !rule) throw new Error('A new check needs a name and a kind.');
        const r = await as().preflight.createPreflightCheck({ name: a.name, description: a.description, grade: a.grade, enabled: a.on, rule });
        await viaAssistant('preflight_check_save', r.id);
        return showCheck(r);
      })
  );

  server.registerTool(
    'preflight_check_remove',
    {
      description: 'Takes a Preflight check away (a shipped one too; it is not put back). Runs already made keep what it found. To stop a check without removing it, use preflight_check_save with on false.',
      inputSchema: { check: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false }
    },
    (a) =>
      guarded(async () => {
        await allowed();
        const c = await findCheck(a.check);
        await as().preflight.archivePreflightCheck(c.id);
        await viaAssistant('preflight_check_remove', c.id);
        return { removed: c.name };
      })
  );
}
