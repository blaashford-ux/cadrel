/**
 * Turns a pasted prelaunch checklist into launch template items. Pure: text in, items and notes out. The reader (a person in the app, or the
 * assistant) checks the result before it is saved; nothing here is written anywhere.
 *
 * It understands a checklist the way people write one:
 *   - one item a line, with or without a bullet, number or `[ ]` box;
 *   - timing in the line ("2 weeks before launch", "launch day", "30 days after", "T-14") or in a heading above a group of lines;
 *   - "(optional)" marks an item not required.
 * Who it is for, and what it waits on (an approved cover, a clear Preflight, ARC readers, a sign-off), is guessed from the words.
 */
import { cleanTemplateItems, type Requirement, type TemplateItem } from './launch';

export interface ParsedChecklist {
  items: TemplateItem[];
  /** What was guessed or skipped, for the reader to check. */
  notes: string[];
}

const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const NUM = '(\\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const UNIT = '(days?|d|weeks?|wks?|w|months?|mo)';
const REF = '(?:[-\\s]+(?:the\\s+)?(?:launch|release|publication|publish(?:ing)?|go[- ]?live|pub|on[- ]sale)(?:\\s+(?:date|day))?)?';
const TIMING: { re: RegExp; sign: -1 | 1 | 0; unitless?: number }[] = [
  { re: new RegExp(`\\b${NUM}[- ]?${UNIT}\\s*(?:before|prior to|ahead of|out from|out|to go)\\b${REF}`, 'i'), sign: -1 },
  { re: new RegExp(`\\b${NUM}[- ]?${UNIT}\\s*(?:after|post|following|later|since)\\b${REF}`, 'i'), sign: 1 },
  { re: new RegExp(`\\b(?:the\\s+)?()(day|week|month)\\s+before\\b${REF}`, 'i'), sign: -1 },
  { re: new RegExp(`\\b(?:the\\s+)?()(day|week|month)\\s+after\\b${REF}`, 'i'), sign: 1 },
  { re: /\b[TDL]\s?-\s?(\d{1,3})\b/i, sign: -1, unitless: 1 },
  { re: /\b[TDL]\s?\+\s?(\d{1,3})\b/i, sign: 1, unitless: 1 },
  // "launch day" is a time only when it stands apart (a heading, after a dash or in brackets), not when it begins the title ("Launch day posts")
  { re: /(?<=^|[-–—:(,;]\s*)(?:(?:launch|release|publication|publish|go[- ]?live)\s+(?:day|morning|date)|day of (?:the\s+)?(?:launch|release)|on (?:the\s+)?(?:launch|release))(?=\s*(?:$|[-–—:),;]))/i, sign: 0 },
  { re: /\bpost[- ]?(?:launch|release)\b/i, sign: 1, unitless: 7 },
  { re: /\bpre[- ]?(?:launch|release)\b/i, sign: -1, unitless: 14 }
];

interface Timing {
  offset: number;
  start: number;
  end: number;
}
const DAYS: Record<string, number> = { d: 1, day: 1, days: 1, w: 7, wk: 7, wks: 7, week: 7, weeks: 7, mo: 30, month: 30, months: 30 };
function findTiming(line: string): Timing | null {
  for (const t of TIMING) {
    const m = t.re.exec(line);
    if (!m) continue;
    const at = { start: m.index, end: m.index + m[0].length };
    if (t.sign === 0) return { offset: 0, ...at };
    if (t.unitless !== undefined) return { offset: t.sign * (m[1] !== undefined ? Number(m[1]) : t.unitless), ...at };
    const raw = (m[1] ?? '').toLowerCase();
    const n = raw === '' ? 1 : /^\d+$/.test(raw) ? Number(raw) : (WORDS[raw] ?? 1);
    const unit = DAYS[(m[2] ?? m[1] ?? 'd').toLowerCase()] ?? 1;
    return { offset: t.sign * n * unit, ...at };
  }
  return null;
}

const ROLES: [RegExp, string][] = [
  [/back matter|front matter|also by|about the author|blurb|proof|edit(?:ing|or)?\b|manuscript|reformat|format|epub|links? (?:in|to) (?:the )?book/i, 'author'],
  [/post|social|newsletter|e-?mail|mailing|swap|promo|advert|\bads?\b|announce|reader group|community|facebook|instagram|tiktok|twitter|bookbub|review request|\barc\b|reviewer|press|blog|website|landing|pre-?order/i, 'marketing'],
  [/cover|artwork|\bart\b|banner|graphic|mock-?up|illustrat/i, 'art']
];
const guessRole = (title: string): string | undefined => ROLES.find(([re]) => re.test(title))?.[1];

function guessRequirement(title: string): Requirement {
  if (/\bpre-?flight\b|epub (?:check|passes|valid)/i.test(title)) return { kind: 'preflight_clear' };
  if (/cover (?:is )?(?:approved|final|signed)|approve (?:the )?cover|final cover/i.test(title)) return { kind: 'cover_approved' };
  if (/\barc\b|advance (?:reader|copies|review)/i.test(title) && /send|get|out|copies|readers/i.test(title)) return { kind: 'arc', minReaders: 10 };
  if (/sign[- ]?off|ready to publish/i.test(title)) return { kind: 'approval', label: 'Ready to publish' };
  if (/(?:marketing|launch) brief/i.test(title)) return { kind: 'brief', briefKind: 'launch' };
  return { kind: 'manual' };
}

