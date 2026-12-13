/**
 * Format profiles (FORMAT-PLAN.md, F1.5): a named bundle of choices a person picks, and the one name an assistant is given. A profile holds a
 * design set, a front matter set and a back matter set (each may be none) and a list of edition templates. It adds no settings of its own, so
 * the layers stay as they are. Applying one links its sets and adds the editions the Book lacks; it never removes an edition, and it will not
 * replace a Book's own design fields without being told it may.
 */
import { DESIGN_PATHS, designFrom, type DesignLink, type DesignSet } from './designSets';
import { EDITION_TEMPLATES, editionFromTemplate, type Edition, type EditionTemplate } from './export/editions';
import { defaultBookDetails } from './export/model';
import { MATTER_PATHS, matterFrom, type MatterLink, type MatterSet } from './matterSets';

export interface FormatProfile {
  id: string;
  name: string;
  /** Design set id, or null for the Book's own look. */
  design: string | null;
  front: string | null;
  back: string | null;
  /** Edition template ids, in order. */
  editions: string[];
  updated: string;
  /** Shipped with Cadrel: listed always, duplicated to change, never deleted. */
  builtin?: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const idOrNull = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : null);

// ---- what ships --------------------------------------------------------------------------

const look = (change: (d: ReturnType<typeof defaultBookDetails>) => void) => {
  const d = defaultBookDetails();
  change(d);
  return designFrom(d);
};

/** Starter design sets, put in a Studio's design sets the first time Format runs there. They are ordinary sets after that. */
export const STARTER_DESIGNS: readonly DesignSet[] = [
  { id: 'starter-classic', name: 'Classic', updated: '', overrides: look(() => undefined) },
  {
    id: 'starter-pulp',
    name: 'Pulp',
    updated: '',
    overrides: look((d) => {
      d.export.sceneBreak = '*   *   *';
      d.export.epub.font = 'Libre Baskerville';
      d.export.pdf.font = 'Libre Baskerville';
      d.export.epub.headingFont = 'Cinzel';
      d.export.pdf.headingFont = 'Cinzel';
      d.export.epub.dropCaps = false;
      d.export.epub.paragraphStyle = 'indent';
      d.export.pdf.paragraphStyle = 'indent';
      d.export.pdf.chapterSink = 0.75;
      d.export.design.heading = { ...d.export.design.heading, design: 'spaced-caps', ornament: 'dots', size: 1.4 };
      d.export.design.firstParagraph = { ...d.export.design.firstParagraph, leadIn: 'words', leadInWords: 3 };
      d.export.design.sceneOrnament = 'asterism';
    })
  },
  {
    id: 'starter-litrpg',
    name: 'LitRPG',
    updated: '',
    overrides: look((d) => {
      d.export.sceneBreak = '◆';
      d.export.epub.font = 'Source Serif 4';
      d.export.pdf.font = 'Source Serif 4';
      d.export.epub.headingFont = 'Source Serif 4';
      d.export.pdf.headingFont = 'Source Serif 4';
      d.export.epub.dropCaps = false;
      d.export.epub.paragraphStyle = 'blockGap';
      d.export.pdf.paragraphStyle = 'blockNoGap';
      d.export.chapterHeading = 'numeral';
      d.export.design.heading = { ...d.export.design.heading, design: 'rule-between', ornament: '', prefix: 'Level' };
      d.export.design.sceneOrnament = 'diamonds';
      d.export.design.elements = { ...d.export.design.elements, stats: { border: 'double', fill: '#dfe8f0', titleBar: true }, system: { border: 'solid', fill: '#e8eef4' }, notice: { border: 'double', fill: '#f3e6c8' }, texts: { left: '#e6edf3', right: '#b9cde0' }, systemFont: 'JetBrains Mono', textFont: 'Inter' };
    })
  },
  {
    id: 'starter-romance',
    name: 'Romance',
    updated: '',
    overrides: look((d) => {
      d.export.sceneBreak = '❦';
      d.export.epub.font = 'Alegreya';
      d.export.pdf.font = 'Alegreya';
      d.export.epub.headingFont = 'Playfair Display';
      d.export.pdf.headingFont = 'Playfair Display';
      d.export.epub.dropCaps = true;
      d.export.pdf.chapterSink = 1.5;
      d.export.design.heading = { ...d.export.design.heading, design: 'orn-both', ornament: 'fleuron', size: 1.5 };
      d.export.design.sceneOrnament = 'fleuron';
      d.export.design.firstParagraph = { ...d.export.design.firstParagraph, dropLines: 3 };
      d.export.design.elements = { ...d.export.design.elements, texts: { left: '#f3e1e6', right: '#e3b9c6' }, letterFont: 'Alegreya', handwrittenFont: 'Caveat' };
    })
  }
];

const profile = (id: string, name: string, design: string, editions: string[]): FormatProfile => ({ id, name, design, front: STARTER_FRONT, back: STARTER_BACK, editions, updated: '', builtin: true });

