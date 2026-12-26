import { promises as fsp } from 'node:fs';
/**
 * Art as the Format page's cover picker sees it: the pictures in the Studio's Art that could be a book's cover, and the bytes of one. A picture is
 * read straight from the Studio's vault, so it does not have to have been exported from Art, or saved anywhere outside it. Electron-free; tested in
 * test/artCovers.test.ts.
 *
 * Which pictures: the image assets of the book's project (its own and everything under it) and of the projects above it (a series' art is its
 * books'), not retired ones. A book is its Write folder, and a Write folder is linked to a project the way the vault links them.
 */
import path from 'node:path';
import { imageInfo, subtreeIds, type Asset, type ProjectTree } from '@cadrel/kernel';
import type { ArtCoverChoice } from '@cadrel/write/src/shared/api';
import type { ArtFiles } from './art';
import type { PeopleHost } from './people';
import type { StudioService } from './studio';

const IMAGE = /\.(png|jpe?g)$/i;
const KIND_ORDER = ['cover', 'banner', 'ad', 'interior', 'character', 'map', 'other'];
/** The most Art is asked about at once; a project with more is cut to the covers and the newest. */
const MAX_CHOICES = 60;

export class ArtCovers {
  constructor(
    private readonly studio: StudioService,
    private readonly people: PeopleHost,
    private readonly files: () => ArtFiles | null,
    /** Folder name (any case) → the project it is linked to, as the vault knows it. */
    private readonly folders: () => Promise<Map<string, string | null>>,
    /** The Projects folder. */
    private readonly dir: () => string,
    private readonly vault: () => { add(rel: string, comment?: string, projectId?: string | null): Promise<{ fileId: string | null }> } | null = () => null
  ) {}

  /** The project a manuscript's folder belongs to, and the projects whose art is its own: that project's subtree and the ones above it. */
  private async scope(file: string): Promise<{ ids: Set<string>; tree: ProjectTree } | null> {
    const rel = path.relative(this.dir(), file);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
    const folder = rel.split(path.sep)[0]!;
    const map = await this.folders();
    const projectId = [...map].find(([k]) => k.toLowerCase() === folder.toLowerCase())?.[1] ?? null;
    if (!projectId) return null;
    const tree = await this.studio.tree();
    const ids = new Set(subtreeIds(tree, projectId));
    for (let p = tree.projects.find((x) => x.id === projectId); p?.parentId; p = tree.projects.find((x) => x.id === p!.parentId)) ids.add(p.parentId);
    return { ids, tree };
  }

  private as() {
    const svc = this.people.service;
    return svc ? svc.as(this.people.me) : null;
  }

  /** The version of an asset that would be used: the approved one, else the newest. */
  private async versionOf(a: Asset, latest: number): Promise<{ version: number; approved: boolean }> {
    const rows = await this.as()!.assets.approved(a.id).catch(() => []);
    const now = rows.length ? rows[rows.length - 1]!.version : null;
    return now !== null ? { version: now, approved: true } : { version: latest, approved: false };
  }

  /** A picture from disk, made an asset of the manuscript's project first, so a cover is always something Art knows. */
  async add(file: string, source: string): Promise<string | null> {
    const as = this.as();
    const vault = this.vault();
    const rel = path.relative(this.dir(), file);
    const scope = await this.scope(file);
    if (!as || !vault || !scope || !IMAGE.test(source)) return null;
    const folder = rel.split(path.sep)[0]!;
    const map = await this.folders();
    const projectId = [...map].find(([k]) => k.toLowerCase() === folder.toLowerCase())?.[1];
    if (!projectId) return null;
    const ext = path.extname(source);
    const stem = path.basename(source, ext);
    let target = `${folder}/Art/Covers/${stem}${ext}`;
    for (let n = 2; await fsp.stat(path.join(this.dir(), ...target.split('/'))).then(() => true, () => false); n++) target = `${folder}/Art/Covers/${stem} (${n})${ext}`;
    await fsp.mkdir(path.dirname(path.join(this.dir(), ...target.split('/'))), { recursive: true });
    await fsp.copyFile(source, path.join(this.dir(), ...target.split('/')));
    const entry = await vault.add(target, 'Added as a cover from Format', projectId);
    return entry.fileId ? (await as.assets.create({ projectId, fileId: entry.fileId, kind: 'cover' })).id : null;
  }

  async covers(file: string): Promise<ArtCoverChoice[]> {
    const as = this.as();
    const files = this.files();
    const scope = await this.scope(file);
    if (!as || !files || !scope) return [];
    const [assets, vault] = await Promise.all([as.assets.list({ projectIds: [...scope.ids] }), files.files()]);
    const byFile = new Map(vault.map((f) => [f.fileId, f]));
    const mine = assets
      .filter((a) => a.state !== 'retired' && IMAGE.test(byFile.get(a.fileId)?.path ?? ''))
      .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, MAX_CHOICES);
    const out: ArtCoverChoice[] = [];
    for (const a of mine) {
      const f = byFile.get(a.fileId)!;
      const { version, approved } = await this.versionOf(a, f.version);
      const head = await files.bytesOf(a.fileId, version).then((b) => imageInfo(b)).catch(() => null);
      out.push({ assetId: a.id, name: a.name, kind: a.kind, state: a.state, version, approved, format: head?.format ?? f.path.split('.').pop()!.toLowerCase(), width: head?.width ?? null, height: head?.height ?? null });
    }
    return out;
  }

  /** The bytes of an asset the book may use (one in its scope, that the person may read), at its approved version else its newest. */
  async image(file: string, assetId: string): Promise<{ bytes: Uint8Array; version: number | null; approved: boolean; name: string } | null> {
    const as = this.as();
    const files = this.files();
    const scope = await this.scope(file);
    if (!as || !files || !scope) return null;
    const a = await as.assets.get(assetId).catch(() => null);
    if (!a || !scope.ids.has(a.projectId)) return null;
    const f = (await files.files()).find((x) => x.fileId === a.fileId);
    if (!f || !IMAGE.test(f.path)) return null;
    const { version, approved } = await this.versionOf(a, f.version);
    const bytes = await files.bytesOf(a.fileId, version).catch(() => null);
    return bytes ? { bytes, version, approved, name: a.name } : null;
  }
}
