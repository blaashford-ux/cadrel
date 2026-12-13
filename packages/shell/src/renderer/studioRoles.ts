import type { AssignmentRecord, Person, PersonKind, RoleRecord } from '@cadrel/kernel';

/**
 * The Studio role (docs/OVERHAUL-PLAN.md section 8): what a person is to the Studio as a whole, apart from what they do inside each Series. It is
 * not a new kind of record. Owner, Admin and Finance are those shipped roles held **at the whole Studio**; Member and Guest are the person's
 * membership kind (a guest is the outside freelancer or reader). What a person can do inside a Series is still the roles given on it.
 */
export const STUDIO_TIERS = ['owner', 'admin', 'finance', 'member', 'guest'] as const;
export type StudioTier = (typeof STUDIO_TIERS)[number];
export const STUDIO_TIER_NAMES: Record<StudioTier, string> = { owner: 'Owner', admin: 'Admin', finance: 'Finance', member: 'Member', guest: 'Guest' };
export const STUDIO_TIER_HELP: Record<StudioTier, string> = {
  owner: 'Everything, including who the Owners are.',
  admin: 'Runs the Studio: people, roles, security, workflows; sees every series.',
  finance: 'Royalties, payments and contracts for the whole Studio.',
  member: 'Part of the Studio; sees the series they are given a role on.',
  guest: 'From outside the Studio; sees only the series or books they are given, usually until a date.'
};
/** The shipped roles that make a Studio role when held at the whole Studio, highest first. */
const ROLE_TIERS: StudioTier[] = ['owner', 'admin', 'finance'];

const atStudio = (a: AssignmentRecord) => a.scope.kind === 'studio';
const live = (a: AssignmentRecord, now: string) => !a.expiresAt || a.expiresAt > now;
const tierOfRole = (roles: RoleRecord[], roleId: string): StudioTier | null => {
  const key = roles.find((r) => r.id === roleId)?.templateKey;
  return key && (ROLE_TIERS as string[]).includes(key) ? (key as StudioTier) : null;
};

/** The person's own Studio-wide assignments of Owner, Admin or Finance (a team's do not make a person's Studio role). */
function tierAssignments(personId: string, assignments: AssignmentRecord[], roles: RoleRecord[], now: string): { a: AssignmentRecord; tier: StudioTier }[] {
  return assignments
    .filter((a) => a.subject.kind === 'person' && a.subject.id === personId && atStudio(a) && live(a, now))
    .map((a) => ({ a, tier: tierOfRole(roles, a.roleId) }))
    .filter((x): x is { a: AssignmentRecord; tier: StudioTier } => !!x.tier);
}

/** A person's Studio role: the highest of Owner, Admin and Finance they hold at the whole Studio, otherwise Guest or Member by their kind. */
export function studioTierOf(person: Pick<Person, 'id' | 'kind'>, assignments: AssignmentRecord[], roles: RoleRecord[], now = new Date().toISOString()): StudioTier {
  const held = new Set(tierAssignments(person.id, assignments, roles, now).map((x) => x.tier));
  for (const t of ROLE_TIERS) if (held.has(t)) return t;
  return person.kind === 'guest' ? 'guest' : 'member';
}

export interface TierChange {
  /** The shipped role to give at the whole Studio, or null. Given first, so a change never leaves the Studio without an Owner. */
  grant: string | null;
  /** The person's Studio-wide Owner, Admin or Finance assignments to remove after. */
  revoke: string[];
  /** A new membership kind, or null to leave it. */
  kind: PersonKind | null;
}

/**
 * What changing a person's Studio role to `to` means in records. Moving between Member and Guest changes only the kind; moving to Owner, Admin or
 * Finance gives that role at the Studio and takes away the others of the three; a guest made Owner, Admin or Finance becomes an employee.
 * Roles given on a Series or a Book are never touched. Refusals (the last Owner, a power the person changing it does not hold) are the server's.
 */
export function planStudioTier(person: Pick<Person, 'id' | 'kind'>, to: StudioTier, assignments: AssignmentRecord[], roles: RoleRecord[], now = new Date().toISOString()): TierChange {
  const held = tierAssignments(person.id, assignments, roles, now);
  const roleFor = (t: StudioTier) => roles.find((r) => r.templateKey === t)?.id ?? null;
  if (to === 'member' || to === 'guest') {
    const kind: PersonKind | null = to === 'guest' ? (person.kind === 'guest' ? null : 'guest') : person.kind === 'guest' ? 'contractor' : null;
    return { grant: null, revoke: held.map((x) => x.a.id), kind };
  }
  const already = held.some((x) => x.tier === to);
  return { grant: already ? null : roleFor(to), revoke: held.filter((x) => x.tier !== to).map((x) => x.a.id), kind: person.kind === 'guest' ? 'employee' : null };
}
