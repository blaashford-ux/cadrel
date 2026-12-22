/**
 * The assistant queue's tools (docs/OVERHAUL-PLAN.md section 6, step 6), defined once and served twice: by Cadrel's MCP server on the person's
 * computer (Cowork, Claude Desktop, Claude Code, any MCP client) and by the Studio's own Worker as a remote MCP connector (Claude Duet). Plain JSON
 * schemas and handlers over the service's `assistant` calls, so neither side needs the other's libraries.
 */
import { ASSISTANT_SKILLS, JOB_LIMITS, MANUSCRIPT, RUNNERS, isManuscriptInput, type AssistantJob, type Runner } from './assistant';
import type { TaskRecord } from './work';
import type { BookFinanceSummary, PublishedMonth } from './bookFinance';
import type { Credit, RevenueShare, Subject } from './business';
import type { CompSet, MarketDecision, MarketFigure, MarketReport, ReportKind } from './marketing';

/** What the tools need of the service, acting as the person. */
export interface AssistantToolApi {
  jobs(f: { ready?: boolean; status?: AssistantJob['status'][] }): Promise<AssistantJob[]>;
  job(id: string, inputs?: boolean): Promise<AssistantJob | null>;
  claim(id: string, runner: Runner): Promise<AssistantJob>;
  log(id: string, text: string): Promise<AssistantJob>;
  submit(id: string, result: unknown): Promise<AssistantJob>;
  fail(id: string, reason: string): Promise<AssistantJob>;
  task(id: string): Promise<TaskRecord | null>;
  /** A project's name and its Series' name, where known. */
  projectName?(id: string): Promise<string | null>;
}

export interface AssistantToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  readOnly: boolean;
}

export const ASSISTANT_INSTRUCTIONS =
  'Cadrel gives the assistant tasks the way it gives them to a person. assistant_queue lists the tasks waiting for the assistant; take one with assistant_claim, ' +
  'which returns everything to do it: the skill to use, the task and what the person asked, the Series or Book, the files to read (their text when the computer ' +
  'that holds them has added it) and the files you may propose. Write progress to assistant_log as you go. When done, assistant_submit a short summary and the ' +
  'full proposed text of each file; nothing is written to the person’s files until they accept it in Cadrel. An editing task (a developmental, line or copy edit, ' +
  'or a continuity or formatting check) is not a document: send what you find as notes on the manuscript, each quoting the exact text it is about, and Cadrel puts ' +
  'them in Write’s notes panel for the author. If you cannot finish, assistant_fail with the reason. ' +
  'Work one task at a time and never claim a task you will not finish now.';

/** Added to the instructions where the Finance and Marketing tools are served too (the remote connector). */
export const STUDIO_READ_INSTRUCTIONS =
  'You can also read the Studio’s Finance and Marketing, without a task: finance_books and finance_royalties (royalties by book and month), business_shares and ' +
  'business_credits (who is owed what share of a book, for working out a split), and the marketing_* tools (store figures, comp sets, saved market reports and the ' +
  'changes made to covers, blurbs, keywords and prices). These only read, and show what the person may see.';

