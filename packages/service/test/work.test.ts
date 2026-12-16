import { describe, expect, it } from 'vitest';
import { ROLE_KEYS, bootstrapStudio, defaultRole, type Ctx } from '@cadrel/kernel';
import { memoryStudioDb } from '@cadrel/store';
import { PermissionDenied, StudioService, dbAccess } from '../src/index';

const S = 'studio1';
const STUDIO = { kind: 'studio' as const, id: S };
const NOW = () => new Date('2026-10-27T10:00:00.000Z');
const denied = (p: Promise<unknown>) => p.then(() => false, (e) => e instanceof PermissionDenied); // any other error means the permission check passed

async function studio() {
  const db = memoryStudioDb();
  await bootstrapStudio(db, { studioId: S, actor: 'ana', now: NOW().toISOString() } as Ctx, { id: 'ana', name: 'Ana' });
  const svc = new StudioService({ db, studioId: S, access: dbAccess(db, S), now: NOW });
  const ana = svc.as('ana');
  const person = async (name: string, roleKey: string) => {
    const p = await ana.people.create({ name });
    await ana.people.grant({ subject: { kind: 'person', id: p.id }, roleId: `role_${roleKey}`, scope: STUDIO });
    return p.id;
  };
  return { svc, ana, person, db };
}

describe('tasks, approvals and decisions behind the permission check', () => {
  it.each(ROLE_KEYS.filter((k) => k !== 'beta_reader'))('%s: reads with task.read, writes with task.edit, hands work over with task.assign, reaches anyone’s with task.manage', async (key) => {
    const { svc, ana, person } = await studio();
    const other = await person('Other', 'owner');
    const id = key === 'owner' ? 'ana' : await person(`P-${key}`, key);
    const me = svc.as(id).work;
    const caps = new Set(defaultRole(key).capabilities);
    const has = (c: string) => key === 'owner' || caps.has(c);
    const theirs = await ana.work.createTask({ projectId: 'p1', title: 'Theirs', assigneeId: other });
    const mine = await ana.work.createTask({ projectId: 'p1', title: 'Mine', assigneeId: id });

    expect(await denied(me.tasks()), 'read').toBe(!has('task.read'));
    expect(await denied(me.openTaskCount(['p1'])), 'count').toBe(!has('task.read'));
    expect(await denied(me.createTask({ projectId: 'p1', title: 'Own' })), 'create own').toBe(!has('task.edit'));
    expect(await denied(me.createTask({ projectId: 'p1', title: 'For other', assigneeId: other })), 'create for other').toBe(!has('task.assign'));
    expect(await denied(me.updateTask(mine.id, { title: 'Mine 2' })), 'edit assigned to me').toBe(!has('task.edit'));
    expect(await denied(me.updateTask(theirs.id, { title: 'Theirs 2' })), 'edit theirs').toBe(!has('task.manage'));
    expect(await denied(me.setState(theirs.id, 'cancelled')), 'cancel theirs').toBe(!has('task.manage'));
    expect(await denied(me.updateTask(mine.id, { assigneeId: other })), 'hand mine over').toBe(!has('task.edit') || !has('task.assign'));
    expect(await denied(me.requestApproval({ projectId: 'p1', label: `L-${key}`, approverIds: [other] })), 'request').toBe(!has('task.edit'));
    expect(await denied(me.record({ projectId: 'p1', title: 'D', outcome: 'ok' })), 'record').toBe(!has('task.edit'));
    expect(await denied(me.decisions()), 'ledger').toBe(!has('task.read'));
  });

  it('only a named approver answers, whatever else they hold; anyone with task.read may be asked', async () => {
    const { svc, ana, person } = await studio();
    const editor = await person('Eve', 'editor');
    const author = await person('Al', 'author');
    const a = await svc.as(editor).work.requestApproval({ projectId: 'p1', label: 'Cover approved', approverIds: [author] });
    await expect(ana.work.respond(a.id, 'approved')).rejects.toThrow(/not one of the people/); // even an Owner cannot answer for someone
    expect(await svc.as(author).work.waitingForMe()).toHaveLength(1);
    expect((await svc.as(author).work.respond(a.id, 'approved')).state).toBe('approved');
    expect(await ana.work.approvedLabels('p1')).toEqual(['Cover approved']);
  });

  it('withdraws a request by whoever made it, or by task.manage', async () => {
    const { svc, ana, person } = await studio();
    const editor = await person('Eve', 'editor');
    const author = await person('Al', 'author');
    const a = await svc.as(editor).work.requestApproval({ projectId: 'p1', label: 'One', approverIds: [ana.personId] });
    const b = await svc.as(editor).work.requestApproval({ projectId: 'p1', label: 'Two', approverIds: [ana.personId] });
    expect(await denied(svc.as(author).work.withdraw(a.id))).toBe(true);
    expect((await svc.as(editor).work.withdraw(a.id)).state).toBe('withdrawn');
    expect((await ana.work.withdraw(b.id)).state).toBe('withdrawn');
  });

  it('keeps decisions: recorded by those who may, replaced and never changed', async () => {
    const { ana } = await studio();
    const d1 = await ana.work.record({ projectId: 'p1', title: 'Price', outcome: '$4.99' });
    await ana.work.record({ projectId: 'p1', title: 'Price', outcome: '$3.99', supersedes: d1.id });
    expect((await ana.work.decisions({ projectId: 'p1', current: true })).map((d) => d.outcome)).toEqual(['$3.99']);
    expect(Object.keys(ana.work).filter((k) => /decision|record/i.test(k)).sort()).toEqual(['decision', 'decisions', 'record']); // read and add: no way to change or remove an entry
  });
});

