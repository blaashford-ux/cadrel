import { askName, askConfirm } from '@cadrel/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AREAS, CAPABILITY_INFO, PERSON_KINDS, type AssignmentRecord, type Person, type RoleRecord, type Team } from '@cadrel/kernel';
import type { PeopleState } from '../shared/api';
import { planStudioTier, STUDIO_TIER_HELP, STUDIO_TIER_NAMES, STUDIO_TIERS, studioTierOf, type StudioTier } from './studioRoles';

const api = window.cadrel.people;
type Ready = Extract<PeopleState, { available: true }>;
export type PeopleRolesTab = 'people' | 'teams' | 'roles' | 'access';
type Tab = PeopleRolesTab;
const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const AREA_CAPS = AREAS.map((a) => ({ id: a.id, label: a.label, caps: [...new Set((['R', 'C', 'W', 'A', 'M'] as const).flatMap((l) => a.caps[l] ?? []))] })).filter((a) => a.caps.length);
const ALL_AREA_CAPS = AREA_CAPS.flatMap((a) => a.caps);

/** People, teams, roles and who holds what: the studio's access, edited here and enforced everywhere by the same permission check. */
/**
 * `tab` given: People & access chooses the tab (Members, Roles, Teams, Access by series) and this shows that one alone, with no tabs of its own.
 */
