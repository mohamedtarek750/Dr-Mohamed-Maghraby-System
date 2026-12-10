/**
 * How the booking wizard shows a day and a period, from the public availability data alone.
 * Kept pure so a test can check that a day the clinic is closed and a fully booked day look exactly the same.
 */
export const UNAVAILABLE = ["غير متاح", "Unavailable"] as const;

type P = { state: string };

/** A day button: greyed out and labelled «غير متاح» when nothing can be booked; still opens to join the waiting list. */
export function dayLook(info: { state: string; periods: P[] }) {
  const full = info.state === "full" || info.periods.every((p) => p.state === "closed" || p.state === "full");
  const waitable = full && info.periods.some((p) => p.state === "full");
  return { full, waitable, disabled: full && !waitable, label: full ? UNAVAILABLE : (["متاح", "Available"] as const) };
}

/** A period row: which label and style it gets ("full" always reads «غير متاح», whatever the reason). */
export function periodLook(p: P) {
  const disabled = p.state === "full" || p.state === "closed";
  const kind = p.state === "available" ? "available" : p.state === "urgent_only" ? "urgent_only" : p.state === "closed" ? "closed" : "unavailable";
  return { disabled, kind } as const;
}