describe('linking a book to its project', () => {
  it.each(ROLE_KEYS.filter((k) => k !== 'beta_reader'))('%s: sees the links with catalogue.read, changes them with catalogue.edit', async (key) => {
    const { svc, ana, person } = await studio();
    const id = key === 'owner' ? 'ana' : await person(`P-${key}`, key);
    const caps = new Set(defaultRole(key).capabilities);
    const has = (c: string) => key === 'owner' || caps.has(c);
    const book = await ana.catalogue.createBook({ title: `B-${key}` });
    const me = svc.as(id).catalogue;
    expect(await denied(me.projectLinks()), 'read').toBe(!has('catalogue.read'));
    expect(await denied(me.linkProject(book.id, `p-${key}`)), 'link').toBe(!has('catalogue.edit'));
  });
});

describe('records follow who is assigned to the project', () => {
  async function world() {
    const { createProject, emptyTree } = await import('@cadrel/kernel');
    let tree = emptyTree();
    const mk = (name: string, parentId: string | null = null) => {
      const r = createProject(tree, { name, parentId });
      tree = r.tree;
      return r.project.id;
    };
    const ser = mk('Dragon Rider');
    const b1 = mk('Book 1', ser);
    const b2 = mk('Book 2', ser);
    const secret = mk('Secret');
    const db = memoryStudioDb();
    await bootstrapStudio(db, { studioId: S, actor: 'ana', now: NOW().toISOString() } as Ctx, { id: 'ana', name: 'Ana' });
    const svc = new StudioService({ db, studioId: S, access: dbAccess(db, S), now: NOW, projects: async () => tree });
    const ana = svc.as('ana');
    const assign = async (name: string, roleKey: string, projectId: string | null) => {
      const p = await ana.people.create({ name });
      await ana.people.grant({ subject: { kind: 'person', id: p.id }, roleId: `role_${roleKey}`, scope: projectId ? { kind: 'project', id: projectId } : STUDIO });
      return p.id;
    };
    return { svc, ana, assign, ser, b1, b2, secret, db, tree: () => tree };
  }

  it('reads the workflows and their stages with a role on a project, as the app does to build its scope', async () => {
    const { svc, assign, b1 } = await world();
    const al = await assign('Al', 'author', b1);
    const me = svc.as(al).workflows;
    expect((await me.list()).length).toBeGreaterThan(0);
    expect(await me.defaultFor('subproject')).not.toBeUndefined();
  });

  it('works out who may do what once for a request, however many records it reads', async () => {
    const { ana, assign, b1, db, tree } = await world();
    const eve = await assign('Eve', 'editor', b1);
    await ana.work.createTask({ projectId: b1, title: 'On book 1', assigneeId: eve });
    const base = dbAccess(db, S);
    let reads = 0;
    const counting = new StudioService({ db, studioId: S, access: { ...base, assignments: async () => (reads++, base.assignments()) }, now: NOW, projects: async () => tree() });
    const me = counting.as(eve).work;
    await Promise.all([me.tasks({ state: 'any' }), me.approvals(), me.decisions(), me.waitingForMe(), me.approvedLabels(b1)]);
    await me.tasks({ state: 'any' });
    expect(reads).toBe(1);
  });

  it('lists, counts and reads only the records of projects the person is assigned to; the Owner reaches all', async () => {
    const { svc, ana, assign, b1, b2, secret } = await world();
    const eve = await assign('Eve', 'editor', b1);
    const t1 = await ana.work.createTask({ projectId: b1, title: 'On book 1', assigneeId: eve });
    const t2 = await ana.work.createTask({ projectId: b2, title: 'On book 2' });
    const t3 = await ana.work.createTask({ projectId: secret, title: 'On the secret' });
    await ana.work.requestApproval({ projectId: b1, label: 'Cover', approverIds: [eve] });
    await ana.work.requestApproval({ projectId: secret, label: 'Plot', approverIds: ['ana'] });
    await ana.work.record({ projectId: b2, title: 'Hidden decision', outcome: 'x' });
    await ana.work.record({ projectId: b1, title: 'Seen decision', outcome: 'x' });
    await ana.work.record({ projectId: null, title: 'Studio decision', outcome: 'x' });

    const me = svc.as(eve).work;
    expect((await me.tasks({ state: 'any' })).map((t) => t.title)).toEqual(['On book 1']);
    expect(await me.task(t2.id)).toBeNull();
    expect(await me.task(t3.id)).toBeNull();
    expect((await me.task(t1.id))?.title).toBe('On book 1');
    expect(await me.openTaskCount([b1, b2, secret])).toBe(1);
    expect((await me.approvals()).map((a) => a.label)).toEqual(['Cover']);
    expect((await me.decisions()).map((d) => d.title).sort()).toEqual(['Seen decision', 'Studio decision']);
    expect((await ana.work.tasks({ state: 'any' }))).toHaveLength(3);
    expect(await ana.work.openTaskCount([b1, b2, secret])).toBe(3);
  });

  it('refuses to create or change records on a project the person is not assigned to, as if it were not there', async () => {
    const { svc, ana, assign, b1, b2 } = await world();
    const eve = await assign('Eve', 'editor', b1);
    const bo = await assign('Bo', 'editor', b2);
    const on2 = await ana.work.createTask({ projectId: b2, title: 'On book 2', assigneeId: bo });
    const me = svc.as(eve).work;
    for (const attempt of [
      () => me.createTask({ projectId: b2, title: 'x' }),
      () => me.requestApproval({ projectId: b2, label: 'x', approverIds: [eve] }),
      () => me.record({ projectId: b2, title: 'x', outcome: 'y' }),
      () => me.updateTask(on2.id, { title: 'y' }),
      () => me.setState(on2.id, 'done'),
      () => me.approvedLabels(b2),
      () => me.assignable(b2)
    ]) await expect(attempt()).rejects.toThrow(/no such project|not there/);
  });

  it('a task or sign-off can go only to someone assigned to its project', async () => {
    const { svc, ana, assign, ser, b1, b2 } = await world();
    const eve = await assign('Eve', 'editor', b1);
    const bo = await assign('Bo', 'author', b2);
    const studioWide = await assign('Sam', 'editor', null); // a studio-wide role does not assign anyone
    const lead = await assign('Lee', 'series_lead', ser); // a role on the series covers its books
    const admin = await assign('Ada', 'admin', null); // sees every project

    await expect(ana.work.createTask({ projectId: b1, title: 'x', assigneeId: bo })).rejects.toThrow(/Bo is not assigned to this project/);
    await expect(ana.work.createTask({ projectId: b1, title: 'x', assigneeId: studioWide })).rejects.toThrow(/Sam is not assigned/);
    for (const ok of [eve, lead, admin, 'ana']) expect((await ana.work.createTask({ projectId: b1, title: 'ok', assigneeId: ok })).assigneeId).toBe(ok);

    const t = await ana.work.createTask({ projectId: b1, title: 'move me', assigneeId: eve });
    await expect(ana.work.updateTask(t.id, { assigneeId: bo })).rejects.toThrow(/not assigned/);
    expect((await ana.work.updateTask(t.id, { assigneeId: lead })).assigneeId).toBe(lead);
    expect((await ana.work.updateTask(t.id, { title: 'renamed' })).title).toBe('renamed'); // changing nothing about the assignee asks nothing of it

    await expect(ana.work.requestApproval({ projectId: b1, label: 'Cover', approverIds: [eve, bo] })).rejects.toThrow(/Bo is not assigned.*sign-off/);
    expect((await ana.work.requestApproval({ projectId: b1, label: 'Cover', approverIds: [eve, lead] })).label).toBe('Cover');

    expect((await ana.work.assignable(b1)).map((p) => p.id).sort()).toEqual([admin, eve, lead, 'ana'].sort());
    expect((await svc.as(eve).work.assignable(b1)).map((p) => p.id)).toContain(lead);
    expect((await ana.work.assignable(b2)).map((p) => p.id)).toContain(bo);
  });

  it('a project shown only as the container of a book the person is on is not theirs to work on', async () => {
    const { svc, ana, assign, ser, b1 } = await world();
    const eve = await assign('Eve', 'editor', b1);
    await ana.work.createTask({ projectId: ser, title: 'Series-level' });
    expect(await svc.as(eve).work.tasks({ state: 'any' })).toEqual([]);
    await expect(svc.as(eve).work.createTask({ projectId: ser, title: 'x' })).rejects.toThrow(/no such project/);
  });

  it('limits nothing without a project tree to go by', async () => {
    const { svc, ana, person } = await studio();
    const eve = await person('Eve', 'editor');
    await ana.work.createTask({ projectId: 'anything', title: 'x', assigneeId: eve });
    expect(await svc.as(eve).work.tasks({ state: 'any' })).toHaveLength(1);
  });
});

