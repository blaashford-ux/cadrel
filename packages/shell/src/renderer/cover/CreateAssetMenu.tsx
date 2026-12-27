import { useState } from 'react';
import { Menu, type MenuItem } from '@cadrel/ui';
import type { CoverKind } from '../../shared/cover/doc';

/** What can be created. Each entry may have sub-entries; more kinds (banner, ad) are added here as data. */
export interface CreateEntry {
  id: string;
  label: string;
  /** What choosing a leaf does. */
  make?: CoverKind;
  /** A wrap sized from the book, or left blank. */
  from?: 'first' | 'blank';
  children?: CreateEntry[];
}
export const CREATE_ENTRIES: readonly CreateEntry[] = [
  { id: 'cover', label: 'Cover', children: [{ id: 'ebook', label: 'eBook', make: 'ebook' }, { id: 'paperback', label: 'Paperback', children: [{ id: 'from-book', label: 'From this book', make: 'paperback', from: 'first' }, { id: 'blank', label: 'Blank', make: 'paperback', from: 'blank' }] }] }
];

/** "Create asset" as a button that opens the shared menu: Cover, with eBook and Paperback under it. */
export function CreateAssetMenu({ onCreate, disabled }: { onCreate: (kind: CoverKind, from?: 'first' | 'blank') => void; disabled?: boolean }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const items = (entries: readonly CreateEntry[]): MenuItem[] =>
    entries.map((e) => ({ label: e.label, items: e.children && items(e.children), onClick: e.make && (() => onCreate(e.make!, ...(e.from ? ([e.from] as const) : []))) }));
  return (
    <>
      <button type="button" className="primary" aria-haspopup="menu" aria-expanded={!!at} disabled={disabled} onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setAt(at ? null : { x: r.left, y: r.bottom + 4 });
      }}>Create asset ▾</button>
      {at && !disabled && <Menu x={at.x} y={at.y} label="Create asset" items={items(CREATE_ENTRIES)} onClose={() => setAt(null)} />}
    </>
  );
}
