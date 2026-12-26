import { useEffect, useState } from 'react';

type Link = { id?: string; name: string; url: string };

/** The Studio's community links. A Book's Community page only switches each one on or off (docs/UX-PLAN.md D3). */
export function Communities() {
  const api = window.cadrel.communities;
  const [links, setLinks] = useState<Link[]>([]);
  const [saved, setSaved] = useState('[]');
  const [message, setMessage] = useState('');
  useEffect(() => void api?.list().then((l) => (setLinks(l), setSaved(JSON.stringify(l))), () => undefined), []);
  if (!api) return null;
  const change = (i: number, patch: Partial<Link>) => setLinks(links.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const save = async () => {
    try {
      const l = await api.save(links);
      setLinks(l);
      setSaved(JSON.stringify(l));
      setMessage('Saved.');
    } catch (e) {
      setMessage(String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
  };
  return (
    <section className="card" aria-labelledby="s-communities">
      <h3 id="s-communities">Community links</h3>
      <p className="muted small">Kept for the whole Studio. A new one is on in every Book until it is switched off in that Book’s back matter.</p>
      {links.map((x, i) => (
        <div className="row" key={x.id ?? `new${i}`}>
          <input aria-label="Community name" placeholder="Name (e.g. Reader Discord)" value={x.name} onChange={(e) => change(i, { name: e.target.value })} />
          <input aria-label="Community address" placeholder="https://…" value={x.url} onChange={(e) => change(i, { url: e.target.value })} />
          <button type="button" aria-label={`Remove ${x.name || 'community'}`} onClick={() => setLinks(links.filter((_, k) => k !== i))}>✕</button>
        </div>
      ))}
      <div className="row">
        <button type="button" onClick={() => setLinks([...links, { name: '', url: '' }])}>Add a community</button>
        <button type="button" className="primary" disabled={JSON.stringify(links) === saved} onClick={() => void save()}>Save</button>
      </div>
      {message && <p className="muted small" role="status">{message}</p>}
    </section>
  );
}
