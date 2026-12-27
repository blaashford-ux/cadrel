// The one menu (docs/UX-PLAN.md step 15): right-click menus and drop-downs in every app.
import { useEffect, useRef, useState } from 'react';
import './menu.css';

export interface MenuItem {
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Why it cannot be done now, shown in place of the hint while it is grey. */
  why?: string;
  /** A line above this entry. */
  gap?: boolean;
  onClick?(): void;
  /** A submenu: picking this shows these in its place, with a way back. */
  items?: MenuItem[];
  /** A line of small buttons side by side instead of one entry; `label` only names the group. */
  row?: { label: string; short: string; pressed?: boolean; disabled?: boolean; onClick(): void }[];
}

interface Props {
  x: number;
  y: number;
  items: MenuItem[];
  onClose(): void;
  /** Leave keyboard focus (and the text selection) where it is, for menus that act on an editor. */
  keepFocus?: boolean;
  /** What the menu is called. */
  label?: string;
  className?: string;
}

export function Menu({ x, y, items: top, onClose, keepFocus, label, className }: Props) {
  // the way down through the submenus
  const [sub, setSub] = useState<string[]>([]);
  const inside = sub.reduce<MenuItem[] | undefined>((at, label) => at?.find((it) => it.label === label)?.items, top);
  const items: MenuItem[] = sub.length && inside ? [{ label: '‹ Back', onClick: () => setSub(sub.slice(0, -1)) }, ...inside] : top;
  const pick = (it: MenuItem) => {
    if (it.items) return setSub([...sub, it.label]);
    if (it.label !== '‹ Back') onClose();
    it.onClick?.();
  };
  const ref = useRef<HTMLDivElement>(null);
  const enabled = items.map((it, i) => (it.disabled || it.row ? -1 : i)).filter((i) => i >= 0);
  const [index, setIndex] = useState(enabled[0] ?? -1);
  const [pos, setPos] = useState({ x, y });
  useEffect(() => setIndex(0), [sub.length]);

  // Keep the menu on screen.
  useEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) });
  }, [x, y, sub.length]);

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    if (!keepFocus) ref.current?.focus();
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    // Escape closes it even when the focus has been taken elsewhere
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('keydown', esc);
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('blur', onClose);
      if (!keepFocus && ref.current?.contains(document.activeElement)) back?.focus?.();
    };
  }, [onClose, keepFocus]);

  const step = (d: 1 | -1) => {
    if (enabled.length === 0) return;
    const at = enabled.indexOf(index);
    setIndex(enabled[(at + d + enabled.length) % enabled.length]!);
  };

  return (
    <div
      ref={ref}
      className={`context-menu${className ? ` ${className}` : ''}`}
      role="menu"
      aria-label={label ?? 'Menu'}
      tabIndex={-1}
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || e.key === 'Tab') onClose();
        else if (e.key === 'ArrowDown') step(1);
        else if (e.key === 'ArrowUp') step(-1);
        else if (e.key === 'Enter' && items[index] && !items[index].disabled) {
          pick(items[index]);
        } else if (e.key === 'ArrowRight' && items[index]?.items) pick(items[index]);
        else if (e.key === 'ArrowLeft' && sub.length) setSub(sub.slice(0, -1));
        else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          // a letter goes to the next entry that starts with it
          const starting = enabled.filter((i) => items[i]!.label.toLowerCase().startsWith(e.key.toLowerCase()));
          if (!starting.length) return;
          setIndex(starting.find((i) => i > index) ?? starting[0]!);
        } else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {items.map((it, i) => it.row ? (
        <div key={it.label} className="menu-row" role="group" aria-label={it.label}>
          {it.row.map((b) => (
            <button key={b.label} role="menuitemcheckbox" aria-checked={!!b.pressed} aria-label={b.label} title={b.label} disabled={b.disabled} onMouseDown={(e) => keepFocus && e.preventDefault()} onClick={() => (onClose(), b.onClick())}>{b.short}</button>
          ))}
        </div>
      ) : (
        <button
          key={it.label}
          type="button"
          role="menuitem"
          disabled={it.disabled}
          title={it.disabled ? it.why : undefined}
          className={(it.danger ? 'danger ' : '') + (it.gap ? 'gap ' : '') + (i === index ? 'hot' : '')}
          onMouseDown={(e) => keepFocus && e.preventDefault()}
          onMouseEnter={() => !it.disabled && setIndex(i)}
          onClick={() => pick(it)}
        >
          <span>{it.label}</span>
          {(it.hint || it.items || (it.disabled && it.why)) && <span className="hint">{it.items ? '▸' : it.disabled && it.why ? it.why : it.hint}</span>}
        </button>
      ))}
    </div>
  );
}
