/**
 * The studio's service: the one place records are read and changed on behalf of a person. Every call names an actor, is checked with the
 * kernel's `can` (the same function the Worker runs), and only then reaches the record code, so no screen, tool or transport can skip the
 * check. In M1 the transport is in-process (the app calls it directly); in M2 the Worker runs the same class behind HTTP.
 *
 * Catalogue records are studio-wide for now, so the permission resource is the studio. Scoped assignments (a role on one project) take part
 * once a book is linked to a project; until then they do not reach catalogue calls, which is the safe way round.
 */
import {
  addContribution, addPlanItem, archivePreflightCheck, createPreflightCheck, ensureDefaultPreflightChecks, listPreflightChecks, updatePreflightCheck, type NewPreflightCheck, type PreflightCheck, removePlanItem, updatePlanItem, parseChecklist, type NewPlanItem, type PlanItemPatch, type ParsedChecklist, addCredit, addRights, addShare, listContributions, listCredits, listRights, listShares, setBusinessArchived, updateContribution, updateCredit, updateRights, updateShare, AUDITED_READS,
  acknowledgeCapabilities, bookProjectLinks, linkBookProject, addDependency, addEdition, approvalsWaitingFor, approvedLabels, createTask, getApproval, getDecision, getTask, listApprovals, listDecisions, listTasks, openTaskCount, recordDecision, removeDependency, requestApproval, respondToApproval, setTaskState, setTaskStatus, addComment, editComment, deleteComment, commentAuthor, listComments, listChecklist, checklistCounts, addCheckItem, setCheckItem, removeCheckItem, checkItemTask, listWatchers, setWatching, listNotifications, unreadCount, markNotificationsRead, taskActivity, updateTask, withdrawApproval, checkMove, createWorkflow, defaultWorkflow, deleteWorkflow, listWorkflows, saveWorkflow, setDefaultWorkflow, stageOptions, bookByAsin, can, canEditRole, canGrantRole, capabilityReview, createBook, createIp, createPenName, createPerson, createRole, createSeries, createTeam, defaultRole,
  deleteRole, deleteTeam, effectiveCapabilities, explain, listAudit, type AuditFilter, type AuditRow, getBook, getPerson, getRole, grantRole, keepsAnOwner, listAssignments, listBooks, listIps, listPenNames, listPeople, listRoles, listSeries, listTeams,
  loadAccess, moveBook, renameTeam, resetRole, revokeAssignment, setAssignmentExpiry, setCatalogueArchived, deleteBook, setPenNamePeople, setPersonActive, setTeamMember, updateBook, updateEdition,
  updatePerson, updateRole, defaultRoles, projectVisibility, ancestorsOf, subtreeIds, getProject,
  addFeedback, addUse, approveVersion, approvedAssets, approvalsOf, assetOfFile, assetWhereUsed, chooseConcept, conceptsOf, createAsset, decideConcept, decideReplacement, feedbackOf, getAsset, getConcept, getReplacement,
  listAssets, proposeReplacement, replacementsOf, resolveFeedback, retireAsset, unretireAsset, listWords, addWord, removeWord, type StudioWord, deletedAssets, setAssetDeleted, type DeletedAsset, revokeApproval, setUseState, submitConcept, submitForReview, updateAsset, usesOf, withdrawReplacement, approvedVersions,
  getRun, latestRun, listRuns, recordRun, waiveResult,
  addReader, applyDateProposal, followReleaseDate, approvePlan, arcSent, archiveTemplate, assignItem, cancelPlan, cancelRequest, closeCampaign, countsOf, createCampaign, createCompSet, createPlan, createRequest, createTemplate,
  dateProposalsOf, decisionWindow, deliverRequest, ensureDefaultTemplates, eraseReader, finishReview, getCampaign, getDateProposal, getPlan, getRequest, getReview, getTemplate, goLive, itemsOf, doubledSteps, mergeDoubledStep, type DoubledStep, linkItemRequest,
  listCampaigns, listCompSets, listFigures, listMarketDecisions, listPlans, listReports, listRequests, listTemplates, markItem, openReview, pinBriefComps, planRevision, planView, proposeDate, publishFigures,
  readersOf, recordMarketDecision, refreshReview, rejectDateProposal, reportReviews, requestFacts, requestView, reviewCrossCheck, reviseTemplate, saveReport, getReport, setReaderState, syncItems, syncRequest,
  updatePlan, writeReview, briefComps, latestFigure, NO_FACTS, launchFactsOf, type LaunchGateFacts,
  type ArcCampaign, type ArcCounts, type ArcReader, type AssetRequest, type BriefComp, type CompSet, type DateProposalRecord, type DecisionWindow, type LaunchReview, type MarketDecision, type MarketFigure,
  type MarketReport, type NewFigure, type NewPlan, type NewRequest, type PlanFacts, type PlanFilter, type PlanItem, type PlanView, type ReaderState, type ReleasePlan, type ReleaseTemplate, type RequestView, type TemplateItem,
  type PlanTargets, type RequestFilter, type ReviewCrossCheck, type ImageInfo, type CompRole, type MarketDecisionKind, type ReportKind, type RequestSpec,
  type ApprovedAsset, type Asset, type AssetApproval, type AssetFilter, type AssetKind, type AssetReplacement, type AssetUse, type AssetWhereUsed, type Concept, type Feedback, type LicenceInput, type NewAsset, type NewRun, type PreflightResult, type PreflightRun, type Region, type RunFilter, type UseKind,
  canonStamp, checkChange, decideProposal, entryVersions, getEntry, getFact, getProposal, listEntries, listFacts, listProposals, proposeChange, withdrawProposal,
  type CanonChange, type CanonEntry, type CanonEntryVersion, type CanonFact, type CanonProposal, type EntryFilter, type FactFilter, type ProposalFilter,
  closeCheck, decideFinding, deliverCheck, findingCounts, getCheck, getFinding, listChecks, listFindings, raiseFindings, startCheck, verifyFindings,
  type CheckFilter, type ContinuityCheck, type ContinuityFinding, type FindingCounts, type FindingDecision, type FindingFilter, type NewFinding,
  type Assignment, type AssignmentRecord, type Actor, type Book, type BookWithEditions, type Db, type Decision, type Edition, type Ip, type PenName, type PermissionContext, type Person, type Resource, type Role,
  type Contribution, type Credit, type Rights, type RevenueShare, type Subject,
  editorialFacts, type EditorialFacts, continuityFacts, type ContinuityFacts, artFacts, type ArtFacts,
  listVerification, verifyPass, type VerificationRecord,
  decideQuery, listEditDecisions, type EditDecisionFilter, type EditDecisionRecord, type NewEditDecision,
  answerQuery, getQuery, listQueries, queriesFromNotes, queryCounts, raiseQueries, resolveQuery, withdrawQuery, type NewQuery, type QueryCounts, type QueryFilter, type QueryRecord,
  assignEditor, createPass, getPass, listPasses, movePass, type NewPass, type PassFilter, type PassRecord, type PassState,
  getPolicy, setPolicy, type PolicyChange, type StudioPolicy,
  ASSISTANT_SKILLS, ASSISTANT_ACTOR, acceptJob, attachInputs, cancelJob, claimJob, digestFor, failJob, getJob, isConfidential, listJobs, listTokens, liveJobOf, logJob, makeToken, queueJob, requeueJob, revokeToken, submitJob, newRecordId,
  type AssistantJob, type AssistantSkill, type AssistantToken, type Digest, type JobFilter, type NewJob, type Runner,
  listEditionSpecs, publishEditionSpecs, type EditionSpec, type EditionSpecInput,
  bookFinanceMonths, listBookFinance, ownedAsins, publishBookFinance, type BookFinanceSummary, type PublishedMonth,
  briefVersions, createBrief, getBrief, listBriefs, reviseBrief, type BriefFilter, type BriefKind, type BriefRecord, type BriefVersion, type NewBrief,
  type ApprovalRecord, type DecisionRecord, type NewApproval, type NewTask, type TaskFilter, type TaskPatch, type TaskRecord, type TaskState, type TaskStatus, type TaskComment, type CheckItem, type NotificationRecord, type TaskActivity, type ApprovalState,
  type RoleRecord, type Series, type Team, type ScopeKind, type ScopeRef, type WorkflowDraft, type WorkflowRecord, type StageOption, type Stage, type ProjectFacts, type ProjectLevel, type WorkflowUsage, type ProjectTree, type ProjectVisibility,
  getProductionTemplate, listProductionVersions, saveProductionTemplate, listProjectPlans, getProjectPlan, layoutPlan, phasesWithTasks, planProject, closeMetTasks, derivePhase, stageForPhase, slipDays,
  proposeReplan, applyReplan, NO_PRODUCTION_FACTS, WorkError, cleanDate, addDays,
  type ProductionTemplate, type ProjectPlan, type PlanLevel, type PlannedTask, type ProductionFacts, type ReplanProposal, type TaskTrack, type PhaseView, type ProductionPhase
} from '@cadrel/kernel';

/** Where a Series or Book stands in production (docs/OVERHAUL-PLAN.md section 5). */
export interface ProductionView {
  plan: ProjectPlan | null;
  level: PlanLevel;
  phases: ProductionPhase[];
  view: PhaseView;
  /** Days the open work has slipped past its dates, from a forward pass from today. */
  slipDays: number;
  today: string;
  templateVersion: number;
  /** The project's own top-level tasks, cancelled ones left out: what each tool's phase checklist lists. */
  tasks: TaskRecord[];
  /** For a planned Book: the workflow stage its phase puts it in (docs/OVERHAUL-PLAN.md 5.4). Null for a Series, an unplanned Book, or a phase with no stage. */
  stage: string | null;
}

import { PermissionDenied } from './errors';
export { PermissionDenied };
export { AccessEvaluator, accessOf, type MyAccess } from './evaluate';
import { AccessEvaluator, accessOf, type MyAccess } from './evaluate';
export { VaultAs } from './vault';
export { BetaAs, BETA_METHODS, MAX_BETA_NOTES, type BetaFile, type BetaNotes, type BetaText } from './beta';

/** What the service needs to know about who may do what. Read on every call, so a role change takes effect at once. */
export interface Access {
  assignments(): Assignment[] | Promise<Assignment[]>;
  roles(): Role[] | Promise<Role[]>;
  /** The teams the actor is in. */
  teams?(personId: string): string[] | Promise<string[]>;
}

/** The one-person Studio: the person is its Owner. The Studio on this computer, before there is a server, runs on this. */
export function ownerAccess(personId: string, studioId: string): Access {
  const roles = [defaultRole('owner')];
  const assignments: Assignment[] = [{ id: 'owner', subject: { kind: 'person', id: personId }, roleId: roles[0]!.id, scope: { kind: 'studio', id: studioId } }];
  return { assignments: () => assignments, roles: () => roles };
}

/** Who holds what, as the permission checks read it. */
export type AccessSnapshot = Awaited<ReturnType<typeof loadAccess>>;

/**
 * Reads who holds what from the Studio's own records, on every call, so a change takes effect at once. This is what the app uses, where the
 * records are a local file. A server, where every row read is billed, passes `load` to hand back what it already holds until the records change.
 */
export function dbAccess(db: Db, studioId: string, load: () => Promise<AccessSnapshot> = () => loadAccess(db, { studioId })): Access {
  return {
    assignments: async () => (await load()).assignments,
    roles: async () => (await load()).roles,
    teams: async (personId) => (await load()).teamsOf(personId)
  };
}

export interface ServiceOptions {
  db: Db;
  studioId: string;
  access: Access;
  /** The clock; injected so decisions and stamps are reproducible. */
  now?: () => Date;
  /**
   * The Studio's project tree, which the records (tasks, sign-offs, decisions) hang off. With it, they follow who is assigned to what: a person
   * sees and changes the records of the projects they are assigned to, and a task or sign-off can be given only to someone assigned to its
   * project. Without it (no tree to go by) nothing is limited.
   */
  projects?: () => Promise<ProjectTree | null>;
}

const BRIEF_READ: Record<BriefKind, string> = { manuscript: 'task.read', edit: 'edit.read', cover: 'asset.read', art: 'asset.read', launch: 'launch.read', campaign: 'launch.read' };
const BRIEF_WRITE: Record<BriefKind, string> = { manuscript: 'task.edit', edit: 'edit.assign', cover: 'brief.write', art: 'brief.write', launch: 'launch.manage', campaign: 'launch.manage' };

export class StudioService {
  constructor(private readonly o: ServiceOptions) {}

  /** The service as one person: every call below is checked for and stamped with them. */
  as(personId: string): StudioAs {
    return new StudioAs(this.o, personId);
  }
}

export class StudioAs {
  constructor(private readonly o: ServiceOptions, readonly personId: string) {}

  private async context(): Promise<PermissionContext> {
    const actor: Actor = { personId: this.personId, teamIds: (await this.o.access.teams?.(this.personId)) ?? [] };
    return { actor, assignments: await this.o.access.assignments(), roles: new Map((await this.o.access.roles()).map((r) => [r.id, r])), now: this.stamp() };
  }
  private stamp(): string {
    return (this.o.now?.() ?? new Date()).toISOString();
  }
  private resource(): Resource {
    return { path: [{ kind: 'studio', id: this.o.studioId }] };
  }
  private async need(capability: string): Promise<void> {
    if (!capability.endsWith('.read')) this.forgetAccess();
    const d = explain(await this.context(), capability, this.resource());
    if (!d.allowed) throw new PermissionDenied(capability, d.reason);
  }
  private ctx() {
    return { studioId: this.o.studioId, actor: this.personId, now: this.stamp() };
  }
  /** A guardrail's refusal, as the same error a missing capability gives. */
  private allow(capability: string, check: { ok: true } | { ok: false; reason: string }): void {
    if (!check.ok) throw new PermissionDenied(capability, check.reason);
  }
  private studioPath(): ScopeRef[] {
    return [{ kind: 'studio', id: this.o.studioId }];
  }
  private scopePath(scope: { kind: ScopeKind; id: string }): ScopeRef[] {
    return scope.kind === 'studio' ? this.studioPath() : [...this.studioPath(), { kind: scope.kind, id: scope.id }];
  }

  /** The projects this person can see: those they are assigned to (see `projectVisibility`), or all of them for the Owner and Admin. */
  async visibleProjects(tree: ProjectTree): Promise<ProjectVisibility> {
    return projectVisibility(tree, await this.context(), this.o.studioId);
  }

  /**
   * This person's own access, in one answer: the assignments that apply to them, the roles those give, and the projects they can see. The app
   * decides what to offer from it (see AccessEvaluator) and asks again only when the Studio says who may do what has changed. Every call is
   * still checked here.
   */
  async accessSnapshot(): Promise<MyAccess> {
    return accessOf({ personId: this.personId, studioId: this.o.studioId, ctx: await this.context(), tree: (await this.o.projects?.()) ?? null });
  }

  /** Whether this person may do something, and why: the interface greys things out from this and "Explain access" shows the reason. */
  async explain(capability: string): Promise<Decision> {
    return explain(await this.context(), capability, this.resource());
  }
  async can(capability: string): Promise<boolean> {
    return can(await this.context(), capability, this.resource());
  }

  readonly catalogue = {
    ips: async (o?: { archived?: boolean }): Promise<Ip[]> => (await this.need('catalogue.read'), listIps(this.o.db, this.ctx(), o)),
    series: async (o?: { ipId?: string; archived?: boolean }): Promise<Series[]> => (await this.need('catalogue.read'), listSeries(this.o.db, this.ctx(), o)),
    books: async (o?: { seriesId?: string | null; archived?: boolean }): Promise<BookWithEditions[]> => (await this.need('catalogue.read'), listBooks(this.o.db, this.ctx(), o)),
    book: async (id: string): Promise<BookWithEditions | null> => (await this.need('catalogue.read'), getBook(this.o.db, this.ctx(), id)),
    /** The book an ASIN belongs to: how a Market or Finance row finds its record. */
    byAsin: async (asin: string): Promise<{ book: Book; edition: Edition } | null> => (await this.need('catalogue.read'), bookByAsin(this.o.db, this.ctx(), asin)),

    createIp: async (i: Parameters<typeof createIp>[2]): Promise<Ip> => (await this.need('catalogue.create'), createIp(this.o.db, this.ctx(), i)),
    createSeries: async (i: Parameters<typeof createSeries>[2]): Promise<Series> => (await this.need('catalogue.create'), createSeries(this.o.db, this.ctx(), i)),
    createBook: async (i: Parameters<typeof createBook>[2]): Promise<BookWithEditions> => (await this.need('catalogue.create'), createBook(this.o.db, this.ctx(), i)),

    updateBook: async (id: string, patch: Parameters<typeof updateBook>[3]): Promise<BookWithEditions> => (await this.need('catalogue.edit'), updateBook(this.o.db, this.ctx(), id, patch)),
    moveBook: async (id: string, seriesId: string | null, position?: number | null): Promise<BookWithEditions> => (await this.need('catalogue.edit'), moveBook(this.o.db, this.ctx(), id, seriesId, position)),
    addEdition: async (bookId: string, i: Parameters<typeof addEdition>[3]): Promise<Edition> => (await this.need('catalogue.edit'), addEdition(this.o.db, this.ctx(), bookId, i)),
    updateEdition: async (id: string, patch: Parameters<typeof updateEdition>[3]): Promise<Edition> => (await this.need('catalogue.edit'), updateEdition(this.o.db, this.ctx(), id, patch)),

    /** Which project each book is made in. */
    projectLinks: async (): Promise<{ bookId: string; projectId: string }[]> => (await this.need('catalogue.read'), bookProjectLinks(this.o.db, this.ctx())),
    linkProject: async (bookId: string, projectId: string | null): Promise<void> => (await this.need('catalogue.edit'), linkBookProject(this.o.db, this.ctx(), bookId, projectId)),

    archive: async (kind: 'ip' | 'series' | 'book' | 'edition', id: string, archived = true): Promise<void> => (await this.need('catalogue.archive'), setCatalogueArchived(this.o.db, this.ctx(), kind, id, archived)),

    /** Deletes a book added by mistake, with its editions, links, business records and log rows. Needs the same power as archiving; returns the ASINs its editions had. */
    deleteBook: async (id: string): Promise<{ asins: string[] }> => (await this.need('catalogue.archive'), deleteBook(this.o.db, this.ctx(), id))
  };

