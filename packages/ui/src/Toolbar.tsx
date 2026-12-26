// A toolbar that never wraps (docs/UX-PLAN.md, H2): one row, with what does not fit behind a ⋯ button.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import './toolbar.css';

export function Toolbar({ className = '', children }: { className?: string; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState<number>();

  const measure = () => {
    const el = row.current;
    if (!el) return;
    const tallest = Math.max(0, ...Array.from(el.children, (c) => (c as HTMLElement).offsetHeight));
    if (!tallest) return;
    setHeight(tallest);
    const first = (el.firstElementChild as HTMLElement).offsetTop;
    setMore(Array.from(el.children, (c) => (c as HTMLElement).offsetTop).some((top) => top >= first + tallest));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !row.current) return;
    // the buttons are watched as well as the row: its height is fixed here, so a button changing size would not move it
    const watch = new ResizeObserver(measure);
    watch.observe(row.current);
    for (const c of Array.from(row.current.children)) watch.observe(c);
    return () => watch.disconnect();
  });
  useEffect(() => {
    if (!open) return;
    const shut = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !row.current?.parentElement?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', shut);
    window.addEventListener('keydown', shut);
    return () => {
      window.removeEventListener('mousedown', shut);
      window.removeEventListener('keydown', shut);
    };
  }, [open]);

  return (
    <div className={`tb${open && more ? ' tb-open' : ''}`} style={{ height }}>
      <div ref={row} className={`tb-row ${className}`} style={{ maxHeight: open ? undefined : height }}>
        {children}
      </div>
      {more && (
        <button type="button" className="tb-more" aria-label="More buttons" aria-expanded={open} onClick={() => setOpen(!open)}>
          ⋯
        </button>
      )}
    </div>
  );
}