export function PeopleRoles({ statuses, tab: fixed }: { statuses?: Record<string, string>; tab?: Tab } = {}) {
  const [s, setS] = useState<PeopleState | null>(null);
  const [own, setTab] = useState<Tab>('people');
  const tab = fixed ?? own;
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<Common['projects']>([]);

  const load = useCallback(() => api.state().then(setS, (e) => setError(clean(e))), []);
  useEffect(() => {
    void load();
    void window.cadrel.studio.state().then((st) => setProjects(st.tree.projects.filter((p) => p.status !== 'archived').map((p) => ({ id: p.id, name: p.name, parentId: p.parentId ?? null }))), () => undefined);
  }, [load]);

  /** Runs a change, reloads, and shows a refusal in words instead of failing silently. */
  const act = useCallback(async <T,>(job: () => Promise<T>): Promise<T | undefined> => {
    setError(null);
    try {
      const v = await job();
      await load();
      return v;
    } catch (e) {
      setError(clean(e));
      return undefined;
    }
  }, [load]);

  if (!s) return <section className="card"><p className="muted">Loading…</p></section>;
  if (!s.available) return <section className="card" aria-labelledby="pr-title"><h3 id="pr-title">People and roles</h3><p className="muted">{s.reason}</p></section>;

  const where = (a: { kind: string; id: string }) => (a.kind === 'studio' ? 'the whole studio' : a.kind === 'project' ? projects.find((p) => p.id === a.id)?.name ?? a.id : `file ${a.id}`);
  const nameOf = (a: AssignmentRecord) => (a.subject.kind === 'person' ? [...s.people, ...s.deactivated].find((p) => p.id === a.subject.id)?.name : s.teams.find((t) => t.id === a.subject.id)?.name) ?? a.subject.id;
  const roleName = (id: string) => s.roles.find((r) => r.id === id)?.name ?? id;
  const until = (a: AssignmentRecord) => (a.expiresAt ? `until ${a.expiresAt.slice(0, 10)}` : '');

  return (
    <section className="card people-roles" aria-labelledby="pr-title">
      {!fixed && <div className="card-head"><h3 id="pr-title">People and roles</h3></div>}
      <p className="muted small">
        {tab === 'access'
          ? 'Who has which role on each series. A role on a series covers its books; a role on one book covers that book only. People see only the series they hold a role on.'
          : tab === 'roles'
            ? 'A role is a set of things a person may do. Roles only ever grant; change what a role holds here, and it changes for everyone who holds it.'
            : tab === 'teams'
              ? 'Give a team a role once, and everyone in it has it.'
              : 'Everyone in the Studio. Their Studio role says what they are to the Studio as a whole; what they do in each series is the roles they are given there.'}
      </p>
      {s.review.length > 0 && (
        <div className="banner info" role="status">
          <strong>New capabilities to review.</strong> A newer version added {s.review.map((c) => CAPABILITY_INFO[c]?.toLowerCase() ?? c).join('; ')}. Until you put {s.review.length === 1 ? 'it' : 'them'} in a role, only the Owner has {s.review.length === 1 ? 'it' : 'them'}.{' '}
          <button type="button" className="link" onClick={() => void act(() => api.acknowledgeCapabilities(s.review))}>Mark as reviewed</button>
        </div>
      )}
      {!fixed && <div className="subtabs" role="tablist" aria-label="People and roles">
        {(['people', 'teams', 'roles'] as const).map((t) => <button key={t} type="button" role="tab" className="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t === 'people' ? 'People' : t === 'teams' ? 'Teams' : 'Roles'}</button>)}
      </div>}
      {error && <div className="banner error" role="alert">{error} <button type="button" className="link" onClick={() => setError(null)}>Dismiss</button></div>}
      {tab === 'people' && <PeopleTab s={s} act={act} projects={projects} where={where} roleName={roleName} until={until} statuses={statuses} />}
      {tab === 'teams' && <TeamsTab s={s} act={act} projects={projects} where={where} roleName={roleName} until={until} />}
      {tab === 'roles' && <RolesTab s={s} act={act} where={where} nameOf={nameOf} until={until} />}
      {tab === 'access' && <AccessTab s={s} act={act} projects={projects} roleName={roleName} until={until} />}
    </section>
  );
}

type Act = <T>(job: () => Promise<T>) => Promise<T | undefined>;
interface Common { statuses?: Record<string, string>; s: Ready; act: Act; where: (a: { kind: string; id: string }) => string; until: (a: AssignmentRecord) => string; roleName: (id: string) => string; projects: { id: string; name: string; parentId: string | null }[] }

/** "Give a role" for a person or a team: which role, where it applies, and until when. */
function GiveRole({ s, act, projects, subject }: { s: Ready; act: Act; projects: Common['projects']; subject: { kind: 'person' | 'team'; id: string } }) {
  const [roleId, setRoleId] = useState('');
  const [scope, setScope] = useState('studio');
  const [date, setDate] = useState('');
  if (!s.may.roles) return null;
  // A Beta Reader is given projects, never the whole studio (the server refuses it), so that is not offered for them.
  const projectOnly = s.roles.find((r) => r.id === roleId)?.templateKey === 'beta_reader';
  const where = projectOnly && scope === 'studio' ? (projects[0]?.id ?? '') : scope;
  return (
    <div className="row" aria-label="Give a role">
      <select aria-label="Role" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
        <option value="">Give a role…</option>
        {s.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
      <select aria-label="Where it applies" value={where} onChange={(e) => setScope(e.target.value)}>
        {!projectOnly && <option value="studio">Whole studio</option>}
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <label className="inline small muted">until <input type="date" aria-label="Expires on" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <button type="button" disabled={!roleId || !where} onClick={() => void act(() => api.grant({ subject, roleId, scope: where === 'studio' ? { kind: 'studio', id: s.studioId } : { kind: 'project', id: where }, expiresAt: date ? `${date}T23:59:59.000Z` : null })).then(() => (setRoleId(''), setDate('')))}>Give</button>
    </div>
  );
}
/** The only Owner: nothing can remove, expire or deactivate them, so the page does not offer to. */
const lastOwner = (s: Ready, a: AssignmentRecord) => { const r = s.roles.find((x) => x.id === a.roleId); return !!r?.all && r.holders <= 1; };

function Assignments({ list, s, act, where, until, label }: { list: AssignmentRecord[]; s: Ready; act: Act; where: Common['where']; until: Common['until']; label: (a: AssignmentRecord) => string }) {
  if (!list.length) return <p className="muted small">No role yet, so this can do nothing.</p>;
  return (
    <ul className="plain">
      {list.map((a) => (
        <li key={a.id}>
          <span className="grow-text"><strong>{label(a)}</strong> <span className="muted small">for {where(a.scope)} {until(a)}</span></span>
          {s.may.roles && !lastOwner(s, a) && <button type="button" className="link" onClick={() => void act(() => api.revoke(a.id))}>Remove</button>}
          {lastOwner(s, a) && <span className="muted small">the last Owner</span>}
        </li>
      ))}
    </ul>
  );
}

function PeopleTab({ s, act, projects, where, roleName, until, statuses }: Common) {
  const [pick, setPick] = useState<string | null>(s.people[0]?.id ?? null);
  const [form, setForm] = useState({ name: '', email: '', kind: 'employee' });
  const person = s.people.find((p) => p.id === pick) ?? null;
  return (
    <div className="pr-cols">
      <div>
        <ul className="plain pr-list" aria-label="People">
          {s.people.map((p) => (
            <li key={p.id}>
              <button type="button" className={`link grow-text${p.id === pick ? ' on' : ''}`} aria-pressed={p.id === pick} onClick={() => setPick(p.id)}>{p.name}{p.id === s.me ? ' (you)' : ''}</button>
              {statuses?.[p.id] && <span className="chip">{statuses[p.id]}</span>}
              <span className="chip" title="Studio role">{STUDIO_TIER_NAMES[studioTierOf(p, s.assignments, s.roles)]}</span>
            </li>
          ))}
        </ul>
        {s.may.people && (
          <form className="pr-add" onSubmit={(e) => { e.preventDefault(); void act(() => api.createPerson({ name: form.name, email: form.email || null, kind: form.kind })).then((p) => { if (p) { setPick(p.id); setForm({ name: '', email: '', kind: 'employee' }); } }); }}>
            <input aria-label="Name" placeholder="Add a person: name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input aria-label="Email" placeholder="Email (optional)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <select aria-label="Kind" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{PERSON_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
            <button type="submit" disabled={!form.name.trim()}>Add</button>
          </form>
        )}
        {s.deactivated.length > 0 && (
          <details>
            <summary className="small muted">Deactivated ({s.deactivated.length})</summary>
            <ul className="plain">{s.deactivated.map((p) => <li key={p.id}><span className="grow-text">{p.name}</span>{s.may.people && <button type="button" className="link" onClick={() => void act(() => api.setPersonActive(p.id, true))}>Reactivate</button>}</li>)}</ul>
          </details>
        )}
      </div>
      {person ? <PersonDetail key={person.id} person={person} s={s} act={act} projects={projects} where={where} roleName={roleName} until={until} /> : <p className="muted">Choose a person.</p>}
    </div>
  );
}

function PersonDetail({ person, s, act, projects, where, roleName, until }: Common & { person: Person }) {
  const [edit, setEdit] = useState({ name: person.name, email: person.email ?? '', kind: person.kind });
  const [pen, setPen] = useState('');
  const [explain, setExplain] = useState({ cap: 'manuscript.write', scope: 'studio' });
  const [verdict, setVerdict] = useState<{ allowed: boolean; reason: string } | null>(null);
  const mine = s.assignments.filter((a) => a.subject.kind === 'person' && a.subject.id === person.id);
  const myTeams = s.teams.filter((t) => t.memberIds.includes(person.id));
  const myPens = s.penNames.filter((n) => n.personIds.includes(person.id));
  const dirty = edit.name !== person.name || edit.email !== (person.email ?? '') || edit.kind !== person.kind;
  return (
    <div className="pr-detail">
      <h4>{person.name}</h4>
      <div className="row">
        <input aria-label="Name" value={edit.name} disabled={!s.may.people} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
        <input aria-label="Email" placeholder="Email" value={edit.email} disabled={!s.may.people} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
        <select aria-label="Kind" value={edit.kind} disabled={!s.may.people} onChange={(e) => setEdit({ ...edit, kind: e.target.value as Person['kind'] })}>{PERSON_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
        {s.may.people && <button type="button" disabled={!dirty} onClick={() => void act(() => api.updatePerson(person.id, { name: edit.name, email: edit.email || null, kind: edit.kind }))}>Save</button>}
        {s.may.people && !mine.some((a) => lastOwner(s, a)) && <button type="button" onClick={() => void act(() => api.setPersonActive(person.id, false))}>Deactivate</button>}
      </div>

      <h5>Studio role</h5>
      <StudioRole person={person} s={s} act={act} />

      <h5>Roles</h5>
      <Assignments list={mine} s={s} act={act} where={where} until={until} label={(a) => roleName(a.roleId)} />
      <GiveRole s={s} act={act} projects={projects} subject={{ kind: 'person', id: person.id }} />

      <h5>Teams</h5>
      {s.teams.length === 0 ? <p className="muted small">No teams yet.</p> : (
        <div className="row">{s.teams.map((t) => (
          <label key={t.id} className="inline small"><input type="checkbox" disabled={!s.may.teams} checked={myTeams.some((x) => x.id === t.id)} onChange={(e) => void act(() => api.setTeamMember(t.id, person.id, e.target.checked))} /> {t.name}</label>
        ))}</div>
      )}

      <h5>Pen names</h5>
      <div className="row">
        {myPens.map((n) => <span key={n.id} className="chip">{n.displayName}</span>)}
        {myPens.length === 0 && <span className="muted small">None.</span>}
      </div>
      {s.may.people && (
        <div className="row">
          <input aria-label="New pen name" placeholder="Add a pen name" value={pen} onChange={(e) => setPen(e.target.value)} />
          <button type="button" disabled={!pen.trim()} onClick={() => void act(() => api.createPenName({ displayName: pen, personIds: [person.id] })).then(() => setPen(''))}>Add</button>
          {s.penNames.filter((n) => !n.personIds.includes(person.id)).length > 0 && (
            <select aria-label="Share an existing pen name" value="" onChange={(e) => { const n = s.penNames.find((x) => x.id === e.target.value); if (n) void act(() => api.setPenNamePeople(n.id, [...n.personIds, person.id])); }}>
              <option value="">Share an existing one…</option>
              {s.penNames.filter((n) => !n.personIds.includes(person.id)).map((n) => <option key={n.id} value={n.id}>{n.displayName}</option>)}
            </select>
          )}
        </div>
      )}

      {s.may.roles && (
        <>
          <h5>Explain access</h5>
          <div className="row">
            <select aria-label="Action" value={explain.cap} onChange={(e) => setExplain({ ...explain, cap: e.target.value })}>
              {AREA_CAPS.map((a) => <optgroup key={a.id} label={a.label}>{a.caps.map((c) => <option key={c} value={c}>{CAPABILITY_INFO[c] ?? c}</option>)}</optgroup>)}
            </select>
            <select aria-label="On" value={explain.scope} onChange={(e) => setExplain({ ...explain, scope: e.target.value })}>
              <option value="studio">the studio</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button type="button" onClick={() => void api.explainAccess(person.id, explain.cap, explain.scope === 'studio' ? null : explain.scope).then(setVerdict, (e) => setVerdict({ allowed: false, reason: clean(e) }))}>Explain</button>
          </div>
          {verdict && <div className={`banner ${verdict.allowed ? 'info' : ''}`} role="status"><strong>{verdict.allowed ? 'Allowed' : 'Not allowed'}</strong>: {verdict.reason}</div>}
          <SeesProjects personId={person.id} projects={projects} assignments={s.assignments} />
        </>
      )}
    </div>
  );
}

/** Which projects this person can see: the ones they are assigned to. Everyone else's projects are hidden from them. */
function SeesProjects({ personId, projects, assignments }: { personId: string; projects: Common['projects']; assignments: AssignmentRecord[] }) {
  const [seen, setSeen] = useState<{ all: boolean; assigned: string[]; context: string[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setSeen(null);
    setProblem(null);
    void api.visibleProjects(personId).then((v) => live && setSeen(v), (e) => live && setProblem(clean(e)));
    return () => {
      live = false;
    };
  }, [personId, assignments]);
  const name = (id: string) => projects.find((p) => p.id === id)?.name ?? id;
  return (
    <>
      <h5>Series and books they can see</h5>
      {problem && <p className="muted small">{problem}</p>}
      {!problem && !seen && <p className="muted small">Loading…</p>}
      {seen?.all && <p className="muted small">Everything: the Owner and an Admin see all of them.</p>}
      {seen && !seen.all && seen.assigned.length === 0 && <p className="muted small">None. Projects are hidden from people who are not assigned to them; give a role on a project (on its page, under People) to show it. A role at the whole studio does not.</p>}
      {seen && !seen.all && seen.assigned.length + seen.context.length > 0 && (
        <ul className="plain" aria-label="Series and books they can see">
          {seen.assigned.map((id) => <li key={id}>{name(id)}</li>)}
          {seen.context.map((id) => <li key={id} className="muted">{name(id)} <span className="small">(holds a book they are on)</span></li>)}
        </ul>
      )}
    </>
  );
}

function TeamsTab({ s, act, projects, where, roleName, until }: Common) {
  const [name, setName] = useState('');
  return (
    <div>
      {s.teams.length === 0 && <p className="muted">No teams yet. A team gets a role once, and its members have it.</p>}
      {s.teams.map((t) => <TeamCard key={t.id} team={t} s={s} act={act} projects={projects} where={where} roleName={roleName} until={until} />)}
      {s.may.teams && (
        <form className="row" onSubmit={(e) => { e.preventDefault(); void act(() => api.createTeam(name)).then(() => setName('')); }}>
          <input aria-label="Team name" placeholder="New team" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" disabled={!name.trim()}>Add team</button>
        </form>
      )}
    </div>
  );
}

function TeamCard({ team, s, act, projects, where, roleName, until }: Common & { team: Team }) {
  const [name, setName] = useState(team.name);
  const mine = s.assignments.filter((a) => a.subject.kind === 'team' && a.subject.id === team.id);
  return (
    <div className="pr-team">
      <div className="row">
        <input aria-label={`Name of ${team.name}`} value={name} disabled={!s.may.teams} onChange={(e) => setName(e.target.value)} />
        {s.may.teams && <button type="button" disabled={name === team.name} onClick={() => void act(() => api.renameTeam(team.id, name))}>Rename</button>}
        {s.may.teams && <button type="button" className="link" onClick={async () => { if ((await askConfirm({ title: 'Delete team', body: `Delete the team “${team.name}”? Its members stay; they just lose anything the team gave them.`, action: 'Delete' }))) void act(() => api.deleteTeam(team.id)); }}>Delete</button>}
      </div>
      <div className="row">{s.people.map((p) => (
        <label key={p.id} className="inline small"><input type="checkbox" disabled={!s.may.teams} checked={team.memberIds.includes(p.id)} onChange={(e) => void act(() => api.setTeamMember(team.id, p.id, e.target.checked))} /> {p.name}</label>
      ))}</div>
      <Assignments list={mine} s={s} act={act} where={where} until={until} label={(a) => roleName(a.roleId)} />
      <GiveRole s={s} act={act} projects={projects} subject={{ kind: 'team', id: team.id }} />
    </div>
  );
}

function RolesTab({ s, act, where, until, nameOf }: { s: Ready; act: Act; where: Common['where']; until: Common['until']; nameOf: (a: AssignmentRecord) => string }) {
  const [pick, setPick] = useState(s.roles.find((r) => r.templateKey === 'author')?.id ?? s.roles[0]?.id ?? '');
  const [newName, setNewName] = useState('');
  const role = s.roles.find((r) => r.id === pick) ?? null;
  return (
    <div className="pr-cols">
      <div>
        <ul className="plain pr-list" aria-label="Roles">
          {s.roles.map((r) => (
            <li key={r.id}>
              <button type="button" className={`link grow-text${r.id === pick ? ' on' : ''}`} aria-pressed={r.id === pick} onClick={() => setPick(r.id)}>{r.name}</button>
              <span className="muted small" title="People and teams who hold it">{r.holders}</span>
              {r.templateKey && <span className="chip">default</span>}
            </li>
          ))}
        </ul>
        {s.may.roles && (
          <form className="pr-add" onSubmit={(e) => { e.preventDefault(); void act(() => api.createRole({ name: newName })).then((r) => { if (r) { setPick(r.id); setNewName(''); } }); }}>
            <input aria-label="New role name" placeholder="New role" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <button type="submit" disabled={!newName.trim()}>Add</button>
          </form>
        )}
      </div>
      {role ? <RoleEditor key={role.id + role.capabilities.join(',')} role={role} s={s} act={act} onPick={setPick} where={where} until={until} nameOf={nameOf} /> : null}
    </div>
  );
}

function RoleEditor({ role, s, act, onPick, where, until, nameOf }: { role: RoleRecord; s: Ready; act: Act; onPick: (id: string) => void; where: Common['where']; until: Common['until']; nameOf: (a: AssignmentRecord) => string }) {
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description);
  const [caps, setCaps] = useState<Set<string>>(new Set(role.capabilities));
  const [replacement, setReplacement] = useState('');
  const holders = s.assignments.filter((a) => a.roleId === role.id);
  const owner = !!role.all;
  const editable = s.may.roles && !owner;
  const dirty = name !== role.name || description !== role.description || [...caps].sort().join() !== [...role.capabilities].sort().join();
  const toggleArea = (list: string[], on: boolean) => setCaps((c) => { const n = new Set(c); list.forEach((x) => (on ? n.add(x) : n.delete(x))); return n; });
  const others = useMemo(() => s.roles.filter((r) => r.id !== role.id), [s.roles, role.id]);
  return (
    <div className="pr-detail">
      <h4>{role.name}</h4>
      {owner && <p className="muted small">The Owner holds every capability, including ones added later, and cannot be changed or deleted. There must always be at least one Owner.</p>}
      <div className="row">
        <input aria-label="Role name" value={name} disabled={!editable} onChange={(e) => setName(e.target.value)} />
        <input aria-label="Description" className="grow-text" placeholder="What this role is for" value={description} disabled={!editable} onChange={(e) => setDescription(e.target.value)} />
      </div>
      {!owner && (
        <div className="pr-caps" aria-label="Capabilities">
          {AREA_CAPS.map((a) => {
            const all = a.caps.every((c) => caps.has(c));
            const some = a.caps.some((c) => caps.has(c));
            return (
              <fieldset key={a.id}>
                <legend>
                  <label className="inline"><input type="checkbox" disabled={!editable} checked={all} ref={(el) => { if (el) el.indeterminate = some && !all; }} onChange={(e) => toggleArea(a.caps, e.target.checked)} /> <strong>{a.label}</strong></label>
                </legend>
                {a.caps.map((c) => (
                  <label key={c} className="inline pr-cap"><input type="checkbox" disabled={!editable} checked={caps.has(c)} onChange={(e) => toggleArea([c], e.target.checked)} /> {CAPABILITY_INFO[c] ?? c} <code className="muted small">{c}</code></label>
                ))}
              </fieldset>
            );
          })}
        </div>
      )}
      {editable && (
        <div className="row">
          <button type="button" className="primary" disabled={!dirty} onClick={() => void act(() => api.updateRole(role.id, { name, description, capabilities: ALL_AREA_CAPS.filter((c) => caps.has(c)) }))}>Save role</button>
          <button type="button" disabled={!dirty} onClick={() => { setName(role.name); setDescription(role.description); setCaps(new Set(role.capabilities)); }}>Discard</button>
        </div>
      )}
      {s.may.roles && !owner && (
        <div className="row">
          <button type="button" onClick={() => void askName({ title: `Copy ${role.name}`, value: `${role.name} (copy)`, action: 'Copy' }).then((n) => { if (n) void act(() => api.createRole({ name: n, copyFrom: role.id })).then((r) => r && onPick(r.id)); })}>Copy…</button>
          {role.templateKey && <button type="button" onClick={async () => { if ((await askConfirm({ title: 'Reset role', body: `Put “${role.name}” back to what Cadrel ships?`, action: 'Reset' }))) void act(() => api.resetRole(role.id)); }}>Reset to default</button>}
          {role.holders > 0 && (
            <select aria-label="Move its people to" value={replacement} onChange={(e) => setReplacement(e.target.value)}>
              <option value="">Move its people to…</option>
              {others.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          )}
          <button type="button" className="link" disabled={role.holders > 0 && !replacement} onClick={async () => { if ((await askConfirm({ title: 'Delete role', body: `Delete “${role.name}”?${role.holders ? ` Its ${role.holders} assignment${role.holders === 1 ? '' : 's'} move to the role you chose.` : ''}`, action: 'Delete' }))) void act(() => api.deleteRole(role.id, replacement || undefined)).then(() => onPick(others[0]?.id ?? '')); }}>Delete</button>
        </div>
      )}
      <h5>Who holds it</h5>
      <Assignments list={holders} s={s} act={act} where={where} until={until} label={nameOf} />
    </div>
  );
}

/**
 * The person's Studio role, changed in one step (see studioRoles.ts). The role is given before the old ones are taken away, so moving the only
 * Owner to Admin is refused by the server's last-Owner rule rather than leaving the Studio without one.
 */
function StudioRole({ person, s, act }: { person: Person; s: Ready; act: Act }) {
  const tier = studioTierOf(person, s.assignments, s.roles);
  const may = s.may.roles;
  const change = (to: StudioTier) => {
    const plan = planStudioTier(person, to, s.assignments, s.roles);
    void act(async () => {
      if (plan.grant) await api.grant({ subject: { kind: 'person', id: person.id }, roleId: plan.grant, scope: { kind: 'studio', id: s.studioId } });
      for (const id of plan.revoke) await api.revoke(id);
      if (plan.kind) await api.updatePerson(person.id, { kind: plan.kind });
    });
  };
  return (
    <div className="row">
      <select aria-label="Studio role" value={tier} disabled={!may} onChange={(e) => change(e.target.value as StudioTier)}>
        {STUDIO_TIERS.map((t) => <option key={t} value={t}>{STUDIO_TIER_NAMES[t]}</option>)}
      </select>
      <span className="muted small">{STUDIO_TIER_HELP[tier]}</span>
    </div>
  );
}

/**
 * Access by series (docs/OVERHAUL-PLAN.md section 8): each person and team down the side, each series across the top, and in each cell the roles they
 * hold on that series or on one of its books. A role is given on the series from the cell; a role on one book is given from the person (Members).
 */
function AccessTab({ s, act, projects, roleName, until }: Pick<Common, 's' | 'act' | 'projects' | 'roleName' | 'until'>) {
  const series = projects.filter((p) => !p.parentId);
  const booksOf = (id: string) => projects.filter((p) => p.parentId === id);
  const under = (seriesId: string) => {
    const ids = new Map<string, string | null>([[seriesId, null]]);
    // Everything below the series counts, each labelled by the Book it sits in.
    const walk = (id: string, book: string | null) => {
      for (const c of projects.filter((p) => p.parentId === id)) {
        const label = book ?? c.name;
        ids.set(c.id, label);
        walk(c.id, label);
      }
    };
    walk(seriesId, null);
    return ids;
  };
  const rows: { kind: 'person' | 'team'; id: string; name: string }[] = [
    ...s.people.map((p) => ({ kind: 'person' as const, id: p.id, name: p.id === s.me ? `${p.name} (you)` : p.name })),
    ...s.teams.map((t) => ({ kind: 'team' as const, id: t.id, name: `${t.name} (team)` }))
  ];
  // Beta Readers too: a role on a series is how a reader is given it. Owner is never given on a series.
  const offer = s.roles.filter((r) => !r.all);
  if (series.length === 0) return <p className="muted">No series yet. Start one from the Series page, then give people roles on it here.</p>;
  return (
    <div className="access-grid-wrap">
      <table className="access-grid">
        <thead>
          <tr>
            <th scope="col">Person or team</th>
            {series.map((p) => <th key={p.id} scope="col">{p.name}{booksOf(p.id).length ? <span className="muted small"> · {booksOf(p.id).length} book{booksOf(p.id).length === 1 ? '' : 's'}</span> : null}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.kind}:${row.id}`}>
              <th scope="row">{row.name}</th>
              {series.map((p) => {
                const inside = under(p.id);
                const held = s.assignments.filter((a) => a.subject.kind === row.kind && a.subject.id === row.id && a.scope.kind === 'project' && inside.has(a.scope.id));
                const studioWide = s.assignments.some((a) => a.subject.kind === row.kind && a.subject.id === row.id && a.scope.kind === 'studio' && s.roles.find((r) => r.id === a.roleId)?.all);
                return (
                  <td key={p.id}>
                    {studioWide && <span className="chip" title="An Owner has every power on every series">Owner: everything</span>}
                    {held.map((a) => {
                      const book = inside.get(a.scope.id);
                      return (
                        <span key={a.id} className="chip access-chip" title={until(a) || 'No end date'}>
                          {book ? `${book}: ` : ''}{roleName(a.roleId)}{a.expiresAt ? ` · ${until(a)}` : ''}
                          {s.may.roles && <button type="button" className="link" aria-label={`Remove ${roleName(a.roleId)} on ${book ?? p.name} from ${row.name}`} onClick={() => void act(() => api.revoke(a.id))}>×</button>}
                        </span>
                      );
                    })}
                    {s.may.roles && !studioWide && (
                      <select className="access-add" aria-label={`Give ${row.name} a role on ${p.name}`} value="" onChange={(e) => { const roleId = e.target.value; if (roleId) void act(() => api.grant({ subject: { kind: row.kind, id: row.id }, roleId, scope: { kind: 'project', id: p.id } })); }}>
                        <option value="">+</option>
                        {offer.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