describe('briefs behind the permission check', () => {
  it.each(ROLE_KEYS.filter((k) => k !== 'beta_reader'))('%s: manuscript briefs read with task.read and written with task.edit; edit briefs read with edit.read and written with edit.assign', async (key) => {
    const { svc, ana, person } = await studio();
    const id = key === 'owner' ? 'ana' : await person(`P-${key}`, key);
    const me = svc.as(id).briefs;
    const caps = new Set(defaultRole(key).capabilities);
    const has = (c: string) => key === 'owner' || caps.has(c);
    const m = await ana.briefs.create({ projectId: 'p1', kind: 'manuscript', title: 'M', body: 'm' });
    const e = await ana.briefs.create({ projectId: 'p1', kind: 'edit', title: 'E', body: 'e' });

    expect((await me.list()).map((b) => b.id).sort(), 'list shows only what this role may read').toEqual([...(has('task.read') ? [m.id] : []), ...(has('edit.read') ? [e.id] : [])].sort());
    expect((await me.get(m.id)) !== null, 'get manuscript').toBe(has('task.read'));
    expect((await me.get(e.id)) !== null, 'get edit').toBe(has('edit.read'));
    expect(await denied(me.create({ projectId: 'p1', kind: 'manuscript', title: 'x', body: 'x' })), 'write manuscript').toBe(!has('task.edit'));
    expect(await denied(me.create({ projectId: 'p1', kind: 'edit', title: 'x', body: 'x' })), 'write edit').toBe(!has('edit.assign'));
    if (has('edit.read') && has('edit.assign')) expect((await me.revise(e.id, { body: 'e2', basedOn: 1 })).current.n).toBe(2);
    if (has('edit.read') && !has('edit.assign')) expect(await denied(me.revise(e.id, { body: 'e2', basedOn: 1 }))).toBe(true);
    if (!has('edit.read')) await expect(me.versions(e.id)).rejects.toThrow('That brief is not there.');
  });
});

