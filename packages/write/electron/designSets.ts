import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sanitizeDesignSets, upsertDesignSet, type DesignSet } from '../src/shared/designSets';

/** The saved design sets, in one file in Write's data folder (so, in Cadrel, one per Studio). Changes are serialized and written whole. */
export class DesignStore {
  private sets: DesignSet[] | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private readonly file: string, private readonly now: () => Date = () => new Date(), private readonly seed: readonly DesignSet[] = []) {}

  private async load(): Promise<DesignSet[]> {
    if (this.sets) return this.sets;
    try {
      this.sets = sanitizeDesignSets(JSON.parse(await fsp.readFile(this.file, 'utf8')));
    } catch (e) {
      // no file yet: start from the shipped sets; a damaged one reads as empty
      this.sets = (e as NodeJS.ErrnoException)?.code === 'ENOENT' ? sanitizeDesignSets(this.seed) : [];
    }
    return this.sets;
  }
  private async persist(sets: DesignSet[]): Promise<void> {
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify({ version: 1, sets }, null, 2));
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
    return this.serial(async () => this.persist((await this.load()).filter((s) => s.id !== id)));
  }
}
