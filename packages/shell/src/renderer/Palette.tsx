// Ctrl+K anywhere: go to any series, book, page or file, or do something (docs/UX-PLAN.md step 14). F1 lists the shortcuts.
import { useEffect, useMemo, useRef, useState } from 'react';
import { childrenOf } from '@cadrel/kernel';
import { Dialog, Table } from '@cadrel/ui';
import type { Page, PaletteMode, StudioState } from '../shared/api';

export interface PaletteItem {
  group: 'Page' | 'Series' | 'Book' | 'File' | 'Action';
  label: string;
  hint?: string;
  run(): unknown;
}

export const SHORTCUTS: [string, string][] = [
  ['Ctrl+K', 'Go to a series, book, page or file, or run an action'],
  ['Ctrl+F', 'Search the page you are on'],
  ['Ctrl+S', 'Save now (Write and documents also save by themselves)'],
  ['Ctrl+comma', 'Settings'],
  ['Esc', 'Close a window or menu'],
  ['F1', 'This list']
];

/** The entries matching every word typed, those that start with what was typed first. */
export function matching(items: PaletteItem[], query: string, limit = 30): PaletteItem[] {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const hits = items.filter((i) => words.every((w) => `${i.label} ${i.hint ?? ''} ${i.group}`.toLowerCase().includes(w)));
  return hits.sort((a, b) => Number(!a.label.toLowerCase().startsWith(q)) - Number(!b.label.toLowerCase().startsWith(q))).slice(0, limit);
}

export function Palette({ mode, pages, studio, onGo, onProject, onFile, onClose }: {
  mode: PaletteMode;
  pages: { page: Page; label: string }[];
  studio: StudioState | null;
  onGo(page: Page): void;
  onProject(id: string): void;
  onFile(path: string): void;
  onClose(): void;
}) {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [files, setFiles] = useState<string[]>([]);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (mode !== 'go') return;
    void window.cadrel.vault.state().then((s) => s.available && setFiles(s.entries.map((e) => e.path)), () => undefined);
  }, [mode]);
  const items = useMemo<PaletteItem[]>(() => {
    const tree = studio?.tree;
    const projects = tree ? childrenOf(tree, null).filter((p) => p.status !== 'archived') : [];
    return [
      ...pages.map((p) => ({ group: 'Page' as const, label: p.label, run: () => onGo(p.page) })),
      ...projects.map((p) => ({ group: 'Series' as const, label: p.name, run: () => onProject(p.id) })),
      ...projects.flatMap((s) => childrenOf(tree!, s.id).filter((b) => b.status !== 'archived').map((b) => ({ group: 'Book' as const, label: b.name, hint: s.name, run: () => onProject(b.id) }))),
      { group: 'Action' as const, label: 'Sync files now', run: () => (onGo('files'), window.cadrel.vault.syncNow()) },
      { group: 'Action' as const, label: 'Check for updates', run: () => onGo('settings') },
      ...files.map((f) => ({ group: 'File' as const, label: f.slice(f.lastIndexOf('/') + 1), hint: f, run: () => onFile(f) }))
    ];
  }, [pages, studio, files, onGo, onProject, onFile]);
  const shown = matching(items, query);
  const choose = (i: PaletteItem | undefined) => {
    if (!i) return;
    onClose();
    void i.run();
  };
  useEffect(() => void list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }), [at, query]);

  if (mode === 'keys') {
    return (
      <Dialog title="Keyboard shortcuts" onClose={onClose}>
        <Table className="keys"><tbody>{SHORTCUTS.map(([k, what]) => <tr key={k}><th scope="row"><kbd>{k}</kbd></th><td>{what}</td></tr>)}</tbody></Table>
        <div className="cd-actions"><button type="button" autoFocus onClick={onClose}>Close</button></div>
      </Dialog>
    );
  }
  return (
    <Dialog title="Go to" onClose={onClose}>
      <input
        autoFocus
        className="palette-input"
        role="combobox"
        aria-label="Go to"
        aria-expanded="true"
        aria-controls="palette-list"
        placeholder="A series, book, page, file or action"
        value={query}
        onChange={(e) => (setQuery(e.target.value), setAt(0))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setAt((n) => Math.min(shown.length - 1, n + 1)));
          else if (e.key === 'ArrowUp') (e.preventDefault(), setAt((n) => Math.max(0, n - 1)));
          else if (e.key === 'Enter') (e.preventDefault(), choose(shown[at]));
        }}
      />
      <ul className="palette-list" id="palette-list" role="listbox" ref={list}>
        {shown.map((i, n) => (
          <li key={`${i.group}|${i.hint ?? ''}|${i.label}`} role="option" aria-selected={n === at} onMouseMove={() => setAt(n)} onClick={() => choose(i)}>
            <span>{i.label}</span>
            <span className="muted small">{i.hint ? `${i.group} · ${i.hint}` : i.group}</span>
          </li>
        ))}
        {shown.length === 0 && <li className="muted">Nothing matches.</li>}
      </ul>
    </Dialog>
  );
}