describe('editorial passes behind the permission check', () => {
  async function withFile() {
    const s = await studio();
    await s.db.run("INSERT INTO vault_file (id, studio_id, path, current_version) VALUES ('f1', ?, 'book.md', 1)", [S]);
    await s.db.run("INSERT INTO file_version (file_id, n, hash, size, author, created_at) VALUES ('f1', 1, 'h', 1, 'ana', '2026-11-01T00:00:00.000Z')");
    return s;
  }

  it.each(ROLE_KEYS.filter((k) => k !== 'beta_reader'))('%s: reads with edit.read, plans with edit.assign, runs with edit.run, answers with edit.respond, closes with edit.approve', async (key) => {
    const { svc, ana, person } = await withFile();
    const editor = await person('Eve', 'editor');
    const id = key === 'owner' ? 'ana' : await person(`P-${key}`, key);
    const me = svc.as(id).passes;
    const caps = new Set(defaultRole(key).capabilities);
    const has = (c: string) => key === 'owner' || caps.has(c);
    const mk = async (kind: 'developmental' | 'line' | 'copy', editorId: string) => ana.passes.create({ projectId: 'p1', kind, fileId: 'f1', editorId });

    expect(await denied(me.list()), 'list').toBe(!has('edit.read'));
    const a = await mk('developmental', id); // the pass is this person's own
    const b = await mk('line', editor); // someone else's
    expect(await denied(me.get(a.id)), 'get').toBe(!has('edit.read'));
    expect(await denied(me.create({ projectId: 'p1', kind: 'copy', fileId: 'f1', editorId: editor })), 'plan').toBe(!has('edit.assign'));
    expect(await denied(me.assign(b.id, id)), 'assign').toBe(!has('edit.read') || !has('edit.assign'));
    expect(await denied(me.start(a.id)), 'start own').toBe(!has('edit.read') || !has('edit.run'));
    expect(await denied(me.start(b.id)), "start someone else's").toBe(!has('edit.read') || !has('edit.run') || !has('edit.assign'));
    if (has('edit.read') && has('edit.run')) expect((await me.deliver(a.id)).state, 'deliver, once started').toBe('delivered');
    expect(await denied(me.respond(b.id)), 'respond').toBe(!has('edit.read') || !has('edit.respond'));
    expect(await denied(me.close(b.id)), 'close').toBe(!has('edit.read') || !has('edit.approve'));
    expect(await denied(me.cancel(b.id)), 'cancel').toBe(!has('edit.read') || !has('edit.assign'));
  });
});