const job = { type: 'string', description: 'The job id from assistant_queue.' };
/** One note on the manuscript, for an editing task (kernel `JobNote`). */
export const NOTE_SCHEMA = {
  type: 'object',
  properties: {
    file: { type: 'string', description: 'The manuscript file the note is on, as named in the job’s files (after “manuscript: ”).' },
    kind: { type: 'string', enum: ['comment', 'suggestion'], description: 'comment: a point about the text. suggestion: a rewording that replaces the quote.' },
    quote: { type: 'string', maxLength: JOB_LIMITS.quote, description: 'The exact text the note is about, copied from the manuscript text (the smallest part that finds the spot).' },
    body: { type: 'string', maxLength: JOB_LIMITS.noteBody, description: 'The point (comments), or why (suggestions, optional).' },
    replacement: { type: 'string', maxLength: JOB_LIMITS.replacement, description: 'Suggestions: the text to put in place of the quote (empty to delete it).' },
    fence: { type: 'object', description: 'Suggestions only, for the pre-format cleanup: turn the quoted paragraphs (the quote may run over several) into a book element. Accepting it wraps them in the element; “replacement” is the element’s text.', properties: { name: { type: 'string', enum: ['stats', 'system', 'notice', 'texts', 'letter', 'handwritten', 'verse'] }, arg: { type: 'string', description: 'A title, set in the box’s border (stats, system, notice, texts, letter, handwritten).' } }, required: ['name'], additionalProperties: false },
    category: { type: 'string', description: 'A word for the kind of point: pacing, character, stakes, repetition, spelling…' },
    chapter: { type: 'integer', description: 'The chapter number from its “## Chapter <n>:” line, when the quote could be in more than one.' },
    before: { type: 'string', description: 'The words right before the quote, when it appears more than once.' },
    after: { type: 'string', description: 'The words right after the quote, when it appears more than once.' }
  },
  required: ['file', 'kind', 'quote'],
  additionalProperties: false
} as const;
export const ASSISTANT_TOOLS: AssistantToolDef[] = [
  {
    name: 'assistant_queue', title: 'Tasks waiting for the assistant', readOnly: true,
    description: 'Lists the tasks given to the assistant that are ready to start (they wait on nothing), oldest first, each with its skill and Series or Book. Also lists those under way and waiting for review.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'assistant_claim', title: 'Take a task', readOnly: false,
    description: 'Takes a ready task so no other runner does it, and returns how to do it: skill, brief, files to read with their text where available, and files you may propose. The task shows as In progress in Cadrel.',
    inputSchema: { type: 'object', properties: { job, runner: { type: 'string', enum: [...RUNNERS], description: 'Who is running it: cowork, duet, here (Cadrel) or mcp (any other AI app).' } }, required: ['job'], additionalProperties: false }
  },
  {
    name: 'assistant_log', title: 'Write to the task’s log', readOnly: false,
    description: 'Adds a short line to the live log the person sees on the task (what you are reading, what you found). Only for a task you claimed.',
    inputSchema: { type: 'object', properties: { job, text: { type: 'string', maxLength: 500 } }, required: ['job', 'text'], additionalProperties: false }
  },
  {
    name: 'assistant_submit', title: 'Send the result for review', readOnly: false,
    description: 'Sends the result back as a proposal: a summary for the person and the full proposed text of each file (only the files the job may write, or anything under Assistant/). The task moves to In review with the person; nothing is applied until they accept it.',
    inputSchema: {
      type: 'object',
      properties: {
        job,
        summary: { type: 'string', description: 'What you did and what the person should look at.' },
        files: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, text: { type: 'string' } }, required: ['path', 'text'], additionalProperties: false } },
        notes: { type: 'array', maxItems: JOB_LIMITS.notes, description: 'For an editing task: the notes on the manuscript, which Cadrel puts in Write’s notes panel. Each quotes the exact text it is about, copied from the manuscript text you were given (one place, within one paragraph for a suggestion).', items: NOTE_SCHEMA }
      },
      required: ['job', 'summary'], additionalProperties: false
    }
  },
  {
    name: 'assistant_fail', title: 'Give the task back', readOnly: false,
    description: 'Gives a claimed task back when it cannot be finished (say why: a missing outline, too little text). The person is told and can queue it again.',
    inputSchema: { type: 'object', properties: { job, reason: { type: 'string', maxLength: 500 } }, required: ['job', 'reason'], additionalProperties: false }
  }
];

const brief = (j: AssistantJob) => ({ job: j.id, task: j.taskTitle, skill: j.skill, project_id: j.projectId, status: j.status, ...(j.ready ? {} : { waiting_on: j.waitingOn }), requested_at: j.requestedAt });

