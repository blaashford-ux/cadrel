import { describe, expect, it } from 'vitest';
import { ROLE_KEYS, defaultRole, type Assignment, type RoleKey } from '@cadrel/kernel';
import { memoryStudioDb } from '@cadrel/store';
import { PermissionDenied, StudioService, type Access } from '../src/index';

const S = 'studio1';
const roles = ROLE_KEYS.map((k) => defaultRole(k));
const people: [string, RoleKey][] = [['fmt', 'formatter'], ['art', 'art_director'], ['mkt', 'marketing'], ['boss', 'owner']];
const studio = async () => {
  const assignments: Assignment[] = people.map(([id, key]) => ({ id: `a-${id}`, subject: { kind: 'person', id }, roleId: `role_${key}`, scope: { kind: 'studio', id: S } }));
  const access: Access = { assignments: () => assignments, roles: () => roles };
  const svc = new StudioService({ db: memoryStudioDb(), studioId: S, access, now: () => new Date('2026-12-14T10:00:00.000Z') });
  for (const [id] of people) await svc.as('boss').people.create({ id, name: id });
  return svc;
};
const spec = { bookKey: 'Saga/One.md', editionId: 'pb', title: 'One', kind: 'paperback', trim: '6x9', paper: 'cream', pages: 312, isbn: '978-1' };

describe('edition specs in the Studio', () => {
  it('the person who exports publishes them, and the people who design the cover read them', async () => {
    const svc = await studio();
    expect(await svc.as('fmt').editionSpecs.publish([spec])).toEqual({ published: 1 });
    const seen = await svc.as('art').editionSpecs.list({ bookKey: 'Saga/One.md' });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ pages: 312, trim: '6x9', paper: 'cream' });
  });
  it('a role that does neither is refused', async () => {
    const svc = await studio();
    await expect(svc.as('art').editionSpecs.publish([spec])).rejects.toBeInstanceOf(PermissionDenied);
    await svc.as('fmt').editionSpecs.publish([spec]);
    await expect(svc.as('mkt').editionSpecs.publish([spec])).rejects.toBeInstanceOf(PermissionDenied);
  });
});
