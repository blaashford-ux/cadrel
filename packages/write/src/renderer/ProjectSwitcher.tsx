import { useEffect, useRef, useState } from 'react';
import { StageChip } from './StageChip';
import { byRecentlyOpened, type ProjectSummary } from '../shared/projects';
import { Icon } from './Icon';

interface Props {
  /** Name shown on the button: the project, or the folder when it isn't one. */
  name: string;
  isProject: boolean;
  projects: ProjectSummary[];
  currentPath: string | null;
  /** Paths of the projects opened on this device, most recent first. */
  openedOrder: string[];
  onOpen(path: string): void;
  onHome(): void;
  onNew?(): void;
  /** Absent where the app can't open arbitrary folders (the phone). */
  onOpenFolder?(): void;
  /** Absent in Cadrel Reader, where a project has no settings or progress of its own to open. */
  onSettings?(): void;
  onProgress?(): void;
  /** Opens a file read-only in a floating window, to read while writing in the open one. */
  onCheckReference?(): void;
  /** Inside Cadrel the shell's header already picks the Series and Book: this menu then keeps only the open project's own actions, with no way to another project. */
  scoped?: boolean;
}

/** The sidebar header: the open project's name, with a menu to jump to another project or back to the Projects home. */
export function ProjectSwitcher({ name, isProject, projects, currentPath, openedOrder, onOpen, onHome, onNew, onOpenFolder, onSettings, onProgress, onCheckReference, scoped }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);

  // The projects opened most recently come first; ones never opened here follow, newest edit first.
  const recent = byRecentlyOpened(projects, openedOrder, currentPath).slice(0, 6);

  return (
    <div className="switcher" ref={root}>
      <button type="button" className="switcher-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title={scoped ? undefined : "Switch project (Ctrl+K)"}>
        <Icon name={isProject ? 'book' : 'folder'} size={15} />
        <span className="switcher-name">{name}</span>
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div className="switcher-menu" role="menu">
          {onCheckReference && (
            <>
              <button type="button" role="menuitem" title="Read another file in a window that stays in front while you write" onClick={() => (setOpen(false), onCheckReference())}>
                Check Reference…
              </button>
              <div className="mb-sep" />
            </>
          )}
          {isProject && onProgress && onSettings && (
            <>
              <button type="button" role="menuitem" onClick={() => (setOpen(false), onProgress())}>
                Progress…
              </button>
              <button type="button" role="menuitem" onClick={() => (setOpen(false), onSettings())}>
                Project settings…
              </button>
              <div className="mb-sep" />
            </>
          )}
          {!scoped && recent.length > 0 && <div className="switcher-label">Switch to</div>}
          {!scoped && recent.map((p) => (
            <button key={p.path} type="button" role="menuitem" onClick={() => (setOpen(false), onOpen(p.path))}>
              <span className="grow-text">{p.name}</span>
              {p.meta.stage && <StageChip stage={p.meta.stage} />}
            </button>
          ))}
          {!scoped && (
            <>
          <button type="button" role="menuitem" onClick={() => (setOpen(false), onHome())}>
            All projects…
          </button>
          {onNew && (
            <button type="button" role="menuitem" onClick={() => (setOpen(false), onNew())}>
              New project…
            </button>
          )}
          {onOpenFolder && (
            <button type="button" role="menuitem" onClick={() => (setOpen(false), onOpenFolder())}>
              Open folder…
            </button>
          )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
