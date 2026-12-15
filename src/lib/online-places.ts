/* Online places: the rules themselves, with no database in them, so the settings screen can try them out too. */

/**
 *   egypt = lives in Egypt (any nationality) · egyptianAbroad = Egyptian living abroad
 *   foreignAbroad = non-Egyptian living abroad · urgent = anyone, when no place is left for their own group
 */
export type SeatKind = "egypt" | "egyptianAbroad" | "foreignAbroad" | "urgent";
export const SEAT_KINDS: SeatKind[] = ["egypt", "egyptianAbroad", "foreignAbroad", "urgent"];
export type OnlinePlace = {
  accepts: SeatKind[];
  /** this many hours before the period the place also opens to `releaseTo` if nobody took it (0 = never) */
  releaseHours: number;
  releaseTo: SeatKind[];
};
/** The price belongs to the kind of booking, never to the place: a patient pays the same whichever place they get. */
export type OnlineSeats = { places: OnlinePlace[]; prices: Record<SeatKind, number> };

/**
 * Online consultations. A period is a list of places; each place says which kinds of booking may take it and, if nobody
 * took it, to whom it opens and how long before. A patient pays the price of their own group whichever place they get;
 * when no place is left for their group they are offered an urgent booking (if a place takes urgent ones).
 *
 * Bookings remember only their kind, never a place number: a new booking is accepted when every booking of the period,
 * with the new one, can still be given a place of its own. So the order of the places never matters.
 */
export const GROUPS: SeatKind[] = ["egypt", "egyptianAbroad", "foreignAbroad"];

/** The patient's group: where they live, and for those abroad whether they are Egyptian. */
export function patientGroup(residence?: string | null, nationality?: string | null): SeatKind {
  if (!residence || residence === "EG") return "egypt";
  return nationality === "EG" ? "egyptianAbroad" : "foreignAbroad";
}

export type SeatOffer = { category: SeatKind; visitType: "regular" | "urgent"; price: number };
export type Taken = Partial<Record<SeatKind, number>>;

const isUrgentOnly = (p: OnlinePlace) => p.accepts.length > 0 && p.accepts.every((k) => k === "urgent");
/** How the places count as a period's size: places only for urgent bookings, and all the others. */
export function seatCounts(cfg: OnlineSeats) {
  const urgent = cfg.places.filter(isUrgentOnly).length;
  return { regular: cfg.places.length - urgent, urgent };
}

/**
 * The places of one period. Its size normally equals the saved places; a day whose size was changed by hand keeps the
 * first places of each sort, and any extra place is open to every group (or to urgent bookings).
 */
export function placesFor(cfg: OnlineSeats, capRegular: number, capUrgent: number): OnlinePlace[] {
  const reg = cfg.places.filter((p) => !isUrgentOnly(p)).slice(0, capRegular), urg = cfg.places.filter(isUrgentOnly).slice(0, capUrgent);
  while (reg.length < capRegular) reg.push({ accepts: [...GROUPS], releaseHours: 0, releaseTo: [] });
  while (urg.length < capUrgent) urg.push({ accepts: ["urgent"], releaseHours: 0, releaseTo: [] });
  return [...reg, ...urg];
}

const takes = (p: OnlinePlace, k: SeatKind, startsAt: Date, now: Date) =>
  p.accepts.includes(k) || (p.releaseHours > 0 && p.releaseTo.includes(k) && startsAt.getTime() - p.releaseHours * 3_600_000 <= now.getTime());

/** Give each booking a place of its own where possible. Returns, for every place, the booking sitting in it (or -1). */
function seatAll(places: OnlinePlace[], kinds: SeatKind[], startsAt: Date, now: Date) {
  const inPlace = places.map(() => -1);
  const tryPut = (b: number, seen: boolean[]): boolean => {
    for (let p = 0; p < places.length; p++) {
      if (seen[p] || !takes(places[p], kinds[b], startsAt, now)) continue;
      seen[p] = true;
      if (inPlace[p] < 0 || tryPut(inPlace[p], seen)) { inPlace[p] = b; return true; }
    }
    return false;
  };
  const left: number[] = [];
  kinds.forEach((_, b) => { if (!tryPut(b, places.map(() => false))) left.push(b); });
  return { inPlace, left, tryPut };
}

export const expand = (t: Taken) => SEAT_KINDS.flatMap((k) => Array<SeatKind>(t[k] ?? 0).fill(k));

/** Can one more booking of this kind be seated without moving anybody out? */
export function canSeat(places: OnlinePlace[], taken: Taken, kind: SeatKind, startsAt: Date, now = new Date()) {
  const kinds = expand(taken);
  if (kinds.length >= places.length) return false;
  const m = seatAll(places, kinds, startsAt, now);
  kinds.push(kind);
  return m.tryPut(kinds.length - 1, places.map(() => false));
}
/** How many of these bookings cannot be given a place (0 = they all fit). */
export function notFitting(places: OnlinePlace[], taken: Taken, startsAt: Date, now = new Date()) {
  return seatAll(places, expand(taken), startsAt, now).left.length;
}

/** Pure rule: what this patient is offered in a period (their own price, or an urgent booking), or null when full. */
export function pickSeat(cfg: OnlineSeats, group: SeatKind, taken: Taken, startsAt: Date, now = new Date(), cap?: { regular: number; urgent: number }): SeatOffer | null {
  const c = cap ?? seatCounts(cfg), places = placesFor(cfg, c.regular, c.urgent);
  if (canSeat(places, taken, group, startsAt, now)) return { category: group, visitType: "regular", price: cfg.prices[group] };
  // an urgent booking never costs less than the patient's own price (a patient abroad must not pay less by going urgent)
  if (canSeat(places, taken, "urgent", startsAt, now)) return { category: "urgent", visitType: "urgent", price: urgentPrice(cfg, group) };
  return null;
}
export const urgentPrice = (cfg: OnlineSeats, group: SeatKind) => Math.max(cfg.prices.urgent, cfg.prices[group]);

export function kindOf(category: string | null | undefined, visitType: string): SeatKind {
  if (visitType === "urgent" || category === "urgent") return "urgent";
  if (category === "abroad") return "egyptianAbroad";
  if (category === "foreign") return "foreignAbroad";
  return (SEAT_KINDS as string[]).includes(category ?? "") ? (category as SeatKind) : "egypt";
}

