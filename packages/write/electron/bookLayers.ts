import path from 'node:path';
import type { AppDefaults } from '../src/shared/appDefaults';
import { linkedDesign, type DesignLink, type DesignSet } from '../src/shared/designSets';
import { applyOverrides } from '../src/shared/export/layers';
import { linkedOverrides, type MatterLink, type MatterSet } from '../src/shared/matterSets';
import { effectiveDefaults } from '../src/shared/projects';
import { readDesignLink, readMatterLink } from './export/sidecar';
import * as projects from './projects';

/** What a book's settings are laid over: the app's, the project's, a design set, then front and back matter sets. */
export interface LayerSources {
  appDefaults(): AppDefaults;
  matterSets(): Promise<MatterSet[]>;
  designSets(): Promise<DesignSet[]>;
}

/** The nearest folder at or above `file` that is a project (looks up to 10 levels), or null. */
export async function projectDirOf(file: string): Promise<string | null> {
  let dir = path.dirname(path.resolve(file));
  for (let i = 0; i < 10; i++) {
    if (await projects.isProject(dir)) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

/**
 * What a book inherits: the app's settings, the enclosing project's laid over them (app < template < project), the book's design set, then the
 * saved front and back matter sets it uses. `link` and `designLink` stand in for the book's saved links (to ask what it would inherit under others).
 * One implementation, used by Write's window and by the AI server, so both make the same files.
 */
export function createBookLayers(src: LayerSources) {
  async function layersFor(file: string, link?: MatterLink, designLink?: DesignLink): Promise<{ defaults: AppDefaults; project: string[]; set: string[]; design: string[] }> {
    const app = src.appDefaults();
    const dir = await projectDirOf(file);
    const meta = dir ? await projects.readMeta(dir) : null;
    const base = effectiveDefaults(app, meta);
    const l = link ?? (await readMatterLink(file));
    const fromSets = l.front || l.back ? linkedOverrides(l, await src.matterSets()) : {};
    const dl = designLink ?? (await readDesignLink(file));
    const fromDesign = dl.design ? linkedDesign(dl, await src.designSets()) : {};
    // app < project < design set < matter sets < the book
    const withDesign = Object.keys(fromDesign).length ? { ...base, book: applyOverrides(base.book, fromDesign) } : base;
    const defaults = Object.keys(fromSets).length ? { ...withDesign, book: applyOverrides(withDesign.book, fromSets) } : withDesign;
    return { defaults, project: meta ? Object.keys(meta.overrides.book) : [], set: Object.keys(fromSets), design: Object.keys(fromDesign) };
  }
  const defaultsFor = async (file: string, link?: MatterLink, designLink?: DesignLink): Promise<AppDefaults> => (await layersFor(file, link, designLink)).defaults;
  return { layersFor, defaultsFor };
}
