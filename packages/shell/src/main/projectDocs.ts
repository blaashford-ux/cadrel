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
import { listFiles } from '@cadrel/write/src/shared/agent/tools';
import { PROJECT_DOCS } from '@cadrel/kernel';
import { promises as fsp } from 'node:fs';
import path from 'node:path';

export interface ProjectDocsList {
  /** The Write folder, or null when the project has none yet. */
  folder: string | null;
  files: ProjectFileInfo[];
  /** Files in the Exports folder, newest first. */
  exports: { name: string; format: string; modified: string }[];
}

/** A manuscript is Markdown in the Manuscript folder; analyses and reports kept beside it are not (the same rule as the Editing desk). */
const isManuscriptFile = (rel: string) => /^manuscripts?\//i.test(rel) && /\.(md|markdown)$/i.test(rel) && !/( - analysis( \d+)?|editing report)\.md$/i.test(rel);
const EXPORT_FORMAT = /\.(epub|pdf|docx)$/i;
const words = (text: string) => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

/** A chapter outline to start from: three acts, the headings the outline tools and Market's keyword suggestions read. */
export const OUTLINE_SKELETON = (title: string) =>
  `# ${title} — chapter outline\n\n## Act one\n\n### Chapter 1\n\n- POV:\n- What happens:\n- How it ends:\n\n## Act two\n\n### Chapter 2\n\n- POV:\n- What happens:\n- How it ends:\n\n## Act three\n\n### Chapter 3\n\n- POV:\n- What happens:\n- How it ends:\n`;

export class ProjectDocs {
  constructor(private readonly root: () => string) {}

  private ctx(): AgentContext {
    return { fs: nodeFs, root: this.root(), agent: 'cadrel', agentName: 'Cadrel' };
  }

  async list(folder: string | null): Promise<ProjectDocsList> {
    if (!folder) return { folder: null, files: [], exports: [] };
    const { files } = await listProjectFiles(this.ctx(), folder);
    return { folder, files, exports: await this.exportsOf(folder) };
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
   * The manuscript as one text, for the assistant to read: the files the project set as manuscripts, else the Markdown in its Manuscript folder
   * (analyses and reports beside it left out), in order. Null when there is none.
   */
  async manuscript(folder: string, designated: string[] = []): Promise<string | null> {
    if (/[\\/]/.test(folder) || folder.startsWith('.')) return null;
    const md = /\.(md|markdown)$/i;
    const files = (await listFiles(this.ctx(), folder).catch(() => [])).map((f) => f.file).filter((f) => (designated.length ? designated.includes(f) && md.test(f) : isManuscriptFile(f)));
    if (!files.length) return null;
    const parts: string[] = [];
    for (const f of files) parts.push(await nodeFs.readText(path.join(this.root(), folder, f)).catch(() => ''));
    const text = parts.filter((t) => t.trim()).join('\n\n');
    return text.trim() ? text : null;
  }

  /** What the production rules read: the documents in PROJECT_DOCS that have enough words to count, and the export formats present. */
  async facts(folder: string | null): Promise<{ docs: string[]; exports: string[] }> {
    if (!folder) return { docs: [], exports: [] };
    const docs: string[] = [];
    for (const [key, d] of Object.entries(PROJECT_DOCS)) {
      const r = await this.read(folder, d.file);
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
