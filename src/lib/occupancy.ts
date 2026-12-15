/**
 * How full a period is, as staff should read it. Clinic periods: once unsold urgent places turn regular near the day,
 * they are counted as regular (13 regular + 2 unsold urgent = 15 regular, 0 urgent). Online periods: one total,
 * since every place belongs to a group of patients rather than to "regular" or "urgent".
 */
export type OccPart = { key: "regular" | "urgent" | "places"; taken: number; cap: number };
export function occParts(s: { startsAt: Date | string; capacityRegular: number; capacityUrgent: number; takenRegular: number; takenUrgent: number }, opts: { isOnline: boolean; releaseHours: number; now?: Date }): OccPart[] {
  const tr = Number(s.takenRegular), tu = Number(s.takenUrgent);
  if (opts.isOnline) return [{ key: "places", taken: tr + tu, cap: s.capacityRegular + s.capacityUrgent }];
  const starts = new Date(s.startsAt).getTime();
  const released = starts - opts.releaseHours * 3_600_000 <= (opts.now ?? new Date()).getTime();
  if (!released) return [{ key: "regular", taken: tr, cap: s.capacityRegular }, ...(s.capacityUrgent > 0 ? [{ key: "urgent" as const, taken: tu, cap: s.capacityUrgent }] : [])];
  const regularCap = s.capacityRegular + Math.max(0, s.capacityUrgent - tu);
  return [{ key: "regular", taken: tr, cap: regularCap }, { key: "urgent", taken: tu, cap: tu }];
}
export const occLabel = (k: OccPart["key"], short = false) =>
  k === "places" ? (short ? ["أ", "P"] : ["أماكن", "Places"]) : k === "urgent" ? (short ? ["م", "U"] : ["مستعجل", "Urgent"]) : (short ? ["ع", "R"] : ["عادي", "Regular"]);
