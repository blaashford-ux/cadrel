/**
 * Unsaved cover work, kept in the browser as the person works, so a page that is redrawn (the Studio refreshing, a moment offline, the window reloading)
 * never costs them their design. A draft is dropped when the cover is saved or when they leave without saving. Never the source of truth: the saved
 * design in the vault is.
 */
import type { CoverKind } from '../../shared/cover/doc';

export interface CoverDraft {
  v: 1;
  kind: CoverKind;
  /** The design file it is a draft of, or null for a cover not saved yet. */
  designPath: string | null;
  name: string;
  /** The design as the text of its file. */
  design: string;
  at: number;
}
const PREFIX = 'cadrel.cover.draft.';
const MAX_BYTES = 3_000_000;

export const draftKey = (projectId: string, designPath: string | null, kind: CoverKind): string => `${PREFIX}${projectId}.${designPath ?? `new-${kind}`}`;

export function readDraft(key: string): CoverDraft | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<CoverDraft>;
    return d && d.v === 1 && typeof d.design === 'string' && (d.kind === 'ebook' || d.kind === 'paperback') ? { v: 1, kind: d.kind, designPath: typeof d.designPath === 'string' ? d.designPath : null, name: typeof d.name === 'string' ? d.name : '', design: d.design, at: typeof d.at === 'number' ? d.at : 0 } : null;
  } catch {
    return null;
  }
}
export function writeDraft(key: string, draft: CoverDraft): void {
  try {
    if (draft.design.length > MAX_BYTES) return;
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // storage full or blocked: the design is still on screen
  }
}
export function clearDraft(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // nothing to clear
  }
}
/** The drafts of one project, newest first. */
export function draftsOf(projectId: string): { key: string; draft: CoverDraft }[] {
  const out: { key: string; draft: CoverDraft }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(`${PREFIX}${projectId}.`)) {
        const d = readDraft(k);
        if (d) out.push({ key: k, draft: d });
      }
    }
  } catch {
    return [];
  }
  return out.sort((a, b) => b.draft.at - a.draft.at);
}
