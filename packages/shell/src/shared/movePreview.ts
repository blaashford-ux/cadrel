// What a move will do, in plain words, shown before it happens (docs/UX-PLAN.md step 8).
import type { ProjectTree } from '@cadrel/kernel';
import { accessOn } from '../renderer/projectAccess';
import type { PeopleState, VaultState } from './api';

export function movePreview(o: {
  tree: ProjectTree | null;
  people: PeopleState | null;
  vault: VaultState | null;
  paths: string[];
  /** The project folder they are going to. */
  toFolder: string;
}): string[] {
  const out: string[] = [];
  const nameOf = (id: string) => (o.people?.available ? o.people.people.find((p) => p.id === id)?.name : o.vault?.available ? o.vault.people.find((p) => p.id === id)?.name : undefined) ?? 'someone';
  if (o.vault?.available) {
    for (const path of o.paths) {
      const lock = o.vault.entries.find((e) => e.path === path)?.lock;
      if (lock) out.push(`${path} is checked out by ${nameOf(lock.personId)}`);
    }
  }
  const folderId = (folder: string) => o.tree?.links.find((l) => l.module === 'write' && l.ref === folder)?.projectId;
  if (o.tree && o.people?.available) {
    const ready = o.people;
    const who = (id: string | undefined) => new Set(id ? accessOn(o.tree!, ready.assignments, id, ready.studioId).map((h) => (h.assignment.subject.kind === 'team' ? ready.teams.find((t) => t.id === h.assignment.subject.id)?.name ?? 'a team' : nameOf(h.assignment.subject.id))) : []);
    const before = new Set(o.paths.flatMap((p) => [...who(folderId(p.slice(0, p.indexOf('/'))))]));
    const after = who(folderId(o.toFolder));
    const gain = [...after].filter((n) => !before.has(n));
    const lose = [...before].filter((n) => !after.has(n));
    if (gain.length) out.push(`Gains access: ${gain.join(', ')}`);
    if (lose.length) out.push(`Loses access: ${lose.join(', ')}`);
    if (!gain.length && !lose.length) out.push('The same people can see them afterwards');
  }
  return out;
}