/** How to do one job: everything a runner needs, in one answer. */
export async function jobBrief(api: AssistantToolApi, j: AssistantJob): Promise<Record<string, unknown>> {
  const skill = ASSISTANT_SKILLS[j.skill] ?? ASSISTANT_SKILLS.general!;
  const task = await api.task(j.taskId).catch(() => null);
  const project = (await api.projectName?.(j.projectId).catch(() => null)) ?? null;
  const inputs = j.inputs ?? [];
  return {
    job: j.id,
    task: { title: j.taskTitle, description: task?.notes ?? '', due: task?.due ?? null },
    project: { id: j.projectId, name: project },
    skill: { id: skill.id, name: skill.name, does: skill.does, use: skill.uses === 'none' ? null : `Use the “${skill.uses}” skill if you have it.` },
    brief: j.brief || null,
    reads: j.reads.map((p) => ({ path: p === MANUSCRIPT ? 'the manuscript (its chapters, in order)' : p, ...(inputs.some((i) => (p === MANUSCRIPT ? isManuscriptInput(i.path) : i.path === p)) ? {} : { text_available: false }) })),
    files: inputs.map((i) => ({ path: i.path === MANUSCRIPT ? 'manuscript' : isManuscriptInput(i.path) ? `manuscript: ${i.path.slice(MANUSCRIPT.length + 1)}` : i.path, text: i.text, ...(i.truncated ? { truncated: true } : {}) })),
    ...(skill.notes
      ? {
          leave_notes: {
            required: skill.notes.need === 'required',
            how: 'This is an edit: send what you find as notes in assistant_submit’s “notes”, not as a document. Each note names its manuscript file and quotes the exact text it is about, copied from that file’s text here (the text between the “## Chapter” lines, never the headings themselves). A suggestion replaces its quote, so keep it inside one paragraph. The summary says what you found overall.'
          }
        }
      : {}),
    may_write: [...j.writes, 'anything under Assistant/'],
    how: inputs.length
      ? skill.notes
        ? 'The text of the files is here. Do the edit, then assistant_submit a summary and the notes.'
        : 'The text of the files is here. Do the work, then assistant_submit the summary and each proposed file in full.'
      : 'The files’ text has not been added yet. If you have Cadrel’s writing tools, read them there (the Book’s folder); otherwise assistant_fail saying the files are not available.',
    attempts: j.attempts
  };
}

/** Runs one tool. Returns the JSON answer, or throws an Error whose message is meant for the AI. */
export async function runAssistantTool(api: AssistantToolApi, name: string, args: Record<string, unknown>, defaultRunner: Runner): Promise<unknown> {
  const id = typeof args.job === 'string' ? args.job : '';
  switch (name) {
    case 'assistant_queue': {
      const [ready, live] = await Promise.all([api.jobs({ ready: true }), api.jobs({ status: ['claimed', 'submitted'] })]);
      return { ready: ready.map(brief), under_way: live.filter((j) => j.status === 'claimed').map((j) => ({ ...brief(j), runner: j.runner })), waiting_for_review: live.filter((j) => j.status === 'submitted').length };
    }
    case 'assistant_claim': {
      const runner = (RUNNERS as readonly string[]).includes(String(args.runner)) ? (args.runner as Runner) : defaultRunner;
      return jobBrief(api, await api.claim(id, runner));
    }
    case 'assistant_log':
      return { ok: true, lines: (await api.log(id, String(args.text ?? ''))).log.length };
    case 'assistant_submit': {
      const j = await api.submit(id, { summary: args.summary, files: args.files ?? [], ...(args.notes !== undefined ? { notes: args.notes } : {}) });
      const n = j.result?.notes?.length ?? 0;
      return { ok: true, status: j.status, message: `Sent for review${n ? `, with ${n} note${n === 1 ? '' : 's'} that Cadrel puts in Write’s notes panel` : ''}. The person sees it in Cadrel as In review.` };
    }
    case 'assistant_fail':
      return { ok: true, status: (await api.fail(id, String(args.reason ?? ''))).status };
    default:
      throw new Error(`There is no tool called ${name}.`);
  }
}


// ---- Finance and Marketing, read only -----------------------------------------------------------------------------------------------------

