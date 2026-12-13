/**
 * Applying a format profile to a Book, and reading a Book's format state: the one code the Format page and the AI server both use, so a profile
 * applied by hand and one applied by an assistant leave the same settings behind. Node only (no Electron).
 */
import type { AppDefaults } from '../src/shared/appDefaults';
import { DESIGN_PATHS, type DesignSet } from '../src/shared/designSets';
import { sanitizeEditions } from '../src/shared/export/editions';
import { allProfiles, FALLBACK_PROFILE, findByName, planProfile, type BookFormatState, type FormatProfile, type ProfilePlan } from '../src/shared/formatProfiles';
import { MATTER_PATHS, type MatterLink, type MatterSet } from '../src/shared/matterSets';
import { loadDetails, readExtras, restoreSettings, saveEditions, snapshotSettings, writeDesignLink, writeMatterLink } from './export/sidecar';
import { projectDirOf } from './bookLayers';
import * as path from 'node:path';

export interface FormatSources {
  designSets(): Promise<DesignSet[]>;
  matterSets(): Promise<MatterSet[]>;
  profiles(): Promise<FormatProfile[]>;
  defaultProfileFor(project: string): Promise<string | null>;
  defaultsFor(file: string, link?: MatterLink, designLink?: { design: string | null }): Promise<AppDefaults>;
}

/** A Book's design, matter links, editions and own fields, as the profile planner needs them. */
export async function bookState(src: FormatSources, file: string): Promise<BookFormatState> {
  const loaded = await loadDetails(file, await src.defaultsFor(file));
  return { design: loaded.design, matter: loaded.matter, editions: loaded.editions, own: loaded.overrides };
}

export async function planFor(src: FormatSources, file: string, profile: FormatProfile): Promise<ProfilePlan> {
  return planProfile(profile, await bookState(src, file), { design: await src.designSets(), matter: await src.matterSets() });
}

/** The profile a Book would take with nothing chosen: its Series' default, else Classic. */
export async function defaultProfileFor(src: FormatSources, file: string): Promise<FormatProfile> {
  const dir = await projectDirOf(file);
  const profiles = await src.profiles();
  const id = dir ? await src.defaultProfileFor(path.basename(dir)) : null;
  return profiles.find((p) => p.id === id) ?? profiles.find((p) => p.id === FALLBACK_PROFILE) ?? allProfiles([])[0]!;
}

export async function findProfile(src: FormatSources, ref: string): Promise<FormatProfile> {
  return findByName(await src.profiles(), ref, 'format profile');
}

export class NeedsConfirmation extends Error {
  constructor(public readonly fields: string[]) {
    super(`Applying this profile would replace ${fields.length} of the Book’s own design setting${fields.length === 1 ? '' : 's'} (${fields.join(', ')}). Say so to replace them.`);
  }
}

/**
 * Links the profile's sets and adds its editions. A copy of the settings is kept first (the returned `undo` id puts them back). The Book's own
 * design fields are only replaced when `replaceOwn` is true; otherwise this throws `NeedsConfirmation` and changes nothing.
 */
export async function applyProfile(src: FormatSources, file: string, profile: FormatProfile, opts: { replaceOwn?: boolean } = {}): Promise<{ plan: ProfilePlan; undo: string | null }> {
  const state = await bookState(src, file);
  const plan = planProfile(profile, state, { design: await src.designSets(), matter: await src.matterSets() });
  if (plan.replacedFields.length > 0 && !opts.replaceOwn) throw new NeedsConfirmation(plan.replacedFields);
  if (plan.links.length === 0 && plan.addedEditions.length === 0) return { plan, undo: null };
  const undo = await snapshotSettings(file);
  const design = plan.links.find((l) => l.kind === 'design') ? { design: profile.design } : state.design;
  const matter: MatterLink = { front: plan.links.some((l) => l.kind === 'front') ? profile.front : state.matter.front, back: plan.links.some((l) => l.kind === 'back') ? profile.back : state.matter.back };
  const defaults = await src.defaultsFor(file, matter, design);
  if (plan.links.some((l) => l.kind === 'design')) await writeDesignLink(file, design, defaults, { clear: DESIGN_PATHS });
  for (const kind of ['front', 'back'] as const) if (plan.links.some((l) => l.kind === kind)) await writeMatterLink(file, matter, defaults, { clear: MATTER_PATHS[kind] });
  if (plan.addedEditions.length > 0) await saveEditions(file, sanitizeEditions([...state.editions, ...plan.addedEditions]), defaults);
  return { plan, undo };
}

/** Restores the settings from before an `undo` id. */
export async function undoFormat(file: string, id: string): Promise<boolean> {
  return restoreSettings(file, id);
}

/** The Book's own edition list after migration, for a first visit: nothing is written. */
export async function editionsOf(src: FormatSources, file: string) {
  return (await loadDetails(file, await src.defaultsFor(file))).editions;
}

export { readExtras };