  /**
   * People, teams, roles and assignments. Reading needs people.read; the rest need the capability for what it changes, and role changes also
   * pass the governance guardrails: you cannot hand out a governance power you do not hold, nobody gives themselves a role, only an Owner
   * touches the Owner role, and the last Owner cannot be removed, expired or deactivated.
   */
  readonly people = {
    list: async (o?: { deactivated?: boolean }): Promise<Person[]> => (await this.need('people.read'), listPeople(this.o.db, this.ctx(), o)),
    get: async (id: string): Promise<{ person: Person; teams: Team[]; penNames: PenName[]; assignments: AssignmentRecord[] } | null> => {
      await this.need('people.read');
      const person = await getPerson(this.o.db, this.ctx(), id);
      if (!person) return null;
      return {
        person,
        teams: (await listTeams(this.o.db, this.ctx())).filter((t) => t.memberIds.includes(id)),
        penNames: (await listPenNames(this.o.db, this.ctx())).filter((n) => n.personIds.includes(id)),
        assignments: await listAssignments(this.o.db, this.ctx(), { subjectId: id })
      };
    },
    teams: async (): Promise<Team[]> => (await this.need('people.read'), listTeams(this.o.db, this.ctx())),
    /**
     * Who is in the Studio, by name only, for showing who a task, sign-off or lock belongs to. Anyone who holds a role anywhere may see it; the
     * rest of a person's record (email, kind, roles) needs people.read.
     */
    directory: async (): Promise<{ id: string; name: string }[]> => {
      const some = ['people.read', 'task.read', 'catalogue.read', 'manuscript.read', 'asset.read', 'market.read', 'royalties.read'];
      let ok = false;
      for (const c of some) if (await this.canAt(c, null) || await this.canOn(c, null)) { ok = true; break; }
      if (!ok) throw new PermissionDenied('task.read', 'no active role grants it here');
      return (await listPeople(this.o.db, this.ctx())).map((p) => ({ id: p.id, name: p.name }));
    },
    penNames: async (): Promise<PenName[]> => (await this.need('people.read'), listPenNames(this.o.db, this.ctx())),
    /**
     * Only the names of the pen names the Studio publishes under, for limiting what Market imports and shows. Anyone who works with books or
     * money needs these, whether or not they may see the people.
     */
    penNameNames: async (): Promise<string[]> => {
      if (!(await this.can('people.read')) && !(await this.can('catalogue.read')) && !(await this.can('royalties.read'))) throw new PermissionDenied('catalogue.read', 'no active role grants it here');
      return (await listPenNames(this.o.db, this.ctx())).map((n) => n.displayName);
    },
    roles: async (): Promise<RoleRecord[]> => (await this.need('people.read'), listRoles(this.o.db, this.ctx())),
    assignments: async (o?: { subjectId?: string; roleId?: string }): Promise<AssignmentRecord[]> => (await this.need('people.read'), listAssignments(this.o.db, this.ctx(), o)),

    create: async (i: Parameters<typeof createPerson>[2]): Promise<Person> => (await this.need('people.manage'), createPerson(this.o.db, this.ctx(), i)),
    update: async (id: string, patch: Parameters<typeof updatePerson>[3]): Promise<Person> => (await this.need('people.manage'), updatePerson(this.o.db, this.ctx(), id, patch)),
    setActive: async (id: string, active: boolean): Promise<Person> => {
      await this.need('people.manage');
      if (!active) {
        const { assignments, roles } = await loadAccess(this.o.db, this.ctx());
        this.allow('people.manage', keepsAnOwner(assignments.filter((a) => !(a.subject.kind === 'person' && a.subject.id === id)), new Map(roles.map((r) => [r.id, r])), '', this.stamp()));
      }
      return setPersonActive(this.o.db, this.ctx(), id, active);
    },
    createPenName: async (i: Parameters<typeof createPenName>[2]): Promise<PenName> => (await this.need('people.manage'), createPenName(this.o.db, this.ctx(), i)),
    setPenNamePeople: async (id: string, personIds: string[]): Promise<PenName> => (await this.need('people.manage'), setPenNamePeople(this.o.db, this.ctx(), id, personIds)),

    createTeam: async (name: string): Promise<Team> => (await this.need('teams.manage'), createTeam(this.o.db, this.ctx(), { name })),
    renameTeam: async (id: string, name: string): Promise<Team> => (await this.need('teams.manage'), renameTeam(this.o.db, this.ctx(), id, name)),
    setTeamMember: async (teamId: string, personId: string, member: boolean): Promise<Team> => (await this.need('teams.manage'), setTeamMember(this.o.db, this.ctx(), teamId, personId, member)),
    deleteTeam: async (id: string): Promise<void> => (await this.need('teams.manage'), deleteTeam(this.o.db, this.ctx(), id)),

    createRole: async (i: { name: string; description?: string; capabilities?: string[]; copyFrom?: string }): Promise<RoleRecord> => {
      await this.need('roles.manage');
      // a new role is checked as an edit of an empty one: you cannot start a role with a governance power you do not hold
      const src = i.copyFrom ? await getRole(this.o.db, this.ctx(), i.copyFrom) : null;
      const caps = i.capabilities ?? src?.capabilities ?? [];
      this.allow('roles.manage', canEditRole(await this.context(), { id: '', name: '', description: '', templateKey: null, capabilities: [] }, caps, this.studioPath()));
      return createRole(this.o.db, this.ctx(), i);
    },
    updateRole: async (id: string, patch: { name?: string; description?: string; capabilities?: string[] }): Promise<RoleRecord> => {
      await this.need('roles.manage');
      const before = await getRole(this.o.db, this.ctx(), id);
      if (before) this.allow('roles.manage', canEditRole(await this.context(), before, patch.capabilities ?? before.capabilities, this.studioPath()));
      return updateRole(this.o.db, this.ctx(), id, patch);
    },
    resetRole: async (id: string): Promise<RoleRecord> => {
      await this.need('roles.manage');
      const before = await getRole(this.o.db, this.ctx(), id);
      const shipped = before?.templateKey ? defaultRoles().find((r) => r.templateKey === before.templateKey) : undefined;
      if (before && shipped) this.allow('roles.manage', canEditRole(await this.context(), before, shipped.capabilities, this.studioPath()));
      return resetRole(this.o.db, this.ctx(), id);
    },
    /** A role that is still assigned needs a replacement, and moving people onto it is a grant, so it passes the grant guardrails for each of them. */
    deleteRole: async (id: string, replacementId?: string): Promise<void> => {
      await this.need('roles.manage');
      const role = await getRole(this.o.db, this.ctx(), id);
      if (role && replacementId) {
        const rep = await getRole(this.o.db, this.ctx(), replacementId);
        if (rep) {
          const pc = await this.context();
          for (const a of await listAssignments(this.o.db, this.ctx(), { roleId: id })) this.allow('roles.manage', canGrantRole(pc, rep, this.scopePath(a.scope), a.subject.kind === 'person' ? a.subject.id : undefined));
        }
      }
      return deleteRole(this.o.db, this.ctx(), id, replacementId);
    },
    capabilityReview: async (): Promise<string[]> => (await this.need('roles.manage'), capabilityReview(this.o.db, this.ctx())),
    acknowledgeCapabilities: async (caps: string[]): Promise<void> => (await this.need('roles.manage'), acknowledgeCapabilities(this.o.db, this.ctx(), caps)),

    grant: async (i: Parameters<typeof grantRole>[2]): Promise<AssignmentRecord> => {
      await this.need('roles.manage');
      const role = await getRole(this.o.db, this.ctx(), i.roleId);
      if (role) this.allow('roles.manage', canGrantRole(await this.context(), role, this.scopePath(i.scope), i.subject.kind === 'person' ? i.subject.id : undefined));
      return grantRole(this.o.db, this.ctx(), i);
    },
    revoke: async (id: string): Promise<void> => {
      await this.need('roles.manage');
      const a = (await listAssignments(this.o.db, this.ctx())).find((x) => x.id === id);
      if (a) await this.mayChange(a, null);
      return revokeAssignment(this.o.db, this.ctx(), id);
    },
    setExpiry: async (id: string, expiresAt: string | null): Promise<AssignmentRecord> => {
      await this.need('roles.manage');
      const a = (await listAssignments(this.o.db, this.ctx())).find((x) => x.id === id);
      if (a && expiresAt !== null) await this.mayChange(a, expiresAt);
      return setAssignmentExpiry(this.o.db, this.ctx(), id, expiresAt);
    },

    /**
     * Explain access: why this person can or cannot do something on a book, project or file. Needs roles.manage, since it shows who holds what.
     * `path` is the resource from the studio down to it.
     */
    explainAccess: async (personId: string, capability: string, path?: ScopeRef[]): Promise<Decision> => {
      await this.need('roles.manage');
      const { assignments, roles, teamsOf } = await loadAccess(this.o.db, this.ctx());
      const ctx: PermissionContext = { actor: { personId, teamIds: teamsOf(personId) }, assignments, roles: new Map(roles.map((r) => [r.id, r])), now: this.stamp() };
      return explain(ctx, capability, { path: path?.length ? path : this.studioPath() });
    },
    /** The audit log, newest first (People & access → Audit). Needs audit.read at the studio; the log itself is never changed here. */
    audit: async (f?: AuditFilter): Promise<AuditRow[]> => (await this.need('audit.read'), listAudit(this.o.db, f ?? {})),
    /** Every capability the person holds at the studio (or `*`), for the "who can do what" view. */
    effectiveCapabilities: async (personId: string, path?: ScopeRef[]): Promise<string[]> => {
      await this.need('roles.manage');
      const { assignments, roles, teamsOf } = await loadAccess(this.o.db, this.ctx());
      const ctx: PermissionContext = { actor: { personId, teamIds: teamsOf(personId) }, assignments, roles: new Map(roles.map((r) => [r.id, r])), now: this.stamp() };
      return [...effectiveCapabilities(ctx, path?.length ? path : this.studioPath())].sort();
    }
  };

  /** Removing, expiring or changing an Owner needs an Owner, and must leave at least one. Any other assignment needs only roles.manage. */
  private async mayChange(a: AssignmentRecord, _newExpiry: string | null): Promise<void> {
    const { assignments, roles } = await loadAccess(this.o.db, this.ctx());
    const map = new Map(roles.map((r) => [r.id, r]));
    const role = map.get(a.roleId);
    if (role?.all) {
      this.allow('roles.manage', canGrantRole(await this.context(), role, this.scopePath(a.scope)));
      this.allow('roles.manage', keepsAnOwner(assignments, map, a.id, this.stamp()));
    }
  }

  /**
   * Whether this person holds any of the given roles at the studio. An Owner holds every role (the Owner role is "all", and an Owner may do
   * what any gate asks). Used for the roles a workflow gate names.
   */
  private async holdsRole(): Promise<(roleIds: string[]) => boolean> {
    const pc = await this.context();
    const held = new Set<string>();
    let owner = false;
    const active = pc.assignments.filter((a) => (!a.expiresAt || a.expiresAt > pc.now) && a.scope.kind === 'studio' && ((a.subject.kind === 'person' && a.subject.id === this.personId) || (a.subject.kind === 'team' && pc.actor.teamIds.includes(a.subject.id))));
    for (const a of active) {
      held.add(a.roleId);
      if (pc.roles.get(a.roleId)?.all) owner = true;
    }
    return (roleIds) => owner || roleIds.some((r) => held.has(r));
  }

  /**
   * Contributions, credits, rights and revenue shares: four separate kinds of record about a book, series, IP or edition. Reading needs
   * business.read and **is logged** (who looked, at what), as for royalties; changing needs business.manage. Nothing is deleted: records are archived.
   */
  readonly business = {
    contributions: async (f?: { subject?: Subject; personId?: string; archived?: boolean }): Promise<Contribution[]> => (await this.seen('contributions', f?.subject), listContributions(this.o.db, this.ctx(), f)),
    credits: async (f?: { subject?: Subject; archived?: boolean }): Promise<Credit[]> => (await this.seen('credits', f?.subject), listCredits(this.o.db, this.ctx(), f)),
    rights: async (f?: { subject?: Subject; archived?: boolean }): Promise<Rights[]> => (await this.seen('rights', f?.subject), listRights(this.o.db, this.ctx(), f)),
    shares: async (f?: { subject?: Subject; personId?: string; archived?: boolean }): Promise<RevenueShare[]> => (await this.seen('shares', f?.subject), listShares(this.o.db, this.ctx(), f)),

    addContribution: async (i: Parameters<typeof addContribution>[2]): Promise<Contribution> => (await this.need('business.manage'), addContribution(this.o.db, this.ctx(), i)),
    updateContribution: async (id: string, p: Parameters<typeof updateContribution>[3]): Promise<Contribution> => (await this.need('business.manage'), updateContribution(this.o.db, this.ctx(), id, p)),
    addCredit: async (i: Parameters<typeof addCredit>[2]): Promise<Credit> => (await this.need('business.manage'), addCredit(this.o.db, this.ctx(), i)),
    updateCredit: async (id: string, p: Parameters<typeof updateCredit>[3]): Promise<Credit> => (await this.need('business.manage'), updateCredit(this.o.db, this.ctx(), id, p)),
    addRights: async (i: Parameters<typeof addRights>[2]): Promise<Rights> => (await this.need('business.manage'), addRights(this.o.db, this.ctx(), i)),
    updateRights: async (id: string, p: Parameters<typeof updateRights>[3]): Promise<Rights> => (await this.need('business.manage'), updateRights(this.o.db, this.ctx(), id, p)),
    addShare: async (i: Parameters<typeof addShare>[2]): Promise<RevenueShare> => (await this.need('business.manage'), addShare(this.o.db, this.ctx(), i)),
    updateShare: async (id: string, p: Parameters<typeof updateShare>[3]): Promise<RevenueShare> => (await this.need('business.manage'), updateShare(this.o.db, this.ctx(), id, p)),
    archive: async (kind: 'contribution' | 'credit' | 'rights' | 'share', id: string, archived = true): Promise<void> => (await this.need('business.manage'), setBusinessArchived(this.o.db, this.ctx(), kind, id, archived))
  };

