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

/** Why sizes did not reach Art, as a person would put it. */
export function sizeFailure(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  if (e instanceof Error && e.name === 'PermissionDenied') return 'your role may not publish book sizes';
  if (/upgrade|unknown (method|namespace)|not found|no such/i.test(text)) return 'the Studio needs the upgrade Cadrel offers';
  return 'the Studio could not be reached';
}

interface Waiting { bookKey: string; made: MadeEdition[] }

/**
 * Sizes that could not be sent are kept on this computer and sent the next time (docs/UX-PLAN.md step 21). Returns true when they went, else why not.
 * A refusal for want of permission is not kept: sending it again would be refused again.
 */
export class SizeOutbox {
  constructor(private readonly store: { read(): Promise<string | null>; write(text: string): Promise<void> }, private readonly studio: () => { service: StudioService | null; me: string }) {}

  private async waiting(): Promise<Waiting[]> {
    try {
      const list = JSON.parse((await this.store.read()) ?? '[]') as Waiting[];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  private async send(w: Waiting): Promise<true | string> {
    const { service, me } = this.studio();
    if (!service) return 'there is no Studio open';
    try {
      await service.as(me).editionSpecs.publish(w.made.map((m) => ({ bookKey: w.bookKey, editionId: m.editionId, title: m.spec.title, name: m.name, kind: m.spec.kind, channel: m.spec.channel, trim: m.spec.trim, paper: m.spec.paper, bleed: m.spec.bleed, pages: m.pages, isbn: m.spec.isbn, madeAt: m.madeAt })));
      return true;
    } catch (e) {
      return sizeFailure(e);
    }
  }

  async publish(bookKey: string, made: MadeEdition[]): Promise<true | string> {
    const result = await this.send({ bookKey, made });
    const ids = new Set(made.map((m) => m.editionId));
    // what waits for the same editions is out of date now
    const rest = (await this.waiting()).map((w) => (w.bookKey === bookKey ? { ...w, made: w.made.filter((m) => !ids.has(m.editionId)) } : w)).filter((w) => w.made.length);
    const keep = result !== true && !/role may not/.test(result);
    await this.store.write(JSON.stringify(keep ? [...rest, { bookKey, made }] : rest));
    return result;
  }

  async flush(): Promise<void> {
    const list = await this.waiting();
    if (!list.length) return;
    const left: Waiting[] = [];
    for (const w of list) if ((await this.send(w)) !== true) left.push(w);
    if (left.length !== list.length) await this.store.write(JSON.stringify(left));
  }
}
