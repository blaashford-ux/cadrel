import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sanitizeDesignSets, upsertDesignSet, type DesignSet } from '../src/shared/designSets';

const dismissedIn = (raw: unknown): string[] => (raw && typeof raw === 'object' && Array.isArray((raw as { dismissed?: unknown }).dismissed) ? (raw as { dismissed: unknown[] }).dismissed.filter((x): x is string => typeof x === 'string').slice(0, 200) : []);

/** The saved design sets, in one file in Write's data folder (so, in Cadrel, one per Studio). Changes are serialized and written whole. */
export class DesignStore {
  private sets: DesignSet[] | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private readonly file: string, private readonly now: () => Date = () => new Date(), private readonly seed: readonly DesignSet[] = []) {}
  private dismissed: string[] = [];

  private async load(): Promise<DesignSet[]> {
    if (this.sets) return this.sets;
    let saved: DesignSet[] = [];
    try {
      const raw = JSON.parse(await fsp.readFile(this.file, 'utf8'));
      saved = sanitizeDesignSets(raw);
      this.dismissed = dismissedIn(raw);
    } catch (e) {
      // a damaged file reads as empty (and the shipped sets are not put back over it); no file yet starts from the shipped sets
      if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') return (this.sets = []);
    }
    // shipped sets are always there unless the person deleted them, so a Studio that kept sets before they shipped still gets them
    const have = new Set(saved.map((s) => s.id));
    this.sets = [...saved, ...sanitizeDesignSets(this.seed).filter((s) => !have.has(s.id) && !this.dismissed.includes(s.id))];
    return this.sets;
  }
  private async persist(sets: DesignSet[]): Promise<void> {
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify({ version: 1, sets, dismissed: this.dismissed }, null, 2));
    await fsp.rename(tmp, this.file);
    this.sets = sets;
  }
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(job, job);
    this.chain = run.catch(() => undefined);
    return run;
  }

  list(): Promise<DesignSet[]> {
    return this.serial(() => this.load());
  }
  save(input: { id?: unknown; name?: unknown; overrides?: unknown }): Promise<DesignSet> {
    return this.serial(async () => {
      const r = upsertDesignSet(await this.load(), input, this.now().toISOString(), () => randomUUID());
      await this.persist(r.sets);
      return r.saved;
    });
  }
  remove(id: string): Promise<void> {
    return this.serial(async () => {
      if (this.seed.some((s) => s.id === id) && !this.dismissed.includes(id)) this.dismissed = [...this.dismissed, id];
      await this.persist((await this.load()).filter((s) => s.id !== id));
    });
  }
}