/**
 * What the Finance and Marketing tools need of the service, acting as the person. Every call is the service's own, so the person's role decides what
 * comes back (an Author sees the books they wrote, and only those) and each read of royalties or business records leaves its row in the audit log.
 */
export interface StudioReadApi {
  /** Throws unless the assistant may be used at all (the person's role, and the Studio's switch). */
  check(): Promise<void>;
  financeBooks(): Promise<BookFinanceSummary[]>;
  financeBook(asin: string): Promise<PublishedMonth[]>;
  shares(f: { subject?: Subject }): Promise<RevenueShare[]>;
  credits(f: { subject?: Subject }): Promise<Credit[]>;
  figures(f: { asin: string; from?: string; to?: string; limit?: number }): Promise<MarketFigure[]>;
  compSets(): Promise<CompSet[]>;
  reports(f: { kind?: ReportKind }): Promise<Omit<MarketReport, 'payload'>[]>;
  report(id: string): Promise<MarketReport | null>;
  decisions(f: { editionId?: string }): Promise<MarketDecision[]>;
}

const asinArg = { type: 'string', description: 'The book’s ASIN (ten letters and digits).' };
const monthArg = (what: string) => ({ type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$', description: `${what}, written 2026-09.` });
const subjectProps = {
  subject_kind: { type: 'string', description: 'With subject_id: limit to one record’s own (a book, series, edition…), as its kind names it.' },
  subject_id: { type: 'string', description: 'The id of that book, series or edition.' }
};

/** The read-only tools for the Studio's Finance and Marketing sections, served beside the queue's tools by the remote connector. */
export const STUDIO_READ_TOOLS: AssistantToolDef[] = [
  {
    name: 'finance_books', title: 'Books with royalty figures', readOnly: true,
    description: 'Lists the books whose royalty figures you may see, with the months published for each. Start here to find a book’s ASIN. An author sees the books they wrote; the publisher’s team sees them all.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'finance_royalties', title: 'Royalties by book and month', readOnly: true,
    description: 'Royalties as one row per book per month, in USD: the total, and its eBook, print and Kindle Unlimited (KENP) parts, with units sold, KENP pages read and whether the month is final, estimated or pending (the current month’s Kindle Unlimited money is pending and not in the total). Each book’s total is added up at the end. Months never published are listed as missing, so a gap is not read as no sales.',
    inputSchema: { type: 'object', properties: { asin: { ...asinArg, description: 'One book’s ASIN. Leave out for every book you may see.' }, from: monthArg('The first month'), to: monthArg('The last month') }, additionalProperties: false }
  },
  {
    name: 'finance_month_report', title: 'One book’s full report for a month', readOnly: true,
    description: 'The whole published report for one book in one month: marketplaces, royalty types, daily units and pages, and how it compares with the month before and a year earlier. Use finance_royalties for the figures by month; this is for the detail behind one.',
    inputSchema: { type: 'object', properties: { asin: asinArg, month: monthArg('The month') }, required: ['asin', 'month'], additionalProperties: false }
  },
  {
    name: 'business_shares', title: 'Revenue shares', readOnly: true,
    description: 'Who is owed what share of a book, series or edition: each person’s share (in percent), what it is a share of, the dates it runs between and any advance. Needs the business.read permission, and the read is logged. Use with finance_royalties to work out a split.',
    inputSchema: { type: 'object', properties: subjectProps, additionalProperties: false }
  },
  {
    name: 'business_credits', title: 'Credits', readOnly: true,
    description: 'Who is credited on a book, series or edition, in what role and where (author, co-author, editor, cover artist…). Needs the business.read permission, and the read is logged.',
    inputSchema: { type: 'object', properties: subjectProps, additionalProperties: false }
  },
  {
    name: 'marketing_figures', title: 'Store figures for a book over time', readOnly: true,
    description: 'The store page figures captured for a book (its own or a comp): price, best seller rank, ratings and average, and category ranks, newest first.',
    inputSchema: { type: 'object', properties: { asin: asinArg, from: { type: 'string', description: 'Earliest capture, an ISO date.' }, to: { type: 'string', description: 'Latest capture, an ISO date.' }, limit: { type: 'integer', minimum: 1, maximum: 500, description: 'The most figures to return (default 60).' } }, required: ['asin'], additionalProperties: false }
  },
  {
    name: 'marketing_comp_sets', title: 'Comp sets', readOnly: true,
    description: 'The named sets of comparable books the Series were researched against, with their ASINs. Pair with marketing_figures to see how each comp is doing.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'marketing_reports', title: 'Saved market reports', readOnly: true,
    description: 'Lists the saved market reports (category, keyword and cover-and-blurb research): title, kind, date and Series or Book. Read one with marketing_report.',
    inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['category', 'keyword', 'cover_blurb'] } }, additionalProperties: false }
  },
  {
    name: 'marketing_report', title: 'One saved market report', readOnly: true,
    description: 'A saved market report in full, by the id marketing_reports gave.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false }
  },
  {
    name: 'marketing_decisions', title: 'Changes to cover, blurb, keywords and price', readOnly: true,
    description: 'The recorded changes to a book’s cover, blurb, keywords, categories and price, with when and why: what was tried and when.',
    inputSchema: { type: 'object', properties: { edition_id: { type: 'string', description: 'Limit to one edition.' } }, additionalProperties: false }
  }
];

