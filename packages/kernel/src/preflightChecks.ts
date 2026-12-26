/**
 * The Studio's own Preflight checks: what its books should have, beyond what a store's rule pack asks (a link to the community in the back matter, an
 * Also by page) and the things only a person can confirm (the preorder posts are scheduled). Cadrel ships a few; each can be changed, switched off or
 * taken away, and new ones added, by a person or the assistant.
 *
 * A check is a record with a rule. An automatic rule is judged from the facts Preflight already reads from the EPUB and the catalogue (`evaluateChecks`,
 * pure). A manual check always raises one result, which someone clears by waiving it with a reason ("Done"); a waiver carries onto later runs of the same
 * file, the way every waiver does. Results are rule ids `custom.<key>`, graded like the rest, so an error here also keeps "Preflight clear" from being met.
 */
import { matterHeadings, type HeadingWords } from './matterPages';
import { newRecordId } from './ids';
import type { Ctx } from './catalogue';
import type { Db } from './vault';
import { WorkError } from './work';
import { GRADES, type Finding, type Grade } from './preflight';
import type { BookFacts, EpubFacts } from './preflightRules';

export const BOOK_FIELDS = ['isbn', 'asin', 'subtitle', 'series', 'blurb', 'keywords', 'price'] as const;
export type BookField = (typeof BOOK_FIELDS)[number];
export type CheckRule =
  | { type: 'manual' }
  /** At least `min` (1 if left out) links in the book to an address containing one of `hosts` ("discord", "patreon.com", "facebook.com/groups"). */
  | { type: 'link_host'; hosts: string[]; min?: number }
  /** A chapter or contents entry whose heading contains one of `texts` ("Also by"). */
  | { type: 'heading'; texts: string[] }
  /** The catalogue edition has this field filled in. */
  | { type: 'book_field'; field: BookField };
export const RULE_TYPES = ['manual', 'link_host', 'heading', 'book_field'] as const;

export interface PreflightCheck {
  id: string;
  key: string;
  name: string;
  description: string;
  rule: CheckRule;
  grade: Grade;
  enabled: boolean;
  /** One Cadrel ships (it can still be changed or removed). */
  shipped: boolean;
  archived: boolean;
  updatedAt: string;
  updatedBy: string;
}

const fail = (code: ConstructorParameters<typeof WorkError>[0], m: string): never => {
  throw new WorkError(code, m);
};
const audit = (c: Ctx, action: string, target: string, detail: unknown) => ({
  sql: 'INSERT INTO audit (at, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)',
  params: [c.now, c.actor, action, target, JSON.stringify(detail)]
});
const isUnique = (e: unknown) => /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE|SQLITE_CONSTRAINT_PRIMARYKEY/i.test(String((e as Error)?.message ?? e));
const text = (v: unknown, what: string, max: number, required = true): string => {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (required && !s) return fail('invalid', `${what} cannot be empty.`);
  return s.length > max ? fail('invalid', `${what} is too long (${max} characters at most).`) : s;
};
const list = (v: unknown, what: string): string[] => {
  const a = (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,\n]/) : []).map((x) => text(x, what, 100, false)).filter(Boolean);
  const uniq = [...new Set(a.map((x) => x.toLowerCase()))];
  if (uniq.length === 0) return fail('invalid', `${what} needs at least one entry.`);
  return uniq.length > 20 ? fail('invalid', `${what} has at most 20 entries.`) : uniq;
};

export function cleanCheckRule(r: unknown): CheckRule {
  const o = (r ?? {}) as Record<string, unknown>;
  switch (o.type) {
    case 'manual':
      return { type: 'manual' };
    case 'link_host': {
      const min = o.min === undefined ? 1 : Number(o.min);
      if (!Number.isInteger(min) || min < 1 || min > 50) return fail('invalid', 'The number of links is a whole number from 1.');
      return { type: 'link_host', hosts: list(o.hosts, 'The link addresses'), ...(min > 1 ? { min } : {}) };
    }
    case 'heading':
      return { type: 'heading', texts: list(o.texts, 'The headings') };
    case 'book_field':
      return (BOOK_FIELDS as readonly string[]).includes(o.field as string) ? { type: 'book_field', field: o.field as BookField } : fail('invalid', `A catalogue field is one of: ${BOOK_FIELDS.join(', ')}.`);
    default:
      return fail('invalid', 'A check is a link to look for, a heading to look for, a catalogue field, or something someone confirms by hand.');
  }
}

