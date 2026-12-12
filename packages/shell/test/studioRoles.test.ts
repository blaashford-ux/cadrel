// The Studio role (docs/OVERHAUL-PLAN.md section 8): read from the person's Studio-wide Owner, Admin or Finance role, else their kind; changed in one
// step that gives first and takes away after, and never touches what they hold on a Series.
import { describe, expect, it } from 'vitest';
import { defaultRoles, type AssignmentRecord, type RoleRecord } from '@cadrel/kernel';
import { planStudioTier, studioTierOf } from '../src/renderer/studioRoles';

const roles: RoleRecord[] = defaultRoles().map((r) => ({ ...r, studioId: 'st', holders: 0 }));
const NOW = '2026-06-01T00:00:00.000Z';
let n = 0;
const give = (personId: string, key: string, scope: { kind: 'studio' | 'project'; id: string } = { kind: 'studio', id: 'st' }, expiresAt: string | null = null): AssignmentRecord => ({
  id: `a${++n}`, studioId: 'st', subject: { kind: 'person', id: personId }, roleId: `role_${key}`, scope, expiresAt, grantedBy: 'x', grantedAt: NOW
});
const ana = { id: 'ana', kind: 'employee' as const };
const gus = { id: 'gus', kind: 'guest' as const };

describe('a person’s Studio role', () => {
  it('is Member or Guest by their kind when they hold no Studio-wide role', () => {
    expect(studioTierOf(ana, [], roles, NOW)).toBe('member');
    expect(studioTierOf(gus, [], roles, NOW)).toBe('guest');
  });
  it('is the highest of Owner, Admin and Finance held at the whole Studio', () => {
    expect(studioTierOf(ana, [give('ana', 'finance'), give('ana', 'admin')], roles, NOW)).toBe('admin');
    expect(studioTierOf(ana, [give('ana', 'owner'), give('ana', 'finance')], roles, NOW)).toBe('owner');
  });
  it('ignores the same roles on a Series, roles that have lapsed, and other Studio-wide roles', () => {
    expect(studioTierOf(ana, [give('ana', 'admin', { kind: 'project', id: 's' })], roles, NOW)).toBe('member');
    expect(studioTierOf(ana, [give('ana', 'admin', undefined, '2026-01-01T00:00:00.000Z')], roles, NOW)).toBe('member');
    expect(studioTierOf(ana, [give('ana', 'editor')], roles, NOW)).toBe('member');
  });
});

describe('changing it', () => {
  it('to Admin gives Admin at the Studio and takes Finance away, leaving Series roles alone', () => {
    const fin = give('ana', 'finance');
    const series = give('ana', 'editor', { kind: 'project', id: 's' });
    expect(planStudioTier(ana, 'admin', [fin, series], roles, NOW)).toEqual({ grant: 'role_admin', revoke: [fin.id], kind: null });
  });
  it('to Member takes Owner, Admin and Finance away and gives nothing', () => {
    const own = give('ana', 'owner');
    expect(planStudioTier(ana, 'member', [own], roles, NOW)).toEqual({ grant: null, revoke: [own.id], kind: null });
  });
  it('between Member and Guest changes only the kind', () => {
    expect(planStudioTier(ana, 'guest', [], roles, NOW)).toEqual({ grant: null, revoke: [], kind: 'guest' });
    expect(planStudioTier(gus, 'member', [], roles, NOW)).toEqual({ grant: null, revoke: [], kind: 'contractor' });
    expect(planStudioTier(gus, 'guest', [], roles, NOW)).toEqual({ grant: null, revoke: [], kind: null });
  });
  it('a guest made Admin becomes an employee; one already Admin is not given it again', () => {
    expect(planStudioTier(gus, 'admin', [], roles, NOW)).toEqual({ grant: 'role_admin', revoke: [], kind: 'employee' });
    const adm = give('ana', 'admin');
    expect(planStudioTier(ana, 'admin', [adm], roles, NOW)).toEqual({ grant: null, revoke: [], kind: null });
  });
});