  /**
   * The assistant (MCP) acting for this person. `note` leaves the audit row saying a change was made through it, written here, on the side that
   * holds the records, so a Studio whose records are on a server needs no database in the assistant's own process. Needs assistant.use, on any project or the Studio.
   */
  readonly assistant = {
    /** Whether the assistant may be used at all: the person's role holds assistant.use (on any project or the Studio) and the Studio has not turned it off. */
    check: async (): Promise<void> => {
      await this.needWork('assistant.use'); // held anywhere: a role given on one project counts, as it does for the tools themselves
      if (!(await getPolicy(this.o.db, this.o.studioId)).assistantEnabled) throw new PermissionDenied('assistant.use', 'the Studio’s administrators have turned the assistant off');
    },
    note: async (tool: string, agent: string, target: string): Promise<void> => {
      await this.assistant.check();
      await this.o.db.run('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)', [this.stamp(), this.personId, 'assistant', String(target).slice(0, 200), JSON.stringify({ tool: String(tool).slice(0, 80), agent: String(agent).slice(0, 80) })]);
    },

    // ---- the assistant as a team member (docs/OVERHAUL-PLAN.md section 6, step 6) ---------------------------------------------------
    /** The skills a task can be given to the assistant with. */
    skills: async (): Promise<AssistantSkill[]> => Object.values(ASSISTANT_SKILLS),
    /** Whether the assistant may work on this project for this person, and if not why: the policy, their role, or a confidential Series. */
    mayWorkOn: async (projectId: string): Promise<{ ok: true } | { ok: false; reason: string }> => {
      try {
        await this.assistantOn(projectId);
        return { ok: true };
      } catch (e) {
        if (e instanceof PermissionDenied || e instanceof Error) return { ok: false, reason: e instanceof PermissionDenied ? e.reason || e.message : e.message };
        throw e;
      }
    },
    /** The assistant's jobs on the projects this person sees. `ready` lists only what may be claimed now, oldest first. */
    jobs: async (f?: JobFilter): Promise<AssistantJob[]> => {
      await this.assistant.check();
      const reach = await this.reach();
      const tree = await this.o.projects?.();
      return (await listJobs(this.o.db, this.ctx(), f ?? {})).filter((j) => (!reach || reach(j.projectId)) && !(f?.ready && tree && isConfidential(tree, j.projectId)));
    },
    /** One job; with `inputs` true, the text of the files it reads, when a computer has added them. */
    job: async (id: string, inputs = false): Promise<AssistantJob | null> => {
      await this.assistant.check();
      const j = await getJob(this.o.db, this.ctx(), String(id), !!inputs);
      const reach = await this.reach();
      return j && (!reach || reach(j.projectId)) ? j : null;
    },
    /**
     * Gives a task to the assistant: it starts as soon as the task waits on nothing. Whoever may change the task may; the task stays with (or comes to)
     * them to review what comes back. Refused where the assistant may not work (turned off, their role, a confidential Series).
     */
    queue: async (i: NewJob): Promise<AssistantJob> => {
      const t = await this.mineToChange(String(i?.taskId ?? ''));
      await this.assistantOn(t.projectId);
      return queueJob(this.o.db, this.ctx(), i);
    },
    /** The files' text, from the computer of the person who gave it the task. */
    attachInputs: async (id: string, inputs: unknown): Promise<AssistantJob> => {
      const j = await this.jobToRun(id);
      if (j.requestedBy !== this.personId) throw new PermissionDenied('assistant.use', 'only the person who gave the assistant the task adds its files');
      return attachInputs(this.o.db, this.ctx(), j.id, inputs);
    },
    /** A runner (Cowork, Duet, Cadrel itself, another AI app) takes a ready job, acting as this person. */
    claim: async (id: string, runner: Runner): Promise<AssistantJob> => {
      const j = await this.jobToRun(id);
      await this.needWork('task.edit', j.projectId);
      return claimJob(this.o.db, this.ctx(), j.id, runner);
    },
    log: async (id: string, text: string): Promise<AssistantJob> => (await this.jobToRun(id), logJob(this.o.db, this.ctx(), String(id), text)),
    submit: async (id: string, result: unknown): Promise<AssistantJob> => (await this.jobToRun(id), submitJob(this.o.db, this.ctx(), String(id), result)),
    fail: async (id: string, reason: string): Promise<AssistantJob> => (await this.jobToRun(id), failJob(this.o.db, this.ctx(), String(id), reason)),
    /** Sends a proposal back with a note, tries a failed job again, or takes back one that stalled: the person who gave it the task, or task.manage. */
    requeue: async (id: string, note?: string): Promise<AssistantJob> => {
      const j = await this.jobToRun(id);
      if (j.requestedBy !== this.personId) await this.needWork('task.manage', j.projectId);
      return requeueJob(this.o.db, this.ctx(), j.id, note);
    },
    /** Takes the proposal: the task is done. The person who reviews it (who gave it the task), or task.manage. The caller writes its files first. */
    accept: async (id: string): Promise<{ job: AssistantJob; task: TaskRecord }> => {
      const j = await this.jobToRead(id);
      if (j.requestedBy !== this.personId) await this.needWork('task.manage', j.projectId);
      return acceptJob(this.o.db, this.ctx(), j.id);
    },
    /** Takes the task back from the assistant. */
    cancel: async (id: string): Promise<AssistantJob> => {
      const j = await this.jobToRead(id);
      if (j.requestedBy !== this.personId) await this.needWork('task.manage', j.projectId);
      return cancelJob(this.o.db, this.ctx(), j.id);
    },
    /** One's own tokens for the remote assistant connector (Claude Duet). The token is shown once. */
    tokens: async (): Promise<AssistantToken[]> => (await this.assistant.check(), listTokens(this.o.db, this.ctx(), this.personId)),
    makeToken: async (label: string): Promise<{ token: string; record: AssistantToken }> => (await this.assistant.check(), makeToken(this.o.db, this.ctx(), label)),
    revokeToken: async (id: string): Promise<void> => revokeToken(this.o.db, this.ctx(), String(id)),
    /**
     * The weekly digest, for this person: what was done on the projects they see, what the assistant proposes, what of theirs is late or due. With
     * `send` it is also put in their Inbox.
     */
    digest: async (send = false): Promise<Digest> => {
      const reach = await this.reach();
      const tree = await this.o.projects?.();
      const ids = reach && tree ? tree.projects.map((p) => p.id).filter((p) => reach(p)) : null;
      const d = await digestFor(this.o.db, this.ctx(), this.personId, ids);
      if (send) await this.o.db.run('INSERT INTO notification (id, studio_id, person_id, kind, task_id, actor, text, created_at) VALUES (?,?,?,?,?,?,?,?)', [newRecordId(), this.o.studioId, this.personId, 'digest', null, ASSISTANT_ACTOR, d.text, this.stamp()]);
      return d;
    }
  };

  private async giveAssistant(projectId: string, keys: string[]): Promise<{ queued: number; reason: string | null }> {
    if (!keys.length) return { queued: 0, reason: null };
    const may = await this.assistant.mayWorkOn(projectId);
    if (!may.ok) return { queued: 0, reason: may.reason };
    const tasks = await listTasks(this.o.db, this.ctx(), { projectId });
    let queued = 0;
    for (const t of tasks) {
      if (!t.templateKey || !keys.includes(t.templateKey) || t.assistant || t.kind !== 'task') continue;
      await queueJob(this.o.db, this.ctx(), { taskId: t.id });
      queued++;
    }
    return { queued, reason: null };
  }
  /** The assistant may work on this project for this person: the policy is on, their role holds assistant.use there, and it is not confidential. */
  private async assistantOn(projectId: string): Promise<void> {
    await this.assistant.check();
    await this.needWork('assistant.use', projectId);
    const tree = await this.o.projects?.();
    if (tree && isConfidential(tree, projectId)) throw new PermissionDenied('assistant.use', 'this Series is confidential, so the assistant is off on it');
  }
  private async jobToRead(id: string): Promise<AssistantJob> {
    const j = await getJob(this.o.db, this.ctx(), String(id));
    const reach = await this.reach();
    if (!j || (reach && !reach(j.projectId))) throw new Error('That assistant job is not there.');
    await this.needWork('task.read', j.projectId);
    return j;
  }
  /** A job the assistant may work on for this person now (checked on every step, so turning it off or marking a Series confidential stops it). */
  private async jobToRun(id: string): Promise<AssistantJob> {
    const j = await this.jobToRead(id);
    await this.assistantOn(j.projectId);
    return j;
  }

  /**
   * Canon, the series' agreed facts (docs/M4-PLAN.md). A series is the top project of a book's path (a book that has no parent is its own series), and
   * its canon is read by everyone who may read canon on the series or on any book in it. Proposing a change needs canon.propose the same way;
   * approving or rejecting one needs canon.approve on the series itself. Nothing becomes canon except through an approved proposal, and a person
   * with canon.approve who changes canon makes a proposal and approves it in one step (`apply`), so the record reads the same either way.
   */
  readonly canon = {
    /** The series a project belongs to, and its name. */
    seriesOf: async (projectId: string): Promise<{ seriesId: string; name: string }> => {
      const { id, name } = await this.seriesFor(projectId);
      return { seriesId: id, name };
    },
    listEntries: async (f: EntryFilter & { projectId: string }): Promise<CanonEntry[]> => {
      const series = await this.canonSeries(f?.projectId, 'canon.read');
      return listEntries(this.o.db, this.ctx(), { ...f, projectId: series });
    },
    getEntry: async (id: string): Promise<CanonEntry | null> => {
      const e = await getEntry(this.o.db, this.ctx(), id);
      if (!e) return null;
      await this.canonSeries(e.projectId, 'canon.read');
      return e;
    },
    entryVersions: async (id: string): Promise<CanonEntryVersion[]> => {
      const e = await getEntry(this.o.db, this.ctx(), id);
      if (!e) throw new Error('That entry is not there.');
      await this.canonSeries(e.projectId, 'canon.read');
      return entryVersions(this.o.db, this.ctx(), id);
    },
    listFacts: async (f: FactFilter & { projectId: string }): Promise<CanonFact[]> => {
      const series = await this.canonSeries(f?.projectId, 'canon.read');
      return listFacts(this.o.db, this.ctx(), { ...f, projectId: series });
    },
    getFact: async (id: string): Promise<CanonFact | null> => {
      const f = await getFact(this.o.db, this.ctx(), id);
      if (!f) return null;
      await this.canonSeries(f.projectId, 'canon.read');
      return f;
    },
    /** The time of the series' last canon change: what a check made now would be pinned to. */
    stamp: async (projectId: string): Promise<string> => canonStamp(this.o.db, this.ctx(), await this.canonSeries(projectId, 'canon.read')),
    listProposals: async (f: ProposalFilter & { projectId: string }): Promise<CanonProposal[]> => {
      const series = await this.canonSeries(f?.projectId, 'canon.read');
      return listProposals(this.o.db, this.ctx(), { ...f, projectId: series });
    },
    /** Every open proposal in the series this person may approve: what waits on them. */
    waitingForMe: async (): Promise<CanonProposal[]> => {
      const tree = await this.o.projects?.();
      if (!tree) return [];
      const open = await listProposals(this.o.db, this.ctx(), { state: 'open' });
      const out: CanonProposal[] = [];
      for (const p of open) if (await this.holds('canon.approve', p.projectId)) out.push(p);
      return out;
    },
    getProposal: async (id: string): Promise<CanonProposal | null> => {
      const p = await getProposal(this.o.db, this.ctx(), id);
      if (!p) return null;
      await this.canonSeries(p.projectId, 'canon.read');
      return p;
    },
    propose: async (projectId: string, change: unknown): Promise<CanonProposal> => {
      const series = await this.canonSeries(projectId, 'canon.propose');
      return proposeChange(this.o.db, this.ctx(), series, change);
    },
    /** Someone who may approve changes canon: proposed and approved in one step. */
    apply: async (projectId: string, change: unknown): Promise<CanonProposal> => {
      const series = await this.seriesFor(projectId);
      await this.needWork('canon.approve', series.id);
      const p = await proposeChange(this.o.db, this.ctx(), series.id, change);
      return decideProposal(this.o.db, this.ctx(), p.id, { approve: true });
    },
    approve: async (id: string): Promise<CanonProposal> => {
      const p = await this.proposalToDecide(id);
      return decideProposal(this.o.db, this.ctx(), p.id, { approve: true });
    },
    reject: async (id: string, reason: string): Promise<CanonProposal> => {
      const p = await this.proposalToDecide(id);
      return decideProposal(this.o.db, this.ctx(), p.id, { approve: false, reason });
    },
    /** The person who proposed it takes it back, or someone who may approve does. */
    withdraw: async (id: string): Promise<CanonProposal> => {
      const p = await getProposal(this.o.db, this.ctx(), id);
      if (!p) throw new Error('That proposal is not there.');
      await this.canonSeries(p.projectId, 'canon.propose');
      if (p.proposedBy !== this.personId) await this.needWork('canon.approve', p.projectId);
      return withdrawProposal(this.o.db, this.ctx(), id);
    }
  };
  /**
   * Continuity checks: one book's manuscript, at an exact version, read against the series' canon. Starting a check, raising findings and
   * delivering it need canon.propose on the book (and only the person who started it, or someone who may approve canon, raises or delivers).
   * Deciding a finding, closing a check and re-checking a later version need the right to change the manuscript (manuscript.write) on the book, or
   * canon.approve on the series. Every read needs canon.read on the book.
   */
  readonly continuity = {
    start: async (i: { projectId: string; fileId: string; fileVersion?: number }): Promise<ContinuityCheck> => {
      await this.mustReach(i?.projectId, 'canon.read');
      await this.needPropose(i?.projectId);
      const series = await this.seriesFor(i.projectId);
      await this.mustHoldFileIn(i.fileId, i.projectId);
      return startCheck(this.o.db, this.ctx(), { projectId: i.projectId, seriesId: series.id, fileId: i.fileId, ...(i.fileVersion ? { fileVersion: i.fileVersion } : {}) });
    },
    list: async (f: CheckFilter = {}): Promise<ContinuityCheck[]> => {
      await this.needWork('canon.read');
      const reach = await this.reach('canon.read');
      return (await listChecks(this.o.db, this.ctx(), f)).filter((k) => !reach || reach(k.projectId));
    },
    get: async (id: string): Promise<ContinuityCheck | null> => {
      await this.needWork('canon.read');
      const k = await getCheck(this.o.db, this.ctx(), id);
      const reach = await this.reach('canon.read');
      return k && (!reach || reach(k.projectId)) ? k : null;
    },
    findings: async (f: FindingFilter = {}): Promise<ContinuityFinding[]> => {
      await this.needWork('canon.read');
      const reach = await this.reach('canon.read');
      const all = await listFindings(this.o.db, this.ctx(), f);
      if (!reach) return all;
      const ok = new Set((await listChecks(this.o.db, this.ctx(), {})).filter((k) => reach(k.projectId)).map((k) => k.id));
      return all.filter((x) => ok.has(x.checkId));
    },
    counts: async (checkIds: string[]): Promise<Record<string, FindingCounts>> => {
      await this.needWork('canon.read');
      const reach = await this.reach('canon.read');
      const ok = reach ? (await listChecks(this.o.db, this.ctx(), {})).filter((k) => reach(k.projectId)).map((k) => k.id) : checkIds;
      return findingCounts(this.o.db, this.ctx(), checkIds.filter((id) => ok.includes(id)));
    },
    raise: async (checkId: string, items: NewFinding[]): Promise<{ raised: ContinuityFinding[]; skipped: { index: number; why: string }[] }> => {
      await this.finderOf(await this.checkToRead(checkId));
      return raiseFindings(this.o.db, this.ctx(), checkId, items);
    },
    deliver: async (checkId: string): Promise<ContinuityCheck> => {
      await this.finderOf(await this.checkToRead(checkId));
      return deliverCheck(this.o.db, this.ctx(), checkId);
    },
    decide: async (findingId: string, d: FindingDecision): Promise<{ finding: ContinuityFinding; proposal: CanonProposal | null }> => {
      const f = await getFinding(this.o.db, this.ctx(), findingId);
      if (!f) throw new Error('That finding is not there.');
      const k = await this.checkToRead(f.checkId);
      await this.deciderOf(k);
      if (d?.outcome === 'accept_as_canon') await this.needPropose(k.projectId);
      return decideFinding(this.o.db, this.ctx(), findingId, d);
    },
    close: async (checkId: string): Promise<ContinuityCheck> => {
      await this.deciderOf(await this.checkToRead(checkId));
      return closeCheck(this.o.db, this.ctx(), checkId);
    },
    /** A later version of the manuscript, with its text (the records hold none): findings whose passage is gone from it are fixed. */
    verify: async (checkId: string, v: { version: number; text: string }): Promise<{ fixed: ContinuityFinding[]; remaining: ContinuityFinding[] }> => {
      await this.deciderOf(await this.checkToRead(checkId));
      return verifyFindings(this.o.db, this.ctx(), checkId, v);
    }
  };