export const DEFAULT_CHECKS: { key: string; name: string; description: string; rule: CheckRule; grade: Grade }[] = [
  { key: 'community_links', name: 'Community links', description: 'The back matter links to your community (Discord, Patreon, a reader group or your newsletter).', rule: { type: 'link_host', hosts: ['discord', 'patreon.com', 'facebook.com/groups', 'reddit.com/r/', 'substack.com', 'mailchi.mp', 'kit.com', 'convertkit', 'mailerlite', 'bookfunnel'] }, grade: 'warning' },
  { key: 'also_by', name: 'Also by page', description: 'The book has an “Also by” page, so readers can find your other books.', rule: { type: 'heading', texts: matterHeadings('alsoBy') }, grade: 'suggestion' },
  { key: 'about_author', name: 'About the author page', description: 'The book has an “About the author” page.', rule: { type: 'heading', texts: matterHeadings('about') }, grade: 'suggestion' },
  { key: 'preorder_posts', name: 'Preorder posts are scheduled', description: 'The preorder announcement posts are scheduled on social media. Mark this done when they are.', rule: { type: 'manual' }, grade: 'suggestion' },
  { key: 'newsletter_scheduled', name: 'Launch newsletter is scheduled', description: 'The launch newsletter (and any swaps) is scheduled. Mark this done when it is.', rule: { type: 'manual' }, grade: 'suggestion' }
];

interface Row {
  id: string;
  key: string;
  name: string;
  description: string;
  rule: string;
  grade: Grade;
  enabled: number;
  shipped: number;
  archivedAt: string | null;
  updatedAt: string;
  updatedBy: string;
}
const COLS = 'id, key, name, description, rule, grade, enabled, shipped, archived_at AS archivedAt, updated_at AS updatedAt, updated_by AS updatedBy';
const toCheck = (r: Row): PreflightCheck => ({ id: r.id, key: r.key, name: r.name, description: r.description, rule: JSON.parse(r.rule) as CheckRule, grade: r.grade, enabled: !!r.enabled, shipped: !!r.shipped, archived: !!r.archivedAt, updatedAt: r.updatedAt, updatedBy: r.updatedBy });

export async function listPreflightChecks(db: Db, c: Pick<Ctx, 'studioId'>, o: { archived?: boolean } = {}): Promise<PreflightCheck[]> {
  return (await db.all<Row>(`SELECT ${COLS} FROM preflight_check WHERE studio_id = ? ${o.archived ? '' : 'AND archived_at IS NULL'} ORDER BY position, rowid`, [c.studioId])).map(toCheck);
}
export async function getPreflightCheck(db: Db, c: Pick<Ctx, 'studioId'>, id: string): Promise<PreflightCheck | null> {
  const r = await db.first<Row>(`SELECT ${COLS} FROM preflight_check WHERE id = ? AND studio_id = ?`, [id, c.studioId]);
  return r ? toCheck(r) : null;
}
const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'check';

export interface NewPreflightCheck {
  name: string;
  rule: CheckRule;
  grade?: Grade;
  description?: string;
  enabled?: boolean;
  key?: string;
}
export async function createPreflightCheck(db: Db, c: Ctx, i: NewPreflightCheck, shipped = false): Promise<PreflightCheck> {
  const name = text(i?.name, 'The name', 120);
  const rule = cleanCheckRule(i.rule);
  const grade = i.grade ?? 'warning';
  if (!(GRADES as readonly string[]).includes(grade)) return fail('invalid', 'A check is an error, a warning or a suggestion.');
  const description = text(i.description, 'The description', 500, false);
  const id = newRecordId();
  const taken = new Set((await db.all<{ key: string }>('SELECT key FROM preflight_check WHERE studio_id = ?', [c.studioId])).map((r) => r.key));
  let key = i.key ? text(i.key, 'The key', 40).toLowerCase() : keyOf(name);
  if (!/^[a-z0-9_]+$/.test(key)) return fail('invalid', 'A key uses letters, digits and underscores.');
  if (i.key && taken.has(key)) return fail('exists', `There is already a check called “${key}”.`);
  for (let n = 2; taken.has(key); n++) key = `${keyOf(name)}_${n}`;
  const pos = ((await db.first<{ p: number | null }>('SELECT MAX(position) AS p FROM preflight_check WHERE studio_id = ?', [c.studioId]))?.p ?? 0) + 1;
  try {
    await db.batch([
      { sql: 'INSERT INTO preflight_check (id, studio_id, key, name, description, rule, grade, enabled, shipped, position, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', params: [id, c.studioId, key, name, description, JSON.stringify(rule), grade, i.enabled === false ? 0 : 1, shipped ? 1 : 0, pos, c.now, c.actor, c.now, c.actor] },
      audit(c, 'preflight.check_create', id, { key, name, rule, grade })
    ]);
  } catch (e) {
    if (isUnique(e)) return fail('exists', 'There is already a check with that name.');
    throw e;
  }
  return (await getPreflightCheck(db, c, id))!;
}
export async function updatePreflightCheck(db: Db, c: Ctx, id: string, patch: { name?: string; description?: string; rule?: CheckRule; grade?: Grade; enabled?: boolean }): Promise<PreflightCheck> {
  const was = await getPreflightCheck(db, c, id);
  if (!was || was.archived) return fail('not-found', 'That check is not there.');
  const p = patch ?? {};
  const grade = p.grade ?? was.grade;
  if (!(GRADES as readonly string[]).includes(grade)) return fail('invalid', 'A check is an error, a warning or a suggestion.');
  const next = {
    name: p.name === undefined ? was.name : text(p.name, 'The name', 120),
    description: p.description === undefined ? was.description : text(p.description, 'The description', 500, false),
    rule: p.rule === undefined ? was.rule : cleanCheckRule(p.rule),
    grade,
    enabled: p.enabled === undefined ? was.enabled : !!p.enabled
  };
  if (JSON.stringify(next) === JSON.stringify({ name: was.name, description: was.description, rule: was.rule, grade: was.grade, enabled: was.enabled })) return was;
  await db.batch([
    { sql: 'UPDATE preflight_check SET name = ?, description = ?, rule = ?, grade = ?, enabled = ?, updated_at = ?, updated_by = ? WHERE id = ? AND studio_id = ?', params: [next.name, next.description, JSON.stringify(next.rule), next.grade, next.enabled ? 1 : 0, c.now, c.actor, id, c.studioId] },
    audit(c, 'preflight.check_update', id, { key: was.key, ...p })
  ]);
  return (await getPreflightCheck(db, c, id))!;
}
/** Takes a check away. It is kept (so a shipped one is not put back) but no longer runs or shows. */
export async function archivePreflightCheck(db: Db, c: Ctx, id: string): Promise<void> {
  const was = await getPreflightCheck(db, c, id);
  if (!was || was.archived) return fail('not-found', 'That check is not there.');
  await db.batch([{ sql: 'UPDATE preflight_check SET archived_at = ?, updated_at = ?, updated_by = ? WHERE id = ? AND studio_id = ?', params: [c.now, c.now, c.actor, id, c.studioId] }, audit(c, 'preflight.check_archive', id, { key: was.key })]);
}
/** Puts the shipped checks in a Studio that lacks them. One already there (changed, switched off, or taken away) is left as it is. */
export async function ensureDefaultPreflightChecks(db: Db, c: Ctx): Promise<void> {
  for (const d of DEFAULT_CHECKS) {
    const have = await db.first<{ id: string }>('SELECT id FROM preflight_check WHERE studio_id = ? AND key = ?', [c.studioId, d.key]);
    if (!have) await createPreflightCheck(db, c, { ...d }, true).catch((e) => (e instanceof WorkError && e.code === 'exists' ? undefined : Promise.reject(e)));
  }
}