describe('queries behind the permission check', () => {
  it.each(ROLE_KEYS.filter((k) => k !== 'beta_reader'))('%s: reads with edit.read, raises as the pass’s editor with edit.run, answers with edit.respond', async (key) => {
    const s = await studio();
    await s.db.run("INSERT INTO vault_file (id, studio_id, path, current_version) VALUES ('f1', ?, 'book.md', 1)", [S]);
    await s.db.run("INSERT INTO file_version (file_id, n, hash, size, author, created_at) VALUES ('f1', 1, 'h', 1, 'ana', '2026-11-01T00:00:00.000Z')");
    const id = key === 'owner' ? 'ana' : await s.person(`P-${key}`, key);
    const other = await s.person('Eve', 'editor');
    const me = s.svc.as(id);
    const caps = new Set(defaultRole(key).capabilities);
    const has = (c: string) => key === 'owner' || caps.has(c);
    const mine = await s.ana.passes.create({ projectId: 'p1', kind: 'line', fileId: 'f1', editorId: id });
    const theirs = await s.ana.passes.create({ projectId: 'p1', kind: 'copy', fileId: 'f1', editorId: other });
    await s.ana.passes.start(mine.id);
    await s.ana.passes.start(theirs.id);
    const item = { kind: 'query' as const, body: 'Why?' };

    expect(await denied(me.queries.list()), 'list').toBe(!has('edit.read'));
    expect(await denied(me.queries.counts([mine.id])), 'counts').toBe(!has('edit.read'));
    expect(await denied(me.queries.raise(mine.id, [item])), 'raise on my pass').toBe(!has('edit.read') || !has('edit.run'));
    expect(await denied(me.queries.raise(theirs.id, [item])), "raise on someone else's").toBe(!has('edit.read') || !has('edit.run') || !has('edit.assign'));
    expect(await denied(me.queries.importNotes(mine.id, [])), 'import notes').toBe(!has('edit.read') || !has('edit.run'));
    const [q] = await s.ana.queries.raise(mine.id, [item]);
    await s.ana.passes.deliver(mine.id);
    expect(await denied(me.queries.answer(q!.id, 'Because')), 'answer').toBe(!has('edit.read') || !has('edit.respond'));
    expect(await denied(me.queries.resolve(q!.id)), 'resolve').toBe(!has('edit.read') || !has('edit.run'));
  });

  it('imports Write’s notes into a pass and says how many it could not place', async () => {
    const s = await studio();
    await s.db.run("INSERT INTO vault_file (id, studio_id, path, current_version) VALUES ('f1', ?, 'book.md', 1)", [S]);
    await s.db.run("INSERT INTO file_version (file_id, n, hash, size, author, created_at) VALUES ('f1', 1, 'h', 1, 'ana', '2026-11-01T00:00:00.000Z')");
    const p = await s.ana.passes.create({ projectId: 'p1', kind: 'line', fileId: 'f1', editorId: 'ana' });
    await s.ana.passes.start(p.id);
    const r = await s.ana.queries.importNotes(p.id, [{ kind: 'comment', body: 'Adverb.', anchor: { quote: 'slowly', prefix: '', suffix: '', start: 3 } }, { kind: 'comment', body: 'Loose' }]);
    expect([r.raised.length, r.skipped]).toEqual([1, 1]);
    expect(await s.ana.queries.list({ passId: p.id })).toHaveLength(1);
  });
});

