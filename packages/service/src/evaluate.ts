/**
 * Who may do what, decided in one place. The Studio's server runs it for every request, and the app runs the same code against a snapshot of the
 * person's own access (`MyAccess`) so it does not have to ask the server "may I?" again and again. The server still checks every call it is
 * sent: what the app decides here only shapes what it offers (a greyed button, a page that is not listed), never what is allowed.
 */
import {
  ancestorsOf, can, explain, projectVisibility, visibleTree,
  type Assignment, type Decision, type PermissionContext, type ProjectTree, type ProjectVisibility, type Resource, type Role, type ScopeRef
} from '@cadrel/kernel';

/** One person's access to a Studio: only what applies to them, which is all they need to be told. */
export interface MyAccess {
  personId: string;
  studioId: string;
  teamIds: string[];
  /** The assignments that apply to this person (their own and their teams'), including ones that have ended: the clock decides. */
  assignments: Assignment[];
  /** The roles those assignments give. */
  roles: Role[];
  /** The projects this person can see, with their ancestors; null where the Studio has no tree to go by. */
  tree: ProjectTree | null;
}

export class AccessEvaluator {
  /** `now` is read at each decision, so an assignment that ends while the app is open stops applying without a new snapshot. */
  constructor(private readonly o: { context: () => PermissionContext; tree: ProjectTree | null; studioId: string }) {}

  /** From a snapshot of one person's access. */
  static of(a: MyAccess, now: () => string = () => new Date().toISOString()): AccessEvaluator {
    const roles = new Map(a.roles.map((r) => [r.id, r]));
    return new AccessEvaluator({ context: () => ({ actor: { personId: a.personId, teamIds: a.teamIds }, assignments: a.assignments, roles, now: now() }), tree: a.tree, studioId: a.studioId });
  }

  private studio(): Resource {
    return { path: [{ kind: 'studio', id: this.o.studioId }] };
  }
  private path(projectId: string): ScopeRef[] {
    const tree = this.o.tree;
    return [...this.studio().path, ...(tree ? ancestorsOf(tree, projectId) : []).map((p) => ({ kind: 'project' as const, id: p.id })), { kind: 'project', id: projectId }];
  }

  /** The projects this person can see in `tree` (the Studio's own tree when none is given). */
  visible(tree: ProjectTree | null = this.o.tree): ProjectVisibility | null {
    return tree ? projectVisibility(tree, this.o.context(), this.o.studioId) : null;
  }
  explain(capability: string): Decision {
    return explain(this.o.context(), capability, this.studio());
  }
  can(capability: string): boolean {
    return can(this.o.context(), capability, this.studio());
  }
  /** Whether a capability is held at a project (a role given there or above it counts), or at the studio with none. */
  canAt(capability: string, projectId?: string | null): boolean {
    return explain(this.o.context(), capability, projectId && this.o.tree ? { path: this.path(projectId) } : this.studio()).allowed;
  }
  /**
   * The check for tasks, sign-offs, decisions and the other records that hang off a project. A role given on a project holds there, not at the
   * whole studio, so the capability is looked for on the project; for a list (no project in particular) it is enough to hold it anywhere.
   * Whoever sees every project is checked at the studio. Without a tree to go by it is always the studio.
   */
  work(capability: string, projectId?: string | null): Decision {
    const ctx = this.o.context();
    const v = this.visible();
    if (!this.o.tree || !v || v.all) return explain(ctx, capability, this.studio());
    if (projectId) return explain(ctx, capability, { path: this.path(projectId) });
    const held = ctx.assignments.filter((a) => {
      if (a.expiresAt && a.expiresAt <= ctx.now) return false;
      const mine = (a.subject.kind === 'person' && a.subject.id === ctx.actor.personId) || (a.subject.kind === 'team' && ctx.actor.teamIds.includes(a.subject.id));
      const role = ctx.roles.get(a.roleId);
      return mine && !!role && (role.all === true || role.capabilities.includes(capability));
    });
    return held.length
      ? { allowed: true, grants: [], reason: `held through ${held.length} assignment${held.length === 1 ? '' : 's'}` }
      : { allowed: false, why: 'no-assignment', reason: `no active role grants ${capability} here` };
  }
  canOn(capability: string, projectId?: string | null): boolean {
    return this.work(capability, projectId).allowed;
  }
}

/** What to tell a person about their own access: the part of the Studio's records that applies to them, and the projects they can see. */
export function accessOf(o: { personId: string; studioId: string; ctx: PermissionContext; tree: ProjectTree | null }): MyAccess {
  const mine = o.ctx.assignments.filter((a) => (a.subject.kind === 'person' && a.subject.id === o.personId) || (a.subject.kind === 'team' && o.ctx.actor.teamIds.includes(a.subject.id)));
  const roles = [...new Set(mine.map((a) => a.roleId))].flatMap((id) => (o.ctx.roles.has(id) ? [o.ctx.roles.get(id)!] : []));
  const tree = o.tree ? visibleTree(o.tree, projectVisibility(o.tree, o.ctx, o.studioId)) : null;
  return { personId: o.personId, studioId: o.studioId, teamIds: o.ctx.actor.teamIds, assignments: mine, roles, tree };
}
