// The small shared components (docs/UX-PLAN.md step 15). Their look is components.css.
import type { ButtonHTMLAttributes, HTMLAttributes, LabelHTMLAttributes, ReactNode, TableHTMLAttributes } from 'react';
import './components.css';

const classes = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** A button that does not submit a form unless it is told to. */
export function Button({ kind, className, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'quiet' | 'danger' | 'link' }) {
  return <button type={type} className={classes(kind, className) || undefined} {...rest} />;
}

/** Something the page has to say: what went wrong, a caution, or what happened. */
export function Message({ tone, className, as: Box = 'div', ...rest }: HTMLAttributes<HTMLElement> & { tone?: 'error' | 'warn' | 'info' | ''; as?: 'div' | 'p' }) {
  return <Box className={classes('banner', tone, className)} {...rest} />;
}

/** What a list says when it has nothing in it. */
export function EmptyState({ className, as: Box = 'div', ...rest }: HTMLAttributes<HTMLElement> & { as?: 'div' | 'p' | 'section' | 'li' }) {
  return <Box className={classes('empty', className)} {...rest} />;
}

/** A named box to fill in. */
export function Field({ label, hint, className, children, ...rest }: LabelHTMLAttributes<HTMLLabelElement> & { label?: ReactNode; hint?: ReactNode }) {
  return (
    <label className={classes('field', className)} {...rest}>
      {label !== undefined && <span className="field-label">{label}</span>}
      {children}
      {hint !== undefined && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Table(props: TableHTMLAttributes<HTMLTableElement>) {
  return <table {...props} />;
}
