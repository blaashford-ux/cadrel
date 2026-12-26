import { Menu } from '@cadrel/ui';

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

/** The cover's right-click menu, in the shared menu. */
export function LayerMenu({ x, y, entries, onClose, label = 'Cover menu' }: { x: number; y: number; entries: MenuEntry[]; onClose: () => void; label?: string }) {
  return <Menu x={x} y={y} label={label} className="cv-menu" onClose={onClose} items={entries.map((e) => ({ label: e.label, hint: e.keys, why: e.why, disabled: e.disabled, gap: e.gap, onClick: e.onPick }))} />;
}
