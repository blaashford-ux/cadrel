/**
 * Print editions that Write exported, kept in the Studio (docs/FORMAT-PLAN.md, F7). Write tells the app after an export which print editions it made and
 * what each laid out as; this publishes them, so the Cover Designer takes its wrap size and spine from the real book. Electron-free; tested in
 * test/editionSpecsPublish.test.ts.
 */
import type { EditionSpec } from '@cadrel/kernel';
import type { StudioService } from '@cadrel/service';

export interface MadeEdition {
  editionId: string;
  name: string;
  pages: number;
  spec: { title: string; kind: 'paperback' | 'hardcover' | 'largePrint'; channel: string; trim: string; paper: string; bleed: boolean; isbn: string };
  madeAt: string;
}

/** Publishes the editions as the person using the app. Silent when there is no Studio or the role may not publish: the files were made all the same. */
export async function publishPrintEditions(service: StudioService | null, me: string, bookKey: string, made: MadeEdition[]): Promise<{ published: number } | null> {
  if (!service || made.length === 0) return null;
  try {
    return await service.as(me).editionSpecs.publish(made.map((m) => ({ bookKey, editionId: m.editionId, title: m.spec.title, name: m.name, kind: m.spec.kind, channel: m.spec.channel, trim: m.spec.trim, paper: m.spec.paper, bleed: m.spec.bleed, pages: m.pages, isbn: m.spec.isbn, madeAt: m.madeAt })));
  } catch {
    return null;
  }
}

/** Every published print edition this person may read (the cover designers' roles); empty when there is no Studio or the role may not. */
export async function readPrintEditions(service: StudioService | null, me: string): Promise<EditionSpec[]> {
  if (!service) return [];
  try {
    return await service.as(me).editionSpecs.list();
  } catch {
    return [];
  }
}
