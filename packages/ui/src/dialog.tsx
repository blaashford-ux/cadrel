// The one dialog (docs/UX-PLAN.md step 15): focus goes into it and stays, Esc and Cancel close it, and focus returns where it was.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function Dialog({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const el = box.current!;
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[autofocus],input,select,textarea') ?? el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
      }
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items[items.length - 1];
      if (!first) return e.preventDefault();
      const at = document.activeElement;
      if (!el.contains(at) || (!e.shiftKey && at === last)) (e.preventDefault(), first.focus());
      else if (e.shiftKey && (at === first || at === el)) (e.preventDefault(), last!.focus());
    };
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      before?.focus?.();
    };
  }, []);
  return (
    <div className="cd-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="cd-dialog" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </div>
  );
}

function NameForm({ title, label, value, action, done }: { title: string; label: string; value: string; action: string; done(name: string | null): void }) {
  const [name, setName] = useState(value);
  return (
    <Dialog title={title} onClose={() => done(null)}>
      <form onSubmit={(e) => (e.preventDefault(), name.trim() && done(name.trim()))}>
        <label className="cd-field">
          {label}
          <input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} />
        </label>
        <div className="cd-actions">
          <button type="button" onClick={() => done(null)}>Cancel</button>
          <button type="submit" className="primary" disabled={!name.trim()}>{action}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Asks for a name. Electron has no `window.prompt`, so this is what every "Copy as…" and "Rename…" uses. Resolves null on Cancel. */
export function askName(opts: { title: string; label?: string; value?: string; action?: string }): Promise<string | null> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const done = (name: string | null) => {
      resolve(name);
      // after the event that closed it has finished
      setTimeout(() => (root.unmount(), host.remove()));
    };
    root.render(<NameForm title={opts.title} label={opts.label ?? 'Name'} value={opts.value ?? ''} action={opts.action ?? 'OK'} done={done} />);
  });
}

/** Asks before something that cannot simply be undone, or that leaves work behind. The button says the action. */
export function askConfirm(opts: { title: string; body: string; items?: string[]; action: string }): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const done = (yes: boolean) => {
      resolve(yes);
      setTimeout(() => (root.unmount(), host.remove()));
    };
    const more = (opts.items?.length ?? 0) - 8;
    root.render(
      <Dialog title={opts.title} onClose={() => done(false)}>
        <p>{opts.body}</p>
        {opts.items && opts.items.length > 0 && (
          <ul>
            {opts.items.slice(0, 8).map((i, n) => <li key={n}>{i}</li>)}
            {more > 0 && <li>and {more} more</li>}
          </ul>
        )}
        <div className="cd-actions">
          <button type="button" onClick={() => done(false)}>Cancel</button>
          <button type="button" autoFocus className="primary" onClick={() => done(true)}>{opts.action}</button>
        </div>
      </Dialog>
    );
  });
}
