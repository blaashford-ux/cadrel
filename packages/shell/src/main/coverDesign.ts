import type { EditionSpec } from '@cadrel/kernel';
/**
 * The Cover Designer's main-process side (docs/COVER-DESIGNER-PLAN.md): what the designer is offered for the project in view, opening a design,
 * reading and importing pictures, the starter fonts, and saving. A save is two vault files, the editable design and the flattened picture, and
 * the picture is the asset the Art page governs. Electron-free; tested in test/coverDesign.test.ts.
 *
 * Who may do what is the vault's and the service's to say: this file adds only the checks that make a design what it says it is (the picture's
 * size is the canvas's size, the design is a design) and names for the files.
 */
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { encodePng, imageInfo, psdComposite, subtreeIds } from '@cadrel/kernel';
import { PermissionDenied } from '@cadrel/service';
import type { AssetCopied, CoverContext, CoverOwnBook, CoverFontData, CoverImageData, CoverImportInput, CoverOpened, CoverSaved, CoverSaveInput } from '../shared/api';
import { DESIGN_SUFFIX, DesignError, parse, serialize, type Design } from '../shared/cover/doc';
import { coverVerdict } from '../shared/cover/editionSize';
import { sizeFailure } from './editionSpecs';
import { STARTER_FONTS, starterOf } from '../shared/cover/fonts';
import type { PeopleHost } from './people';
import type { StudioService } from './studio';
import type { VaultHost } from './vaultHost';

export class CoverError extends Error {}

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
const MAX_PICTURE = 60 * 1024 * 1024;
const PICTURE = /\.(png|jpe?g|webp|gif|svg|psd)$/i;
const MIME: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

/** A name that is safe as a file or folder name on any system. */
export function safeName(raw: string, fallback = 'Cover'): string {
  const n = raw.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 60);
  return n && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(n) ? n : fallback;
}
const imageOf = (designPath: string): string => designPath.slice(0, -DESIGN_SUFFIX.length) + '.png';

export class CoverDesign {
  constructor(
    private readonly studio: StudioService,
    private readonly people: PeopleHost,
    private readonly vault: VaultHost | null,
    /** The vault's working folder: files are written here and then put in the vault. */
    private readonly dir: string,
    /** The app's assets folder, where the starter fonts are. */
    private readonly assetsDir: string,
    /** This computer's manuscripts for a project, with their print editions. */
    private readonly own?: (projectId: string) => Promise<CoverOwnBook[]>
  ) {}

  private as() {
    const svc = this.people.service;
    if (!svc) throw new CoverError('Art for this Studio is managed by its owner.');
    return svc.as(this.people.me);
  }
  private files(): VaultHost {
    return this.vault ?? (() => { throw new CoverError('The files of this Studio are kept by its owner.'); })();
  }
  private async mustWrite(projectId: string): Promise<void> {
    if (!(await this.people.mayOn('asset.write', projectId).catch(() => false))) throw new CoverError('Your role does not let you make art in this project.');
  }
  private async projectName(projectId: string): Promise<string> {
    return (await this.studio.tree()).projects.find((p) => p.id === projectId)?.name ?? 'Project';
  }

  // ---- what the designer is offered -------------------------------------------------------------------------------------------

