import { TZ } from "./env";

/** Offset (minutes) of Cairo from UTC at a given instant. */
export function cairoOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second"));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
}

/** Convert a Cairo wall time (YYYY-MM-DD, HH:MM) to a UTC Date. */
export function cairoToUtc(dateStr: string, time: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const off = cairoOffsetMinutes(new Date(guess));
  let res = new Date(guess - off * 60000);
  const off2 = cairoOffsetMinutes(res);
  if (off2 !== off) res = new Date(guess - off2 * 60000);
  return res;
}

/** Cairo calendar date (YYYY-MM-DD) of an instant. */
export function cairoDate(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}
export function cairoTime(at: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}
export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
/** The same day of the month `n` months earlier (the last day of that month when it is shorter). */
export function monthsBefore(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 - n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}
export function weekdayOf(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Hold expiry that only counts minutes inside the daily contact hours (Cairo time),
 * capped by `cap` (the moment online booking closes for the period).
 * Contact hours may run past midnight (e.g. 13:00 to 01:00): each day's window then ends on the next day.
 */
export function expiryWithinHours(start: Date, minutes: number, open: string, close: string, cap?: Date): Date {
  const overnight = close <= open;
  let remaining = minutes;
  let cursor = new Date(start);
  for (let guard = 0; guard < 800 && remaining > 0; guard++) {
    const day = cairoDate(cursor);
    // the windows that can hold this moment: today's, and (past midnight) yesterday's that ends this morning
    const wins = (overnight ? [addDays(day, -1), day] : [day])
      .map((d) => ({ o: cairoToUtc(d, open), c: cairoToUtc(overnight ? addDays(d, 1) : d, close) }));
    const w = wins.find((x) => cursor >= x.o && cursor < x.c);
    if (!w) {
      // outside contact hours: move to the next opening
      const next = wins.map((x) => x.o).filter((o) => o > cursor).sort((p, q) => p.getTime() - q.getTime())[0];
      cursor = next ?? cairoToUtc(addDays(day, 1), open);
      continue;
    }
    const avail = (w.c.getTime() - cursor.getTime()) / 60000;
    if (avail >= remaining) { cursor = new Date(cursor.getTime() + remaining * 60000); remaining = 0; }
    else { remaining -= avail; cursor = w.c; }
  }
  if (cap && cursor > cap) return cap;
  return cursor;
}

const loc = (l: string) => (l === "ar" ? "ar-EG-u-nu-latn" : "en-GB");
export function fmtDate(d: string | Date, locale: string) {
  const date = typeof d === "string" ? new Date(d + "T12:00:00Z") : d;
  return new Intl.DateTimeFormat(loc(locale), { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date);
}
export function fmtShortDate(d: string | Date, locale: string) {
  const date = typeof d === "string" ? new Date(d + "T12:00:00Z") : d;
  return new Intl.DateTimeFormat(loc(locale), { timeZone: TZ, weekday: "short", day: "numeric", month: "short" }).format(date);
}
export function fmtDateTime(d: Date, locale: string) {
  return new Intl.DateTimeFormat(loc(locale), { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
}
export function fmtTime12(t: string, locale: string) {
  const [h, m] = t.split(":").map(Number);
  const suffix = locale === "ar" ? (h < 12 ? "ص" : "م") : h < 12 ? "AM" : "PM";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${suffix}`;
}
export function fmtMoney(n: number, locale: string) {
  return `${n.toLocaleString("en-US")} ${locale === "ar" ? "جنيه" : "EGP"}`;
}
/** Day, month and year without the weekday, e.g. for small summary boxes. */
export function fmtDayMonthYear(d: string | Date, locale: string) {
  const date = typeof d === "string" ? new Date(d + "T12:00:00Z") : d;
  return new Intl.DateTimeFormat(loc(locale), { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }).format(date);
}
