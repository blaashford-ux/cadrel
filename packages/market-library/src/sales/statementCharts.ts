import type { Db } from '../schema.js';
import { monthlyKenpSources } from './import.js';
import { bookAliases } from './royalty.js';
import type { Statement } from './splits.js';

/**
 * The charts of the enhanced statement: paid orders and KENP pages read for the books and sales months on one author's
 * statement, drawn as inline SVG so they print (the printing window runs no script and drops backgrounds).
 */

interface Count { orders: number; free: number; pages: number }
export interface StatementActivity {
  /** Every day ('YYYY-MM-DD') of the statement's sales months when there are at most three, else each month ('YYYY-MM'). */
  steps: (Count & { key: string })[];
  by: 'day' | 'month';
  books: (Count & { asin: string; title: string })[];
  total: Count;
  /** Sales months with no daily orders, or no daily pages, imported for any book: a gap in the data, not a quiet month. */
  noOrders: string[];
  noPages: string[];
  /** Charted by day, but the report gave these months' pages only as a monthly total: counted, not drawn. */
  monthlyPages: string[];
}

/** `null` when the author has no lines. Counts are for the whole book: an author's share is a share of money, not of orders. */
export function statementActivity(db: Db, s: Statement, payeeName: string): StatementActivity | null {
  const lines = s.payees.find((x) => x.name === payeeName)?.lines ?? [];
  if (!lines.length) return null;
  const canon = bookAliases(db);
  // only a book's own months on this statement, so a split that began or ended part way brings no other month in
  const wanted = new Set(lines.map((l) => `${l.asin}|${l.month}`));
  const months = [...new Set(lines.map((l) => l.month))].sort();
  const by = months.length <= 3 ? 'day' : 'month';
  const steps = new Map<string, Count>();
  for (const m of months) {
    if (by === 'month') { steps.set(m, { orders: 0, free: 0, pages: 0 }); continue; }
    const days = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
    for (let d = 1; d <= days; d++) steps.set(`${m}-${String(d).padStart(2, '0')}`, { orders: 0, free: 0, pages: 0 });
  }
  const books = new Map<string, Count & { asin: string; title: string }>();
  for (const l of lines) books.set(l.asin, books.get(l.asin) ?? { asin: l.asin, title: l.title, orders: 0, free: 0, pages: 0 });
  const total: Count = { orders: 0, free: 0, pages: 0 };
  const seen = { orders: new Set<string>(), pages: new Set<string>() };
  const monthlyPages = new Set<string>();
  const add = (asin: string, day: string, c: Count, kind: 'orders' | 'pages', monthTotal = false) => {
    const month = day.slice(0, 7);
    seen[kind].add(month);
    const book = canon(asin);
    if (!wanted.has(`${book}|${month}`)) return;
    const undrawn = monthTotal && by === 'day';
    if (undrawn) monthlyPages.add(month);
    for (const t of [total, books.get(book)!, undrawn ? undefined : steps.get(by === 'day' ? day : month)]) {
      if (t) { t.orders += c.orders; t.free += c.free; t.pages += c.pages; }
    }
  };
  const marks = months.map(() => '?').join(',');
  for (const r of db.prepare(`SELECT asin, day, paid_units AS orders, free_units AS free FROM sales_day WHERE substr(day, 1, 7) IN (${marks})`).all(...months) as unknown as { asin: string; day: string; orders: number; free: number }[]) add(r.asin, r.day, { orders: r.orders, free: r.free, pages: 0 }, 'orders');
  const totals = monthlyKenpSources(db);
  for (const r of db.prepare(`SELECT asin, day, pages, source FROM kenp_day WHERE substr(day, 1, 7) IN (${marks})`).all(...months) as unknown as { asin: string; day: string; pages: number; source: string }[]) add(r.asin, r.day, { orders: 0, free: 0, pages: r.pages }, 'pages', totals.has(r.source));
  return {
    by, total,
    steps: [...steps].map(([key, c]) => ({ key, ...c })),
    books: [...books.values()].sort((a, b) => a.title.localeCompare(b.title)),
    noOrders: months.filter((m) => !seen.orders.has(m)),
    noPages: months.filter((m) => !seen.pages.has(m)),
    monthlyPages: [...monthlyPages].sort(),
  };
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const int = (n: number) => n.toLocaleString('en-US');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (m: string) => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;

/** The next whole 1, 2 or 5 (times a power of ten) at or above `n`, and even, so the half-way gridline is a whole number too. */
function ceiling(n: number): number {
  if (n <= 2) return 2;
  const p = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 4, 5, 6, 8, 10].map((k) => k * p).find((v) => v >= n && v % 2 === 0)!;
}