export const STARTER_FRONT = 'starter-front-standard';
export const STARTER_BACK = 'starter-back-readers';

/**
 * The starter matter sets: a standard front (the usual copyright page, no dedication) and a back made from the author's profile: the
 * community page, the Patreon page when the profile has a Patreon link, and About the Author from the profile's bio. They are put in a
 * Studio's matter sets like the starter design sets, and are ordinary sets after that.
 */
export function starterMatter(profile: { bio?: string; patreonUrl?: string } | null | undefined): MatterSet[] {
  const front = defaultBookDetails();
  const back = defaultBookDetails();
  back.back.community.enabled = true;
  if (profile?.patreonUrl?.trim()) back.back.patreon.enabled = true;
  if (profile?.bio?.trim()) {
    back.back.about.enabled = true;
    back.back.about.text = profile.bio.trim();
  }
  return [
    { id: STARTER_FRONT, kind: 'front', name: 'Standard front matter', overrides: matterFrom('front', front), updated: '' },
    { id: STARTER_BACK, kind: 'back', name: 'Reader pages', overrides: matterFrom('back', back), updated: '' }
  ];
}

/** Starter profiles: a starter design set, the starter matter sets and the usual editions. */
export const STARTER_PROFILES: readonly FormatProfile[] = [
  profile('starter-litrpg', 'LitRPG', 'starter-litrpg', ['kindle', 'wide', 'pb-6x9']),
  profile('starter-romance', 'Romance', 'starter-romance', ['kindle', 'wide', 'pb-5-5x8-5']),
  profile('starter-pulp', 'Pulp', 'starter-pulp', ['kindle', 'pb-5x8']),
  profile('starter-classic', 'Classic', 'starter-classic', ['kindle', 'wide', 'pb-5-5x8-5', 'hc-6x9'])
];
/** The profile a Book takes when its Series has none. */
export const FALLBACK_PROFILE = 'starter-classic';

// ---- saved profiles ----------------------------------------------------------------------

export function sanitizeProfile(raw: unknown): FormatProfile | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !ID.test(raw.id)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  if (!name) return null;
  const known = new Set(EDITION_TEMPLATES.map((t) => t.id));
  const editions = Array.isArray(raw.editions) ? [...new Set(raw.editions.filter((x): x is string => typeof x === 'string' && known.has(x)))].slice(0, 20) : [];
  return { id: raw.id, name, design: idOrNull(raw.design), front: idOrNull(raw.front), back: idOrNull(raw.back), editions, updated: typeof raw.updated === 'string' ? raw.updated.slice(0, 40) : '' };
}

export function sanitizeProfiles(raw: unknown): FormatProfile[] {
  const list = isObj(raw) && Array.isArray(raw.profiles) ? raw.profiles : [];
  const seen = new Set<string>(STARTER_PROFILES.map((p) => p.id));
  const out: FormatProfile[] = [];
  for (const r of list) {
    const p = sanitizeProfile(r);
    if (p && !seen.has(p.id)) {
      seen.add(p.id);
      out.push(p);
    }
  }
  return out;
}

/** Series default profiles: project folder name → profile id. */
export function sanitizeDefaults(raw: unknown): Record<string, string> {
  const m = isObj(raw) && isObj(raw.defaults) ? raw.defaults : {};
  return Object.fromEntries(Object.entries(m).filter(([k, v]) => k.length > 0 && k.length < 300 && typeof v === 'string' && ID.test(v))) as Record<string, string>;
}

/** All profiles a person sees: the shipped ones, then their own. */
export const allProfiles = (saved: readonly FormatProfile[]): FormatProfile[] => [...STARTER_PROFILES.map((p) => ({ ...p })), ...saved];

