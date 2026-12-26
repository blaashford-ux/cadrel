/**
 * A Series' or Book's documents (docs/OVERHAUL-PLAN.md step 5): the files in its Write folder that are not the manuscript (premise, outline,
 * series arc, blurb, keywords), so each tool can show and edit the ones its phase needs without opening Write. Reading and saving go through
 * Write's project-file functions, so the same rules hold: the manuscript and exports are never written, a file is replaced only when the
 * caller says so, and what a save overwrites is kept in `.cadrel/previous`. Also what the production rules read: which documents are written
 * and which export formats are there. Electron-free; tested in test/projectDocs.test.ts.
 */
import { nodeFs } from '@cadrel/write/electron/nodeFs';
import type { AgentContext } from '@cadrel/write/src/shared/agent/tools';
import { listProjectFiles, readProjectFile, writeProjectFile, type ProjectFileInfo } from '@cadrel/write/src/shared/agent/projectFiles';
import { addNotes, addNotesAs, getNotes, listChapters, listFiles, readChapter, setPersonNoteStatus, withdrawNote, type NoteInput, type NoteView } from '@cadrel/write/src/shared/agent/tools';
import { ASSISTANT_SKILLS, type JobNote } from '@cadrel/kernel';
import { PROJECT_DOCS } from '@cadrel/kernel';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import type { Tracked } from './tracked';