function columns(a: StatementActivity, pick: 'orders' | 'pages', colour: string, label: string): string {
  const W = 700, H = 150, left = 52, top = 14, base = H - 20;
  const max = ceiling(Math.max(...a.steps.map((x) => x[pick])));
  const slot = (W - left) / a.steps.length;
  const gap = slot > 6 ? 2 : slot * 0.2;
  const w = Math.min(slot - gap, 40);
  const y = (v: number) => base - (v / max) * (base - top);
  const grid = [0, max / 2, max].map((v) => `<line x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="${v ? '#e4e4e1' : '#999'}"/><text x="${left - 6}" y="${y(v) + 3}" text-anchor="end">${int(v)}</text>`).join('');
  const bars = a.steps.map((s, i) => {
    const v = s[pick];
    if (!v) return '';
    const x = left + i * slot + (slot - w) / 2, t = y(v), r = Math.min(4, w / 2, base - t);
    return `<path d="M${x} ${base}V${t + r}Q${x} ${t} ${x + r} ${t}H${x + w - r}Q${x + w} ${t} ${x + w} ${t + r}V${base}Z" fill="${colour}"/>`;
  }).join('');
  const ticks = a.steps.map((s, i) => {
    const x = left + i * slot;
    if (a.by === 'day') {
      if (s.key.endsWith('-01')) return `<text x="${x}" y="${H - 5}">${monthName(s.key)}</text>`;
      return s.key.endsWith('-15') ? `<text x="${x + slot / 2}" y="${H - 5}" text-anchor="middle">15</text>` : '';
    }
    const every = Math.ceil(a.steps.length / 10);
    return i % every ? '' : `<text x="${x + slot / 2}" y="${H - 5}" text-anchor="middle">${monthName(s.key)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(label)}">${grid}${bars}${ticks}</svg>`;
}

/** The charts section of the enhanced statement. */
export function activityHtml(a: StatementActivity): string {
  const per = a.by === 'day' ? 'each day' : 'each month';
  const gaps = (what: string, months: string[]) => (months.length ? `<div class="note">No ${what} imported for ${months.map(monthName).join(', ')}, so nothing is shown for ${months.length > 1 ? 'those months' : 'that month'}.</div>` : '');
  const monthlyNote = a.monthlyPages.length ? `<div class="note">KENP for ${a.monthlyPages.map(monthName).join(', ')} was imported as a monthly total, so it is in the figures but not drawn by day.</div>` : '';
  // no empty axes when every page is in a monthly total
  const drawn = (pick: 'orders' | 'pages') => a.steps.some((s) => s[pick]);
  const chart = (title: string, pick: 'orders' | 'pages', colour: string, extra: string, missing: string) => `<div class="chart"><h3>${title}, ${per}: ${int(a.total[pick])} in all${extra}</h3>${drawn(pick) ? columns(a, pick, colour, `${title} ${per}`) : a.total[pick] ? '' : `<div class="m">${missing}</div>`}</div>`;
  const rows = a.books.map((b) => `<tr><td>${esc(b.title)}</td><td class="n">${int(b.orders)}</td><td class="n">${int(b.free)}</td><td class="n">${int(b.pages)}</td></tr>`).join('');
  return `<style>.charts{break-before:page}.chart{break-inside:avoid}.chart svg{display:block;font-size:10px;fill:#555}.charts h2{font-size:15px;margin:12px 0 2px}</style>
<div class="charts"><h2>Orders and KENP pages read</h2><div class="m">For the books and sales months on this statement. These count the whole book, not your share of it.</div>
${chart('Paid orders', 'orders', '#2a78d6', a.total.free ? ` (and ${int(a.total.free)} free)` : '', 'No paid orders in these months.')}${gaps('daily orders', a.noOrders)}
${chart('KENP pages read', 'pages', '#1baf7a', '', 'No KENP pages read in these months.')}${monthlyNote}${gaps('KENP pages', a.noPages)}
<div class="chart"><h3>By book</h3><table><thead><tr><th>Book</th><th class="n">Paid orders</th><th class="n">Free</th><th class="n">KENP pages</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