describe('decisions on pass items behind the permission check', () => {
  it.each(ROLE_KEYS.filter((k) => k !== 'beta_reader'))('%s: decides with edit.respond; reads decisions with edit.read', async (key) => {
    const s = await studio();
    await s.db.run("INSERT INTO vault_file (id, studio_id, path, current_version) VALUES ('f1', ?, 'book.md', 1)", [S]);
    await s.db.run("INSERT INTO file_version (file_id, n, hash, size, author, created_at) VALUES ('f1', 1, 'h', 1, 'ana', '2026-11-01T00:00:00.000Z')");
    const id = key === 'owner' ? 'ana' : await s.person(`P-${key}`, key);
    const caps = new Set(defaultRole(key).capabilities);
    const has = (c: string) => key === 'owner' || caps.has(c);
    const p = await s.ana.passes.create({ projectId: 'p1', kind: 'line', fileId: 'f1', editorId: 'ana' });
    await s.ana.passes.start(p.id);
    const [q] = await s.ana.queries.raise(p.id, [{ kind: 'suggestion', anchor: { quote: 'a', prefix: '', suffix: '', start: 0 }, replacement: 'b' }]);
    await s.ana.passes.deliver(p.id);
    const me = s.svc.as(id).queries;

    expect(await denied(me.decide(q!.id, { outcome: 'accept' })), 'decide').toBe(!has('edit.read') || !has('edit.respond'));
    expect(await denied(me.decisions()), 'read').toBe(!has('edit.read'));
    if (has('edit.read') && has('edit.respond')) expect((await s.ana.queries.decisions({ passId: p.id })).map((d) => d.outcome)).toEqual(['accept']);
  });
});

