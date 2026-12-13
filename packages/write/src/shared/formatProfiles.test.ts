import { describe, expect, it } from 'vitest';
import { DESIGN_PATHS, sanitizeDesignSets } from './designSets';
import { editionFromTemplate, EDITION_TEMPLATES, editionsFromOutputs } from './export/editions';
import { defaultExportSettings } from './export/model';
import { allProfiles, FALLBACK_PROFILE, findByName, planChangesAnything, planProfile, profileInputFromBook, sanitizeProfiles, STARTER_DESIGNS, STARTER_PROFILES, upsertProfile, type FormatProfile } from './formatProfiles';

const book = (over: Partial<Parameters<typeof planProfile>[1]> = {}) => ({ design: { design: null }, matter: { front: null, back: null }, editions: editionsFromOutputs({ ...defaultExportSettings(), outputs: { epub: true, pdf: true, docx: false } }), own: [] as string[], ...over });
const sets = { design: STARTER_DESIGNS, matter: [] };

describe('shipped profiles', () => {
  it('use design sets and edition templates that exist, and are valid sets', () => {
    expect(sanitizeDesignSets(STARTER_DESIGNS)).toHaveLength(STARTER_DESIGNS.length);
    for (const p of STARTER_PROFILES) {
      expect(STARTER_DESIGNS.some((d) => d.id === p.design), p.name).toBe(true);
      for (const e of p.editions) expect(EDITION_TEMPLATES.some((t) => t.id === e), `${p.name} ${e}`).toBe(true);
    }
    expect(STARTER_PROFILES.some((p) => p.id === FALLBACK_PROFILE)).toBe(true);
    for (const d of STARTER_DESIGNS) expect(Object.keys(d.overrides).sort()).toEqual([...DESIGN_PATHS].sort());
  });
  it('give LitRPG Kindle, wide and a 6 × 9 paperback', () => {
    expect(STARTER_PROFILES.find((p) => p.name === 'LitRPG')!.editions).toEqual(['kindle', 'wide', 'pb-6x9']);
  });
});

describe('planning a profile', () => {
  const litrpg = STARTER_PROFILES.find((p) => p.name === 'LitRPG')!;
  it('links the design, adds the editions the Book lacks and keeps those it has (its eBook already is a wide ebook)', () => {
    const plan = planProfile(litrpg, book(), sets);
    expect(plan.links).toEqual([{ kind: 'design', from: null, to: 'LitRPG' }]);
    expect(plan.addedEditions.map((e) => e.name)).toEqual(['Kindle eBook', 'Paperback 6 × 9 (KDP)']);
    expect(plan.replacedFields).toEqual([]);
    expect(planChangesAnything(plan)).toBe(true);
  });
  it('does not add a 6 × 9 paperback to a Book that already has one, and says nothing changes when it all matches', () => {
    const b = book({ design: { design: 'starter-litrpg' }, editions: [...book().editions, ...planProfile(litrpg, book(), sets).addedEditions] });
    expect(planProfile(litrpg, b, sets).addedEditions).toEqual([]);
    expect(planChangesAnything(planProfile(litrpg, b, sets))).toBe(false);
  });
  it('says which of the Book’s own fields a new design would replace', () => {
    const plan = planProfile(litrpg, book({ own: ['export.sceneBreak', 'export.pdf.trim', 'title'] }), sets);
    expect(plan.replacedFields).toEqual(['export.sceneBreak']);
  });
  it('skips a set that no longer exists and says so', () => {
    const plan = planProfile({ ...litrpg, design: 'gone', front: 'f1', back: null }, book(), sets);
    expect(plan.links).toEqual([]);
    expect(plan.missing).toEqual(['design set gone', 'front matter set f1']);
  });
});

describe('saving profiles', () => {
  let n = 0;
  const id = () => `p${++n}`;
  it('saves, renames, refuses a duplicate name, and will not change a shipped one', () => {
    const a = upsertProfile([], { name: 'Mine', design: 'starter-pulp', editions: ['kindle', 'nope'] }, 't', id);
    expect(a.saved.editions).toEqual(['kindle']);
    expect(() => upsertProfile(a.profiles, { name: 'mine' }, 't', id)).toThrow(/already/);
    expect(() => upsertProfile(a.profiles, { name: 'litrpg' }, 't', id)).toThrow(/already/);
    expect(() => upsertProfile([], { id: 'starter-pulp', name: 'x' }, 't', id)).toThrow(/duplicate/);
    expect(upsertProfile(a.profiles, { id: a.saved.id, name: 'Renamed' }, 't', id).saved.design).toBe('starter-pulp');
  });
  it('lists the shipped profiles first and drops saved ones that reuse a shipped id', () => {
    const saved = sanitizeProfiles({ profiles: [{ id: 'starter-pulp', name: 'Evil' }, { id: 'mine', name: 'Mine' }] });
    expect(saved.map((p: FormatProfile) => p.id)).toEqual(['mine']);
    expect(allProfiles(saved).map((p) => p.name)).toEqual(['LitRPG', 'Romance', 'Pulp', 'Classic', 'Mine']);
  });
});

describe('matching names', () => {
  const items = [{ id: 'a', name: 'LitRPG' }, { id: 'b', name: 'Literary' }, { id: 'c', name: 'Pulp' }];
  it('finds by id, name or a unique prefix, and refuses ambiguity or an unknown name with the candidates', () => {
    expect(findByName(items, 'c', 'profile').name).toBe('Pulp');
    expect(findByName(items, 'litrpg', 'profile').id).toBe('a');
    expect(findByName(items, 'pu', 'profile').id).toBe('c');
    expect(() => findByName(items, 'lit', 'profile')).toThrow(/More than one profile.*LitRPG.*Literary/);
    expect(() => findByName(items, 'zzz', 'profile')).toThrow(/no profile “zzz”.*Pulp/);
  });
});

describe('a profile from a Book', () => {
  it('takes its design, matter and one template per kind of edition', () => {
    const ed = (id: string) => editionFromTemplate(EDITION_TEMPLATES.find((t) => t.id === id)!, []);
    const input = profileInputFromBook('Mine', { design: 'starter-pulp', front: null, back: 'b1', editions: [ed('kindle'), ed('pb-6x9'), { ...ed('pb-6x9'), id: 'x', name: 'Again' }] });
    expect(input).toEqual({ name: 'Mine', design: 'starter-pulp', front: null, back: 'b1', editions: ['kindle', 'pb-6x9'] });
  });
});