  /**
   * Assets: art, covers and other design files, governed. Reading needs asset.read on the project; uploading a version as an asset, adding uses,
   * submitting a concept and proposing a replacement need asset.write; commenting needs asset.comment; approving or revoking a version, deciding a
   * replacement and choosing a concept need asset.approve; licences and retiring need asset.manage. Nothing is approved except an exact version.
   */
  readonly assets = {
    list: async (f: AssetFilter = {}): Promise<Asset[]> => {
      await this.needWork('asset.read');
      const reach = await this.reach('asset.read');
      return (await listAssets(this.o.db, this.ctx(), f)).filter((a) => !reach || reach(a.projectId));
    },
    get: async (id: string): Promise<Asset | null> => {
      await this.needWork('asset.read');
      const a = await getAsset(this.o.db, this.ctx(), id);
      const reach = await this.reach('asset.read');
      return a && (!reach || reach(a.projectId)) ? a : null;
    },
    /** The asset a vault file is, if it is one. */
    ofFile: async (fileId: string): Promise<Asset | null> => {
      await this.needWork('asset.read');
      const a = await assetOfFile(this.o.db, this.ctx(), fileId);
      const reach = await this.reach('asset.read');
      return a && (!reach || reach(a.projectId)) ? a : null;
    },
    create: async (i: NewAsset): Promise<Asset> => {
      await this.mustReach(i?.projectId, 'asset.read');
      await this.needWork('asset.write', i?.projectId);
      if (i.licence) await this.needWork('asset.manage', i.projectId);
      await this.mustHoldFileIn(i.fileId, i.projectId);
      return createAsset(this.o.db, this.ctx(), i);
    },
    update: async (id: string, i: { name?: string; channel?: string; licence?: LicenceInput }): Promise<Asset> => {
      const a = await this.assetToRead(id);
      await this.needWork(i?.licence ? 'asset.manage' : 'asset.write', a.projectId);
      return updateAsset(this.o.db, this.ctx(), id, i);
    },
    submit: async (id: string): Promise<Asset> => {
      const a = await this.assetToRead(id);
      await this.needWork('asset.write', a.projectId);
      return submitForReview(this.o.db, this.ctx(), id);
    },
    unretire: async (id: string): Promise<Asset> => {
      const a = await this.assetToRead(id);
      await this.needWork('asset.manage', a.projectId);
      return unretireAsset(this.o.db, this.ctx(), id);
    },
    /** Deleting needs the permission retiring does. */
    delete: async (id: string): Promise<void> => {
      const a = await this.assetToRead(id);
      await this.needWork('asset.manage', a.projectId);
      await setAssetDeleted(this.o.db, this.ctx(), id, true);
    },
    restore: async (id: string): Promise<void> => {
      const a = (await deletedAssets(this.o.db, this.ctx())).find((x) => x.id === id);
      if (!a) throw new WorkError('not-found', 'That asset is not among the deleted ones.');
      await this.needWork('asset.manage', a.projectId);
      await setAssetDeleted(this.o.db, this.ctx(), id, false);
    },
    deleted: async (): Promise<DeletedAsset[]> => {
      await this.needWork('asset.read');
      const reach = await this.reach('asset.read');
      return (await deletedAssets(this.o.db, this.ctx())).filter((a) => !reach || reach(a.projectId));
    },
    retire: async (id: string, reason: string): Promise<Asset> => {
      const a = await this.assetToRead(id);
      await this.needWork('asset.manage', a.projectId);
      return retireAsset(this.o.db, this.ctx(), id, reason);
    },
    approvals: async (id: string): Promise<AssetApproval[]> => {
      const a = await this.assetToRead(id);
      return approvalsOf(this.o.db, this.ctx(), a.id);
    },
    /** The versions that stand approved now. */
    approved: async (id: string): Promise<AssetApproval[]> => {
      const a = await this.assetToRead(id);
      return approvedVersions(await approvalsOf(this.o.db, this.ctx(), a.id));
    },
    approve: async (id: string, version: number, note?: string): Promise<AssetApproval> => {
      const a = await this.assetToRead(id);
      await this.needWork('asset.approve', a.projectId);
      return approveVersion(this.o.db, this.ctx(), id, version, note);
    },
    revoke: async (id: string, version: number, reason: string): Promise<AssetApproval> => {
      const a = await this.assetToRead(id);
      await this.needWork('asset.approve', a.projectId);
      return revokeApproval(this.o.db, this.ctx(), id, version, reason);
    },
    uses: async (id: string): Promise<AssetUse[]> => usesOf(this.o.db, this.ctx(), (await this.assetToRead(id)).id),
    whereUsed: async (id: string): Promise<AssetWhereUsed> => assetWhereUsed(this.o.db, this.ctx(), (await this.assetToRead(id)).id),
    addUse: async (id: string, i: { kind: UseKind; label: string; ref?: string; version?: number | null; note?: string }): Promise<AssetUse> => {
      const a = await this.assetToRead(id);
      await this.needWork('asset.write', a.projectId);
      return addUse(this.o.db, this.ctx(), id, i);
    },
    setUseState: async (useId: string, state: 'current' | 'done'): Promise<AssetUse> => {
      const u = await this.o.db.first<{ assetId: string }>('SELECT asset_id AS assetId FROM asset_use WHERE id = ? AND studio_id = ?', [useId, this.o.studioId]);
      if (!u) throw new Error('That use is not there.');
      const a = await this.assetToRead(u.assetId);
      await this.needWork('asset.write', a.projectId);
      return setUseState(this.o.db, this.ctx(), useId, state);
    },
    replacements: async (id: string): Promise<AssetReplacement[]> => replacementsOf(this.o.db, this.ctx(), (await this.assetToRead(id)).id),
    proposeReplacement: async (id: string, i: { fromVersion: number; toVersion: number; reason: string }): Promise<AssetReplacement> => {
      const a = await this.assetToRead(id);
      await this.needWork('asset.write', a.projectId);
      return proposeReplacement(this.o.db, this.ctx(), id, i);
    },
    decideReplacement: async (id: string, d: { approve: boolean; reason?: string }): Promise<{ replacement: AssetReplacement; needUpdate: AssetUse[] }> => {
      const r = await getReplacement(this.o.db, this.ctx(), id);
      if (!r) throw new Error('That replacement is not there.');
      const a = await this.assetToRead(r.assetId);
      await this.needWork('asset.approve', a.projectId);
      return decideReplacement(this.o.db, this.ctx(), id, d);
    },
    withdrawReplacement: async (id: string): Promise<AssetReplacement> => {
      const r = await getReplacement(this.o.db, this.ctx(), id);
      if (!r) throw new Error('That replacement is not there.');
      const a = await this.assetToRead(r.assetId);
      if (r.proposedBy !== this.personId) await this.needWork('asset.approve', a.projectId);
      else await this.needWork('asset.write', a.projectId);
      return withdrawReplacement(this.o.db, this.ctx(), id);
    },
    concepts: async (briefId: string): Promise<Concept[]> => {
      const b = await this.briefToRead(briefId);
      await this.needWork('asset.read', b.projectId);
      return conceptsOf(this.o.db, this.ctx(), b.id);
    },
    submitConcept: async (i: { briefId: string; briefVersion?: number; fileId: string; fileVersion?: number; note?: string }): Promise<Concept> => {
      const b = await this.briefToRead(i?.briefId);
      await this.needWork('asset.write', b.projectId);
      await this.mustHoldFileIn(i.fileId, b.projectId);
      return submitConcept(this.o.db, this.ctx(), i);
    },
    decideConcept: async (id: string, state: 'shortlisted' | 'rejected', note?: string): Promise<Concept> => {
      const k = await this.conceptToRead(id);
      await this.needWork('asset.approve', k.projectId);
      return decideConcept(this.o.db, this.ctx(), id, state, note);
    },
    chooseConcept: async (id: string): Promise<{ concept: Concept; asset: Asset }> => {
      const k = await this.conceptToRead(id);
      await this.needWork('asset.approve', k.projectId);
      return chooseConcept(this.o.db, this.ctx(), id);
    },
    feedback: async (targetKind: 'asset' | 'concept', targetId: string): Promise<Feedback[]> => {
      if (targetKind === 'asset') await this.assetToRead(targetId);
      else await this.conceptToRead(targetId);
      return feedbackOf(this.o.db, this.ctx(), targetKind, targetId);
    },
    comment: async (i: { targetKind: 'asset' | 'concept'; targetId: string; fileVersion?: number; region?: Region | null; body: string }): Promise<Feedback> => {
      const project = i?.targetKind === 'asset' ? (await this.assetToRead(i.targetId)).projectId : (await this.conceptToRead(i?.targetId)).projectId;
      await this.needWork('asset.comment', project);
      return addFeedback(this.o.db, this.ctx(), i);
    },
    resolveFeedback: async (id: string): Promise<Feedback> => {
      const f = await this.o.db.first<{ projectId: string; by: string }>('SELECT project_id AS projectId, by FROM asset_feedback WHERE id = ? AND studio_id = ?', [id, this.o.studioId]);
      if (!f) throw new Error('That feedback is not there.');
      await this.mustReach(f.projectId, 'asset.read');
      await this.needWork('asset.read', f.projectId);
      if (f.by !== this.personId) await this.needWork('asset.write', f.projectId);
      return resolveFeedback(this.o.db, this.ctx(), id);
    },
    /**
     * What Launch reads: the approved assets of a kind in a project and everything in it (with each one's approved version), and the newest
     * Preflight run of the project's editions, if this person may read it. The two facts a release plan needs, from records.
     */
    readiness: async (projectId: string, kind: AssetKind = 'cover'): Promise<{ assets: ApprovedAsset[]; preflight: PreflightRun | null }> => {
      await this.mustReach(projectId, 'asset.read');
      await this.needWork('asset.read', projectId);
      const ids = await this.subtree(projectId);
      const assets = await approvedAssets(this.o.db, this.ctx(), ids, kind);
      let preflight: PreflightRun | null = null;
      try {
        await this.needWork('preflight.read', projectId);
        preflight = await latestRun(this.o.db, this.ctx(), { projectIds: ids });
      } catch {
        preflight = null;
      }
      return { assets, preflight };
    }
  };

  /**
   * Preflight: graded checks of an EPUB before it is uploaded. The checking happens on the computer that has the file; the service keeps the run
   * and its results. Reading needs preflight.read on the project; recording a run and waiving a result need preflight.run.
   */
  readonly preflight = {
    list: async (f: RunFilter = {}): Promise<PreflightRun[]> => {
      await this.needWork('preflight.read');
      const reach = await this.reach('preflight.read');
      return (await listRuns(this.o.db, this.ctx(), f)).filter((r) => !reach || reach(r.projectId));
    },
    get: async (id: string): Promise<{ run: PreflightRun; results: PreflightResult[] } | null> => {
      await this.needWork('preflight.read');
      const g = await getRun(this.o.db, this.ctx(), id);
      const reach = await this.reach('preflight.read');
      return g && (!reach || reach(g.run.projectId)) ? g : null;
    },
    latest: async (f: { editionId?: string; fileId?: string; projectId?: string }): Promise<PreflightRun | null> => {
      await this.needWork('preflight.read');
      const reach = await this.reach('preflight.read');
      const run = await latestRun(this.o.db, this.ctx(), { ...(f.editionId ? { editionId: f.editionId } : {}), ...(f.fileId ? { fileId: f.fileId } : {}), ...(f.projectId ? { projectIds: await this.subtree(f.projectId) } : {}) });
      return run && (!reach || reach(run.projectId)) ? run : null;
    },
    record: async (i: NewRun): Promise<{ run: PreflightRun; results: PreflightResult[] }> => {
      await this.mustReach(i?.projectId, 'preflight.read');
      await this.needWork('preflight.run', i?.projectId);
      await this.mustHoldFileIn(i.fileId, i.projectId);
      return recordRun(this.o.db, this.ctx(), i);
    },
    /** The Studio's own checks, shipped ones included (put in on first read). Anyone who may read Preflight sees them; changing them needs launch.manage. */
    checks: async (o: { archived?: boolean } = {}): Promise<PreflightCheck[]> => {
      await this.needWork('preflight.read');
      await ensureDefaultPreflightChecks(this.o.db, this.ctx()).catch(() => undefined);
      return listPreflightChecks(this.o.db, this.ctx(), o);
    },
    createPreflightCheck: async (i: NewPreflightCheck): Promise<PreflightCheck> => (await this.needWork('launch.manage'), createPreflightCheck(this.o.db, this.ctx(), i)),
    updatePreflightCheck: async (id: string, patch: Parameters<typeof updatePreflightCheck>[3]): Promise<PreflightCheck> => (await this.needWork('launch.manage'), updatePreflightCheck(this.o.db, this.ctx(), id, patch)),
    archivePreflightCheck: async (id: string): Promise<void> => (await this.needWork('launch.manage'), archivePreflightCheck(this.o.db, this.ctx(), id)),
    waive: async (runId: string, seq: number, reason: string): Promise<{ run: PreflightRun; results: PreflightResult[] }> => {
      const g = await getRun(this.o.db, this.ctx(), runId);
      if (!g) throw new Error('That run is not there.');
      await this.mustReach(g.run.projectId, 'preflight.read');
      await this.needWork('preflight.run', g.run.projectId);
      return waiveResult(this.o.db, this.ctx(), runId, seq, reason);
    }
  };