describe('revision verification behind the permission check', () => {
  it.each(ROLE_KEYS.filter((k) => k !== 'beta_reader'))('%s: checks a revision as the pass’s editor (edit.run); reads the result with edit.read', async (key) => {
    const s = await studio();
    await s.db.run("INSERT INTO vault_file (id, studio_id, path, current_version) VALUES ('f1', ?, 'book.md', 2)", [S]);
    for (const n of [1, 2]) await s.db.run("INSERT INTO file_version (file_id, n, hash, size, author, created_at) VALUES ('f1', ?, ?, 1, 'ana', '2026-11-01T00:00:00.000Z')", [n, `h${n}`]);
    const id = key === 'owner' ? 'ana' : await s.person(`P-${key}`, key);
    const caps = new Set(defaultRole(key).capabilities);
    const has = (c: string) => key === 'owner' || caps.has(c);
    const p = await s.ana.passes.create({ projectId: 'p1', kind: 'line', fileId: 'f1', fileVersion: 1, editorId: id });
    await s.ana.passes.start(p.id);
    const [q] = await s.ana.queries.raise(p.id, [{ kind: 'suggestion', anchor: { quote: 'slowly', prefix: '', suffix: '', start: 0 }, replacement: 'quickly' }]);
    await s.ana.passes.deliver(p.id);
    await s.ana.queries.decide(q!.id, { outcome: 'accept' });
    await s.ana.passes.respond(p.id);
    const me = s.svc.as(id).queries;

    expect(await denied(me.verify(p.id, { revisedVersion: 2, revisedText: 'walked quickly' })), 'verify').toBe(!has('edit.read') || !has('edit.run'));
    expect(await denied(me.verification(p.id)), 'read').toBe(!has('edit.read'));
    const done = await s.ana.queries.verify(p.id, { revisedVersion: 2, revisedText: 'walked quickly' });
    expect(done.map((r) => r.result)).toEqual(['made']);
  });
});

describe('what a gate sees of editorial passes, behind the permission check', () => {
  it.each(ROLE_KEYS.filter((k) => k !== 'beta_reader'))('%s: reads the facts with task.read', async (key) => {
    const s = await studio();
    await s.db.run("INSERT INTO vault_file (id, studio_id, path, current_version) VALUES ('f1', ?, 'book.md', 1)", [S]);
    await s.db.run("INSERT INTO file_version (file_id, n, hash, size, author, created_at) VALUES ('f1', 1, 'h', 1, 'ana', '2026-11-01T00:00:00.000Z')");
    const id = key === 'owner' ? 'ana' : await s.person(`P-${key}`, key);
    const has = (c: string) => key === 'owner' || new Set(defaultRole(key).capabilities).has(c);
    const p = await s.ana.passes.create({ projectId: 'p1', kind: 'line', fileId: 'f1', editorId: 'ana' });
    await s.ana.passes.start(p.id);
    const me = s.svc.as(id).work;
    expect(await denied(me.editorialFacts(['p1'])), 'read').toBe(!has('task.read'));
    if (has('task.read')) expect(await me.editorialFacts(['p1'])).toEqual({ closed: [], live: ['line'], unansweredQueries: 0 });
  });
});

describe('the Planner behind the permission check', () => {
  it('a reviewer can answer a review without owning the task; others cannot move it', async () => {
    const { svc, ana, person } = await studio();
    const author = await person('Al', 'author');
    const editor = await person('Eve', 'editor');
    const t = await ana.work.createTask({ projectId: 'p1', title: 'Draft', assigneeId: author, reviewerId: editor });
    expect(await denied(svc.as(editor).work.setStatus(t.id, 'done')), 'not in review yet').toBe(true);
    await svc.as(author).work.setStatus(t.id, 'in_review');
    expect((await svc.as(editor).work.notifications()).map((n) => n.kind)).toEqual(['review']);
    expect((await svc.as(editor).work.setStatus(t.id, 'done')).status).toBe('done');
  });

  it('anyone who sees a task comments on it; only the author edits a comment; notifications are one’s own', async () => {
    const { svc, ana, person } = await studio();
    const author = await person('Al', 'author');
    const reader = (await ana.people.create({ name: 'Rae' })).id; // in the Studio, with no role
    const t = await ana.work.createTask({ projectId: 'p1', title: 'Blurb', assigneeId: author });
    const c = await svc.as(author).work.comment({ taskId: t.id, body: 'First go. @Ana?' });
    expect((await ana.work.notifications()).map((n) => n.kind)).toEqual(['mentioned']);
    expect(await denied(ana.work.editComment(c.id, 'changed'))).toBe(true);
    expect((await svc.as(author).work.editComment(c.id, 'Second go')).body).toBe('Second go');
    expect(await denied(svc.as(reader).work.comment({ taskId: t.id, body: 'hi' })), 'no task.read').toBe(true);
    expect(await svc.as(author).work.unreadCount()).toBe(1); // assigned
    await svc.as(author).work.markRead();
    expect(await svc.as(author).work.unreadCount()).toBe(0);
    expect(await ana.work.unreadCount()).toBe(1);
    const d = await ana.work.detail(t.id);
    expect([d.comments.length, d.watchers.sort()]).toEqual([1, ['ana', author].sort()]);
  });

  it('a checklist is changed by whoever may change the task', async () => {
    const { svc, ana, person } = await studio();
    const author = await person('Al', 'author');
    const other = await person('Ola', 'author');
    const t = await ana.work.createTask({ projectId: 'p1', title: 'Launch', assigneeId: author });
    const item = await svc.as(author).work.addCheck(t.id, 'Ads ready');
    expect(await denied(svc.as(other).work.setCheck(item.id, { done: true }))).toBe(true);
    expect((await svc.as(author).work.setCheck(item.id, { done: true })).done).toBe(true);
    expect(await ana.work.checklists([t.id])).toEqual({ [t.id]: { done: 1, total: 1 } });
  });
});

