import { addDays, cairoDate } from "../lib/time";
import { periodStats } from "./digest";
import { getSetting } from "./settings";

const monthBefore = (month: string) => { const [y, m] = month.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const monthEnd = (month: string) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

/**
 * The doctor's figures on the home page: this month so far against the same number of days of the month before,
 * the last seven days against the seven before them, and the month's income target.
 */
export async function homeFigures(today = cairoDate()) {
  const month = today.slice(0, 7), mStart = `${month}-01`, until = addDays(today, 1);
  const elapsed = daysBetween(mStart, until);
  const pStart = `${monthBefore(month)}-01`;
  const pUntil = [addDays(pStart, elapsed), mStart].sort()[0];
  const wFrom = addDays(today, -6), pwFrom = addDays(wFrom, -7);
  const [m, pm, w, pw, target] = await Promise.all([periodStats(mStart, until), periodStats(pStart, pUntil), periodStats(wFrom, until), periodStats(pwFrom, wFrom), getSetting("monthTarget")]);
  const fig = (s: Awaited<ReturnType<typeof periodStats>>) => ({ visits: s.attended, net: s.paid - s.back });
  return {
    month: { cur: fig(m), prev: fig(pm), days: elapsed },
    week: { cur: fig(w), prev: fig(pw) },
    target: target.amount,
    daysLeft: daysBetween(today, monthEnd(month)),
  };
}