  /**
   * Release plans and the launch around them. Reading needs launch.read on the book; creating and changing plans, templates, ARC rounds, requests, reviews
   * and decisions needs launch.manage; approving a plan (and applying a change of date to one that was approved) needs launch.approve. Reader names and
   * emails need launch.manage and each read is logged: everyone who may read a plan sees counts. What is outstanding is computed from the other records.
   */
  readonly launch = {
    templates: async (): Promise<ReleaseTemplate[]> => {
      await this.needWork('launch.read');
      await ensureDefaultTemplates(this.o.db, this.ctx()).catch(() => undefined);
      return listTemplates(this.o.db, this.ctx());
    },
    template: async (id: string, version?: number): Promise<ReleaseTemplate | null> => (await this.needWork('launch.read'), getTemplate(this.o.db, this.ctx(), id, version)),
    createTemplate: async (i: { name: string; items: TemplateItem[] }): Promise<ReleaseTemplate> => (await this.needWork('launch.manage'), createTemplate(this.o.db, this.ctx(), i)),
    reviseTemplate: async (id: string, i: { items: TemplateItem[]; name?: string; note?: string; basedOn: number }): Promise<ReleaseTemplate> => (await this.needWork('launch.manage'), reviseTemplate(this.o.db, this.ctx(), id, i)),
    archiveTemplate: async (id: string): Promise<void> => (await this.needWork('launch.manage'), archiveTemplate(this.o.db, this.ctx(), id)),

    plans: async (f: PlanFilter = {}): Promise<ReleasePlan[]> => {
      await this.needWork('launch.read');
      const reach = await this.reach('launch.read');
      return (await listPlans(this.o.db, this.ctx(), f)).filter((p) => !reach || reach(p.projectId));
    },
    /** One plan with every item's status worked out from the records. Whoever may manage launches also has the records' truth ticked onto the tasks. */
    plan: async (id: string): Promise<PlanView | null> => {
      const p = await getPlan(this.o.db, this.ctx(), id);
      if (!p || !(await this.mayReadPlan(p))) return null;
      let facts = await this.planFacts(p);
      if (await this.holds('launch.manage', p.projectId, true)) {
        if ((await syncItems(this.o.db, this.ctx(), id, facts)).length) facts = await this.planFacts(p);
      }
      return planView(this.o.db, this.ctx(), id, facts);
    },
    create: async (i: NewPlan): Promise<{ plan: ReleasePlan; items: PlanItem[] }> => {
      await this.mustReach(i?.projectId, 'launch.read');
      await this.needWork('launch.manage', i?.projectId);
      for (const personId of Object.values(i.assignees ?? {})) if (personId) await this.mustBeAssigned([personId], i.projectId, 'a release plan');
      return createPlan(this.o.db, this.ctx(), i);
    },
    update: async (id: string, patch: { name?: string; targets?: PlanTargets; editionId?: string | null }): Promise<ReleasePlan> => {
      const p = await this.planToManage(id);
      return updatePlan(this.o.db, this.ctx(), p.id, patch);
    },
    assign: async (id: string, key: string, personId: string | null): Promise<void> => {
      const p = await this.planToManage(id);
      if (personId) await this.mustBeAssigned([personId], p.projectId, 'a release item');
      return assignItem(this.o.db, this.ctx(), p.id, key, personId);
    },
    /** Adds an item to a plan that is already made, edits one, or takes one out. Each changes the plan's revision, so an approved plan shows as changed. */
    addItem: async (id: string, i: NewPlanItem): Promise<PlanItem> => {
      const p = await this.planToManage(id);
      if (i?.assigneeId) await this.mustBeAssigned([i.assigneeId], p.projectId, 'a release item');
      return addPlanItem(this.o.db, this.ctx(), p.id, i);
    },
    updateItem: async (id: string, key: string, patch: PlanItemPatch): Promise<PlanItem> => {
      const p = await this.planToManage(id);
      return updatePlanItem(this.o.db, this.ctx(), p.id, key, patch);
    },
    removeItem: async (id: string, key: string): Promise<void> => {
      const p = await this.planToManage(id);
      return removePlanItem(this.o.db, this.ctx(), p.id, key);
    },
    /** Reads a pasted checklist into template items to look over. Nothing is saved. */
    parseChecklist: async (text: string): Promise<ParsedChecklist> => (await this.needWork('launch.read'), parseChecklist(text)),
    /** Ticks a manual item (or reopens it). The person it is assigned to may as well as a manager. */
    mark: async (id: string, key: string, done: boolean): Promise<void> => {
      const p = await getPlan(this.o.db, this.ctx(), id);
      if (!p || !(await this.mayReadPlan(p))) throw new Error('That plan is not there.');
      const it = (await itemsOf(this.o.db, id)).find((x) => x.key === key);
      const task = it ? await getTask(this.o.db, this.ctx(), it.taskId) : null;
      if (!(task && task.assigneeId === this.personId && (await this.holds('task.edit', p.projectId, true))) ) await this.needWork('launch.manage', p.projectId);
      await markItem(this.o.db, this.ctx(), id, key, done);
    },
    approve: async (id: string, revision: string): Promise<ReleasePlan> => {
      const p = await getPlan(this.o.db, this.ctx(), id);
      if (!p || !(await this.mayReadPlan(p))) throw new Error('That plan is not there.');
      await this.needWork('launch.approve', p.projectId);
      return approvePlan(this.o.db, this.ctx(), id, revision, await this.pairsOf(id));
    },
    doubles: async (projectId: string): Promise<DoubledStep[]> => doubledSteps(this.o.db, this.ctx(), projectId),
    mergeDouble: async (planId: string, itemId: string): Promise<void> => {
      const p = await this.planToManage(planId);
      return mergeDoubledStep(this.o.db, this.ctx(), p.projectId, itemId);
    },
    goLive: async (id: string): Promise<ReleasePlan> => {
      const p = await this.planToManage(id);
      return goLive(this.o.db, this.ctx(), p.id, await this.pairsOf(id));
    },
    cancel: async (id: string, reason: string): Promise<ReleasePlan> => {
      const p = await this.planToManage(id);
      return cancelPlan(this.o.db, this.ctx(), p.id, reason);
    },
    dates: async (id: string): Promise<DateProposalRecord[]> => {
      const p = await getPlan(this.o.db, this.ctx(), id);
      if (!p || !(await this.mayReadPlan(p))) return [];
      return dateProposalsOf(this.o.db, this.ctx(), id);
    },
    proposeDate: async (id: string, newDate: string, reason?: string): Promise<DateProposalRecord> => {
      const p = await this.planToManage(id);
      return proposeDate(this.o.db, this.ctx(), p.id, newDate, reason);
    },
    applyDate: async (proposalId: string): Promise<{ proposal: DateProposalRecord; plan: ReleasePlan }> => {
      const d = await getDateProposal(this.o.db, this.ctx(), proposalId);
      const p = d ? await getPlan(this.o.db, this.ctx(), d.planId) : null;
      if (!d || !p || !(await this.mayReadPlan(p))) throw new Error('That change of date is not there.');
      await this.needWork(p.state === 'approved' ? 'launch.approve' : 'launch.manage', p.projectId);
      const done = await applyDateProposal(this.o.db, this.ctx(), proposalId);
      // the Book's production plan and its other release plans follow
      await followReleaseDate(this.o.db, this.ctx(), done.plan.projectId, done.plan.releaseDate, done.proposal.changes.map((c) => c.taskId));
      return done;
    },
    rejectDate: async (proposalId: string, reason: string): Promise<DateProposalRecord> => {
      const d = await getDateProposal(this.o.db, this.ctx(), proposalId);
      const p = d ? await getPlan(this.o.db, this.ctx(), d.planId) : null;
      if (!d || !p || !(await this.mayReadPlan(p))) throw new Error('That change of date is not there.');
      await this.needWork('launch.manage', p.projectId);
      return rejectDateProposal(this.o.db, this.ctx(), proposalId, reason);
    },

    // ---- campaign asset requests --------------------------------------------------------------------------------------------
    requests: async (f: RequestFilter = {}): Promise<RequestView[]> => {
      await this.needWork('launch.read');
      const reach = await this.reach('launch.read');
      const all = (await listRequests(this.o.db, this.ctx(), f)).filter((q) => !reach || reach(q.projectId));
      return Promise.all(all.map((q) => requestView(this.o.db, this.ctx(), q)));
    },
    request: async (id: string): Promise<RequestView | null> => {
      const q = await getRequest(this.o.db, this.ctx(), id);
      if (!q) return null;
      await this.needWork('launch.read', q.projectId);
      await this.mustReach(q.projectId, 'launch.read');
      return requestView(this.o.db, this.ctx(), q);
    },
    ask: async (i: NewRequest): Promise<AssetRequest> => {
      await this.mustReach(i?.projectId, 'launch.read');
      await this.needWork('launch.manage', i?.projectId);
      if (i.assigneeId) await this.mustBeAssigned([i.assigneeId], i.projectId, 'a request');
      const q = await createRequest(this.o.db, this.ctx(), i);
      if (i.planId) {
        const plan = await getPlan(this.o.db, this.ctx(), i.planId);
        const slot = plan ? (await itemsOf(this.o.db, plan.id)).find((x) => x.requirement.kind === 'asset_request' && !(x.requirement as { requestId?: string }).requestId) : undefined;
        if (slot) await linkItemRequest(this.o.db, this.ctx(), plan!.id, slot.key, q.id);
      }
      return q;
    },
    /** An asset's version offered against a request. `info` is what the file's header says (the app measured it); a file that does not meet the spec is refused. */
    deliver: async (id: string, d: { assetId: string; version: number; info: ImageInfo }): Promise<AssetRequest> => {
      const q = await getRequest(this.o.db, this.ctx(), id);
      if (!q) throw new Error('That request is not there.');
      await this.mustReach(q.projectId, 'launch.read');
      await this.needWork('asset.write', q.projectId);
      const out = await deliverRequest(this.o.db, this.ctx(), id, d);
      await syncRequest(this.o.db, this.ctx(), id).catch(() => false);
      return out;
    },
    cancelRequest: async (id: string, reason: string): Promise<AssetRequest> => {
      const q = await getRequest(this.o.db, this.ctx(), id);
      if (!q) throw new Error('That request is not there.');
      await this.mustReach(q.projectId, 'launch.read');
      await this.needWork('launch.manage', q.projectId);
      return cancelRequest(this.o.db, this.ctx(), id, reason);
    },

    // ---- ARC ---------------------------------------------------------------------------------------------------------------------
    campaigns: async (planId: string): Promise<(ArcCampaign & { counts: ArcCounts })[]> => {
      const p = await getPlan(this.o.db, this.ctx(), planId);
      if (!p || !(await this.mayReadPlan(p))) return [];
      return Promise.all((await listCampaigns(this.o.db, this.ctx(), { planId })).map(async (k) => ({ ...k, counts: await countsOf(this.o.db, this.ctx(), k.id) })));
    },
    createCampaign: async (i: Parameters<typeof createCampaign>[2]): Promise<ArcCampaign> => {
      const p = await this.planToManage(i?.planId);
      return createCampaign(this.o.db, this.ctx(), { ...i, planId: p.id });
    },
    reportReviews: async (campaignId: string, n: number): Promise<ArcCampaign> => (await this.campaignToManage(campaignId), reportReviews(this.o.db, this.ctx(), campaignId, n)),
    closeCampaign: async (campaignId: string): Promise<ArcCampaign> => (await this.campaignToManage(campaignId), closeCampaign(this.o.db, this.ctx(), campaignId)),
    /** The details of the people in a round: only for those who manage launches, and logged. */
    readers: async (campaignId: string): Promise<ArcReader[]> => (await this.campaignToManage(campaignId), readersOf(this.o.db, this.ctx(), campaignId)),
    addReader: async (campaignId: string, i: Parameters<typeof addReader>[3]): Promise<ArcReader> => (await this.campaignToManage(campaignId), addReader(this.o.db, this.ctx(), campaignId, i)),
    setReader: async (readerId: string, state: ReaderState, o?: { reviewUrl?: string | null; at?: string }): Promise<ArcReader> => {
      await this.campaignToManage(await this.campaignOfReader(readerId));
      return setReaderState(this.o.db, this.ctx(), readerId, state, o);
    },
    eraseReader: async (readerId: string): Promise<void> => (await this.campaignToManage(await this.campaignOfReader(readerId)), eraseReader(this.o.db, this.ctx(), readerId)),
    /** What the studio reports against what the figures measure. */
    crossCheck: async (campaignId: string): Promise<ReviewCrossCheck> => {
      const k = await getCampaign(this.o.db, this.ctx(), campaignId);
      const p = k ? await getPlan(this.o.db, this.ctx(), k.planId) : null;
      if (!k || !p || !(await this.mayReadPlan(p))) throw new Error('That campaign is not there.');
      return reviewCrossCheck(this.o.db, this.ctx(), campaignId, await this.asinOfPlan(p), this.ctx().now);
    },

    // ---- the review --------------------------------------------------------------------------------------------------------------
    review: async (planId: string): Promise<LaunchReview | null> => {
      const p = await getPlan(this.o.db, this.ctx(), planId);
      if (!p || !(await this.mayReadPlan(p))) return null;
      return getReview(this.o.db, this.ctx(), planId);
    },
    openReview: async (planId: string): Promise<LaunchReview> => {
      const p = await this.planToManage(planId);
      return openReview(this.o.db, this.ctx(), p.id, await this.asinOfPlan(p), this.ctx().now.slice(0, 10));
    },
    refreshReview: async (planId: string): Promise<LaunchReview> => {
      const p = await this.planToManage(planId);
      return refreshReview(this.o.db, this.ctx(), p.id, await this.asinOfPlan(p), this.ctx().now.slice(0, 10));
    },
    writeReview: async (planId: string, i: { worked?: string; didNot?: string; next?: string }): Promise<LaunchReview> => (await this.planToManage(planId), writeReview(this.o.db, this.ctx(), planId, i)),
    finishReview: async (planId: string): Promise<LaunchReview> => (await this.planToManage(planId), finishReview(this.o.db, this.ctx(), planId))
  };

  /**
   * Market in the Studio: figures published from a computer's library, the comps a brief was written against, saved reports, and the history of changes to a
   * book's cover, blurb, keywords and price with the figures around each. Reading needs market.read; publishing and saving reports needs market.capture;
   * pinning comps to a brief and recording a change needs launch.manage.
   */
  readonly marketing = {
    publish: async (figures: NewFigure[]): Promise<{ added: number; skipped: number }> => (await this.needWork('market.capture'), publishFigures(this.o.db, this.ctx(), figures)),
    figures: async (f: { asin: string; from?: string; to?: string; limit?: number }): Promise<MarketFigure[]> => (await this.needWork('market.read'), listFigures(this.o.db, this.ctx(), f)),
    latest: async (asin: string): Promise<MarketFigure | null> => (await this.needWork('market.read'), latestFigure(this.o.db, this.ctx(), asin)),
    compSets: async (f: { projectIds?: string[] } = {}): Promise<CompSet[]> => {
      await this.needWork('market.read');
      const reach = await this.reach('market.read');
      return (await listCompSets(this.o.db, this.ctx(), f)).filter((s) => !reach || reach(s.projectId));
    },
    createCompSet: async (i: { projectId: string; name: string; asins: string[]; note?: string }): Promise<CompSet> => {
      await this.mustReach(i?.projectId, 'market.read');
      await this.needWork('launch.manage', i?.projectId);
      return createCompSet(this.o.db, this.ctx(), i);
    },
    /** Names the comps of a marketing brief at one of its versions, pinning the newest figure of each as of now. */
    pinComps: async (briefId: string, version: number, comps: { asin: string; role?: CompRole; note?: string }[]): Promise<void> => {
      const b = await this.briefToRead(briefId);
      await this.needWork('launch.manage', b.projectId);
      return pinBriefComps(this.o.db, this.ctx(), briefId, version, comps);
    },
    briefComps: async (briefId: string, version: number): Promise<BriefComp[]> => {
      const b = await this.briefToRead(briefId);
      await this.needWork('market.read', b.projectId);
      return briefComps(this.o.db, this.ctx(), briefId, version, this.ctx().now.slice(0, 10));
    },
    reports: async (f: { projectIds?: string[]; kind?: ReportKind } = {}): Promise<Omit<MarketReport, 'payload'>[]> => {
      await this.needWork('market.read');
      const reach = await this.reach('market.read');
      return (await listReports(this.o.db, this.ctx(), f)).filter((r) => !reach || reach(r.projectId));
    },
    report: async (id: string): Promise<MarketReport | null> => {
      await this.needWork('market.read');
      const r = await getReport(this.o.db, this.ctx(), id);
      const reach = await this.reach('market.read');
      return r && (!reach || reach(r.projectId)) ? r : null;
    },
    saveReport: async (i: { projectId: string; kind: ReportKind; title: string; asOf: string; payload: unknown }): Promise<MarketReport> => {
      await this.mustReach(i?.projectId, 'market.read');
      await this.needWork('market.capture', i?.projectId);
      return saveReport(this.o.db, this.ctx(), i);
    },
    decisions: async (f: { editionId?: string; editionIds?: string[] } = {}): Promise<MarketDecision[]> => (await this.needWork('market.read'), listMarketDecisions(this.o.db, this.ctx(), f)),
    decide: async (i: { editionId: string; asin?: string | null; kind: MarketDecisionKind; from?: string; to?: string; reason: string; assetId?: string | null; briefId?: string | null; projectId?: string | null; decidedAt?: string }): Promise<MarketDecision> => {
      await this.needWork('launch.manage', i?.projectId ?? undefined);
      return recordMarketDecision(this.o.db, this.ctx(), i);
    },
    window: async (decisionId: string, days = 30): Promise<DecisionWindow> => (await this.needWork('market.read'), decisionWindow(this.o.db, this.ctx(), decisionId, days))
  };

  /**
   * The Studio's security policy (docs/PERMISSIONS.md §5). Anyone in the Studio may read it (the app needs the stale check-out warning and the
   * assistant switch); changing it needs studio.settings, and every change leaves an audit row.
   */
  readonly policy = {
    get: async (): Promise<StudioPolicy> => getPolicy(this.o.db, this.o.studioId),
    set: async (change: PolicyChange): Promise<StudioPolicy> => {
      await this.need('studio.settings');
      return setPolicy(this.o.db, { studioId: this.o.studioId, actor: this.personId, now: this.stamp(), change });
    }
  };

  /**
   * What the books earned, for the people who wrote them. The publisher's Cadrel publishes each book's months (needs royalties.manage); reading
   * is by book. Everyone who may manage royalties, and the roles that read them and edit the catalogue (Admin, Director), read every book; anyone
   * else with royalties.read (an Author) reads the books they are credited on as author or co-author, and only those. Every read is logged.
   */
  readonly finance = {
    publish: async (input: { asin: string; title?: string; months: PublishedMonth[] }): Promise<{ asin: string; months: number }> => {
      await this.need('royalties.manage');
      return publishBookFinance(this.o.db, this.ctx(), input);
    },
    /** The books this person may see figures for, with the months published for each. */
    books: async (): Promise<BookFinanceSummary[]> => {
      const asins = await this.financeBooks();
      return listBookFinance(this.o.db, this.o.studioId, asins);
    },
    /** Every published month of one book (oldest first), if this person may see that book. */
    book: async (asin: string): Promise<PublishedMonth[]> => {
      const a = String(asin ?? '').trim().toUpperCase();
      const asins = await this.financeBooks();
      if (asins && !asins.includes(a)) throw new PermissionDenied('royalties.read', 'you may see the figures of the books you wrote');
      await this.o.db.run('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)', [this.stamp(), this.personId, 'read.royalties', a, '{}']);
      return bookFinanceMonths(this.o.db, this.o.studioId, a);
    }
  };

  /**
   * What each print edition laid out as after Write exported it (final pages, trim, paper, bleed, ISBN), for the Cover Designer and Launch.
   * Publishing needs format.export (the person who made the files); reading needs asset.read (the people who design the cover).
   */
  readonly editionSpecs = {
    publish: async (inputs: EditionSpecInput[]): Promise<{ published: number }> => {
      await this.need('format.export');
      return publishEditionSpecs(this.o.db, this.ctx(), inputs);
    },
    list: async (filter: { bookKey?: string; isbn?: string } = {}): Promise<EditionSpec[]> => {
      await this.need('asset.read');
      return listEditionSpecs(this.o.db, this.o.studioId, filter);
    }
  };

  /** The Studio's dictionary: everyone who works in it reads it, and anyone who may work on tasks adds to it. */
  readonly words = {
    list: async (): Promise<StudioWord[]> => {
      await this.needWork('task.read');
      return listWords(this.o.db, this.ctx());
    },
    add: async (word: string, scopeId?: string): Promise<void> => {
      await this.needWork('task.edit');
      await addWord(this.o.db, this.ctx(), word, scopeId);
    },
    remove: async (word: string, scopeId?: string): Promise<void> => {
      await this.needWork('task.edit');
      await removeWord(this.o.db, this.ctx(), word, scopeId);
    }
  };