export const STUDIO_READ_TOOL_NAMES: ReadonlySet<string> = new Set(STUDIO_READ_TOOLS.map((t) => t.name));

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The months from `from` to `to` (both included), as 2026-09. Capped, so a mistaken range cannot run away. */
function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number) as [number, number];
  while (`${y}-${String(m).padStart(2, '0')}` <= to && out.length < 600) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m > 12) (m = 1), y++;
  }
  return out;
}

/** One published month as the figures a person would copy into a sheet. A month report holds one book; its numbers are USD. */
function royaltyRow(asin: string, title: string, month: string, report: unknown) {
  const r = (report ?? {}) as { months?: Record<string, unknown>[]; totals?: Record<string, unknown> };
  const row = r.months?.find((x) => x?.month === month) ?? r.months?.[0] ?? {};
  return {
    asin, title, month,
    royalties_usd: round2(num(row.usd)), ebook_usd: round2(num(row.ebook)), print_usd: round2(num(row.print)), kenp_usd: round2(num(row.kenp)),
    units: num(row.units), free_units: num(row.freeUnits), kenp_pages: num(row.pages),
    state: typeof row.state === 'string' ? row.state : 'final',
    ...(num(r.totals?.pending) ? { kenp_pending_usd: round2(num(r.totals?.pending)) } : {})
  };
}

const subjectOf = (args: Record<string, unknown>): Subject | undefined => {
  const kind = typeof args.subject_kind === 'string' ? args.subject_kind.trim() : '';
  const id = typeof args.subject_id === 'string' ? args.subject_id.trim() : '';
  if (!kind && !id) return undefined;
  if (!kind || !id) throw new Error('Give both subject_kind and subject_id, or neither.');
  return { kind, id } as Subject;
};
const monthArgOf = (v: unknown, what: string): string | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || !MONTH.test(v)) throw new Error(`${what} is a month written 2026-09.`);
  return v;
};

