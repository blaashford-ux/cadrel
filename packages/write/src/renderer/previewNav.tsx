import { useState } from 'react';
import { BLOCK_NAME, type OutlineChapter, type OutlineBlock } from '../shared/export/structure';
import { requestWrite } from './writeRequest';

/** A block picked in a preview: where it is in the manuscript, in words a person can read. */
export interface Picked {
  chapterId: string;
  chapterTitle: string;
  chapterIndex: number;
  b: number;
  kind: OutlineBlock['kind'];
  label: string;
  text: string;
}

export function pick(outline: readonly OutlineChapter[] | undefined, chapterId: string, b: number): Picked | null {
  const ci = outline?.findIndex((c) => c.id === chapterId) ?? -1;
  const c = outline?.[ci];
  const blk = c?.blocks.find((x) => x.index === b);
  return c && blk ? { chapterId, chapterTitle: c.title, chapterIndex: ci, b, kind: blk.kind, label: blk.label, text: blk.text } : null;
}

/** Leaves the block for Write and asks the shell to show Write. */
export async function editInWrite(file: string, p: Picked): Promise<void> {
  requestWrite({ file, chapterId: p.chapterId, chapterTitle: p.chapterTitle, chapterIndex: p.chapterIndex, block: p.b, kind: p.kind, quote: p.text });
  await window.cadrelWrite.goToWrite?.();
}

/** What is selected in the preview, and the way to its text in Write. */
export function BlockBar({ file, picked, onClear }: { file: string; picked: Picked | null; onClear(): void }) {
  if (!picked) return <div className="preview-select muted small">Click a paragraph, heading or other block in the preview to find it in your manuscript.</div>;
  return (
    <div className="preview-select" role="status">
      <strong>{BLOCK_NAME[picked.kind]}</strong>
      <span className="muted small"> · {picked.chapterTitle}</span>
      {picked.text && picked.kind !== 'heading' && <span className="muted small"> · “{picked.text.slice(0, 50)}”</span>}
      <span className="spacer" />
      <button type="button" className="small" onClick={() => void editInWrite(file, picked)}>
        Edit in Write
      </button>
      <button type="button" className="small" onClick={onClear} aria-label="Clear selection">
        ×
      </button>
    </div>
  );
}

/** The chapters and their blocks, beside the preview. */
export function StructurePanel({ outline, selected, onPick }: { outline: readonly OutlineChapter[]; selected: Picked | null; onPick(chapterId: string, b: number): void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <nav className="structure" aria-label="Book structure">
      {outline.map((c) => {
        const here = open === c.id || selected?.chapterId === c.id;
        return (
          <div key={c.id} className="structure-chapter">
            <button type="button" className={`structure-head${selected?.chapterId === c.id ? ' on' : ''}`} aria-expanded={here} onClick={() => (setOpen(here && open === c.id ? null : c.id), onPick(c.id, -1))}>
              {c.title || '(untitled)'}
            </button>
            {here && (
              <ul>
                {c.blocks
                  .filter((b) => b.index >= 0 && b.kind !== 'pagebreak' && b.kind !== 'space')
                  .map((b) => (
                    <li key={b.index}>
                      <button type="button" className={`structure-block${selected?.chapterId === c.id && selected.b === b.index ? ' on' : ''}`} onClick={() => onPick(c.id, b.index)}>
                        <span className="muted small">{b.label}</span> {b.text.slice(0, 40)}
                      </button>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}