/** A file a person chose by hand to be the series bible or the outline: any text file in the Series' or its Books' folders. */
export type DocRole = 'bible' | 'outline' | 'blurb' | 'keywords' | 'premise' | 'arc';
export const DOC_ROLES: DocRole[] = ['bible', 'outline', 'blurb', 'keywords', 'premise', 'arc'];
export interface DocRef { folder: string; file: string }
export type Designations = Partial<Record<DocRole, DocRef>>;
const DESIGNATED = '.cadrel/designated-docs.json';
const isRole = (r: unknown): r is DocRole => DOC_ROLES.includes(r as DocRole);
const plainName = (n: string) => !!n && n !== '.' && n !== '..' && !/[\\/:*?"<>|]/.test(n) && !n.startsWith('.');
/** A path inside a folder, with nothing that could leave it or reach a hidden folder. */
const cleanRel = (file: string): string | null => {
  const parts = String(file).split('/').filter(Boolean);
  return parts.length && parts.every(plainName) ? parts.join('/') : null;
};

export interface ProjectDocsList {
  /** The Write folder, or null when the project has none yet. */
  folder: string | null;
  files: ProjectFileInfo[];
  /** Files in the Exports folder, newest first. */
  exports: { name: string; format: string; modified: string }[];
  /** The files chosen by hand as the series bible and the outline, if any. */
  designated: Designations;
}

/** A manuscript is Markdown in the Manuscript folder; analyses and reports kept beside it are not (the same rule as the Editing desk). */
const isManuscriptFile = (rel: string) => /^manuscripts?\//i.test(rel) && /\.(md|markdown)$/i.test(rel) && !/( - analysis( \d+)?|editing report)\.md$/i.test(rel);
const TEXT = /\.(md|markdown|txt|json|html|csv)$/i;
const EXPORT_FORMAT = /\.(epub|pdf|docx)$/i;
const words = (text: string) => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

/** A chapter outline to start from: three acts, the headings the outline tools and Market's keyword suggestions read. */
export const OUTLINE_SKELETON = (title: string) =>
  `# ${title} — chapter outline\n\n## Act one\n\n### Chapter 1\n\n- POV:\n- What happens:\n- How it ends:\n\n## Act two\n\n### Chapter 2\n\n- POV:\n- What happens:\n- How it ends:\n\n## Act three\n\n### Chapter 3\n\n- POV:\n- What happens:\n- How it ends:\n`;

export class ProjectDocs {
  constructor(private readonly root: () => string, private readonly tracked?: Tracked) {}

  private ctx(): AgentContext {
    return { fs: nodeFs, root: this.root(), agent: 'cadrel', agentName: 'Cadrel' };
  }

  async list(folder: string | null): Promise<ProjectDocsList> {
    if (!folder) return { folder: null, files: [], exports: [], designated: {} };
    const { files } = await listProjectFiles(this.ctx(), folder);
    return { folder, files, exports: await this.exportsOf(folder), designated: await this.designations(folder) };
  }

  /** The folder's own path, or null for a name that is not a plain folder name in the Projects folder. */
  private dirOf(folder: string): string | null {
    return plainName(folder) ? path.join(this.root(), folder) : null;
  }

  /** The files chosen by hand as the bible and the outline. A choice whose file is gone is not returned. */
  async designations(folder: string): Promise<Designations> {
    const dir = this.dirOf(folder);
    if (!dir) return {};
    let raw: Record<string, unknown> = {};
    try {
      raw = JSON.parse(await fsp.readFile(path.join(dir, DESIGNATED), 'utf8')) as Record<string, unknown>;
    } catch {
      return {};
    }
    const out: Designations = {};
    for (const role of DOC_ROLES) {
      const r = raw[role] as Partial<DocRef> | undefined;
      const rel = r && typeof r.folder === 'string' && typeof r.file === 'string' ? cleanRel(r.file) : null;
      const base = r && typeof r.folder === 'string' ? this.dirOf(r.folder) : null;
      if (rel && base && (await fsp.stat(path.join(base, ...rel.split('/'))).catch(() => null))?.isFile()) out[role] = { folder: r!.folder as string, file: rel };
    }
    return out;
  }

  /** Chooses (or with null, clears) the file that is the bible or the outline for the project whose folder this is. */
  async designate(folder: string, role: DocRole, ref: DocRef | null): Promise<Designations> {
    const dir = this.dirOf(folder);
    if (!dir || !isRole(role)) throw new Error('That is not a project folder.');
    let all: Record<string, unknown> = {};
    try {
      all = JSON.parse(await fsp.readFile(path.join(dir, DESIGNATED), 'utf8')) as Record<string, unknown>;
    } catch {
      /* none yet */
    }
    if (ref) {
      const rel = cleanRel(ref.file);
      const base = this.dirOf(ref.folder);
      if (!rel || !base || !/\.(md|markdown|txt)$/i.test(rel) || !(await fsp.stat(path.join(base, ...rel.split('/'))).catch(() => null))?.isFile()) throw new Error('That file is not there.');
      all[role] = { folder: ref.folder, file: rel };
    } else delete all[role];
    await fsp.mkdir(path.join(dir, '.cadrel'), { recursive: true });
    await fsp.writeFile(path.join(dir, DESIGNATED), JSON.stringify(all, null, 2), 'utf8');
    return this.designations(folder);
  }

  /** The open notes on one document, as Write's Notes panel shows them. */
  async notes(folder: string, file: string): Promise<NoteView[]> {
    const rel = cleanRel(file);
    if (!rel || !this.dirOf(folder)) return [];
    return (await getNotes(this.ctx(), folder, { file: rel }).catch(() => [])).filter((n) => n.status === 'open' || n.status === 'resolved');
  }

  /**
   * Adds the author's own comment to a document, through the code Write's notes use, so it shows in Write's Notes panel too. It is attached to
   * `quote` (what the person selected, or the document's first line when nothing was); a quote that cannot be found says so.
   */
  async addNote(folder: string, file: string, quote: string, body: string, author: string): Promise<NoteView[]> {
    const rel = cleanRel(file);
    const text = String(body ?? '').trim();
    if (!rel || !this.dirOf(folder) || !/\.(md|markdown)$/i.test(rel)) throw new Error('Notes can be added to Markdown documents.');
    if (!text) throw new Error('Write the note first.');
    const name = author.trim() || 'Author';
    const [r] = await addNotesAs(this.ctx(), folder, { id: `author-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'author'}`, name }, [{ file: rel, kind: 'comment', quote: String(quote ?? '').trim(), body: text }]);
    if (!r?.ok) throw new Error(r?.error ?? 'The note could not be added.');
    return this.notes(folder, rel);
  }

  /** Resolves, reopens or deletes a note made by a person. */
  async setNote(folder: string, id: string, status: 'open' | 'resolved' | 'deleted'): Promise<void> {
    if (!this.dirOf(folder)) throw new Error('That is not a project folder.');
    await setPersonNoteStatus(this.ctx(), folder, String(id), status);
  }

  /** Renames or moves a file within a folder. The manuscript and exports folders are never touched, and nothing is overwritten. */
  async rename(folder: string, from: string, to: string): Promise<{ file: string }> {
    const dir = this.dirOf(folder);
    const a = cleanRel(from);
    const b = cleanRel(to);
    if (!dir || !a || !b) throw new Error('That is not a name this can use.');
    if ([a, b].some((r) => r.split('/').slice(0, -1).some((x) => /^(manuscripts?|exports?)$/i.test(x)))) throw new Error('Files in the Manuscript or Exports folder are changed only in Write.');
    if (!TEXT.test(b)) throw new Error('Keep the file ending in .md, .txt, .json, .html or .csv.');
    const src = path.join(dir, ...a.split('/'));
    const dst = path.join(dir, ...b.split('/'));
    if (!(await fsp.stat(src).catch(() => null))?.isFile()) throw new Error('That file is not there.');
    if (await fsp.stat(dst).catch(() => null)) throw new Error(`${b} already exists.`);
    await fsp.mkdir(path.dirname(dst), { recursive: true });
    if (!(await this.tracked?.rename(src, dst))) await fsp.rename(src, dst);
    return { file: b };
  }

  /** Deletes a file, keeping a copy under .cadrel/trash in the folder. */
  async remove(folder: string, file: string): Promise<void> {
    const dir = this.dirOf(folder);
    const rel = cleanRel(file);
    if (!dir || !rel) throw new Error('That is not a file this can use.');
    if (rel.split('/').slice(0, -1).some((x) => /^(manuscripts?|exports?)$/i.test(x))) throw new Error('Files in the Manuscript or Exports folder are changed only in Write.');
    const src = path.join(dir, ...rel.split('/'));
    if (!(await fsp.stat(src).catch(() => null))?.isFile()) return;
    const keep = path.join(dir, '.cadrel', 'trash');
    await fsp.mkdir(keep, { recursive: true });
    const discard = (x: string) => fsp.rename(x, path.join(keep, `${rel.replace(/\//g, '~')}.${new Date().toISOString().replace(/[:.]/g, '-')}`));
    if (!(await this.tracked?.remove(src, discard))) await discard(src);
  }

  async read(folder: string, file: string): Promise<{ file: string; text: string } | null> {
    const r = await readProjectFile(this.ctx(), folder, file, { maxChars: 120000 }).catch(() => null);
    return r ? { file: r.file, text: r.text } : null;
  }

  /** Saves a document: makes it, or replaces it keeping the old copy. `create` refuses to overwrite one that is there. */
  async save(folder: string, file: string, text: string, create = false): Promise<{ file: string; created: boolean }> {
    const r = await writeProjectFile(this.ctx(), folder, file, String(text), create ? 'create' : 'replace');
    return { file: r.file, created: r.created };
  }

  /** Starts a chapter outline (Outline.md, or Outline 2.md when there is one) and says where it went. */
  async newOutline(folder: string, title: string): Promise<{ file: string }> {
    const have = new Set((await listProjectFiles(this.ctx(), folder)).files.map((f) => f.file.toLowerCase()));
    let n = 1;
    const name = () => (n === 1 ? 'Outline.md' : `Outline ${n}.md`);
    while (have.has(name().toLowerCase())) n++;
    return { file: (await writeProjectFile(this.ctx(), folder, name(), OUTLINE_SKELETON(title), 'create')).file };
  }

  /**
   * The manuscript, for the assistant to read: the files the project set as manuscripts, else the Markdown in its Manuscript folder (analyses and
   * reports beside it left out), in order. Each file is given as the plain text of its chapters (formatting marks gone, a paragraph a line), which
   * is the text Write matches a note's quote against, each chapter headed `## Chapter <n>: <title>`.
   */
  async manuscript(folder: string, designated: string[] = []): Promise<{ file: string; text: string }[]> {
    if (/[\\/]/.test(folder) || folder.startsWith('.')) return [];
    const md = /\.(md|markdown)$/i;
    const files = (await listFiles(this.ctx(), folder).catch(() => [])).map((f) => f.file).filter((f) => (designated.length ? designated.includes(f) && md.test(f) : isManuscriptFile(f)));
    const out: { file: string; text: string }[] = [];
    for (const f of files) {
      const { chapters } = await listChapters(this.ctx(), folder, f).catch(() => ({ chapters: [] as { index: number }[] }));
      const parts: string[] = [];
      for (const c of chapters) {
        const r = await readChapter(this.ctx(), folder, f, c.index).catch(() => null);
        if (r && r.text.trim()) parts.push(`## Chapter ${r.index}: ${r.title || '(before the first heading)'}\n\n${r.text}`);
      }
      if (parts.length) out.push({ file: f, text: parts.join('\n\n') });
    }
    return out;
  }

  /** The manuscript files as written (Markdown), with the heading level that starts a chapter, for the checks that read the source (Format's cleanup). */
  async markdown(folder: string, designated: string[] = []): Promise<{ file: string; text: string; level: number }[]> {
    if (/[\\/]/.test(folder) || folder.startsWith('.')) return [];
    const md = /\.(md|markdown)$/i;
    const files = (await listFiles(this.ctx(), folder).catch(() => [])).map((f) => f.file).filter((f) => (designated.length ? designated.includes(f) && md.test(f) : isManuscriptFile(f)));
    const base = path.join(this.root(), folder);
    let level = 1;
    try {
      const l = (JSON.parse(await fsp.readFile(path.join(base, '.cadrel', 'project.json'), 'utf8')) as { chapterLevel?: unknown }).chapterLevel;
      if (typeof l === 'number' && l >= 1 && l <= 6) level = l;
    } catch {
      /* no project file: level 1 */
    }
    const out: { file: string; text: string; level: number }[] = [];
    for (const f of files) {
      const abs = path.join(base, ...f.split('/'));
      if (path.relative(base, abs).startsWith('..')) continue;
      const text = await fsp.readFile(abs, 'utf8').catch(() => null);
      if (text !== null && text.trim()) out.push({ file: f, text, level });
    }
    return out;
  }

  /** The assistant, as its notes are signed in Write's notes panel. */
  private assistantCtx(): AgentContext {
    return { fs: nodeFs, root: this.root(), agent: 'assistant', agentName: 'Assistant' };
  }

  /**
   * Puts an editing skill's notes in Write's notes panel, through the code Write's own AI reviewers use (the same quote matching, limits and
   * duplicate check), signed "Assistant · Developmental edit" and so on. Each note is placed or comes back with why not.
   */
  async placeNotes(folder: string, skillId: string, notes: JobNote[]): Promise<({ ok: true; id: string } | { ok: false; error: string })[]> {
    const skill = ASSISTANT_SKILLS[skillId];
    const pass = skill?.notes?.pass;
    // the three edits Write knows sign as its own passes; any other check by its name
    const label = pass && pass !== 'proof' ? pass : (skill?.name ?? skillId);
    const out: ({ ok: true; id: string } | { ok: false; error: string })[] = [];
    for (let i = 0; i < notes.length; i += 50) {
      const batch: NoteInput[] = notes.slice(i, i + 50).map((n) => ({ ...n, ...(pass ? { editType: pass } : {}) }));
      try {
        for (const r of await addNotes(this.assistantCtx(), folder, label, batch)) out.push(r.ok ? { ok: true, id: r.id } : { ok: false, error: r.error });
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        for (let k = 0; k < batch.length; k++) out.push({ ok: false, error });
      }
    }
    return out;
  }

  /** Takes the assistant's notes back out (a note the author already accepted stays). */
  async withdrawNotes(folder: string, ids: string[]): Promise<void> {
    for (const id of ids) await withdrawNote(this.assistantCtx(), folder, id).catch(() => undefined);
  }

  /** What the production rules read: the documents in PROJECT_DOCS that have enough words to count, and the export formats present. */
  /** The character and location sheets with something written under their headings (docs/UX-PLAN.md step 10). */
  async sheets(folder: string): Promise<{ character: number; place: number }> {
    const found = { character: 0, place: 0 };
    for (const f of (await this.list(folder)).files) {
      const kind = /(^|\/)characters\//i.test(f.file) ? 'character' : /(^|\/)locations\//i.test(f.file) ? 'place' : null;
      if (!kind) continue;
      const text = (await this.read(folder, f.file))?.text ?? '';
      // headings alone are the empty form a new sheet starts as
      if (text.split('\n').filter((l) => !l.startsWith('#')).join(' ').split(/\s+/).filter((w) => /\p{L}/u.test(w)).length >= 20) found[kind]++;
    }
    return found;
  }

  /** The text of the file chosen for a role, or null when none is (or it is gone). */
  async chosenText(folder: string, role: DocRole): Promise<string | null> {
    const ref = (await this.designations(folder))[role];
    return ref ? ((await this.read(ref.folder, ref.file))?.text ?? null) : null;
  }

  async facts(folder: string | null): Promise<{ docs: string[]; exports: string[] }> {
    if (!folder) return { docs: [], exports: [] };
    const docs: string[] = [];
    const chosen = await this.designations(folder);
    for (const [key, d] of Object.entries(PROJECT_DOCS)) {
      const ref = chosen[key as DocRole];
      const r = ref ? await this.read(ref.folder, ref.file) : await this.read(folder, d.file);
      if (r && words(r.text.replace(/^#.*$/gm, '')) >= d.minWords) docs.push(key);
    }
    return { docs, exports: [...new Set((await this.exportsOf(folder)).map((e) => e.format))] };
  }

  private async exportsOf(folder: string): Promise<ProjectDocsList['exports']> {
    const base = path.join(this.root(), folder);
    if (path.relative(this.root(), base).startsWith('..') || /[\\/]/.test(folder)) return [];
    const dirs = (await fsp.readdir(base, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && /^exports?$/i.test(e.name));
    const out: ProjectDocsList['exports'] = [];
    for (const d of dirs) {
      for (const e of await fsp.readdir(path.join(base, d.name), { withFileTypes: true }).catch(() => [])) {
        const m = e.isFile() ? EXPORT_FORMAT.exec(e.name) : null;
        if (!m) continue;
        const st = await fsp.stat(path.join(base, d.name, e.name)).catch(() => null);
        out.push({ name: `${d.name}/${e.name}`, format: m[1].toLowerCase(), modified: st ? st.mtime.toISOString() : '' });
      }
    }
    return out.sort((a, b) => b.modified.localeCompare(a.modified));
  }
}
