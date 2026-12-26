// Every modal dialog keeps Tab inside it, including the ones built before `Dialog` (docs/UX-PLAN.md G3). Installed once per window.
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function trapDialogs(doc: Document = document): () => void {
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || e.defaultPrevented) return;
    const open = doc.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
    const box = open[open.length - 1];
    if (!box) return;
    const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => !x.closest('[hidden]'));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first) return e.preventDefault();
    const at = doc.activeElement;
    if (!box.contains(at)) (e.preventDefault(), (e.shiftKey ? last! : first).focus());
    else if (!e.shiftKey && at === last) (e.preventDefault(), first.focus());
    else if (e.shiftKey && (at === first || at === box)) (e.preventDefault(), last!.focus());
  };
  doc.addEventListener('keydown', key);
  return () => doc.removeEventListener('keydown', key);
}