export function upsertProfile(
  saved: readonly FormatProfile[],
  input: { id?: unknown; name?: unknown; design?: unknown; front?: unknown; back?: unknown; editions?: unknown },
  now: string,
  newId: () => string
): { profiles: FormatProfile[]; saved: FormatProfile } {
  if (typeof input.id === 'string' && STARTER_PROFILES.some((p) => p.id === input.id)) throw new Error('A shipped profile can’t be changed; duplicate it first.');
  const existing = typeof input.id === 'string' ? saved.find((p) => p.id === input.id) : undefined;
  const name = (typeof input.name === 'string' ? input.name : existing?.name ?? '').trim().slice(0, 120);
  if (!name) throw new Error('Give the profile a name.');
  if (allProfiles(saved).some((p) => p.id !== existing?.id && p.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is already a profile called “${name}”.`);
  const merged = sanitizeProfile({ ...existing, ...input, id: existing?.id ?? newId(), name, updated: now });
  if (!merged) throw new Error('That profile is not valid.');
  return { profiles: existing ? saved.map((p) => (p.id === merged.id ? merged : p)) : [...saved, merged], saved: merged };
}

// ---- matching a name to a profile or set (for people and the assistant) --------------------

/** The one item a person means: by id, by name (ignoring case), or by a name only one item starts with. Throws with the candidates when it is unknown or ambiguous. */
export function findByName<T extends { id: string; name: string }>(items: readonly T[], ref: string, what: string): T {
  const r = ref.trim().toLowerCase();
  const byId = items.find((i) => i.id === ref.trim());
  if (byId) return byId;
  const exact = items.filter((i) => i.name.toLowerCase() === r);
  if (exact.length === 1) return exact[0]!;
  const pool = exact.length ? exact : items.filter((i) => i.name.toLowerCase().startsWith(r));
  if (pool.length === 1) return pool[0]!;
  const list = (pool.length ? pool : items).map((i) => `“${i.name}” (${i.id})`).join(', ');
  throw new Error(pool.length > 1 ? `More than one ${what} matches “${ref}”: ${list}.` : `There is no ${what} “${ref}”. These exist: ${list || 'none'}.`);
}

// ---- what applying a profile would do --------------------------------------------------------

export interface BookFormatState {
  /** The editions were worked out from the Book's outputs, not saved by the person. */
  derived?: boolean;
  design: DesignLink;
  matter: MatterLink;
  editions: Edition[];
  /** The fields the Book sets itself. */
  own: readonly string[];
}

export interface ProfilePlan {
  profile: { id: string; name: string };
  /** Set links that would change, with the names before and after. */
  links: { kind: 'design' | 'front' | 'back'; from: string | null; to: string }[];
  /** Editions that would be added (the Book keeps every edition it has). */
  addedEditions: Edition[];
  /** The Book's own fields a new design link would replace. Applying needs the person's say-so when this is not empty. */
  replacedFields: string[];
  /** Named sets the profile uses that no longer exist (they are skipped). */
  missing: string[];
}

export const sameEdition = (e: Edition, t: EditionTemplate) => e.kind === t.kind && e.channel === t.channel && (e.trim || '') === (t.trim || '');

export function planProfile(
  p: FormatProfile,
  state: BookFormatState,
  sets: { design: readonly DesignSet[]; matter: readonly MatterSet[] },
  templates: readonly EditionTemplate[] = EDITION_TEMPLATES
): ProfilePlan {
  const links: ProfilePlan['links'] = [];
  const missing: string[] = [];
  const nameOf = (list: readonly { id: string; name: string }[], id: string | null) => (id ? list.find((s) => s.id === id)?.name ?? null : null);
  let replacedFields: string[] = [];
  if (p.design) {
    const set = sets.design.find((s) => s.id === p.design);
    if (!set) missing.push(`design set ${p.design}`);
    else if (state.design.design !== set.id) {
      links.push({ kind: 'design', from: nameOf(sets.design, state.design.design), to: set.name });
      replacedFields = DESIGN_PATHS.filter((f) => state.own.includes(f));
    }
  }
  for (const kind of ['front', 'back'] as const) {
    const id = p[kind];
    if (!id) continue;
    const set = sets.matter.find((s) => s.id === id && s.kind === kind);
    if (!set) missing.push(`${kind} matter set ${id}`);
    else if (state.matter[kind] !== set.id) {
      links.push({ kind, from: nameOf(sets.matter, state.matter[kind]), to: set.name });
      replacedFields = [...replacedFields, ...MATTER_PATHS[kind].filter((f) => state.own.includes(f))];
    }
  }
  const have = [...state.editions];
  const addedEditions: Edition[] = [];
  for (const id of p.editions) {
    const t = templates.find((x) => x.id === id);
    if (!t) continue;
    if (have.some((e) => sameEdition(e, t))) continue;
    const e = editionFromTemplate(t, have);
    have.push(e);
    addedEditions.push(e);
  }
  return { profile: { id: p.id, name: p.name }, links, addedEditions, replacedFields, missing };
}

/** Whether applying would change anything at all. */
export const planChangesAnything = (plan: ProfilePlan): boolean => plan.links.length > 0 || plan.addedEditions.length > 0;

/** Matter fields a link change drops from the Book (so the set shows through): the same list `matter:link` uses. */
export const matterFieldsFor = (kind: 'front' | 'back'): readonly string[] => MATTER_PATHS[kind];

/** The profile a Book's own setup makes: its design, matter links, and the template each edition was made from (one per template). */
export function profileInputFromBook(name: string, book: { design: string | null; front: string | null; back: string | null; editions: readonly Edition[] }, templates: readonly EditionTemplate[] = EDITION_TEMPLATES) {
  const ids: string[] = [];
  for (const e of book.editions) {
    const t = templates.find((x) => sameEdition(e, x));
    if (t && !ids.includes(t.id)) ids.push(t.id);
  }
  return { name, design: book.design, front: book.front, back: book.back, editions: ids };
}
