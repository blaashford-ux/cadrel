// The top of the Overview (docs/UX-PLAN.md step 16): where the book stands, in words, dates and its cover, on one screen.
import { useEffect, useState, type ReactNode } from 'react';
import type { PreviewView, ProductionState } from '../shared/api';
import { day } from './Production';

/** A part of the Overview that is shut until it is wanted; how each was left is remembered. */
export function Fold({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => localStorage.getItem('cadrel.folds') === 'open' || localStorage.getItem(`cadrel.fold.${id}`) === '1');
  return (
    <details className="fold" open={open} onToggle={(e) => { const now = (e.target as HTMLDetailsElement).open; setOpen(now); localStorage.setItem(`cadrel.fold.${id}`, now ? '1' : '0'); }}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

export function Standing({ projectId, words, goal, openNotes, onPlanner }: { projectId: string; words: string; goal: number | null; openNotes: number; onPlanner(): void }) {
  const [plan, setPlan] = useState<ProductionState | null>(null);
  const [cover, setCover] = useState<PreviewView | null>(null);
  useEffect(() => {
    let live = true;
    setPlan(null);
    setCover(null);
    void window.cadrel.work.productionState?.(projectId).then((x) => live && setPlan(x), () => undefined);
    void (async () => {
      const art = await window.cadrel.art?.state(projectId);
      if (!art || !('assets' in art)) return;
      const a = art.assets.find((x) => x.kind === 'cover' && x.projectId === projectId && x.approvedNow !== null);
      if (a) {
        const p = await window.cadrel.art.preview(a.fileId, a.approvedNow!);
        if (live) setCover(p);
      }
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [projectId]);
  const phase = plan?.view.current;
  return (
    <section className="card standing" aria-labelledby="pd-standing">
      {cover?.kind === 'image' && <img className="standing-cover" src={cover.dataUrl} alt="The approved cover" />}
      <div>
        <h3 id="pd-standing">Where it stands</h3>
        <dl className="standing-facts">
          <dt>Words</dt>
          <dd>{words}{goal !== null && ` · ${goal}% of the target`}</dd>
          <dt>Phase</dt>
          <dd>{phase?.name ?? (plan?.plan ? 'Finished' : 'Not planned yet')}</dd>
          <dt>Release</dt>
          <dd>{plan?.plan?.targetDate ? day(plan.plan.targetDate) : 'No date yet'}{!!plan?.slipDays && <span className="warn"> · {plan.slipDays} days behind</span>}</dd>
          <dt>Notes</dt>
          <dd>{openNotes} open</dd>
        </dl>
        <button type="button" className="link" onClick={onPlanner}>All tasks in the Planner</button>
      </div>
    </section>
  );
}