  /** The books whose figures this person may see: null for every book, else the ASINs of the books they wrote. */
  private async financeBooks(): Promise<string[] | null> {
    if (await this.can('royalties.manage')) return null;
    await this.need('royalties.read');
    if (await this.can('catalogue.edit')) return null;
    return ownedAsins(this.o.db, this.o.studioId, this.personId);
  }

  /** A read of business data: needs business.read, and leaves a row in the audit log saying who looked at what. */
  private async seen(what: string, subject?: Subject): Promise<void> {
    await this.need('business.read');
    if (AUDITED_READS.has('business.read')) {
      await this.o.db.run('INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)', [this.stamp(), this.personId, 'read.business', subject ? `${subject.kind}:${subject.id}` : '*', JSON.stringify({ what })]);
    }
  }

  /**
   * Tasks, deadlines, approvals and decisions. Reading needs task.read. A task can be made and changed by someone with task.edit for work that is
   * theirs (assigned to them, or not yet to anyone when they make it); handing work to someone else needs task.assign; task.manage reaches
   * everything. An approval is requested by anyone with task.edit and answered only by the people it names (no capability makes you one of
   * them); it is withdrawn by whoever asked, or by task.manage. Decisions are recorded with task.edit and can never be changed or removed.
   * Projects live in the project tree, so the caller checks a project exists and expands a project to its subprojects.
   */
  /** Whether this person holds a capability on a project (a role given there or above it counts), or, with no project, anywhere at all. */
  async canOn(capability: string, projectId?: string | null): Promise<boolean> {
    try {
      await this.needWork(capability, projectId);
      return true;
    } catch (e) {
      if (e instanceof PermissionDenied) return false;
      throw e;
    }
  }

  /** Whether this person holds a capability at the studio (no project) or on one project (a role given there or above it counts). Without a project tree it is the studio. */
  async canAt(capability: string, projectId?: string | null): Promise<boolean> {
    const tree = projectId ? await this.o.projects?.() : null;
    const path = tree && projectId ? this.projectPath(tree, projectId) : this.studioPath();
    return explain(await this.context(), capability, { path }).allowed;
  }

  /**
   * `canAt` for many files at once: the project tree and the permission context are loaded once, and each (capability, project) is decided once.
   * Calling `canAt` per file read the tree from the database and rebuilt the context every time, which made listing a vault of a few hundred
   * files exceed the Worker's CPU limit. The answer is as of the moment this is called.
   */
  async checkerAt(): Promise<(capability: string, projectId?: string | null) => boolean> {
    const tree = (await this.o.projects?.()) ?? null;
    const ctx = await this.context();
    const decided = new Map<string, boolean>();
    return (capability, projectId) => {
      const key = `${capability}\u0000${projectId ?? ''}`;
      let allowed = decided.get(key);
      if (allowed === undefined) {
        const path = tree && projectId ? this.projectPath(tree, projectId) : this.studioPath();
        allowed = explain(ctx, capability, { path }).allowed;
        decided.set(key, allowed);
      }
      return allowed;
    };
  }

  // ---- canon: which series, and who may ----------------------------------------------------------------------------------

  /** The series a project belongs to: the top project of its path, or the project itself if it has no parent. */
  private async seriesFor(projectId: string): Promise<{ id: string; name: string }> {
    const tree = await this.o.projects?.();
    if (!tree) throw new Error('Canon needs the Studio’s projects, and they are not available here.');
    const p = typeof projectId === 'string' ? getProject(tree, projectId) : null;
    if (!p) throw new Error('There is no such project.');
    const root = ancestorsOf(tree, p.id)[0] ?? p;
    return { id: root.id, name: root.name };
  }
  /** Whether this person holds a capability on the series, or (for what a book's people may do) on any project in it. */
  private async holds(capability: string, seriesId: string, viaBook = false): Promise<boolean> {
    const tree = await this.o.projects?.();
    if (!tree || (await this.visibleProjects(tree)).all) {
      try {
        await this.need(capability);
        return true;
      } catch {
        return false;
      }
    }
    const ctx = await this.context();
    const ids = viaBook ? subtreeIds(tree, seriesId) : [seriesId];
    return ids.some((id) => explain(ctx, capability, { path: this.projectPath(tree, id) }).allowed);
  }
  /** Resolves a project to its series and checks the person may read or propose canon there (on the series, or on any book in it). */
  private async canonSeries(projectId: string, capability: 'canon.read' | 'canon.propose'): Promise<string> {
    const series = await this.seriesFor(projectId);
    // whoever may approve canon may of course propose it
    if (!(await this.holds(capability, series.id, true)) && !(capability === 'canon.propose' && (await this.holds('canon.approve', series.id)))) {
      const d = explain(await this.context(), capability, { path: [{ kind: 'studio', id: this.o.studioId }] });
      throw new PermissionDenied(capability, d.reason);
    }
    return series.id;
  }
  /** canon.propose on a project, or canon.approve (whoever approves canon may also propose and run checks). */
  private async needPropose(projectId: string): Promise<void> {
    try {
      await this.needWork('canon.propose', projectId);
    } catch (e) {
      if (!(e instanceof PermissionDenied)) throw e;
      await this.needWork('canon.approve', projectId);
    }
  }
  private async proposalToDecide(id: string): Promise<CanonProposal> {
    const p = await getProposal(this.o.db, this.ctx(), id);
    if (!p) throw new Error('That proposal is not there.');
    await this.canonSeries(p.projectId, 'canon.read');
    await this.needWork('canon.approve', p.projectId);
    return p;
  }
  private async checkToRead(id: string): Promise<ContinuityCheck> {
    await this.needWork('canon.read');
    const k = await getCheck(this.o.db, this.ctx(), id);
    const reach = await this.reach('canon.read');
    if (!k || (reach && !reach(k.projectId))) throw new Error('That check is not there.');
    return k;
  }
  /** Whoever started a check raises its findings and delivers it; someone who may approve canon can do so for them. */
  private async finderOf(k: ContinuityCheck): Promise<void> {
    if (k.runBy === this.personId) return this.needPropose(k.projectId);
    await this.needWork('canon.approve', k.seriesId);
  }
  /** The people who may change the manuscript decide what is wrong with it; so may whoever approves canon. */
  private async deciderOf(k: ContinuityCheck): Promise<void> {
    try {
      await this.needWork('manuscript.write', k.projectId);
    } catch (e) {
      if (!(e instanceof PermissionDenied)) throw e;
      await this.needWork('canon.approve', k.seriesId);
    }
  }
  /** A manuscript file checked is one of the book's own (its data card names a project in the book), when the card names one at all. */
  private async mustHoldFileIn(fileId: string, projectId: string): Promise<void> {
    const tree = await this.o.projects?.();
    const card = await this.o.db.first<{ projectId: string | null }>('SELECT project_id AS projectId FROM file_card WHERE file_id = ?', [fileId]);
    if (tree && card?.projectId && !subtreeIds(tree, projectId).includes(card.projectId)) throw new Error('That file belongs to another book.');
  }

  /** The path to a project in the permission check: the studio, the projects above it, and it. */
  private projectPath(tree: ProjectTree, projectId: string): ScopeRef[] {
    return [...this.studioPath(), ...ancestorsOf(tree, projectId).map((p) => ({ kind: 'project' as const, id: p.id })), { kind: 'project', id: projectId }];
  }
  /**
   * The check for a task, sign-off or decision. A role given on a project holds there, not at the whole studio, so the capability is looked for on
   * the project the record is on; for a list (no project in particular) it is enough to hold it anywhere. Whoever sees every project is checked
   * at the studio, as before. Without a project tree to go by it is always the studio.
   */
  private async needWork(capability: string, projectId?: string | null): Promise<void> {
    const { ev } = await this.access();
    if (!ev) return this.need(capability);
    const d = ev.work(capability, projectId);
    if (!d.allowed) throw new PermissionDenied(capability, d.reason);
  }
  /**
   * Which projects' records this person may reach with `capability`: those they are assigned to and hold it on. Null when everything is theirs
   * (they see every project, or there is no tree to go by). A project shown to them only as the container of a Book they are on is not theirs.
   */
  private async reach(capability = 'task.read'): Promise<((projectId: string | null | undefined) => boolean) | null> {
    const { tree, v, ctx, ev } = await this.access();
    if (!tree || !v || !ctx || !ev || v.all) return null;
    let ok = this.reached.get(capability);
    if (!ok) {
      ok = new Set([...v.assigned].filter((id) => ev.canAt(capability, id)));
      this.reached.set(capability, ok);
    }
    const mine = ok;
    return (projectId) => !!projectId && mine.has(projectId);
  }
  /**
   * Who this person is and which projects they can see, worked out once for this `StudioAs` (one request on the Worker, one operation on a
   * computer) however many checks the request makes, and again only after a change to who may do what. Without it a page asking for ten things
   * rebuilt the permission context and checked every project ten times over.
   */
  private kept: Promise<{ tree: ProjectTree | null; v: ProjectVisibility | null; ctx: PermissionContext | null; ev: AccessEvaluator | null }> | null = null;
  private reached = new Map<string, Set<string>>();
  private access(): NonNullable<StudioAs['kept']> {
    return (this.kept ??= (async () => {
      const tree = (await this.o.projects?.()) ?? null;
      if (!tree) return { tree: null, v: null, ctx: null, ev: null };
      const ctx = await this.context();
      const ev = new AccessEvaluator({ context: () => ctx, tree, studioId: this.o.studioId });
      return { tree, v: ev.visible(), ctx, ev };
    })());
  }
  /** A change to roles, assignments or anything not a plain read may change what this person may do: the next check starts over. */
  private forgetAccess(): void {
    this.kept = null;
    this.reached.clear();
  }
  private async mustReach(projectId: string | null | undefined, capability = 'task.read'): Promise<void> {
    const reach = await this.reach(capability);
    if (reach && !reach(projectId)) throw new Error('There is no such project.');
  }
  /** Whether `personId` is assigned to the project (so work may be given to them): by a role on it or above it, or by holding every project. */
  private async assignedTo(personId: string, projectId: string): Promise<boolean> {
    const tree = await this.o.projects?.();
    if (!tree) return true;
    const v = await new StudioAs(this.o, personId).visibleProjects(tree);
    return v.all || v.assigned.has(projectId);
  }
  private async mustBeAssigned(personIds: (string | null | undefined)[], projectId: string, what: string): Promise<void> {
    for (const id of personIds) {
      if (!id || (await this.assignedTo(id, projectId))) continue;
      const who = (await getPerson(this.o.db, this.ctx(), id).catch(() => null))?.name ?? 'That person';
      throw new Error(`${who} is not assigned to this project, so ${what} cannot go to them. Give them a role on the project first (on its page, under People).`);
    }
  }
  /** The active people work on this project may be given to: those assigned to it (and the Owner and Admin, who hold every project). */
  private async assignable(projectId: string): Promise<{ id: string; name: string }[]> {
    const people = await listPeople(this.o.db, this.ctx());
    const tree = await this.o.projects?.();
    if (!tree) return people.map((p) => ({ id: p.id, name: p.name }));
    // who holds what is read once and checked for each person, not rebuilt for each of them
    const assignments = await this.o.access.assignments();
    const roles = new Map((await this.o.access.roles()).map((r) => [r.id, r]));
    const now = this.stamp();
    const out: { id: string; name: string }[] = [];
    for (const p of people) {
      const actor: Actor = { personId: p.id, teamIds: (await this.o.access.teams?.(p.id)) ?? [] };
      const v = projectVisibility(tree, { actor, assignments, roles, now }, this.o.studioId);
      if (v.all || v.assigned.has(projectId)) out.push({ id: p.id, name: p.name });
    }
    return out;
  }

