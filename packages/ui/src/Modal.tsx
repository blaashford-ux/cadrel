// The one frame every dialog is drawn in (docs/UX-PLAN.md step 15): the role, the name it is announced by, and the dimmed page behind it.
// Focus is kept inside by trapDialogs(). Pages give their own contents and classes; they do not build the frame.
import { createElement, forwardRef, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';

export type ModalProps = Omit<HTMLAttributes<HTMLElement>, 'onSubmit'> & {
  /** 'form' when Enter should submit. */
  as?: 'div' | 'form' | 'aside';
  onSubmit?(e: FormEvent<HTMLFormElement>): void;
  /** The dimmed layer behind, with anything it listens for; null for a panel that leaves the page usable. */
  backdrop?: (HTMLAttributes<HTMLDivElement> & Record<`data-${string}`, unknown>) | null;
  children?: ReactNode;
  [data: `data-${string}`]: unknown;
};

export const Modal = forwardRef<HTMLElement, ModalProps>(function Modal({ as = 'div', backdrop, className = 'modal', children, ...rest }, ref) {
  const panel = createElement(as, { ref, role: 'dialog', ...(backdrop === null ? {} : { 'aria-modal': true }), className, ...rest }, children);
  if (backdrop === null) return panel;
  const { className: behind = 'modal-backdrop', ...more } = backdrop ?? {};
  return (
    <div className={behind} {...more}>
      {panel}
    </div>
  );
});
