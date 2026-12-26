// Undo first, ask second (docs/UX-PLAN.md, The standard): what can be put back just happens, and says so with a way to take it back.
import { useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

export interface UndoOffer {
  message: string;
  undo(): unknown;
}

const SHOW_MS = 10_000;
let show: ((offer: UndoOffer) => void) | null = null;
let pending: UndoOffer | null = null;
let host: { el: HTMLElement; root: Root } | null = null;

function UndoBar() {
  const [offer, setOffer] = useState<(UndoOffer & { n: number }) | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let n = 0;
    show = (o) => (setFailed(null), setOffer({ ...o, n: ++n }));
    if (pending) show(pending);
    pending = null;
    return () => void (show = null);
  }, []);
  useEffect(() => {
    if (!offer || failed) return;
    const t = setTimeout(() => setOffer(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [offer, failed]);
  if (!offer) return null;
  return (
    <div className="cd-undo" role="status">
      <span>{failed ?? offer.message}</span>
      {!failed && (
        <button type="button" onClick={() => void Promise.resolve(offer.undo()).then(() => setOffer(null), (e) => setFailed(`Could not undo: ${e instanceof Error ? e.message : e}`))}>
          Undo
        </button>
      )}
      <button type="button" aria-label="Dismiss" onClick={() => setOffer(null)}>×</button>
    </div>
  );
}

/** Says what was just done, with Undo. It outlives the page it was done on. */
export function offerUndo(message: string, undo: () => unknown): void {
  if (show) return show({ message, undo });
  pending = { message, undo };
  if (host?.el.isConnected) return;
  const el = document.createElement('div');
  document.body.append(el);
  host = { el, root: createRoot(el) };
  host.root.render(<UndoBar />);
}