  readonly work = {
    tasks: async (f?: TaskFilter): Promise<TaskRecord[]> => {
      await this.needWork('task.read');
      const reach = await this.reach();
      return (await listTasks(this.o.db, this.ctx(), f)).filter((t) => !reach || reach(t.projectId));
    },
    task: async (id: string): Promise<TaskRecord | null> => {
      await this.needWork('task.read');
      const t = await getTask(this.o.db, this.ctx(), id);
      const reach = await this.reach();
      return t && (!reach || reach(t.projectId)) ? t : null;
    },
    openTaskCount: async (projectIds: string[]): Promise<number> => {
      await this.needWork('task.read');
      const reach = await this.reach();
      return openTaskCount(this.o.db, this.ctx(), reach ? projectIds.filter((p) => reach(p)) : projectIds);
    },
    createTask: async (i: NewTask): Promise<TaskRecord> => {
      await this.mustReach(i?.projectId, 'task.read');
      const others = [i?.assigneeId, i?.reviewerId].some((p) => p && p !== this.personId);
      await this.needWork(others ? 'task.assign' : 'task.edit', i?.projectId);
      await this.mustBeAssigned([i?.assigneeId, i?.reviewerId], i.projectId, 'a task');
      return createTask(this.o.db, this.ctx(), i);
    },
    updateTask: async (id: string, patch: TaskPatch): Promise<TaskRecord> => {
      const t = await this.mineToChange(id);
      if (patch?.assigneeId !== undefined && (patch.assigneeId || null) !== t.assigneeId) {
        if (patch.assigneeId !== this.personId) await this.needWork('task.assign', t.projectId);
        await this.mustBeAssigned([patch.assigneeId], t.projectId, 'a task');
      }
      if (patch?.reviewerId !== undefined && (patch.reviewerId || null) !== t.reviewerId && patch.reviewerId) {
        if (patch.reviewerId !== this.personId) await this.needWork('task.assign', t.projectId);
        await this.mustBeAssigned([patch.reviewerId], t.projectId, 'a task');
      }
      // Giving the task to someone while the assistant has it takes it back from the assistant.
      if (patch?.assigneeId !== undefined && t.assistant && t.assistant.status !== 'submitted') await cancelJob(this.o.db, this.ctx(), t.assistant.jobId);
      return updateTask(this.o.db, this.ctx(), id, patch);
    },
    /**
     * Moves a task between the Board's columns. Whoever may change the task may; so may its reviewer while it is In review (to pass it to Done,
     * or send it back), which is how a review is answered.
     */
    setStatus: async (id: string, status: TaskStatus): Promise<TaskRecord> => {
      const t = await this.taskToRead(id);
      const reviewing = t.status === 'in_review' && t.reviewerId === this.personId && ['done', 'in_progress', 'todo'].includes(status);
      if (!reviewing) await this.mineToChange(id);
      const r = await setTaskStatus(this.o.db, this.ctx(), id, status);
      // A task closed by hand is no longer the assistant's business.
      if (r.state !== 'open' && t.assistant) await cancelJob(this.o.db, this.ctx(), t.assistant.jobId);
      return r.state !== 'open' && t.assistant ? (await getTask(this.o.db, this.ctx(), id))! : r;
    },
    /** What the task panel shows beside the task: comments, checklist, watchers and what has happened to it. Anyone who sees the task. */
    detail: async (id: string): Promise<{ comments: TaskComment[]; checklist: CheckItem[]; watchers: string[]; activity: TaskActivity[] }> => {
      await this.taskToRead(id);
      const [comments, checklist, watchers, activity] = await Promise.all([listComments(this.o.db, this.ctx(), id), listChecklist(this.o.db, id), listWatchers(this.o.db, id), taskActivity(this.o.db, id)]);
      return { comments, checklist, watchers, activity };
    },
    /** Checklist progress for many tasks, for the Board's cards. Tasks this person cannot see are left out. */
    checklists: async (ids: string[]): Promise<Record<string, { done: number; total: number }>> => {
      await this.needWork('task.read');
      const reach = await this.reach();
      const tasks = await Promise.all((Array.isArray(ids) ? ids : []).slice(0, 2000).map((x) => getTask(this.o.db, this.ctx(), x)));
      return checklistCounts(this.o.db, tasks.filter((t): t is TaskRecord => !!t && (!reach || reach(t.projectId))).map((t) => t.id));
    },
    /** Anyone who sees a task can comment on it, and mention people in it. */
    comment: async (i: { taskId: string; body: string; parentId?: string | null }): Promise<TaskComment> => (await this.taskToRead(i?.taskId), addComment(this.o.db, this.ctx(), i)),
    /** Only the comment's author may change it; its author or task.manage may remove it. */
    editComment: async (id: string, body: string): Promise<TaskComment> => {
      const a = await commentAuthor(this.o.db, this.ctx(), id);
      if (!a) throw new Error('That comment is not there.');
      await this.taskToRead(a.taskId);
      if (a.authorId !== this.personId) throw new PermissionDenied('task.comment', 'only its author can change a comment');
      return editComment(this.o.db, this.ctx(), id, body);
    },
    deleteComment: async (id: string): Promise<void> => {
      const a = await commentAuthor(this.o.db, this.ctx(), id);
      if (!a) return;
      const t = await this.taskToRead(a.taskId);
      if (a.authorId !== this.personId) await this.needWork('task.manage', t.projectId);
      return deleteComment(this.o.db, this.ctx(), id);
    },
    addCheck: async (taskId: string, text: string): Promise<CheckItem> => (await this.mineToChange(taskId), addCheckItem(this.o.db, this.ctx(), taskId, text)),
    setCheck: async (id: string, patch: { text?: string; done?: boolean }): Promise<CheckItem> => {
      const taskId = await checkItemTask(this.o.db, id);
      if (!taskId) throw new Error('That checklist item is not there.');
      await this.mineToChange(taskId);
      return setCheckItem(this.o.db, this.ctx(), id, patch);
    },
    removeCheck: async (id: string): Promise<void> => {
      const taskId = await checkItemTask(this.o.db, id);
      if (!taskId) return;
      await this.mineToChange(taskId);
      return removeCheckItem(this.o.db, this.ctx(), id);
    },
    /** Watching is for oneself, on any task one can see. */
    watch: async (taskId: string, on: boolean): Promise<string[]> => (await this.taskToRead(taskId), setWatching(this.o.db, this.ctx(), taskId, this.personId, !!on)),
    /** One's own notifications. Nobody reads anyone else's. */
    notifications: async (f?: { unread?: boolean; limit?: number }): Promise<NotificationRecord[]> => listNotifications(this.o.db, this.ctx(), this.personId, f ?? {}),
    unreadCount: async (): Promise<number> => unreadCount(this.o.db, this.ctx(), this.personId),
    // ---- the production template (docs/OVERHAUL-PLAN.md section 5) -------------------------------------------------------------
    /** The Studio's production template: its newest version, or `version` (a plan's), or the shipped default. Anyone who sees tasks reads it. */
    productionTemplate: async (version?: number | null): Promise<ProductionTemplate> => {
      await this.needWork('task.read');
      return getProductionTemplate(this.o.db, this.ctx(), typeof version === 'number' ? version : undefined);
    },
    productionVersions: async (): Promise<{ version: number; name: string; createdAt: string; createdBy: string }[]> => {
      await this.needWork('task.read');
      return listProductionVersions(this.o.db, this.ctx());
    },
    /** Saves an edited template as a new version. Needs workflow.design, as the workflows it replaces did. */
    saveProductionTemplate: async (i: { name?: string; body: unknown; basedOn: number }): Promise<ProductionTemplate> => {
      await this.need('workflow.design');
      return saveProductionTemplate(this.o.db, this.ctx(), i);
    },
    /** Which template version each project was planned from and its target date: for the projects given, those this person can see. */
    plans: async (projectIds: string[]): Promise<ProjectPlan[]> => {
      await this.needWork('task.read');
      const reach = await this.reach();
      return listProjectPlans(this.o.db, this.ctx(), (Array.isArray(projectIds) ? projectIds : []).filter((p) => typeof p === 'string' && (!reach || reach(p))));
    },
    /** The tasks planning would make, without making them: the phases that already have tasks are left out. */
    previewPlan: async (i: { fit?: boolean; projectId: string; level: PlanLevel; target?: string | null }): Promise<PlannedTask[]> => {
      await this.mustReach(i?.projectId);
      await this.needWork('task.read', i.projectId);
      const plan = await getProjectPlan(this.o.db, this.ctx(), i.projectId);
      const template = await getProductionTemplate(this.o.db, this.ctx(), plan?.templateVersion);
      const tasks = await listTasks(this.o.db, this.ctx(), { projectId: i.projectId, state: 'any' });
      const level = i.level === 'series' ? 'series' : 'book';
      return layoutPlan(template, level, { target: level === 'book' ? cleanDate(i.target ?? plan?.targetDate, 'The release date') : null, today: this.stamp().slice(0, 10), skipPhases: phasesWithTasks(tasks), fit: !!i.fit });
    },
    /**
     * Plans a Series or Book from the template. Needs task.manage there (a Series Lead or above), and task.assign is part of that; everyone it
     * names must be assigned to the project.
     */
    planProject: async (i: { fit?: boolean; projectId: string; level: PlanLevel; target?: string | null; assignee?: string | null; assignees?: Partial<Record<TaskTrack, string | null>>; assistantKeys?: string[] }): Promise<{ plan: ProjectPlan; created: number; assistant: { queued: number; reason: string | null } }> => {
      await this.mustReach(i?.projectId);
      await this.needWork('task.manage', i.projectId);
      await this.mustBeAssigned([i.assignee, ...Object.values(i.assignees ?? {})], i.projectId, 'a task');
      const r = await planProject(this.o.db, this.ctx(), i);
      return { ...r, assistant: await this.giveAssistant(i.projectId, Array.isArray(i.assistantKeys) ? i.assistantKeys.map(String) : []) };
    },
    /**
     * Gives the assistant the planned tasks it can do, by template key ("Assistant can do it"): each starts as soon as it waits on nothing, and comes
     * back In review to the person who planned it. What the assistant may not do here is left as planned, and the reason is returned.
     */
    giveAssistant: async (projectId: string, keys: string[]): Promise<{ queued: number; reason: string | null }> => {
      await this.mustReach(projectId);
      await this.needWork('task.manage', projectId);
      return this.giveAssistant(projectId, Array.isArray(keys) ? keys.map(String) : []);
    },
    /**
     * Closes the project's planned tasks whose rule the records now meet. The Studio's own records (briefs, the series bible, editorial passes,
     * continuity, covers, Preflight, sign-offs, release plans) are read here; what lives on the computer (the manuscript, its outline and words, the
     * Market links in the project tree) comes with the call. Anyone who works on the project (task.edit there) may ask.
     */
    syncProduction: async (projectId: string, local?: Partial<Pick<ProductionFacts, 'hasManuscript' | 'hasOutline' | 'words' | 'goalWords' | 'marketLinks' | 'comps' | 'docs' | 'exports' | 'sheets'>>): Promise<{ taskId: string; title: string; reason: string }[]> => {
      await this.mustReach(projectId);
      await this.needWork('task.edit', projectId);
      return closeMetTasks(this.o.db, this.ctx(), projectId, await this.productionFacts(projectId, local ?? {}));
    },
    /** Where a Series or Book stands: its plan, phases, the phase it is in, its next action, and how many days it has slipped. */
    production: async (projectId: string, level: PlanLevel): Promise<ProductionView> => {
      await this.mustReach(projectId);
      await this.needWork('task.read', projectId);
      const plan = await getProjectPlan(this.o.db, this.ctx(), projectId);
      const template = await getProductionTemplate(this.o.db, this.ctx(), plan?.templateVersion);
      const lv = plan?.level ?? (level === 'series' ? 'series' : 'book');
      const phases = lv === 'series' ? template.seriesPhases : template.bookPhases;
      const tasks = await listTasks(this.o.db, this.ctx(), { projectId, state: 'any' });
      const required = new Set(template.tasks.filter((t) => t.required).map((t) => t.key));
      const today = this.stamp().slice(0, 10);
      const view = derivePhase(phases, tasks, required);
      const stage = plan && lv === 'book' ? stageForPhase(template, view) : null;
      return { plan, level: lv, phases, view, slipDays: slipDays(tasks, today), today, templateVersion: template.version, tasks: tasks.filter((t) => t.state !== 'cancelled' && !t.parentId), stage };
    },
    /** The re-plan a new release date would make (or, with no date, the date the slip makes necessary). Nothing changes until it is applied. */
    proposeReplan: async (projectId: string, to?: string | null): Promise<ReplanProposal> => {
      await this.mustReach(projectId);
      await this.needWork('task.read', projectId);
      const plan = await getProjectPlan(this.o.db, this.ctx(), projectId);
      if (!plan?.targetDate) throw new WorkError('invalid', 'This Book has no release date to move yet.');
      const tasks = await listTasks(this.o.db, this.ctx(), { projectId, state: 'any' });
      return proposeReplan(tasks, plan.targetDate, to || addDays(plan.targetDate, slipDays(tasks, this.stamp().slice(0, 10))));
    },
    applyReplan: async (projectId: string, proposal: ReplanProposal): Promise<ProjectPlan> => {
      await this.mustReach(projectId);
      await this.needWork('task.manage', projectId);
      const moved = await applyReplan(this.o.db, this.ctx(), projectId, proposal);
      if (moved.targetDate) await followReleaseDate(this.o.db, this.ctx(), projectId, moved.targetDate, proposal.changes.map((c) => c.taskId));
      return moved;
    },
    markRead: async (ids?: string[] | null): Promise<void> => markNotificationsRead(this.o.db, this.ctx(), this.personId, Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : null),
    setState: async (id: string, state: TaskState): Promise<TaskRecord> => (await this.mineToChange(id), setTaskState(this.o.db, this.ctx(), id, state)),
    addDependency: async (id: string, dependsOnId: string): Promise<TaskRecord> => (await this.mineToChange(id), addDependency(this.o.db, this.ctx(), id, dependsOnId)),
    removeDependency: async (id: string, dependsOnId: string): Promise<TaskRecord> => (await this.mineToChange(id), removeDependency(this.o.db, this.ctx(), id, dependsOnId)),
    /** The people a task or sign-off on this project may be given to. */
    assignable: async (projectId: string): Promise<{ id: string; name: string }[]> => {
      await this.mustReach(projectId);
      await this.needWork('task.read', projectId);
      return this.assignable(projectId);
    },

    approvals: async (f?: { projectId?: string; projectIds?: string[]; approverId?: string; state?: ApprovalState | 'any' }): Promise<ApprovalRecord[]> => {
      await this.needWork('task.read');
      const reach = await this.reach();
      return (await listApprovals(this.o.db, this.ctx(), f)).filter((a) => !reach || reach(a.projectId));
    },
    /** The sign-offs waiting for this person's answer. */
    waitingForMe: async (): Promise<ApprovalRecord[]> => {
      await this.needWork('task.read');
      const reach = await this.reach();
      return (await approvalsWaitingFor(this.o.db, this.ctx(), this.personId)).filter((a) => !reach || reach(a.projectId));
    },
    /** What a workflow gate sees of editorial passes on these projects (a project and its subprojects). Needs task.read, like the other gate facts. */
    editorialFacts: async (projectIds: string[]): Promise<EditorialFacts> => {
      await this.needWork('task.read');
      const reach = await this.reach();
      return editorialFacts(this.o.db, this.ctx(), reach ? projectIds.filter((p) => reach(p)) : projectIds);
    },
    /** What a workflow gate sees of continuity checks on these projects (a project and its subprojects). Needs task.read, like the other gate facts. */
    continuityFacts: async (projectIds: string[]): Promise<ContinuityFacts> => {
      await this.needWork('task.read');
      const reach = await this.reach();
      return continuityFacts(this.o.db, this.ctx(), reach ? projectIds.filter((p) => reach(p)) : projectIds);
    },
    /** What a workflow gate sees of approved covers and Preflight runs on these projects (a project and its subprojects). Needs task.read, like the other gate facts. */
    artFacts: async (projectIds: string[]): Promise<ArtFacts> => {
      await this.needWork('task.read');
      const reach = await this.reach();
      return artFacts(this.o.db, this.ctx(), reach ? projectIds.filter((p) => reach(p)) : projectIds);
    },
    /** What a workflow gate sees of release plans on these projects: how many required items are late or blocked. Needs task.read, like the other gate facts. */
    launchFacts: async (projectIds: string[]): Promise<LaunchGateFacts> => {
      await this.needWork('task.read');
      const reach = await this.reach();
      const ids = reach ? projectIds.filter((p) => reach(p)) : projectIds;
      const views: PlanView[] = [];
      for (const p of await listPlans(this.o.db, this.ctx(), { projectIds: ids })) {
        const v = await planView(this.o.db, this.ctx(), p.id, await this.planFacts(p));
        if (v) views.push(v);
      }
      return launchFactsOf(views);
    },
    approvedLabels: async (projectId: string): Promise<string[]> => (await this.mustReach(projectId), await this.needWork('task.read', projectId), approvedLabels(this.o.db, this.ctx(), projectId)),
    requestApproval: async (i: NewApproval): Promise<ApprovalRecord> => {
      await this.mustReach(i?.projectId);
      await this.needWork('task.edit', i?.projectId);
      await this.mustBeAssigned(i?.approverIds ?? [], i.projectId, 'a sign-off');
      return requestApproval(this.o.db, this.ctx(), i);
    },
    respond: async (id: string, response: 'approved' | 'rejected', reason?: string): Promise<ApprovalRecord> => {
      const a = await getApproval(this.o.db, this.ctx(), id);
      if (a) await this.mustReach(a.projectId);
      await this.needWork('task.read', a?.projectId);
      return respondToApproval(this.o.db, this.ctx(), id, response, reason);
    },
    withdraw: async (id: string): Promise<ApprovalRecord> => {
      const a = await getApproval(this.o.db, this.ctx(), id);
      if (a) await this.mustReach(a.projectId);
      await this.needWork('task.read', a?.projectId);
      if (a && a.requestedBy !== this.personId) await this.needWork('task.manage', a.projectId);
      return withdrawApproval(this.o.db, this.ctx(), id);
    },

    decisions: async (f?: { projectId?: string; projectIds?: string[]; current?: boolean }): Promise<DecisionRecord[]> => {
      await this.needWork('task.read');
      const reach = await this.reach();
      return (await listDecisions(this.o.db, this.ctx(), f)).filter((d) => !reach || !d.projectId || reach(d.projectId));
    },
    decision: async (id: string): Promise<DecisionRecord | null> => {
      await this.needWork('task.read');
      const d = await getDecision(this.o.db, this.ctx(), id);
      const reach = await this.reach();
      return d && (!reach || !d.projectId || reach(d.projectId)) ? d : null;
    },
    record: async (i: Parameters<typeof recordDecision>[2]): Promise<DecisionRecord> => {
      if (i?.projectId) await this.mustReach(i.projectId);
      await this.needWork('task.edit', i?.projectId);
      return recordDecision(this.o.db, this.ctx(), i);
    }
  };

