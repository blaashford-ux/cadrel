import { promises as fsp } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { allProfiles, sanitizeDefaults, sanitizeProfiles, upsertProfile, type FormatProfile } from '../src/shared/formatProfiles';

/** Saved format profiles and each Series' default profile, in one file in Write's data folder (so, in Cadrel, one per Studio). */
export class ProfileStore {
  private data: { profiles: FormatProfile[]; defaults: Record<string, string> } | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private readonly file: string, private readonly now: () => Date = () => new Date()) {}

  private async load() {
    if (this.data) return this.data;
    try {
      const raw = JSON.parse(await fsp.readFile(this.file, 'utf8'));
      this.data = { profiles: sanitizeProfiles(raw), defaults: sanitizeDefaults(raw) };
    } catch {
      this.data = { profiles: [], defaults: {} };
    }
    return this.data;
  }
  private async persist(data: { profiles: FormatProfile[]; defaults: Record<string, string> }): Promise<void> {
    await fsp.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify({ version: 1, ...data }, null, 2));
    await fsp.rename(tmp, this.file);
    this.data = data;
  }
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(job, job);
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** The shipped profiles, then the saved ones. */
  list(): Promise<FormatProfile[]> {
    return this.serial(async () => allProfiles((await this.load()).profiles));
  }
  save(input: { id?: unknown; name?: unknown; design?: unknown; front?: unknown; back?: unknown; editions?: unknown }): Promise<FormatProfile> {
    return this.serial(async () => {
      const d = await this.load();
      const r = upsertProfile(d.profiles, input, this.now().toISOString(), () => randomUUID());
      await this.persist({ ...d, profiles: r.profiles });
      return r.saved;
    });
  }
  remove(id: string): Promise<void> {
    return this.serial(async () => {
      const d = await this.load();
      await this.persist({ profiles: d.profiles.filter((p) => p.id !== id), defaults: Object.fromEntries(Object.entries(d.defaults).filter(([, v]) => v !== id)) });
    });
  }
  /** The default profile of a Series (by its project folder name), or null. */
  defaultFor(project: string): Promise<string | null> {
    return this.serial(async () => (await this.load()).defaults[project] ?? null);
  }
  setDefault(project: string, id: string | null): Promise<void> {
    return this.serial(async () => {
      const d = await this.load();
      const defaults = { ...d.defaults };
      if (id) defaults[project] = id;
      else delete defaults[project];
      await this.persist({ ...d, defaults });
    });
  }
}
