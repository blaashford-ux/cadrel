import { describe, expect, it } from 'vitest';
import { ROLE_KEYS, bootstrapStudio, createProject, defaultRole, emptyTree, type Ctx } from '@cadrel/kernel';
import { memoryStudioDb } from '@cadrel/store';
import { AccessEvaluator, StudioService, dbAccess } from '../src/index';
import { decodeValue, encodeValue } from '../src/wire';

const S = 'studio1';
let clock = new Date('2026-10-27T10:00:00.000Z');
const NOW = () => clock;

/** A Studio with a series of two books, another series the person is not on, and one person per case. */
async function world() {
  clock = new Date('2026-10-27T10:00:00.000Z');
  let tree = emptyTree();
  const mk = (name: string, parentId: string | null = null) => ((tree = createProject(tree, { name, parentId }).tree), tree.projects[tree.projects.length - 1]!.id);
  const ser = mk('Dragon Rider');
  const b1 = mk('Book 1', ser);
  const b2 = mk('Book 2', ser);
  const other = mk('Secret');
  const otherBook = mk('Secret 1', other);
  const db = memoryStudioDb();
  await bootstrapStudio(db, { studioId: S, actor: 'ana', now: NOW().toISOString() } as Ctx, { id: 'ana', name: 'Ana' });
  const svc = new StudioService({ db, studioId: S, access: dbAccess(db, S), now: NOW, projects: async () => tree });
  const ana = svc.as('ana');
  const person = async (name: string, roleKey: string, projectId: string | null, expiresAt?: string) => {
    const p = await ana.people.create({ name });
    await ana.people.grant({ subject: { kind: 'person', id: p.id }, roleId: `role_${roleKey}`, scope: projectId ? { kind: 'project', id: projectId } : { kind: 'studio', id: S }, ...(expiresAt ? { expiresAt } : {}) });
    return p.id;
  };
  return { svc, ana, person, tree: () => tree, ids: { ser, b1, b2, other, otherBook }, db };
}

const CAPS = [...new Set(ROLE_KEYS.flatMap((k) => defaultRole(k).capabilities)), 'confidential.access', 'not.a.capability'];

/** What the app would decide from the snapshot, against what the server decides for the same person. */
async function agree(w: Awaited<ReturnType<typeof world>>, id: string, label: string) {
  const as = w.svc.as(id);
  // the snapshot crosses the wire as the server sends it
  const snap = decodeValue(encodeValue(await as.accessSnapshot())) as Awaited<ReturnType<typeof as.accessSnapshot>>;
  const ev = AccessEvaluator.of(snap, () => clock.toISOString());
  const projects = [null, w.ids.ser, w.ids.b1, w.ids.b2, w.ids.other, w.ids.otherBook];
  for (const cap of CAPS) {
    expect(ev.can(cap), `${label} can ${cap}`).toBe(await as.can(cap));
    expect(ev.explain(cap).allowed, `${label} explain ${cap}`).toBe((await as.explain(cap)).allowed);
    for (const p of projects) {
      expect(ev.canOn(cap, p), `${label} canOn ${cap} ${p}`).toBe(await as.canOn(cap, p));
      expect(ev.canAt(cap, p), `${label} canAt ${cap} ${p}`).toBe(await as.canAt(cap, p));
    }
  }
  const server = await as.visibleProjects(w.tree());
  const mine = ev.visible(w.tree())!;
  expect([mine.all, [...mine.assigned].sort(), [...mine.context].sort()], `${label} visibleProjects`).toEqual([server.all, [...server.assigned].sort(), [...server.context].sort()]);
}

describe('what the app decides from a snapshot is what the server decides', () => {
  it.each(ROLE_KEYS.map((k) => [k]))('%s, at the studio and on one book and on the series', async (key) => {
    const w = await world();
    if (key !== 'beta_reader') await agree(w, await w.person(`S-${key}`, key, null), `${key} studio`); // a Beta Reader is only ever given projects
    await agree(w, await w.person(`B-${key}`, key, w.ids.b1), `${key} book`);
    await agree(w, await w.person(`R-${key}`, key, w.ids.ser), `${key} series`);
  });

  it('a person with no role, a role that has ended, and two roles on different projects', async () => {
    clock = new Date('2026-10-27T10:00:00.000Z');
    const w = await world();
    await agree(w, (await w.ana.people.create({ name: 'Nobody' })).id, 'nobody');
    const ended = await w.person('Ended', 'author', w.ids.b1, '2030-01-01T00:00:00.000Z');
    await agree(w, ended, 'not yet ended');
    clock = new Date('2031-01-01T00:00:00.000Z');
    await agree(w, ended, 'ended');
    expect(await w.svc.as(ended).canOn('task.read', w.ids.b1)).toBe(false);
    clock = new Date('2026-10-27T10:00:00.000Z');
    const two = await w.person('Two', 'author', w.ids.b1);
    await w.ana.people.grant({ subject: { kind: 'person', id: two }, roleId: 'role_editor', scope: { kind: 'project', id: w.ids.otherBook } });
    await agree(w, two, 'two roles');
  });

  it('a role that ends while the app is open stops applying without a new snapshot', async () => {
    clock = new Date('2026-10-27T10:00:00.000Z');
    const w = await world();
    const id = await w.person('Soon', 'author', w.ids.b1, '2030-01-01T00:00:00.000Z');
    const snap = await w.svc.as(id).accessSnapshot();
    let now = '2029-12-31T00:00:00.000Z';
    const ev = AccessEvaluator.of(snap, () => now);
    expect(ev.canOn('task.read', w.ids.b1)).toBe(true);
    now = '2030-01-01T00:00:01.000Z';
    expect(ev.canOn('task.read', w.ids.b1)).toBe(false);
  });

  it('tells a person only about their own access', async () => {
    const w = await world();
    const a = await w.person('A', 'author', w.ids.b1);
    await w.person('B', 'editor', w.ids.other);
    const snap = await w.svc.as(a).accessSnapshot();
    expect(snap.assignments.map((x) => x.subject.id)).toEqual([a]);
    expect(snap.roles.map((r) => r.id)).toEqual(['role_author']);
    expect(snap.tree!.projects.some((p) => p.id === w.ids.other)).toBe(false);
  });
});
