import { useEffect, useRef, useState } from 'react';

export interface MenuItem {
  label: string;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick?(): void;
  /** A submenu: picking this shows these in its place, with a way back. */
  items?: MenuItem[];
}

interface Props {
  x: number;
  y: number;
  items: MenuItem[];
  onClose(): void;
  /** Leave keyboard focus (and the text selection) where it is, for menus that act on an editor. */
  keepFocus?: boolean;
}

export function ContextMenu({ x, y, items: top, onClose, keepFocus }: Props) {
  const [sub, setSub] = useState<string | null>(null);
  const inside = top.find((it) => it.label === sub)?.items;
  const items: MenuItem[] = inside ? [{ label: '‹ Back', onClick: () => setSub(null) }, ...inside] : top;
  const pick = (it: MenuItem) => {
    if (it.items) return setSub(it.label);
    if (it.label !== '‹ Back') onClose();
    it.onClick?.();
  };
  const ref = useRef<HTMLDivElement>(null);
  const enabled = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0);
  const [index, setIndex] = useState(enabled[0] ?? -1);
  const [pos, setPos] = useState({ x, y });
  useEffect(() => setIndex(0), [sub]);

  // Keep the menu on screen.
  useEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: Math.max(4, Math.min(x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) });
  }, [x, y, sub]);

  useEffect(() => {
    if (!keepFocus) ref.current?.focus();
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose, keepFocus]);

  const step = (d: 1 | -1) => {
    if (enabled.length === 0) return;
    const at = enabled.indexOf(index);
    setIndex(enabled[(at + d + enabled.length) % enabled.length]);
  };

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      tabIndex={-1}
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else if (e.key === 'ArrowDown') step(1);
        else if (e.key === 'ArrowUp') step(-1);
        else if (e.key === 'Enter' && items[index] && !items[index].disabled) {
          pick(items[index]);
        } else if (e.key === 'ArrowRight' && items[index]?.items) pick(items[index]);
        else if (e.key === 'ArrowLeft' && sub) setSub(null);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {items.map((it, i) => (
        <button
          key={it.label}
          role="menuitem"
          disabled={it.disabled}
          className={(it.danger ? 'danger ' : '') + (i === index ? 'hot' : '')}
          onMouseDown={(e) => keepFocus && e.preventDefault()}
          onMouseEnter={() => !it.disabled && setIndex(i)}
          onClick={() => pick(it)}
        >
          <span>{it.label}</span>
          {(it.hint || it.items) && <span className="hint">{it.items ? '▸' : it.hint}</span>}
        </button>
      ))}
    </div>
  );
}
