// Every modal dialog keeps Tab inside it, including the ones built before `Dialog` (docs/UX-PLAN.md G3). Installed once per window.
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Fields that hold a name, an address or a code rather than prose get no spelling underlines (docs/UX-PLAN.md step 23). */
const NOT_PROSE = /\b(name|links?|url|address|email|key|code|search|find|replace|token|id|isbn|asin|invitation|folder|file)\b/i;
function quiet(e: Event): void {
  const t = e.target as HTMLInputElement | null;
  if (!t || t.tagName !== 'INPUT' || t.hasAttribute('spellcheck')) return;
  const said = `${t.getAttribute('aria-label') ?? ''} ${t.placeholder} ${t.name} ${t.labels?.[0]?.textContent ?? ''}`;
  if (['url', 'email', 'search', 'password', 'number', 'tel'].includes(t.type) || NOT_PROSE.test(said)) t.spellcheck = false;
}

export function trapDialogs(doc: Document = document): () => void {
  doc.addEventListener('focusin', quiet);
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
  return () => (doc.removeEventListener('keydown', key), doc.removeEventListener('focusin', quiet));
}
