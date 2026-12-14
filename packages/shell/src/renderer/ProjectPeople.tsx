import { useCallback, useEffect, useState } from 'react';
import { type Project, type ProjectTree } from '@cadrel/kernel';
import type { PeopleState } from '../shared/api';
import { accessOn, type HeldOn } from './projectAccess';
import { openPeople } from './People';

const api = window.cadrel.people;
type Ready = Extract<PeopleState, { available: true }>;

/**
 * Who can work on this series or book, and with which role. A role given on a series reaches its books, so a Series' people appear on its Books
 * marked as coming from above. Read only: access is given and taken away in one place, People & access (docs/OVERHAUL-PLAN.md section 8).
 */
export function ProjectPeople({ p, tree }: { p: Project; tree: ProjectTree }) {
  const [s, setS] = useState<PeopleState | null>(null);
  const load = useCallback(() => api.state().then(setS, () => setS(null)), []);
  useEffect(() => void load(), [p.id, load]);

  if (!s || !s.available) return null; // the people are not there to show, or this person may not see them
  const ready: Ready = s;

  const nameOf = (a: HeldOn['assignment']) => (a.subject.kind === 'person' ? ready.people.find((x) => x.id === a.subject.id)?.name : ready.teams.find((t) => t.id === a.subject.id)?.name) ?? 'Someone';
  const roleName = (id: string) => ready.roles.find((r) => r.id === id)?.name ?? id;
  const projectName = (id: string | null) => tree.projects.find((x) => x.id === id)?.name ?? 'a project above';
  const held = accessOn(tree, ready.assignments, p.id, ready.studioId);
  return (
    <section className="card" aria-labelledby="pd-people">
      <h3 id="pd-people">People on this project</h3>
      <p className="muted small">What each person can do here is their role. A role given on a project reaches everything under it. Someone with no role here sees nothing of this project.</p>
      {held.length === 0 ? (
        <p className="muted small">No one has been given a role on this project yet.</p>
      ) : (
        <ul className="plain" aria-label={`People on ${p.name}`}>
          {held.map((h) => (
            <li key={h.assignment.id}>
              <span className="grow-text">
                <strong>{nameOf(h.assignment)}</strong>{h.assignment.subject.kind === 'team' ? ' (team)' : ''} <span className="chip">{roleName(h.assignment.roleId)}</span>{' '}
                <span className="muted small">
                  {h.source === 'above' ? `from ${projectName(h.from)}` : h.source === 'studio' ? 'the whole Studio' : 'this project'}
                  {h.assignment.expiresAt ? ` · until ${h.assignment.expiresAt.slice(0, 10)}` : ''}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">Who can work here, and with what role, is set in one place: <button type="button" className="link" onClick={() => openPeople('access')}>Manage access in People &amp; access</button>.</p>
    </section>
  );
}
