import { useEffect, useRef } from 'react';

export interface MenuEntry {
  label: string;
  keys?: string;
  disabled?: boolean;
  /** Why it cannot be done now, shown when it is grey. */
  why?: string;
  onPick?: () => void;
  /** A line above this entry. */
  gap?: boolean;
}

/** The cover's right-click menu: arrows move, Enter picks, Escape or a click elsewhere closes, and it stays inside the window. */
export function LayerMenu({ x, y, entries, onClose, label = 'Cover menu' }: { x: number; y: number; entries: MenuEntry[]; onClose: () => void; label?: string }) {
  const box = useRef<HTMLUListElement>(null);
  const items = () => [...(box.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
  useEffect(() => {
    const el = box.current!;
    const back = document.activeElement as HTMLElement | null;
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - r.width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 4))}px`;
    items()[0]?.focus();
    return () => back?.focus();
  }, [x, y]);
  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    const all = items();
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape' || e.key === 'Tab') (e.preventDefault(), onClose());
    else if (e.key === 'ArrowDown') (e.preventDefault(), all[(i + 1) % all.length]?.focus());
    else if (e.key === 'ArrowUp') (e.preventDefault(), all[(i - 1 + all.length) % all.length]?.focus());
  };
  return (
    <div className="ctx-backdrop" onPointerDown={(e) => (e.stopPropagation(), e.target === e.currentTarget && onClose())} onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), onClose())}>
      <ul ref={box} className="ctx-menu cv-menu" role="menu" aria-label={label} style={{ left: x, top: y }} onKeyDown={onKey}>
        {entries.map((it) => (
          <li key={it.label} role="none" className={it.gap ? 'gap' : ''}>
            <button type="button" role="menuitem" disabled={it.disabled} onClick={() => (onClose(), it.onPick?.())}>
              <span>{it.label}</span>
              {it.disabled && it.why ? <span className="muted small">{it.why}</span> : it.keys && <span className="muted small">{it.keys}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
