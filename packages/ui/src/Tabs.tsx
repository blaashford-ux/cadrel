// The one tab strip (docs/UX-PLAN.md step 15): the roles, the chosen one, and the arrow keys. The look comes from the class given.
import type { ButtonHTMLAttributes, KeyboardEvent, ReactNode } from 'react';

type Id = string | number | null;

export interface TabItem<T extends Id> {
  id: T;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
  className?: string;
  /** Anything else the tab's button carries, such as taking a file dropped on it. */
  props?: ButtonHTMLAttributes<HTMLButtonElement> & Record<`data-${string}` | `aria-${string}`, unknown>;
}

export interface TabsProps<T extends Id> {
  items: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** What the set of tabs is called. */
  label: string;
  as?: 'div' | 'header' | 'nav';
  className?: string;
  /** The class the chosen tab takes. */
  active?: string;
  tabClass?: string;
  /** Whatever else sits on the same line, after the tabs. */
  children?: ReactNode;
}

/** Left and right (and Home, End) move along a row of tabs, choosing as they go. */
export function tabKeys(e: KeyboardEvent<HTMLElement>): void {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]:not(:disabled)')];
  const at = tabs.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  const to = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (at + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  e.preventDefault();
  tabs[to]!.focus();
  tabs[to]!.click();
}

export function Tabs<T extends Id>({ items, value, onChange, label, as: Box = 'div', className = 'tabs', active = 'active', tabClass, children }: TabsProps<T>) {
  const tabs = items.map((t) => (
        <button
          {...t.props}
          key={String(t.id)}
          type="button"
          role="tab"
          aria-selected={t.id === value}
          className={[tabClass, t.className, t.id === value && active].filter(Boolean).join(' ')}
          disabled={t.disabled}
          title={t.title}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ));
  // Anything else on the line sits beside the tabs, not among them; the wrapper takes no room of its own.
  return (
    <Box className={className} {...(children ? {} : { role: 'tablist', 'aria-label': label })} onKeyDown={tabKeys}>
      {children ? (
        <div role="tablist" aria-label={label} style={{ display: 'contents' }}>
          {tabs}
        </div>
      ) : (
        tabs
      )}
      {children}
    </Box>
  );
}
