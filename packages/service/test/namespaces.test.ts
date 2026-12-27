// A server Studio can only be asked for what is on the list the app and the Worker share, so every part of the service must be on it
// (docs/UX-PLAN.md H17: print edition sizes were not, and never reached a server Studio).
import { bootstrapStudio, SERVICE_NAMESPACES, type Ctx } from '@cadrel/kernel';
import { memoryStudioDb } from '@cadrel/store';
import { describe, expect, it } from 'vitest';
import { dbAccess, StudioService } from '../src/index';

describe('the list of what a server Studio can be asked', () => {
  it('names every part of the service', async () => {
    const db = memoryStudioDb();
    const now = () => new Date('2027-01-01T00:00:00Z');
    await bootstrapStudio(db, { studioId: 's', actor: 'ana', now: now().toISOString() } as Ctx, { id: 'ana', name: 'Ana' });
    const as = new StudioService({ db, studioId: 's', access: dbAccess(db, 's'), now, projects: async () => ({ projects: [] }) as never }).as('ana') as unknown as Record<string, unknown>;
    const parts = Object.entries(as)
      .filter(([k, v]) => k !== 'o' && v !== null && typeof v === 'object' && Object.values(v as object).some((m) => typeof m === 'function') && Object.getPrototypeOf(v) === Object.prototype)
      .map(([k]) => k);
    expect(parts.filter((p) => !(SERVICE_NAMESPACES as readonly string[]).includes(p))).toEqual([]);
    expect(parts).toContain('editionSpecs');
  });
});
