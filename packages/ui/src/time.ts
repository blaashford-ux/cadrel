/** "3 days ago", "just now", or "not started" when there is no time. `now` is passed in so the result is reproducible. */
export function ago(ms: number | null, now: number): string {
  if (ms === null) return 'not started';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  if (d < 60) return `${d} day${d === 1 ? '' : 's'} ago`;
  return `${Math.round(d / 30)} months ago`;
}

// One way of writing a date in every app (docs/UX-PLAN.md step 15). A bare day ('2026-03-31') is that day wherever you are.
type When = number | string | Date;
const at = (v: When): { d: Date; zone?: 'UTC' } =>
  typeof v === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(v) ? { d: new Date(`${v.length === 7 ? `${v}-01` : v}T00:00:00Z`), zone: 'UTC' } : { d: new Date(v) };
const say = (v: When, o: Intl.DateTimeFormatOptions): string => {
  const { d, zone } = at(v);
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { ...o, timeZone: zone }).format(d);
};
/** 31 Mar 2026 */
export const formatDate = (v: When): string => say(v, { day: 'numeric', month: 'short', year: 'numeric' });
/** 31 Mar, where the year is clear from around it. */
export const formatDay = (v: When): string => say(v, { day: 'numeric', month: 'short' });
export const formatTime = (v: When): string => say(v, { hour: 'numeric', minute: '2-digit' });
export const formatDateTime = (v: When): string => say(v, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
/** March 2026, or Mar 2026. */
export const formatMonth = (v: When, short = false): string => say(v, { month: short ? 'short' : 'long', year: 'numeric' });