describe('the production template behind the permission check', () => {
  it('anyone with task.read reads the template and where a project stands; planning needs task.manage; the template is changed with workflow.design', async () => {
    const { svc, ana, person } = await studio();
    const author = await person('Al', 'author');
    const al = svc.as(author).work;
    expect((await al.productionTemplate()).version).toBe(0);
    expect(await denied(al.planProject({ projectId: 'b1', level: 'book', target: '2027-06-01' }))).toBe(true);
    expect(await denied(al.saveProductionTemplate({ body: await ana.work.productionTemplate(), basedOn: 0 }))).toBe(true);
    const { created } = await ana.work.planProject({ projectId: 'b1', level: 'book', target: '2027-06-01', assignee: author });
    expect(created).toBeGreaterThan(20);
    const v = await al.production('b1', 'book');
    expect([v.plan?.targetDate, v.view.current?.key, v.view.next?.templateKey, v.slipDays]).toEqual(['2027-06-01', 'details', 'b.premise', 0]);
    expect((await al.previewPlan({ projectId: 'b1', level: 'book' })).length).toBe(0); // every phase has its tasks now
    expect((await ana.work.saveProductionTemplate({ body: await ana.work.productionTemplate(), basedOn: 0 })).version).toBe(1);
  });

  it('a sync closes what the Studio’s records and the computer’s facts show is done', async () => {
    const { svc, ana, person } = await studio();
    const author = await person('Al', 'author');
    await ana.work.planProject({ projectId: 'b1', level: 'book', target: '2027-06-01', assignee: author });
    await ana.work.requestApproval({ projectId: 'b1', label: 'Outline approved', approverIds: [author] }).then((a) => svc.as(author).work.respond(a.id, 'approved'));
    const closed = await svc.as(author).work.syncProduction('b1', { hasOutline: true, words: 1000, goalWords: 90000 });
    expect(closed.map((x) => x.title).sort()).toEqual(['Chapter outline', 'Outline review sign-off']);
    expect(await svc.as(author).work.syncProduction('b1', { hasOutline: true })).toEqual([]);
  });

  it('a re-plan moves the date by the slip unless a date is given, and applying it needs task.manage', async () => {
    const { svc, ana, person } = await studio();
    const author = await person('Al', 'author');
    await ana.work.planProject({ projectId: 'b1', level: 'book', target: '2027-06-01' });
    const p = await svc.as(author).work.proposeReplan('b1', '2027-07-01');
    expect([p.from, p.to, p.shiftDays]).toEqual(['2027-06-01', '2027-07-01', 30]);
    expect(await denied(svc.as(author).work.applyReplan('b1', p))).toBe(true);
    expect((await ana.work.applyReplan('b1', p)).targetDate).toBe('2027-07-01');
    expect((await ana.work.proposeReplan('b1')).shiftDays).toBe(0);
  });
});
