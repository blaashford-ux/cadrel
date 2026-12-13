import { useEffect, useState } from 'react';
import type { MarketScope } from './scope.js';

/**
 * Keeps a category or a comparable title with the Series Cadrel is showing (docs/OVERHAUL-PLAN.md step 5): Market is global, and research is
 * kept by saving it to the Series, where Develop lists it and the production plan's Categories and Comps tasks count it. Shown only inside
 * Cadrel with a Series open; Market on its own has no `cadrelScope`.
 */
export function SaveToSeries({ module, id }: { module: 'market' | 'comp'; id: string }) {
  const [scope, setScope] = useState<MarketScope | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    const s = window.cadrelScope;
    if (!s) return;
    let live = true;
    void s.get().then((v) => live && setScope(v), () => undefined);
    const off = s.onChange((v) => setScope(v));
    return () => {
      live = false;
      off();
    };
  }, []);
  if (!scope?.project || !window.cadrelScope?.save || !id) return null;
  const ref = module === 'comp' ? id.toUpperCase() : id;
  const saved = scope.links.some((l) => l.module === module && l.ref === ref);
  const name = scope.projectName ?? 'the series';
  const save = async () => {
    setBusy(true);
    setErr('');
    const r = await window.cadrelScope!.save!(module, ref).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    setBusy(false);
    if (!r.ok) setErr(r.error ?? 'Could not save it.');
    else setScope({ ...scope, links: [...scope.links, { module, ref }] });
  };
  if (saved) return <span className="saved-series" title={`Kept with ${name}`}>✓ Saved to {name}</span>;
  return (
    <>
      <button type="button" disabled={busy} onClick={() => void save()} title={module === 'comp' ? `Keep this book as a comp for ${name}` : `Keep this category for ${name}`}>
        {module === 'comp' ? `Save as a comp for ${name}` : `Save to ${name}`}
      </button>
      {err && <span className="err" role="alert">{err}</span>}
    </>
  );
}