/** Runs one Finance or Marketing tool. Returns the JSON answer, or throws an Error whose message is meant for the AI. */
export async function runStudioReadTool(api: StudioReadApi, name: string, args: Record<string, unknown>): Promise<unknown> {
  await api.check();
  switch (name) {
    case 'finance_books':
      return { books: (await api.financeBooks()).map((b) => ({ asin: b.asin, title: b.title, months: [...b.months].sort(), published_at: b.publishedAt })) };
    case 'finance_royalties': {
      const asin = typeof args.asin === 'string' && args.asin.trim() ? args.asin.trim().toUpperCase() : '';
      const from = monthArgOf(args.from, 'from');
      const to = monthArgOf(args.to, 'to');
      if (from && to && from > to) throw new Error('from is after to.');
      const books = asin ? [{ asin, title: '' }] : (await api.financeBooks()).map((b) => ({ asin: b.asin, title: b.title }));
      const rows: ReturnType<typeof royaltyRow>[] = [];
      const missing: Record<string, string[]> = {};
      const totals: Record<string, { title: string; royalties_usd: number; ebook_usd: number; print_usd: number; kenp_usd: number; units: number }> = {};
      for (const b of books) {
        const months = (await api.financeBook(b.asin)).filter((m) => (!from || m.month >= from) && (!to || m.month <= to));
        const title = b.title || ((months[0]?.report as { books?: { title?: string }[] } | undefined)?.books?.[0]?.title ?? '');
        const t = (totals[b.asin] = { title, royalties_usd: 0, ebook_usd: 0, print_usd: 0, kenp_usd: 0, units: 0 });
        for (const m of months) {
          const row = royaltyRow(b.asin, title, m.month, m.report);
          rows.push(row);
          t.royalties_usd += row.royalties_usd; t.ebook_usd += row.ebook_usd; t.print_usd += row.print_usd; t.kenp_usd += row.kenp_usd; t.units += row.units;
        }
        if (from && to) {
          const have = new Set(months.map((m) => m.month));
          const gaps = monthsBetween(from, to).filter((m) => !have.has(m));
          if (gaps.length) missing[b.asin] = gaps;
        }
      }
      rows.sort((a, b) => a.asin.localeCompare(b.asin) || a.month.localeCompare(b.month));
      for (const t of Object.values(totals)) for (const k of ['royalties_usd', 'ebook_usd', 'print_usd', 'kenp_usd'] as const) t[k] = round2(t[k]);
      return { currency: 'USD', rows, totals_by_book: totals, ...(Object.keys(missing).length ? { months_not_published: missing } : {}) };
    }
    case 'finance_month_report': {
      const asin = String(args.asin ?? '').trim().toUpperCase();
      const month = monthArgOf(args.month, 'month');
      if (!asin || !month) throw new Error('Give a book’s asin and a month written 2026-09.');
      const found = (await api.financeBook(asin)).find((m) => m.month === month);
      if (!found) throw new Error(`Nothing is published for ${asin} in ${month}. finance_books lists the months there are.`);
      return found.report;
    }
    case 'business_shares':
      return { shares: (await api.shares({ subject: subjectOf(args) })).map((s) => ({ id: s.id, subject: s.subject, person_id: s.personId, percent: s.shareBp / 100, basis: s.basis, from: s.fromDate, to: s.toDate, advance_minor_units: s.advanceMinor, currency: s.currency, notes: s.notes })) };
    case 'business_credits':
      return { credits: (await api.credits({ subject: subjectOf(args) })).map((c) => ({ subject: c.subject, name: c.displayAs || c.name, person_id: c.personId, pen_name_id: c.penNameId, role: c.role, placement: c.placement })) };
    case 'marketing_figures': {
      const asin = String(args.asin ?? '').trim().toUpperCase();
      if (!asin) throw new Error('Give a book’s asin.');
      const limit = typeof args.limit === 'number' && Number.isInteger(args.limit) ? Math.min(500, Math.max(1, args.limit)) : 60;
      return { figures: await api.figures({ asin, ...(typeof args.from === 'string' ? { from: args.from } : {}), ...(typeof args.to === 'string' ? { to: args.to } : {}), limit }) };
    }
    case 'marketing_comp_sets':
      return { comp_sets: await api.compSets() };
    case 'marketing_reports': {
      const kind = typeof args.kind === 'string' ? (args.kind as ReportKind) : undefined;
      return { reports: await api.reports({ ...(kind ? { kind } : {}) }) };
    }
    case 'marketing_report': {
      const r = await api.report(String(args.id ?? ''));
      if (!r) throw new Error('There is no such report here, or it is not one you may read.');
      return r;
    }
    case 'marketing_decisions':
      return { decisions: await api.decisions({ ...(typeof args.edition_id === 'string' && args.edition_id ? { editionId: args.edition_id } : {}) }) };
    default:
      throw new Error(`There is no tool called ${name}.`);
  }
}
