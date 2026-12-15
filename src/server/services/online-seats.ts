import { sql } from "drizzle-orm";
import { db, schema, type DbOrTx } from "../db";
import { getSetting, setSetting, SEAT_CATS, type OnlineSeats, type SeatCat } from "./settings";
import { eq, and, gte } from "drizzle-orm";

/**
 * Online consultations: every online period has a number of places for each group of patients, and each group its own
 * price. A patient is offered the first free place of their own groups; when those are full, the urgent place
 * (at the urgent price). Near the day, places nobody took open to the groups the clinic chose.
 */
export const NORMAL: SeatCat[] = ["egyptian", "resident", "abroad", "foreign"];

/** The groups a patient belongs to, in the order their places are offered. */
export function ownCategories(residence?: string | null, nationality?: string | null): SeatCat[] {
  const inEgypt = !residence || residence === "EG";
  const egyptian = nationality ? nationality === "EG" : inEgypt;
  if (inEgypt) return egyptian ? ["egyptian", "resident"] : ["resident", "foreign"];
  return egyptian ? ["abroad"] : ["foreign", "abroad"];
}

export type SeatOffer = { category: SeatCat; visitType: "regular" | "urgent"; price: number; released: boolean };
export type Taken = Partial<Record<SeatCat, number>>;

export const isReleased = (cfg: OnlineSeats, startsAt: Date, now = new Date()) =>
  cfg.releaseHours > 0 && startsAt.getTime() - cfg.releaseHours * 3_600_000 <= now.getTime();

/** Pure rule: which place (and price) this patient gets, or null when nothing is left for them. */
export function pickSeat(cfg: OnlineSeats, own: SeatCat[], taken: Taken, startsAt: Date, now = new Date(), totalCap?: number): SeatOffer | null {
  const used = (c: SeatCat) => taken[c] ?? 0;
  if (totalCap != null && SEAT_CATS.reduce((n, c) => n + used(c), 0) >= totalCap) return null;
  const free = (c: SeatCat) => used(c) < (cfg.seats[c] ?? 0);
  for (const c of own) if (free(c)) return { category: c, visitType: "regular", price: cfg.prices[c], released: false };
  const released = isReleased(cfg, startsAt, now);
  const others = NORMAL.filter((c) => !own.includes(c) && free(c));
  if (released && others.length) {
    // allowed when one of the patient's groups may take released places; the price is always their own (first) group's
    const allowed = (own.includes("abroad") && cfg.releaseTo.abroad) || (own.includes("foreign") && cfg.releaseTo.foreign);
    if (allowed) return { category: others[0], visitType: "regular", price: cfg.prices[own[0]], released: true };
  }
  // the urgent place never costs less than the patient's own normal price (a patient abroad must not pay less by going urgent)
  const urgentPrice = Math.max(cfg.prices.urgent, ...own.map((c) => cfg.prices[c] ?? 0));
  if (free("urgent")) return { category: "urgent", visitType: "urgent", price: urgentPrice, released: false };
  if (released && others.length && cfg.releaseTo.urgent) return { category: others[0], visitType: "urgent", price: urgentPrice, released: true };
  return null;
}

/** A booking's group (older bookings have none: an urgent one counts as urgent, any other as "living in Egypt"). */
const CAT = (col: string, vt: string) => `coalesce(${col}, case when ${vt} = 'urgent' then 'urgent' else 'resident' end)`;

/** Places taken in each group of one or more periods (confirmed, transfer holds still running, pending moves). */
export async function takenByCategory(tx: DbOrTx, sessionIds: string[], excludeBookingId?: string): Promise<Map<string, Taken>> {
  const out = new Map<string, Taken>();
  if (!sessionIds.length) return out;
  const ex = excludeBookingId ?? "00000000-0000-0000-0000-000000000000";
  const ids = `{${sessionIds.join(",")}}`;
  const rows = (await tx.execute(sql`
    select session_id as sid, c, count(*)::int as n from (
      select b.session_id, ${sql.raw(CAT("b.seat_category", "b.visit_type"))} as c from bookings b
        where b.session_id = any(${ids}::uuid[]) and b.id <> ${ex}
          and (b.status = 'confirmed' or (b.status = 'awaiting_transfer' and b.hold_expires_at > now()))
      union all
      select b.pending_session_id, ${sql.raw(CAT("b.pending_seat_category", "b.pending_visit_type"))} from bookings b
        where b.pending_session_id = any(${ids}::uuid[]) and b.id <> ${ex} and b.pending_hold_expires_at > now()
    ) x group by 1, 2`)) as unknown as { sid: string; c: SeatCat; n: number }[];
  for (const r of rows) out.set(r.sid, { ...(out.get(r.sid) ?? {}), [r.c]: Number(r.n) });
  return out;
}

type S = { id: string; startsAt: Date; capacityRegular: number; capacityUrgent: number };

/** The place this patient would get in a period right now (call inside the transaction that locked the period). */
export async function onlineOffer(tx: DbOrTx, s: S, residence?: string | null, nationality?: string | null, excludeBookingId?: string, now = new Date()) {
  const cfg = await getSetting("onlineSeats", tx);
  const taken = (await takenByCategory(tx, [s.id], excludeBookingId)).get(s.id) ?? {};
  return pickSeat(cfg, ownCategories(residence, nationality), taken, s.startsAt, now, s.capacityRegular + s.capacityUrgent);
}

/** Is the group's place still free (a card payment finishing late, a move after paying the difference)? */
export async function categoryFree(tx: DbOrTx, s: S, category: string, excludeBookingId?: string) {
  const cfg = await getSetting("onlineSeats", tx);
  const taken = (await takenByCategory(tx, [s.id], excludeBookingId)).get(s.id) ?? {};
  const total = SEAT_CATS.reduce((n, c) => n + (taken[c] ?? 0), 0);
  return total < s.capacityRegular + s.capacityUrgent && (taken[category as SeatCat] ?? 0) < (cfg.seats[category as SeatCat] ?? 0);
}

/** Save the groups and keep every online period's size in step: regular = all groups but urgent, urgent = urgent. */
export async function saveOnlineSeats(cfg: OnlineSeats) {
  const regular = NORMAL.reduce((n, c) => n + cfg.seats[c], 0), urgent = cfg.seats.urgent;
  await db.transaction(async (tx) => {
    await setSetting("onlineSeats", cfg, tx);
    const online = await tx.select({ id: schema.branches.id }).from(schema.branches).where(eq(schema.branches.isOnline, true));
    for (const b of online) {
      await tx.update(schema.scheduleTemplates).set({ capacityRegular: regular, capacityUrgent: urgent }).where(eq(schema.scheduleTemplates.branchId, b.id));
      await tx.update(schema.sessions).set({ capacityRegular: regular, capacityUrgent: urgent })
        .where(and(eq(schema.sessions.branchId, b.id), eq(schema.sessions.status, "open"), gte(schema.sessions.startsAt, new Date())));
    }
  });
}
