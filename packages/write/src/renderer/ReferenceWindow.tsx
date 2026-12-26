import { Modal, Message } from '@cadrel/ui';
import { askConfirm } from '@cadrel/ui';
import { reportPage } from '../shared/analysis/page';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TreeNode } from '../shared/api';
import { relativeTo } from '../shared/projects';
import { Icon } from './Icon';
import { rowsFiles } from './treeRows';

interface Props {
  root: TreeNode | null;
  /** The folder the files are named relative to (the project, or the folder that is open). */
  base: string;
  /** A file to show at once, if one was asked for. */
  initial?: string | null;
  onClose(): void;
  /** Every other book and project, for *View all*. Their files are read here and never saved to (docs/UX-PLAN.md step 7). */
  others?: { name: string; path: string }[];
  /** Puts a copy of a file from elsewhere into the open project. */
  onCopy?(name: string, text: string): Promise<void>;
  /** After a file was moved here. */
  onMoved?(): void;
}

const W = 460;
const H = 520;

/**
 * Check Reference: another file, read-only, in a window that floats over the app. It is not a modal: nothing is dimmed or blocked, it keeps
 * its place in front when the editor has focus, and it can be dragged and resized, so the writer can read it while typing into their own document.
 */
export function ReferenceWindow({ root, base, initial = null, onClose, others = [], onCopy, onMoved }: Props) {
  // Cadrel's own ways of getting to a file's home or bringing it here; Write on its own has neither
  const scope = (window as unknown as { cadrelScope?: { openFolder?(f: string): Promise<void>; moveHere?(file: string, folder: string): Promise<void> } }).cadrelScope;
  const [all, setAll] = useState(false);
  /** The project being looked into, once one is picked under View all. */
  const [other, setOther] = useState<{ name: string; path: string; files: string[] } | null>(null);
  const [copied, setCopied] = useState('');
  /** Docked to the right of the chapter, so both can be read side by side. */
  const [beside, setBeside] = useState(false);
  useEffect(() => {
    document.body.classList.toggle('ref-beside', beside);
    return () => document.body.classList.remove('ref-beside');
  }, [beside]);
  const [file, setFile] = useState<string | null>(initial);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState(() => ({ x: Math.max(8, window.innerWidth - W - 24), y: 72 }));
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  const files = useMemo(() => rowsFiles(root).map((p) => ({ path: p, rel: relativeTo(base, p) })), [root, base]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return files.filter((f) => !q || f.rel.toLowerCase().includes(q)).slice(0, 200);
  }, [files, query]);

  // Read the file, and again when the window regains focus, so a reference someone else just changed is not out of date. Read only: nothing is written.
  useEffect(() => {
    if (!file) return;
    let live = true;
    const read = () =>
      window.cadrelWrite.readFile(file).then(
        (r) => live && (setText(r.text), setError('')),
        (e) => live && setError(String((e as Error)?.message ?? e))
      );
    void read();
    window.addEventListener('focus', read);
    return () => {
      live = false;
      window.removeEventListener('focus', read);
    };
  }, [file]);

  const report = useMemo(() => reportPage(text), [text]);
  const outside = !!file && !file.startsWith(`${base}/`) && !file.startsWith(`${base}\\`);
  const elsewhere = others.find((o) => file?.startsWith(`${o.path}/`) || file?.startsWith(`${o.path}\\`));
  const look = (o: { name: string; path: string }) =>
    void window.cadrelWrite.scanFolder(o.path).then((tree) => setOther({ ...o, files: rowsFiles(tree) }), (e) => setError(String((e as Error)?.message ?? e)));
  const clamp = (x: number, y: number) => ({
    x: Math.min(Math.max(0, x), Math.max(0, window.innerWidth - 80)),
    y: Math.min(Math.max(0, y), Math.max(0, window.innerHeight - 40))
  });
  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (drag.current) setPos(clamp(e.clientX - drag.current.dx, e.clientY - drag.current.dy));
  };
  const onUp = () => (drag.current = null);

  return (
    <Modal backdrop={null} ref={box} className="ref-window" aria-label="Reference" style={beside ? undefined : { left: pos.x, top: pos.y, width: W, height: H }} data-beside={beside || undefined}>
      <div className="ref-head" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <strong className="ref-title">{file ? relativeTo(elsewhere && outside ? elsewhere.path : base, file) : 'Check Reference'}</strong>
        {file && <button type="button" title="Choose another file" onClick={() => (setFile(null), setText(''), setCopied(''))}>Change</button>}
        <button type="button" aria-pressed={beside} title="Keep it beside the chapter" onClick={() => setBeside((v) => !v)}>Beside</button>
        <button type="button" aria-label="Close reference" title="Close" onClick={onClose}><Icon name="close" size={14} /></button>
      </div>
      {!file ? (
        <div className="ref-pick">
          <input autoFocus aria-label="Find a file" placeholder="Find a file to read…" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && shown[0] && setFile(shown[0].path)} />
          {shown.length === 0 ? <p className="muted">No files match.</p> : shown.map((f) => <button key={f.path} type="button" className="ref-item" onClick={() => setFile(f.path)}>{f.rel}</button>)}
          {others.length > 0 && !all && <button type="button" onClick={() => setAll(true)}>View all books and projects</button>}
          {all && !other && others.filter((o) => o.path !== base).map((o) => <button key={o.path} type="button" className="ref-item" onClick={() => look(o)}>{o.name} ›</button>)}
          {all && other && (
            <>
              <button type="button" onClick={() => setOther(null)}>‹ All books and projects</button>
              <p className="muted small">{other.name}: read only</p>
              {other.files.filter((p) => !query.trim() || relativeTo(other.path, p).toLowerCase().includes(query.trim().toLowerCase())).slice(0, 200).map((p) => (
                <button key={p} type="button" className="ref-item" onClick={() => setFile(p)}>{relativeTo(other.path, p)}</button>
              ))}
            </>
          )}
        </div>
      ) : (
        <>
          {error && <Message tone="error" role="alert">{error}</Message>}
          {outside && (
            <Message className="ref-outside" role="status">
              From <strong>{elsewhere?.name ?? 'another project'}</strong>, read only.{' '}
              {elsewhere && scope?.openFolder && <button type="button" onClick={() => void scope.openFolder!(elsewhere.path.split(/[\\/]/).pop()!).then(onClose)}>Go to it</button>}{' '}
              {elsewhere && scope?.moveHere && onCopy && <button type="button" onClick={() => void askConfirm({ title: 'Move it here?', body: `It leaves ${elsewhere.name} and comes into this one, with its history and notes.`, action: 'Move' }).then(async (yes) => yes && (await scope.moveHere!(file!, base).then(() => (onMoved?.(), onClose()), (e) => setError(String((e as Error)?.message ?? e)))))}>Move here</button>}{' '}
              {onCopy && <button type="button" disabled={!text || !!copied} onClick={() => void onCopy(file!.split(/[\\/]/).pop()!, text).then(() => setCopied('Copied.'), (e) => setError(String((e as Error)?.message ?? e)))}>Copy here</button>} {copied}
            </Message>
          )}
          {report ? (
            <iframe className="ref-report" title={`${relativeTo(base, file)} (read only)`} sandbox="allow-same-origin" srcDoc={report} />
          ) : (
            <pre className="ref-text" tabIndex={0} aria-label={`${relativeTo(base, file)} (read only)`}>{text}</pre>
          )}
        </>
      )}
    </Modal>
  );
}