  /**
   * Briefs for a manuscript and for an edit. A manuscript brief is read with task.read and written with task.edit (the author and the people
   * running the book); an edit brief is read with edit.read and written with edit.assign (whoever assigns the editors). Both only on projects
   * this person can reach. A brief is never overwritten: a revision is a new version, and the one before stays readable.
   */
  readonly briefs = {
    list: async (f: BriefFilter = {}): Promise<BriefRecord[]> => {
      const all = await listBriefs(this.o.db, this.ctx(), f);
      const out: BriefRecord[] = [];
      for (const b of all) if (await this.mayReadBrief(b)) out.push(b);
      return out;
    },
    get: async (id: string): Promise<BriefRecord | null> => {
      const b = await getBrief(this.o.db, this.ctx(), id);
      return b && (await this.mayReadBrief(b)) ? b : null;
    },
    versions: async (id: string): Promise<BriefVersion[]> => {
      const b = await this.briefToRead(id);
      return briefVersions(this.o.db, this.ctx(), b.id);
    },
    create: async (i: NewBrief): Promise<BriefRecord> => {
      const cap = BRIEF_WRITE[i?.kind as BriefKind] ?? 'task.edit';
      await this.mustReach(i?.projectId, BRIEF_READ[i?.kind as BriefKind] ?? 'task.read');
      await this.needWork(cap, i.projectId);
      return createBrief(this.o.db, this.ctx(), i);
    },
    revise: async (id: string, i: { body: string; note?: string; title?: string; basedOn: number }): Promise<BriefRecord> => {
      const b = await this.briefToRead(id);
      await this.needWork(BRIEF_WRITE[b.kind], b.projectId);
      return reviseBrief(this.o.db, this.ctx(), id, i);
    }
  };
  /**
   * Editorial passes. Reading needs edit.read; planning a pass and choosing or changing its editor needs edit.assign (the editor must be
   * assigned to the project); starting and delivering needs edit.run, and only the pass's own editor may unless the person also holds
   * edit.assign; the author's answer needs edit.respond; closing a pass needs edit.approve; calling one off needs edit.assign.
   */
  readonly passes = {
    list: async (f: PassFilter = {}): Promise<PassRecord[]> => {
      await this.needWork('edit.read');
      const reach = await this.reach('edit.read');
      return (await listPasses(this.o.db, this.ctx(), f)).filter((p) => !reach || reach(p.projectId));
    },
    get: async (id: string): Promise<PassRecord | null> => {
      await this.needWork('edit.read');
      const p = await getPass(this.o.db, this.ctx(), id);
      const reach = await this.reach('edit.read');
      return p && (!reach || reach(p.projectId)) ? p : null;
    },
    create: async (i: NewPass): Promise<PassRecord> => {
      await this.mustReach(i?.projectId, 'edit.read');
      await this.needWork('edit.assign', i.projectId);
      await this.mustBeAssigned([i.editorId], i.projectId, 'an editorial pass');
      return createPass(this.o.db, this.ctx(), i);
    },
    assign: async (id: string, editorId: string): Promise<PassRecord> => {
      const p = await this.passToRead(id);
      await this.needWork('edit.assign', p.projectId);
      await this.mustBeAssigned([editorId], p.projectId, 'an editorial pass');
      return assignEditor(this.o.db, this.ctx(), id, editorId);
    },
    start: async (id: string): Promise<PassRecord> => this.movePassAs(id, 'in_progress'),
    deliver: async (id: string): Promise<PassRecord> => this.movePassAs(id, 'delivered'),
    respond: async (id: string): Promise<PassRecord> => this.movePassAs(id, 'responded'),
    close: async (id: string): Promise<PassRecord> => this.movePassAs(id, 'closed'),
    cancel: async (id: string): Promise<PassRecord> => this.movePassAs(id, 'cancelled')
  };
  /**
   * Queries, comments and suggestions inside a pass. Reading needs edit.read. Raising, resolving and withdrawing are the pass's editor's (edit.run;
   * someone with edit.assign may do it for them); the author's answer needs edit.respond. Only items of passes on projects this person can reach.
   */
  readonly queries = {
    list: async (f: QueryFilter = {}): Promise<QueryRecord[]> => {
      await this.needWork('edit.read');
      const reach = await this.reach('edit.read');
      const all = await listQueries(this.o.db, this.ctx(), f);
      if (!reach) return all;
      const ok = new Set((await listPasses(this.o.db, this.ctx(), { state: 'any' })).filter((p) => reach(p.projectId)).map((p) => p.id));
      return all.filter((q) => ok.has(q.passId));
    },
    counts: async (passIds: string[]): Promise<Record<string, QueryCounts>> => {
      await this.needWork('edit.read');
      const reach = await this.reach('edit.read');
      const ok = reach ? (await listPasses(this.o.db, this.ctx(), { state: 'any' })).filter((p) => reach(p.projectId)).map((p) => p.id) : passIds;
      return queryCounts(this.o.db, this.ctx(), passIds.filter((id) => ok.includes(id)));
    },
    raise: async (passId: string, items: NewQuery[]): Promise<QueryRecord[]> => {
      await this.editorOf(await this.passToRead(passId));
      return raiseQueries(this.o.db, this.ctx(), passId, items);
    },
    /** Cadrel Write's notes as items in this pass. Notes without a usable anchor are counted, not raised. */
    importNotes: async (passId: string, notes: Parameters<typeof queriesFromNotes>[0]): Promise<{ raised: QueryRecord[]; skipped: number }> => {
      await this.editorOf(await this.passToRead(passId));
      const { items, skipped } = queriesFromNotes(notes);
      return { raised: items.length ? await raiseQueries(this.o.db, this.ctx(), passId, items) : [], skipped };
    },
    /** The author accepts, rejects or defers an item (edit.respond). A deferral makes a task for the revisit and everything is entered in the decision ledger. */
    decide: async (id: string, i: NewEditDecision): Promise<EditDecisionRecord> => {
      const q = await this.queryToRead(id);
      await this.needWork('edit.respond', (await this.passToRead(q.passId)).projectId);
      return decideQuery(this.o.db, this.ctx(), id, i);
    },
    /** The decisions on a pass's items: the ones standing now, or with `history` every change of mind. */
    decisions: async (f: EditDecisionFilter = {}): Promise<EditDecisionRecord[]> => {
      await this.needWork('edit.read');
      const reach = await this.reach('edit.read');
      const all = await listEditDecisions(this.o.db, this.ctx(), f);
      if (!reach) return all;
      const ok = new Set((await listPasses(this.o.db, this.ctx(), { state: 'any' })).filter((p) => reach(p.projectId)).map((p) => p.id));
      const qs = new Map((await listQueries(this.o.db, this.ctx())).map((q) => [q.id, q.passId]));
      return all.filter((d) => ok.has(qs.get(d.queryId) ?? ''));
    },
    /**
     * Checks the changes the author accepted against the text of a later version (the pass's editor, edit.run). The caller supplies that text;
     * the records hold none. Replaces any earlier check against the same version.
     */
    verify: async (passId: string, input: { revisedVersion: number; revisedText: string }): Promise<VerificationRecord[]> => {
      await this.editorOf(await this.passToRead(passId));
      return verifyPass(this.o.db, this.ctx(), passId, input);
    },
    /** The last check of a pass (or of one revised version). */
    verification: async (passId: string, revisedVersion?: number): Promise<VerificationRecord[]> => {
      await this.passToRead(passId);
      return listVerification(this.o.db, this.ctx(), { passId, revisedVersion });
    },
    answer: async (id: string, response: string): Promise<QueryRecord> => {
      const q = await this.queryToRead(id);
      await this.needWork('edit.respond', (await this.passToRead(q.passId)).projectId);
      return answerQuery(this.o.db, this.ctx(), id, response);
    },
    resolve: async (id: string): Promise<QueryRecord> => {
      const q = await this.queryToRead(id);
      await this.editorOf(await this.passToRead(q.passId));
      return resolveQuery(this.o.db, this.ctx(), id);
    },
    withdraw: async (id: string): Promise<QueryRecord> => {
      const q = await this.queryToRead(id);
      await this.editorOf(await this.passToRead(q.passId));
      return withdrawQuery(this.o.db, this.ctx(), id);
    }
  };
  /** The pass's own editor with edit.run, or anyone with edit.run and edit.assign. */
  private async editorOf(p: PassRecord): Promise<void> {
    await this.needWork('edit.run', p.projectId);
    if (p.editorId !== this.personId) await this.needWork('edit.assign', p.projectId);
  }
  private async queryToRead(id: string): Promise<QueryRecord> {
    await this.needWork('edit.read');
    const q = await getQuery(this.o.db, this.ctx(), id);
    if (!q) throw new Error('That item is not there.');
    await this.passToRead(q.passId); // throws if its pass is not there for this person
    return q;
  }
  private async passToRead(id: string): Promise<PassRecord> {
    await this.needWork('edit.read');
    const p = await getPass(this.o.db, this.ctx(), id);
    const reach = await this.reach('edit.read');
    if (!p || (reach && !reach(p.projectId))) throw new Error('That pass is not there.');
    return p;
  }
  private async movePassAs(id: string, to: PassState): Promise<PassRecord> {
    const p = await this.passToRead(id);
    if (to === 'in_progress' || to === 'delivered') {
      await this.editorOf(p);
    } else await this.needWork(to === 'responded' ? 'edit.respond' : to === 'closed' ? 'edit.approve' : 'edit.assign', p.projectId);
    return movePass(this.o.db, this.ctx(), id, to);
  }

  private async mayReadPlan(p: ReleasePlan): Promise<boolean> {
    try {
      await this.mustReach(p.projectId, 'launch.read');
      await this.needWork('launch.read', p.projectId);
      return true;
    } catch {
      return false;
    }
  }
  private async planToManage(id: string): Promise<ReleasePlan> {
    const p = await getPlan(this.o.db, this.ctx(), id);
    if (!p || !(await this.mayReadPlan(p))) throw new Error('That plan is not there.');
    await this.needWork('launch.manage', p.projectId);
    return p;
  }
  private async campaignToManage(id: string): Promise<ArcCampaign> {
    const k = await getCampaign(this.o.db, this.ctx(), id);
    if (!k) throw new Error('That campaign is not there.');
    await this.planToManage(k.planId);
    return k;
  }
  private async campaignOfReader(readerId: string): Promise<string> {
    const r = await this.o.db.first<{ campaignId: string }>('SELECT campaign_id AS campaignId FROM arc_reader WHERE id = ? AND studio_id = ?', [readerId, this.o.studioId]);
    if (!r) throw new Error('That reader is not there.');
    return r.campaignId;
  }
  private async pairsOf(planId: string) {
    return Promise.all((await itemsOf(this.o.db, planId)).map(async (item) => ({ item, task: (await getTask(this.o.db, this.ctx(), item.taskId))! })));
  }
  private async asinOfPlan(p: ReleasePlan): Promise<string | null> {
    if (!p.editionId) return null;
    for (const b of await listBooks(this.o.db, this.ctx(), {})) {
      const e = b.editions.find((x) => x.id === p.editionId);
      if (e) return e.asin;
    }
    return null;
  }
  /** What the records say, for judging a plan's items: the cover, Preflight, sign-offs, requests, briefs and ARC readers of the book and what is under it. */
  private async planFacts(p: ReleasePlan): Promise<PlanFacts> {
    const tree = await this.o.projects?.();
    const ids = tree ? subtreeIds(tree, p.projectId) : [p.projectId];
    const c = this.ctx();
    const [covers, art, approvals, briefs, sent, items] = await Promise.all([
      approvedAssets(this.o.db, c, ids, 'cover'),
      artFacts(this.o.db, c, ids),
      approvedLabels(this.o.db, c, p.projectId),
      Promise.all(['launch', 'campaign'].map((k) => listBriefs(this.o.db, c, { projectIds: ids, kind: k as BriefKind }))),
      arcSent(this.o.db, c, p.id),
      itemsOf(this.o.db, p.id)
    ]);
    const requestIds = items.flatMap((i) => (i.requirement.kind === 'asset_request' && i.requirement.requestId ? [i.requirement.requestId] : []));
    return {
      today: c.now.slice(0, 10),
      cover: { approved: covers.length > 0, licenceExpired: covers.some((x) => x.licenceExpired) },
      preflight: { checked: art.checked, openErrors: art.openErrors },
      approvals,
      requests: await requestFacts(this.o.db, c, requestIds),
      briefs: [...new Set(briefs.flat().map((b) => b.kind))],
      arcSent: sent
    };
  }

  private async assetToRead(id: string): Promise<Asset> {
    const a = await getAsset(this.o.db, this.ctx(), id);
    if (a) {
      try {
        await this.mustReach(a.projectId, 'asset.read');
        await this.needWork('asset.read', a.projectId);
        return a;
      } catch {
        /* falls through: it is not there for this person */
      }
    }
    throw new Error('That asset is not there.');
  }
  private async conceptToRead(id: string): Promise<Concept> {
    const k = await getConcept(this.o.db, this.ctx(), id);
    if (k) {
      try {
        await this.mustReach(k.projectId, 'asset.read');
        await this.needWork('asset.read', k.projectId);
        return k;
      } catch {
        /* falls through */
      }
    }
    throw new Error('That concept is not there.');
  }
  private async subtree(projectId: string): Promise<string[]> {
    const tree = await this.o.projects?.();
    return tree ? subtreeIds(tree, projectId) : [projectId];
  }

  private async mayReadBrief(b: BriefRecord): Promise<boolean> {
    try {
      await this.mustReach(b.projectId, BRIEF_READ[b.kind]);
      await this.needWork(BRIEF_READ[b.kind], b.projectId);
      return true;
    } catch {
      return false;
    }
  }
  private async briefToRead(id: string): Promise<BriefRecord> {
    const b = await getBrief(this.o.db, this.ctx(), id);
    if (!b || !(await this.mayReadBrief(b))) throw new Error('That brief is not there.');
    return b;
  }

  /** A task this person may see (task.read where it is), or "not there". */
  /** What the production rules read about a project: the Studio's records here, and what the computer sent. */
  private async productionFacts(projectId: string, local: Partial<ProductionFacts>): Promise<ProductionFacts> {
    const db = this.o.db;
    const c = this.ctx();
    const tree = await this.o.projects?.();
    const ids = tree && getProject(tree, projectId) ? subtreeIds(tree, projectId) : [projectId];
    const series = tree && getProject(tree, projectId) ? (await this.seriesFor(projectId)).id : projectId;
    const [briefs, entries, edit, cont, art, approvals, plans] = await Promise.all([
      listBriefs(db, c, { projectId }), listEntries(db, c, { projectId: series }), editorialFacts(db, c, ids), continuityFacts(db, c, ids), artFacts(db, c, ids),
      approvedLabels(db, c, projectId), listPlans(db, c, { projectIds: ids, state: 'any' })
    ]);
    const canon: Record<string, number> = {};
    for (const e of entries) canon[e.kind] = (canon[e.kind] ?? 0) + 1;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
    const strings = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length <= 40))].slice(0, 40) : []);
    return {
      ...NO_PRODUCTION_FACTS,
      briefs: [...new Set(briefs.map((b) => b.kind))],
      canon,
      hasManuscript: local.hasManuscript === true,
      hasOutline: local.hasOutline === true,
      words: num(local.words),
      goalWords: num(local.goalWords) || null,
      marketLinks: num(local.marketLinks),
      comps: num(local.comps),
      sheets: { character: num(local.sheets?.character), place: num(local.sheets?.place) },
      docs: strings(local.docs),
      exports: strings(local.exports),
      passesClosed: edit.closed,
      continuity: { checked: cont.checked, openHigh: cont.openHigh },
      approvedCovers: art.approvedCovers,
      preflight: { checked: art.checked, openErrors: art.openErrors },
      approvals,
      releasePlans: { live: plans.filter((p) => p.state === 'draft' || p.state === 'approved' || p.state === 'live').length, reviewed: plans.filter((p) => p.state === 'reviewed').length }
    };
  }

  private async taskToRead(id: string): Promise<TaskRecord> {
    await this.needWork('task.read');
    const t = await getTask(this.o.db, this.ctx(), id);
    const reach = await this.reach();
    if (!t || (reach && !reach(t.projectId))) throw new Error('That task is not there.');
    await this.needWork('task.read', t.projectId);
    return t;
  }

  /** A task this person may change: any task for task.manage, else one assigned to them with task.edit. */
  private async mineToChange(id: string): Promise<TaskRecord> {
    const t = await getTask(this.o.db, this.ctx(), id);
    if (!t) throw new Error('That task is not there.');
    const reach = await this.reach();
    if (reach && !reach(t.projectId)) throw new Error('That task is not there.');
    await this.needWork('task.edit', t.projectId);
    if (t.assigneeId !== this.personId) await this.needWork('task.manage', t.projectId);
    return t;
  }

  /**
   * The workflow builder and the stage moves. Reading workflows needs task.read (anyone who sees tasks sees where work can go); building
   * needs workflow.design; moving a project needs project.stage, a move its workflow has, every gate condition met, and (if the gate names
   * roles) one of those roles held at the studio. Projects live in the project tree, so what a gate sees of a project (`facts`) and how many
   * projects use a workflow (`usage`) are passed in by the caller that holds the tree.
   */
  /**
   * Reading workflows needs task.read held anywhere, the way tasks are read (needWork), not at the whole Studio: a role given on one series (an
   * Author) does not hold there, and the app lists workflows to build every page's scope, so refusing it left that person's pages loading forever.
   */
  readonly workflows = {
    list: async (): Promise<WorkflowRecord[]> => (await this.needWork('task.read'), listWorkflows(this.o.db, this.ctx())),
    /** The workflow a new project (or a new subproject) starts in. */
    defaultFor: async (level: ProjectLevel): Promise<WorkflowRecord | null> => (await this.needWork('task.read'), defaultWorkflow(this.o.db, this.ctx(), level)),
    create: async (i: Parameters<typeof createWorkflow>[2]): Promise<WorkflowRecord> => (await this.need('workflow.design'), createWorkflow(this.o.db, this.ctx(), i)),
    save: async (id: string, draft: WorkflowDraft, usage?: WorkflowUsage): Promise<WorkflowRecord> => (await this.need('workflow.design'), saveWorkflow(this.o.db, this.ctx(), id, draft, usage)),
    setDefault: async (id: string, levels?: ProjectLevel[]): Promise<WorkflowRecord> => (await this.need('workflow.design'), setDefaultWorkflow(this.o.db, this.ctx(), id, levels)),
    delete: async (id: string, usage?: WorkflowUsage): Promise<void> => (await this.need('workflow.design'), deleteWorkflow(this.o.db, this.ctx(), id, usage)),

    /** Where a project in `current` can go, and for each move whether it is open to this person now and what is in the way. */
    stageOptions: async (workflowId: string, current: string | null, facts: ProjectFacts): Promise<{ workflow: WorkflowRecord; current: Stage | null; options: StageOption[] }> => {
      await this.needWork('task.read');
      const workflow = (await listWorkflows(this.o.db, this.ctx())).find((w) => w.id === workflowId);
      if (!workflow) throw new Error('That workflow is not there.');
      return { workflow, ...stageOptions(workflow, current, facts, await this.holdsRole()) };
    },
    /** Checks that this person may move a project from one stage to another (throws with every reason if not). The caller then changes the tree. */
    allowMove: async (workflowId: string, from: string | null, to: string, facts: ProjectFacts): Promise<void> => {
      await this.need('project.stage');
      const workflow = (await listWorkflows(this.o.db, this.ctx())).find((w) => w.id === workflowId);
      if (!workflow) throw new Error('That workflow is not there.');
      checkMove(workflow, from, to, facts, await this.holdsRole());
    }
  };
}
export { decodeError, decodeValue, encodeError, encodeValue, type WireError } from './wire';