// ---- judging (pure) -------------------------------------------------------------------------------------------------------------

const MANUAL_MEASURED = 'not confirmed yet';
const has = (hay: string, needles: string[]) => needles.some((n) => hay.toLowerCase().includes(n));

/** What each enabled check finds in this book. A check that passes raises nothing; a manual check always raises one result until it is cleared. */
export function evaluateChecks(checks: PreflightCheck[], facts: { epub: EpubFacts; book: BookFacts; headingWords?: HeadingWords }): Finding[] {
  const out: Finding[] = [];
  for (const k of checks) {
    if (!k.enabled || k.archived) continue;
    const base = { ruleId: `custom.${k.key}`, grade: k.grade, location: '' } as const;
    const what = k.description || k.name;
    const added = k.key === 'also_by' ? facts.headingWords?.alsoBy : k.key === 'about_author' ? facts.headingWords?.about : undefined;
    const r = k.rule.type === 'heading' && added?.length ? { ...k.rule, texts: [...k.rule.texts, ...added] } : k.rule;
    switch (r.type) {
      case 'manual':
        out.push({ ...base, what: `${k.name}. ${k.description}`.trim(), measured: MANUAL_MEASURED, expected: 'someone marks it done' });
        break;
      case 'link_host': {
        const extra = facts.epub.extra;
        if (!extra) {
          out.push({ ...base, grade: 'suggestion', what: `“${k.name}” could not be checked: the links in this EPUB were not read.`, measured: 'links not read', expected: r.hosts.join(', ') });
          break;
        }
        const links = extra.documents.flatMap((d) => d.externalLinks);
        const found = links.filter((l) => has(l, r.hosts)).length;
        if (found < (r.min ?? 1)) out.push({ ...base, what, measured: found === 0 ? 'no such link' : `${found} such link${found === 1 ? '' : 's'}`, expected: `${r.min ?? 1} or more link${(r.min ?? 1) === 1 ? '' : 's'} to ${r.hosts.join(', ')}` });
        break;
      }
      case 'heading': {
        const heads = [...(facts.epub.nav?.entries.map((e) => e.label) ?? []), ...facts.epub.documents.map((d) => d.heading ?? '')];
        if (!heads.some((h) => h && has(h, r.texts))) out.push({ ...base, what, measured: 'no such heading', expected: `a heading with ${r.texts.map((t) => `“${t}”`).join(' or ')}` });
        break;
      }
      case 'book_field': {
        const v = facts.book[r.field];
        const present = Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.trim() !== '' : v !== null && v !== undefined;
        if (!present) out.push({ ...base, what, measured: 'empty', expected: `the edition’s ${r.field} in the catalogue` });
        break;
      }
    }
  }
  return out;
}
