import { formatDateTime, Table } from '@cadrel/ui';
import { useCallback, useEffect, useState } from 'react';
import { AUDIT_PAGE, type AuditRow } from '@cadrel/kernel';

const clean = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** The areas the log can be narrowed to, by the start of what was done. */
export const AUDIT_AREAS: { prefix: string; name: string }[] = [
  { prefix: 'people.', name: 'People and access' },
  { prefix: 'policy.', name: 'Security policy' },
  { prefix: 'catalogue.', name: 'Series and books' },
  { prefix: 'canon.', name: 'Develop (canon)' },
  { prefix: 'file.', name: 'Files' },
  { prefix: 'pass.', name: 'Editing' },
  { prefix: 'asset.', name: 'Cover and art' },
  { prefix: 'launch.', name: 'Launch' },
  { prefix: 'workflow.', name: 'Workflow and tasks' },
  { prefix: 'market.', name: 'Market' }
];

/** 'people.assignment.grant' → 'Assignment grant': readable without a key, and still exact. */
export function auditActionText(action: string): string {
  const parts = action.split('.');
  const words = (parts.length > 1 ? parts.slice(1) : parts).join(' ').replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * People & access → Audit log: every change the Studio's server recorded, newest first, by whom and to what. Narrow it to a person or an area; older
 * entries load a page at a time. Needs audit.read, which Owners and Admins hold.
 */
export function AuditLog() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [more, setMore] = useState(false);
  const [actor, setActor] = useState('');
  const [area, setArea] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [people, setPeople] = useState<string[]>([]);

  useEffect(() => {
    void Promise.all([window.cadrel.people.state(), window.cadrel.studio.state()]).then(([p, st]) => {
      const out: Record<string, string> = {};
      for (const x of st.tree.projects) out[x.id] = x.name;
      if (p.available) {
        for (const x of p.people) out[x.id] = x.name;
        setPeople(p.people.map((x) => x.id));
        for (const x of p.teams) out[x.id] = x.name;
        for (const x of p.roles) out[x.id] = x.name;
      }
      setNames(out);
    }, () => undefined);
  }, []);

  const load = useCallback(
    (before?: number) =>
      window.cadrel.people.audit({ before, limit: AUDIT_PAGE, actor: actor || undefined, action: area || undefined }).then(
        (page) => {
          setRows((old) => (before ? [...old, ...page] : page));
          setMore(page.length === AUDIT_PAGE);
          setError(null);
        },
        (e) => setError(clean(e))
      ),
    [actor, area]
  );
  useEffect(() => void load(), [load]);

  const name = (id: string | null | undefined) => (id ? names[id] ?? id : '');
  /** A role given or taken away reads as the role, where and to whom, from the entry's detail; anything else is its target's name. */
  const what = (r: AuditRow) => {
    const d = r.detail as { roleId?: string; subject?: { id: string }; scope?: { kind: string; id: string } } | null;
    if (d && d.roleId && d.subject && d.scope) return `${name(d.roleId)} on ${d.scope.kind === 'studio' ? 'the Studio' : name(d.scope.id)}, for ${name(d.subject.id)}`;
    return name(r.target);
  };
  const actors = [...new Set(rows.map((r) => r.actor))];

  return (
    <section className="card" aria-labelledby="al-h">
      <h3 id="al-h">Audit log</h3>
      <p className="muted small">Every change made in this Studio, newest first. Entries are kept by the Studio’s server and cannot be edited or removed.</p>
      <div className="row">
        <select aria-label="By person" value={actor} onChange={(e) => setActor(e.target.value)}>
          <option value="">Everyone</option>
          {[...new Set([...people, ...actors])].map((id) => <option key={id} value={id}>{name(id)}</option>)}
        </select>
        <select aria-label="Area" value={area} onChange={(e) => setArea(e.target.value)}>
          <option value="">Every area</option>
          {AUDIT_AREAS.map((a) => <option key={a.prefix} value={a.prefix}>{a.name}</option>)}
        </select>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!error && rows.length === 0 && <p className="muted small">Nothing recorded{actor || area ? ' that matches' : ''}.</p>}
      {rows.length > 0 && (
        <Table className="audit-table">
          <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">To</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="small muted">{formatDateTime(r.at)}</td>
                <td>{name(r.actor)}</td>
                <td title={r.action}>{auditActionText(r.action)}</td>
                <td>{what(r)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {more && <button type="button" onClick={() => void load(rows[rows.length - 1]?.id)}>Load older entries</button>}
    </section>
  );
}
