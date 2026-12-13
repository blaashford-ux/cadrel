// @vitest-environment jsdom
// People & access (docs/OVERHAUL-PLAN.md section 8): one page with tabs; who holds what on each series in a grid; an invitation that brings someone
// from outside straight onto a series until a date; the Studio role; and the audit log for those who may read it.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultRoles } from '@cadrel/kernel';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = '2026-06-01T00:00:00.000Z';
const person = (id: string, name: string, kind = 'employee') => ({ id, studioId: 'st', name, email: `${id}@x.test`, kind, deactivatedAt: null, createdAt: NOW, createdBy: 'ana', updatedAt: NOW, updatedBy: 'ana' });
const assign = (id: string, who: string, key: string, scope: { kind: string; id: string }, expiresAt: string | null = null) => ({ id, studioId: 'st', subject: { kind: 'person', id: who }, roleId: `role_${key}`, scope, expiresAt, grantedBy: 'ana', grantedAt: NOW });
let mayAudit = true;
const state = () => ({
  available: true, studioId: 'st', me: 'ana',
  people: [person('ana', 'Ana'), person('ed', 'Ed', 'guest')], deactivated: [], teams: [], penNames: [],
  roles: defaultRoles().map((r) => ({ ...r, studioId: 'st', holders: 0 })),
  assignments: [assign('a1', 'ana', 'owner', { kind: 'studio', id: 'st' }), assign('a2', 'ed', 'editor', { kind: 'project', id: 'b1' }, '2026-09-01T23:59:59.000Z')],
  review: [], may: { people: true, teams: true, roles: true, audit: mayAudit }
});
const tree = { projects: [
  { id: 's1', name: 'Dragon Rider', parentId: null, status: 'active' },
  { id: 'b1', name: 'Book One', parentId: 's1', status: 'active' },
  { id: 's2', name: 'Night Court', parentId: null, status: 'active' }
] };
const studio = { id: 'st', name: 'Studio', role: 'owner', status: 'ready', recordsOnServer: true, server: null, mailFrom: null };
const bridge = {
  navigate: vi.fn(async () => undefined),
  studios: { get: vi.fn(async () => ({ activeId: 'st', studios: [studio] })), onChange: vi.fn(() => () => undefined), people: vi.fn(async () => ({ reachable: true, invites: [], members: [] })), invitePerson: vi.fn(async () => ({ link: 'cadrel://join/x', expiresAt: NOW, personId: 'new' })) },
  studio: { state: vi.fn(async () => ({ tree })) },
  policy: { state: vi.fn(async () => ({ available: false, reason: 'Not here.' })) },
  people: {
    state: vi.fn(async () => state()),
    visibleProjects: vi.fn(async () => ({ all: false, assigned: [], context: [] })), explainAccess: vi.fn(async () => ({ allowed: true })),
    grant: vi.fn(async () => ({})), revoke: vi.fn(async () => undefined), updatePerson: vi.fn(async () => ({})),
    audit: vi.fn(async () => [{ id: 7, at: NOW, actor: 'ana', action: 'people.assignment.grant', target: 'a2', detail: null }])
  }
};
let People: typeof import('../src/renderer/People').People;
let openPeople: typeof import('../src/renderer/People').openPeople;
let root: Root;
let host: HTMLElement;

beforeAll(async () => {
  (window as unknown as { cadrel: unknown }).cadrel = bridge;
  ({ People, openPeople } = await import('../src/renderer/People'));
});
beforeEach(() => {
  mayAudit = true;
  for (const f of [bridge.people.grant, bridge.people.revoke, bridge.people.updatePerson, bridge.people.audit]) f.mockClear();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const tabNames = () => [...host.querySelectorAll('.people-tabs [role="tab"]')].map((b) => b.textContent);
const click = async (el: Element | null | undefined) => { await act(async () => (el as HTMLElement).click()); await settle(); };
const tab = (name: string) => [...host.querySelectorAll('.people-tabs [role="tab"]')].find((b) => b.textContent === name);
const pick = async (label: string, value: string) => {
  const el = host.querySelector(`[aria-label="${label}"]`) as HTMLSelectElement | HTMLInputElement;
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
  await settle();
};

describe('People & access', () => {
  it('is one page with tabs for everything about people, the audit log only for those who may read it', async () => {
    await act(async () => root.render(<People />));
    await settle();
    expect(tabNames()).toEqual(['Members', 'Invitations', 'Access by series', 'Roles', 'Teams', 'Security', 'Audit log']);
    act(() => root.unmount());
    mayAudit = false;
    root = createRoot(host);
    await act(async () => root.render(<People />));
    await settle();
    expect(tabNames()).not.toContain('Audit log');
  });

  it('Access by series shows each person’s roles on each series, a book’s role under its series, and gives a role on a series from the cell', async () => {
    openPeople('access');
    await act(async () => root.render(<People />));
    await settle();
    const heads = [...host.querySelectorAll('.access-grid thead th')].map((t) => t.textContent);
    expect(heads[1]).toContain('Dragon Rider');
    expect(heads[2]).toContain('Night Court');
    const edRow = [...host.querySelectorAll('.access-grid tbody tr')].find((r) => r.querySelector('th')?.textContent === 'Ed')!;
    const chips = (i: number) => [...edRow.querySelectorAll('td')[i].querySelectorAll('.access-chip')].map((c) => c.textContent);
    expect(chips(0)).toEqual(['Book One: Editor · until 2026-09-01×']);
    expect(chips(1)).toEqual([]);
    await pick('Give Ed a role on Night Court', 'role_beta_reader');
    expect(bridge.people.grant).toHaveBeenCalledWith({ subject: { kind: 'person', id: 'ed' }, roleId: 'role_beta_reader', scope: { kind: 'project', id: 's2' } });
    await click(host.querySelector('[aria-label="Remove Editor on Book One from Ed"]'));
    expect(bridge.people.revoke).toHaveBeenCalledWith('a2');
  });

  it('an invitation can bring a guest from outside straight onto a series, with a role, until a date', async () => {
    await act(async () => root.render(<People />));
    await settle();
    await click(tab('Invitations'));
    await pick('Name', 'Flo');
    await pick('Studio role', 'guest');
    await pick('On the series', 's1');
    await pick('With the role', 'role_editor');
    await pick('Access ends on', '2026-08-31');
    await act(async () => (host.querySelector('form.row') as HTMLFormElement).requestSubmit());
    await settle();
    expect(bridge.studios.invitePerson).toHaveBeenCalled();
    expect(bridge.people.updatePerson).toHaveBeenCalledWith('new', { kind: 'guest' });
    expect(bridge.people.grant).toHaveBeenCalledWith({ subject: { kind: 'person', id: 'new' }, roleId: 'role_editor', scope: { kind: 'project', id: 's1' }, expiresAt: '2026-08-31T23:59:59.000Z' });
  });

  it('Members shows each person’s Studio role', async () => {
    await act(async () => root.render(<People />));
    await settle();
    const chips = [...host.querySelectorAll('[title="Studio role"]')].map((c) => c.textContent);
    expect(chips).toEqual(['Owner', 'Guest']);
  });

  it('the audit log reads in words, names who and what, and narrows by area', async () => {
    openPeople('audit');
    await act(async () => root.render(<People />));
    await settle();
    const row = host.querySelector('.audit-table tbody tr')!;
    expect(row.textContent).toContain('Ana');
    expect(row.textContent).toContain('Assignment grant');
    await pick('Area', 'people.');
    expect(bridge.people.audit).toHaveBeenLastCalledWith({ before: undefined, limit: 50, actor: undefined, action: 'people.' });
  });
});
