import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sanitizeMatterSets, upsertMatterSet, type MatterSet } from '../src/shared/matterSets';

/** The saved front and back matter sets, in one file in Write's data folder (so, in Cadrel, one per Studio). Changes are serialized and written whole. */
export class MatterStore {
  private sets: MatterSet[] | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private readonly file: string, private readonly now: () => Date = () => new Date()) {}

  private async load(): Promise<MatterSet[]> {
    if (this.sets) return this.sets;
    try {
      this.sets = sanitizeMatterSets(JSON.parse(await fsp.readFile(this.file, 'utf8')));
    } catch {
      this.sets = [];
    }
    return this.sets;
  }
  private async persist(sets: MatterSet[]): Promise<void> {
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

  list(): Promise<MatterSet[]> {
    return this.serial(() => this.load());
  }
  save(input: { id?: unknown; kind?: unknown; name?: unknown; overrides?: unknown }): Promise<MatterSet> {
    return this.serial(async () => {
      const r = upsertMatterSet(await this.load(), input, this.now().toISOString(), () => randomUUID());
      await this.persist(r.sets);
      return r.saved;
    });
  }
  remove(id: string): Promise<void> {
    return this.serial(async () => this.persist((await this.load()).filter((s) => s.id !== id)));
  }
}