  async context(projectRef?: string): Promise<CoverContext> {
    if (!this.people.service) return { available: false, reason: 'Art for this Studio is managed by its owner.' };
    const tree = await this.studio.tree();
    const project = projectRef ? tree.projects.find((p) => p.id === projectRef && p.status !== 'archived') : tree.projects.filter((p) => !p.parentId && p.status !== 'archived').sort((a, b) => a.name.localeCompare(b.name))[0];
    if (!project) return { available: false, reason: projectRef ? 'That project is not there.' : 'Pick a project to design a cover for.' };
    const write = await this.people.mayOn('asset.write', project.id).catch(() => false);
    if (!(await this.people.mayOn('asset.read', project.id).catch(() => false))) return { available: false, reason: 'Your role does not let you see the art of this project.' };
    const inside = new Set(subtreeIds(tree, project.id));
    const all = this.vault ? await this.vault.files().catch(() => []) : [];
    const mine = all.filter((f) => !!f.projectId && inside.has(f.projectId));
    const designs = mine
      .filter((f) => f.path.endsWith(DESIGN_SUFFIX))
      .map((f) => ({ fileId: f.fileId, path: f.path, imagePath: imageOf(f.path), version: f.version, name: path.posix.basename(f.path).slice(0, -DESIGN_SUFFIX.length) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    // the print editions Write published, and which designs were sized for one that has since changed
    let editions: EditionSpec[] = [];
    let editionsError: string | undefined;
    try {
      editions = await this.people.service.as(this.people.me).editionSpecs.list();
    } catch (e) {
      // told apart from a book that has simply never been laid out
      if (!(e instanceof Error && e.name === 'PermissionDenied')) editionsError = sizeFailure(e);
    }
    for (const d of designs) {
      if (editions.length === 0) break;
      try {
        const v = coverVerdict(parse(new TextDecoder().decode(await this.files().bytesOf(d.fileId, d.version))), editions);
        if (v?.stale) (d as { stale?: string[] }).stale = v.reasons;
      } catch {
        // a design that cannot be read is reported when it is opened
      }
    }
    const pictures = mine.filter((f) => PICTURE.test(f.path) && !f.path.endsWith('.cadrel-cover.png')).map((f) => ({ fileId: f.fileId, path: f.path, version: f.version })).sort((a, b) => a.path.localeCompare(b.path));
    // a book's title is its project's name, its series the project above it
    const parent = project.parentId ? tree.projects.find((p) => p.id === project.parentId) : null;
    // the Book's own details, where it has them (title and author as the finished book will say them)
    const catalogue = this.people.service?.as(this.people.me).catalogue;
    const link = await catalogue?.projectLinks().then((l) => l.find((x) => x.projectId === project.id), () => undefined);
    const book = link ? (await catalogue!.books().catch(() => [])).find((b) => b.id === link.bookId) : undefined;
    const kept = book ? { title: book.title, author: book.penName } : null;
    return { available: true, project: { id: project.id, name: project.name }, may: { write }, pictures, designs, editions, ...(editionsError ? { editionsError } : {}), own: this.own ? await this.own(project.id).catch(() => []) : [], fields: { title: kept?.title ?? (parent ? project.name : ''), series: parent ? parent.name : project.name, author: kept?.author ?? '' } };
  }

  // ---- reading -----------------------------------------------------------------------------------------------------------------

  private async entry(rel: string) {
    const e = (await this.files().files()).find((f) => f.path.toLowerCase() === rel.toLowerCase());
    if (!e) throw new CoverError(`${rel} is not among the Studio’s files, or your role cannot see it.`);
    return e;
  }

  /** The design already sized for this edition, if the project has one. */
  async designFor(projectId: string, bookKey: string, editionId: string): Promise<string | null> {
    const inside = new Set(subtreeIds(await this.studio.tree(), projectId));
    for (const f of this.vault ? await this.vault.files() : []) {
      if (!f.projectId || !inside.has(f.projectId) || !f.path.endsWith(DESIGN_SUFFIX)) continue;
      try {
        const d = parse(new TextDecoder().decode(await this.files().bytesOf(f.fileId, f.version)));
        if (d.edition?.bookKey === bookKey && d.edition.editionId === editionId) return f.path;
      } catch {
        // a design that cannot be read is reported when it is opened
      }
    }
    return null;
  }

  async open(rel: string): Promise<CoverOpened> {
    const e = await this.entry(String(rel));
    if (!e.path.endsWith(DESIGN_SUFFIX)) throw new CoverError('That is not a Cover Designer file.');
    if (e.projectId && !(await this.people.mayOn('asset.read', e.projectId).catch(() => false))) throw new CoverError('Your role does not let you see the art of this project.');
    const bytes = await this.files().bytesOf(e.fileId, e.version);
    const text = new TextDecoder().decode(bytes);
    let design: Design;
    try {
      design = parse(text);
    } catch (err) {
      throw new CoverError(err instanceof DesignError ? err.message : 'This design could not be read.');
    }
    const all = await this.files().files();
    const refs = [...new Set([...design.layers.flatMap((l) => (l.type === 'image' ? [l.src] : [])), ...(design.template ? [design.template.src] : [])].map((r) => `${r.path}\u0000${r.hash}`))].map((k) => k.split('\u0000') as [string, string]);
    const pictures: CoverOpened['pictures'] = [];
    for (const [p, hash] of refs) {
      const f = all.find((x) => x.path === p);
      if (!f) {
        pictures.push({ path: p, state: 'missing' });
        continue;
      }
      const cur = (await this.files().versionsOf(f.fileId).catch(() => []))[0];
      pictures.push({ path: p, state: hash && cur && cur.hash !== hash ? 'changed' : 'ok' });
    }
    const asset = design.render ? await this.as().assets.ofFile((all.find((f) => f.path === design.render!.path) ?? { fileId: '' }).fileId).catch(() => null) : null;
    return { text, path: e.path, fileId: e.fileId, version: e.version, assetId: asset?.id ?? null, pictures };
  }

  /** One vault picture, ready to draw: a Photoshop file as its saved composite, everything else as it is. */
  async image(rel: string): Promise<CoverImageData> {
    const e = await this.entry(String(rel));
    if (e.projectId && !(await this.people.mayOn('asset.read', e.projectId).catch(() => false))) throw new CoverError('Your role does not let you see the art of this project.');
    if ((e.size ?? 0) > MAX_PICTURE) throw new CoverError('That picture is too large to use here.');
    const bytes = await this.files().bytesOf(e.fileId, e.version);
    const hash = (await this.files().versionsOf(e.fileId).catch(() => []))[0]?.hash ?? sha(bytes);
    const info = imageInfo(bytes);
    if (!info) throw new CoverError('This kind of file cannot be drawn on a cover.');
    if (info.format === 'psd') {
      const px = psdComposite(bytes, 3000);
      if (!px) throw new CoverError('This Photoshop file carries no flattened picture (it was saved without Maximize Compatibility). Export a PNG from it and use that.');
      const png = encodePng(px);
      return { path: e.path, mime: 'image/png', bytes: png, width: info.width, height: info.height, version: e.version, hash };
    }
    const mime = MIME[info.format];
    if (!mime) throw new CoverError(`A ${info.format.toUpperCase()} cannot be drawn on a cover. Save it as PNG or JPEG first.`);
    return { path: e.path, mime, bytes, width: info.width, height: info.height, version: e.version, hash };
  }

  // ---- writing -----------------------------------------------------------------------------------------------------------------

  /** Puts bytes in the working folder as the path, and in the vault: a first version, or a new one over an existing file. */
  private async put(rel: string, bytes: Uint8Array, comment: string, projectId: string): Promise<{ fileId: string; version: number }> {
    const v = this.files();
    const abs = path.join(this.dir, ...rel.split('/'));
    const there = (await v.files()).find((f) => f.path === rel);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    if (!there) {
      await fsp.chmod(abs, 0o666).catch(() => undefined);
      await fsp.writeFile(abs, bytes);
      await v.call('add', [rel, comment, projectId]);
    } else {
      await v.call('checkOut', [rel]);
      await fsp.writeFile(abs, bytes);
      await v.call('checkIn', [rel, comment]);
    }
    const now = (await v.files()).find((f) => f.path === rel);
    if (!now) throw new CoverError('The file was not saved to the Studio.');
    return { fileId: now.fileId, version: now.version };
  }

  async importPicture(i: CoverImportInput): Promise<{ path: string; width: number; height: number; hash: string }> {
    await this.mustWrite(i.projectId);
    const bytes = i.bytes instanceof Uint8Array ? i.bytes : new Uint8Array(i.bytes as ArrayBufferLike);
    if (bytes.length > MAX_PICTURE) throw new CoverError('That picture is too large to use here.');
    const info = imageInfo(bytes);
    if (!info || !(info.format in MIME || info.format === 'psd')) throw new CoverError('Cadrel cannot read that as a picture. Use PNG, JPEG, WebP, GIF or SVG.');
    const ext = info.format === 'jpeg' ? 'jpg' : info.format;
    const base = safeName(i.name.replace(/\.[A-Za-z0-9]+$/, ''), 'Picture');
    const folder = `Art/${safeName(await this.projectName(i.projectId), 'Project')}/${i.role === 'template' ? 'Templates' : 'Pictures'}`;
    const taken = new Set((await this.files().files()).map((f) => f.path.toLowerCase()));
    let n = 1;
    let rel = `${folder}/${base}.${ext}`;
    while (taken.has(rel.toLowerCase())) rel = `${folder}/${base} (${++n}).${ext}`;
    await this.put(rel, bytes, i.role === 'template' ? 'KDP template' : 'Picture for a cover', i.projectId);
    return { path: rel, width: info.width, height: info.height, hash: sha(bytes) };
  }

  async save(i: CoverSaveInput): Promise<CoverSaved> {
    // a design is saved in the project it is filed under: a series page also opens its books' designs
    let projectId = i.projectId;
    let designPath = i.designPath ? String(i.designPath) : '';
    if (designPath) {
      if (!designPath.endsWith(DESIGN_SUFFIX)) throw new CoverError('That is not a Cover Designer file.');
      const owner = (await this.entry(designPath)).projectId;
      if (owner && owner !== projectId) {
        if (!subtreeIds(await this.studio.tree(), projectId).includes(owner)) throw new CoverError('That design belongs to another project.');
        projectId = owner;
      }
    }
    await this.mustWrite(projectId);
    let design: Design;
    try {
      design = parse(String(i.design));
    } catch (e) {
      throw new CoverError(e instanceof DesignError ? e.message : 'That is not a design.');
    }
    const image = i.image instanceof Uint8Array ? i.image : new Uint8Array(i.image as ArrayBufferLike);
    const info = imageInfo(image);
    // the picture is the render of this design: it has to be a PNG at the design's own size, and nothing else
    if (!info || info.format !== 'png') throw new CoverError('The picture of the cover must be a PNG.');
    if (info.width !== design.canvas.w || info.height !== design.canvas.h) throw new CoverError(`The picture is ${info.width} × ${info.height}; this design is ${design.canvas.w} × ${design.canvas.h}.`);
    const front = i.front ? (i.front instanceof Uint8Array ? i.front : new Uint8Array(i.front as ArrayBufferLike)) : null;
    if (front && imageInfo(front)?.format !== 'png') throw new CoverError('The front cover must be a PNG.');
    if (design.kind === 'ebook' && front) throw new CoverError('An ebook cover has no separate front picture.');
    if (!designPath) {
      const folder = `Art/${safeName(await this.projectName(projectId), 'Project')}`;
      const base = safeName(i.name);
      const taken = new Set((await this.files().files()).map((f) => f.path.toLowerCase()));
      let n = 1;
      designPath = `${folder}/${base}${DESIGN_SUFFIX}`;
      while (taken.has(designPath.toLowerCase())) designPath = `${folder}/${base} (${++n})${DESIGN_SUFFIX}`;
    }
    const imagePath = imageOf(designPath);
    const frontPath = front ? imagePath.replace(/\.png$/, '-front.png') : null;
    const comment = (i.comment ?? '').trim() || 'Saved from the Cover Designer';
    // the picture first, so the design can say which picture it is
    const pic = await this.put(imagePath, image, comment, projectId);
    if (front && frontPath) await this.put(frontPath, front, comment, projectId);
    design.render = { path: imagePath, hash: sha(image) };
    const doc = await this.put(designPath, new TextEncoder().encode(serialize(design)), comment, projectId);
    await this.link(designPath, imagePath, design);
    // the first save makes the cover an asset (in review by people, not by this tool)
    const as = this.as();
    let asset = await as.assets.ofFile(pic.fileId);
    if (!asset) {
      try {
        asset = await as.assets.create({ projectId, fileId: pic.fileId, kind: 'cover', name: path.posix.basename(designPath).slice(0, -DESIGN_SUFFIX.length) });
      } catch (e) {
        if (e instanceof PermissionDenied) throw new CoverError('The cover was saved, but your role may not add it to the Art page as an asset.');
        throw e;
      }
    }
    return { assetId: asset.id, designPath, imagePath, frontPath, version: doc.version };
  }

  // ---- copying -----------------------------------------------------------------------------------------------------------------

  /**
   * A separate asset made from the newest version of this one: its file is copied beside the original, and for a cover made here its design
   * (and a wrap's front picture) too, so changing one never changes the other. It starts as a draft: approvals, uses and comments are about
   * the original and stay with it. The licence comes along, because the picture is still used under it.
   */
  async duplicateAsset(assetId: string, rawName: string): Promise<AssetCopied> {
    const as = this.as();
    const source = await as.assets.get(assetId);
    if (!source) throw new CoverError('That asset is not there.');
    await this.mustWrite(source.projectId);
    const v = this.files();
    const all = await v.files();
    const file = all.find((f) => f.fileId === source.fileId);
    if (!file) throw new CoverError('The file of that asset is not among the Studio’s files, or your role cannot see it.');
    const name = rawName.trim() || `${source.name} copy`;
    const ext = path.posix.extname(file.path);
    const folder = path.posix.dirname(file.path);
    const stem = file.path.slice(0, file.path.length - ext.length);
    const at = (rel: string) => all.find((f) => f.path === rel);
    const design = ext.toLowerCase() === '.png' ? at(stem + DESIGN_SUFFIX) : undefined;
    const front = design ? at(`${stem}-front.png`) : undefined;
    // everything is read before anything is written
    const bytes = await v.bytesOf(file.fileId, file.version);
    const doc = design ? parse(new TextDecoder().decode(await v.bytesOf(design.fileId, design.version))) : null;
    const frontBytes = front ? await v.bytesOf(front.fileId, front.version) : null;
    // a name none of the new files has, in the vault or lying in the working folder
    const taken = new Set(all.map((f) => f.path.toLowerCase()));
    const used = async (rel: string) => taken.has(rel.toLowerCase()) || (await fsp.access(path.join(this.dir, ...rel.split('/'))).then(() => true, () => false));
    const base = safeName(name, 'Copy');
    const inFolder = (b: string) => (folder === '.' ? b : `${folder}/${b}`);
    const ends = [ext, ...(doc ? [DESIGN_SUFFIX] : []), ...(frontBytes ? ['-front.png'] : [])];
    let to = inFolder(base);
    for (let n = 2; (await Promise.all(ends.map((e) => used(to + e)))).some(Boolean); n++) to = inFolder(`${base} (${n})`);

    const comment = `Copied from ${path.posix.basename(file.path)}, version ${file.version}`;
    const copy = await this.put(to + ext, bytes, comment, source.projectId);
    if (frontBytes) await this.put(`${to}-front.png`, frontBytes, comment, source.projectId);
    if (doc) {
      doc.render = { path: to + ext, hash: sha(bytes) };
      const designPath = to + DESIGN_SUFFIX;
      await this.put(designPath, new TextEncoder().encode(serialize(doc)), comment, source.projectId);
      await this.link(designPath, to + ext, doc);
    }
    const { kind, licensor, ref, expires, territory, creditLine, fileId } = source.licence;
    const licensed = !!(kind || licensor || ref || expires || territory || creditLine || fileId);
    const mayLicense = licensed && (await this.people.mayOn('asset.manage', source.projectId).catch(() => false));
    const made = await as.assets.create({ projectId: source.projectId, fileId: copy.fileId, kind: source.kind, name, channel: source.channel, ...(mayLicense ? { licence: source.licence } : {}) });
    return { assetId: made.id, path: to + ext, licenceCopied: !licensed || mayLicense };
  }

  /** Where each file is used: the design uses its pictures and template, and it made the cover. */
  private async link(designPath: string, imagePath: string, design: Design): Promise<void> {
    const v = this.files();
    const uses = new Set([...design.layers.flatMap((l) => (l.type === 'image' ? [l.src.path] : [])), ...(design.template ? [design.template.src.path] : [])]);
    for (const p of uses) await v.call('addReference', [designPath, p, null, 'used in the design']).catch(() => undefined);
    await v.call('addReference', [imagePath, designPath, null, 'made from this design']).catch(() => undefined);
  }

  // ---- fonts -------------------------------------------------------------------------------------------------------------------

  async fonts(families: string[]): Promise<CoverFontData[]> {
    const out: CoverFontData[] = [];
    for (const family of [...new Set(families.map(String))]) {
      const f = starterOf(family);
      if (!f) continue;
      for (const w of [400, 700] as const) {
        const rel = f.files[w];
        if (!rel) continue;
        const bytes = await fsp.readFile(path.join(this.assetsDir, ...rel.split('/'))).catch(() => null);
        if (!bytes) continue;
        out.push({ family, weight: w, dataUrl: `data:${rel.endsWith('.woff2') ? 'font/woff2' : 'font/ttf'};base64,${bytes.toString('base64')}` });
      }
    }
    return out;
  }
}

export { STARTER_FONTS };