const BULLET = /^\s*(?:(?:[-*•+–—]|\d{1,3}[.)]|☐|☑|□|\[[ xX]?\])\s+)+/;
const TRAIL = /(?:\b(?:by|at|on|around|about|from|for|in|due)\b[\s:;,.\-–—()]*)+$/i;
function tidy(s: string): string {
  let t = s.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s:;,.\-–—()]+|[\s:;,.\-–—(]+$/g, '');
  t = t.replace(TRAIL, '').replace(/^[\s:;,.\-–—()]+|[\s:;,.\-–—(]+$/g, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const keyFrom = (title: string, used: Set<string>): string => {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30).replace(/_+$/, '') || 'item';
  let k = base;
  for (let n = 2; used.has(k); n++) k = `${base}_${n}`;
  used.add(k);
  return k;
};
const describe = (n: number): string => (n === 0 ? 'launch day' : n < 0 ? `${-n} day${n === -1 ? '' : 's'} before launch` : `${n} day${n === 1 ? '' : 's'} after launch`);

export function parseChecklist(text: string): ParsedChecklist {
  const notes: string[] = [];
  const used = new Set<string>();
  const items: TemplateItem[] = [];
  let section: number | null = null;
  let last: number | null = null;
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  lines.forEach((raw, i) => {
    const bulleted = BULLET.test(raw);
    let line = raw.replace(/^\s*#+\s*/, '').replace(BULLET, '').replace(/\*\*|__/g, '').trim();
    if (!line) return;
    const heading = !bulleted && (/^\s*#/.test(raw) || /:\s*$/.test(line));
    const optional = /\(?\b(?:optional|nice to have|if time(?: allows)?|bonus)\b\)?/i.test(line);
    if (optional) line = line.replace(/\(?\b(?:optional|nice to have|if time(?: allows)?|bonus)\b\)?/i, ' ');
    const timing = findTiming(line);
    const rest = timing ? `${line.slice(0, timing.start)} ${line.slice(timing.end)}` : line;
    const title = tidy(rest);
    if (!title) {
      if (timing && !bulleted) section = timing.offset;
      else if (timing) addItem(tidy(raw.replace(BULLET, '').replace(/\*\*|__/g, '')) || 'Launch day', timing.offset, true);
      return;
    }
    if (heading && !timing) {
      // "Social media:" groups what follows; it carries no timing of its own.
      return;
    }
    if (heading && timing) {
      section = timing.offset;
      const body = title.replace(/^(?:the|of)\s+/i, '');
      if (/^(?:launch|release|publication|day|week)?$/i.test(body)) return;
    }
    let offset: number;
    if (timing) {
      offset = timing.offset;
      if (!bulleted && !heading) section = null;
    } else if (section !== null) offset = section;
    else if (last !== null) {
      offset = last;
      notes.push(`Line ${i + 1} “${title}” had no timing, so it follows the item before it (${describe(offset)}).`);
    } else {
      offset = -14;
      notes.push(`Line ${i + 1} “${title}” had no timing; it is set to ${describe(offset)}.`);
    }
    addItem(title, offset, !optional);

    function addItem(t: string, off: number, required: boolean): void {
      const role = guessRole(t);
      const requirement = guessRequirement(t);
      const deadline = off === 0 && /launch|release|publish|go[- ]?live/i.test(t);
      items.push({ key: keyFrom(t, used), title: t, offsetDays: off, required, ...(role ? { role } : {}), requirement, ...(deadline ? { deadline: true } : {}) });
      last = off;
    }
  });
  if (items.length === 0) return { items: [], notes: ['No checklist items were found in that text.'] };
  const ordered = items.map((x, n) => ({ x, n })).sort((a, b) => a.x.offsetDays - b.x.offsetDays || a.n - b.n).map((e) => e.x);
  return { items: cleanTemplateItems(ordered), notes };
}

/** Combines items to add to a template with the ones it has, leaving what is already there as it is: a key that clashes is renamed, a title that matches is skipped. */
export function mergeItems(have: TemplateItem[], add: TemplateItem[]): { items: TemplateItem[]; skipped: string[] } {
  const keys = new Set(have.map((x) => x.key));
  const titles = new Set(have.map((x) => x.title.trim().toLowerCase()));
  const skipped: string[] = [];
  const out = [...have];
  for (const a of add) {
    if (titles.has(a.title.trim().toLowerCase())) {
      skipped.push(a.title);
      continue;
    }
    let key = a.key;
    for (let n = 2; keys.has(key); n++) key = `${a.key.replace(/_\d+$/, '')}_${n}`;
    keys.add(key);
    titles.add(a.title.trim().toLowerCase());
    out.push({ ...a, key, dependsOn: (a.dependsOn ?? []).filter((d) => keys.has(d)).length ? a.dependsOn : undefined });
  }
  const ordered = out.map((x, n) => ({ x, n })).sort((a, b) => a.x.offsetDays - b.x.offsetDays || a.n - b.n);
  // Dependencies must point at earlier items; a stable sort by day can break that, so those that no longer do are dropped.
  const seen = new Set<string>();
  const items = ordered.map(({ x }) => {
    const deps = (x.dependsOn ?? []).filter((d) => seen.has(d));
    seen.add(x.key);
    const { dependsOn: _drop, ...rest } = x;
    return deps.length ? { ...rest, dependsOn: deps } : rest;
  });
  return { items, skipped };
}
