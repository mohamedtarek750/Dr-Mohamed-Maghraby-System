import { addDays, weekdayOf } from "./time";

/**
 * The doctor's rest weeks: a repeating cycle of working weeks then rest weeks (default 3 + 1 = every 28 days).
 * Weeks run Saturday to Friday. Everything here is plain date arithmetic done when a page is read: no job is needed.
 *
 * - `anchor` is the Saturday that starts one rest week; every other rest week follows from it.
 * - `moved`: one rest week (the Saturday it would start) moved to another Saturday, without changing the cycle.
 * - `skipped`: rest weeks that do not happen.
 * - `closedDates`: single days closed like a rest day, outside the cycle.
 * - `past`: earlier cycle settings, each in force for dates before its `until`; changing the cycle only affects
 *   dates from the day it was saved, so earlier days keep showing what they were.
 */
export type CycleSpec = { enabled: boolean; workingWeeks: number; restWeeks: number; anchor: string };
export type RestCycle = CycleSpec & {
  moved: { from: string; to: string }[];
  skipped: string[];
  closedDates: string[];
  past: (CycleSpec & { until: string })[];
};

export const REST_CYCLE_DEFAULT: RestCycle = { enabled: false, workingWeeks: 3, restWeeks: 1, anchor: "", moved: [], skipped: [], closedDates: [], past: [] };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (d: string) => DATE.test(d) && addDays(d, 0) === d;
export const isSaturday = (d: string) => isDate(d) && weekdayOf(d) === 6;

/** The Saturday that starts the week (Saturday–Friday) of a date. */
export function weekStart(date: string): string {
  return addDays(date, -((weekdayOf(date) + 1) % 7));
}

function daysBetween(a: string, b: string) {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** The cycle settings in force on a date. */
export function specOn(c: RestCycle, date: string): CycleSpec {
  const earlier = [...(c.past ?? [])].sort((a, b) => a.until.localeCompare(b.until)).find((p) => date < p.until);
  return earlier ?? c;
}

/** Is the week starting on this Saturday a rest week by the cycle alone (before moves and skips)? */
export function cycleRestWeek(spec: CycleSpec, saturday: string): boolean {
  if (!spec.enabled || !isSaturday(spec.anchor) || spec.restWeeks < 1 || spec.workingWeeks < 0) return false;
  const len = spec.workingWeeks + spec.restWeeks;
  const k = Math.round(daysBetween(spec.anchor, saturday) / 7);
  return ((k % len) + len) % len < spec.restWeeks;
}

/** Is the week starting on this Saturday a rest week, after moves and skips? */
export function isRestWeek(c: RestCycle, saturday: string): boolean {
  if ((c.moved ?? []).some((m) => m.to === saturday)) return true;
  if ((c.skipped ?? []).includes(saturday)) return false;
  if ((c.moved ?? []).some((m) => m.from === saturday)) return false;
  return cycleRestWeek(specOn(c, saturday), saturday);
}

/** Is the clinic closed for the doctor's rest on this date (a rest week, or a separately closed date)? */
export function isRestDay(c: RestCycle, date: string): boolean {
  if ((c.closedDates ?? []).includes(date)) return true;
  return isRestWeek(c, weekStart(date));
}

/** The next `n` rest weeks starting on or after the week of `from`, each as its Saturday and Friday. */
export function nextRestWeeks(c: RestCycle, from: string, n = 6): { start: string; end: string; moved?: boolean }[] {
  const out: { start: string; end: string; moved?: boolean }[] = [];
  let w = weekStart(from);
  for (let i = 0; i < 520 && out.length < n; i++, w = addDays(w, 7)) {
    if (isRestWeek(c, w)) out.push({ start: w, end: addDays(w, 6), moved: (c.moved ?? []).some((m) => m.to === w) || undefined });
  }
  return out;
}

/** Every rest date in [from, to]. */
export function restDatesBetween(c: RestCycle, from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isRestDay(c, d)) out.push(d);
  return out;
}

/**
 * Save new cycle settings: the old ones stay in force for dates before `today`, so only today onwards changes.
 * Moves, skips and closed dates are kept as they are.
 */
export function withNewCycle(c: RestCycle, next: CycleSpec, today: string): RestCycle {
  const same = c.enabled === next.enabled && c.workingWeeks === next.workingWeeks && c.restWeeks === next.restWeeks && c.anchor === next.anchor;
  if (same) return c;
  const had = c.enabled && isSaturday(c.anchor);
  // keep only the history that still decides some date (at most a year of changes)
  const past = had ? [...(c.past ?? []).filter((p) => p.until < today), { enabled: c.enabled, workingWeeks: c.workingWeeks, restWeeks: c.restWeeks, anchor: c.anchor, until: today }] : (c.past ?? []);
  return { ...c, ...next, past: past.slice(-20) };
}
