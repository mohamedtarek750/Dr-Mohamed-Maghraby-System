import { sql, eq, and, gte, inArray } from "drizzle-orm";
import { siteChanged } from "../lib/site-cache";
import { db, schema, type DbOrTx } from "../db";
import { getSetting, setSetting } from "./settings";

import { SEAT_KINDS, placesFor, seatCounts, canSeat, notFitting, pickSeat, patientGroup, kindOf, expand, type SeatKind, type Taken, type OnlineSeats } from "@/lib/online-places";
export * from "@/lib/online-places";

/** A booking's kind. Urgent bookings are "urgent"; older bookings carry the names used before places were listed. */
const KIND = (col: string, vt: string) => `case when ${vt} = 'urgent' then 'urgent' when ${col} in ('egyptian','resident') or ${col} is null then 'egypt'
  when ${col} = 'abroad' then 'egyptianAbroad' when ${col} = 'foreign' then 'foreignAbroad' when ${col} = 'urgent' then 'urgent' else ${col} end`;
/** Bookings of each kind in one or more periods (confirmed, transfer holds still running, pending moves). */
export async function takenByCategory(tx: DbOrTx, sessionIds: string[], excludeBookingId?: string): Promise<Map<string, Taken>> {
  const out = new Map<string, Taken>();
  if (!sessionIds.length) return out;
  const ex = excludeBookingId ?? "00000000-0000-0000-0000-000000000000";
  const ids = `{${sessionIds.join(",")}}`;
  const rows = (await tx.execute(sql`
    select session_id as sid, c, count(*)::int as n from (
      select b.session_id, ${sql.raw(KIND("b.seat_category", "b.visit_type"))} as c from bookings b
        where b.session_id = any(${ids}::uuid[]) and b.id <> ${ex}
          and (b.status = 'confirmed' or (b.status in ('awaiting_transfer', 'pending_payment') and b.hold_expires_at > now()))
      union all
      select b.pending_session_id, ${sql.raw(KIND("b.pending_seat_category", "b.pending_visit_type"))} from bookings b
        where b.pending_session_id = any(${ids}::uuid[]) and b.id <> ${ex} and b.pending_hold_expires_at > now()
    ) x group by 1, 2`)) as unknown as { sid: string; c: SeatKind; n: number }[];
  for (const r of rows) out.set(r.sid, { ...(out.get(r.sid) ?? {}), [r.c]: Number(r.n) });
  return out;
}

type S = { id: string; startsAt: Date; capacityRegular: number; capacityUrgent: number };

/** What this patient would get in a period right now (call inside the transaction that locked the period). */
export async function onlineOffer(tx: DbOrTx, s: S, residence?: string | null, nationality?: string | null, excludeBookingId?: string, now = new Date()) {
  const cfg = await getSetting("onlineSeats", tx);
  const taken = (await takenByCategory(tx, [s.id], excludeBookingId)).get(s.id) ?? {};
  return pickSeat(cfg, patientGroup(residence, nationality), taken, s.startsAt, now, { regular: s.capacityRegular, urgent: s.capacityUrgent });
}

/** Can a booking of this kind still be seated (a card payment finishing late, a move after paying the difference)? */
export async function categoryFree(tx: DbOrTx, s: S, category: string, excludeBookingId?: string, visitType = "regular") {
  const cfg = await getSetting("onlineSeats", tx);
  const taken = (await takenByCategory(tx, [s.id], excludeBookingId)).get(s.id) ?? {};
  return canSeat(placesFor(cfg, s.capacityRegular, s.capacityUrgent), taken, kindOf(category, visitType), s.startsAt);
}

/** A period whose size was set for its own day (a one-day change, an added or merged period) keeps that size. */
export const SIZE_SET_FOR_DAY = `(sessions.exception_id is not null or exists (select 1 from schedule_exceptions e
  where e.branch_id = sessions.branch_id and e.date = sessions.date and e.kind in ('capacity','keep') and e.start_time = sessions.start_time))`;

export type SeatConflict = { date: string; startTime: string; booked: number; left: number };

/** Upcoming periods whose bookings would no longer all have a place with these places. */
export async function seatConflicts(cfg: OnlineSeats, tx: DbOrTx = db): Promise<SeatConflict[]> {
  const c = seatCounts(cfg);
  const rows = await tx.select({ id: schema.sessions.id, date: schema.sessions.date, startTime: schema.sessions.startTime, startsAt: schema.sessions.startsAt, capR: schema.sessions.capacityRegular, capU: schema.sessions.capacityUrgent, fixed: sql<boolean>`${sql.raw(SIZE_SET_FOR_DAY)}` })
    .from(schema.sessions).innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .where(and(eq(schema.branches.isOnline, true), eq(schema.sessions.status, "open"), gte(schema.sessions.startsAt, new Date())));
  const taken = await takenByCategory(tx, rows.map((r) => r.id));
  const out: SeatConflict[] = [];
  for (const r of rows) {
    const t = taken.get(r.id); if (!t) continue;
    const places = r.fixed ? placesFor(cfg, r.capR, r.capU) : placesFor(cfg, c.regular, c.urgent);
    const booked = expand(t).length, left = Math.max(notFitting(places, t, r.startsAt), booked - places.length);
    if (left > 0) out.push({ date: r.date, startTime: r.startTime, booked, left });
  }
  return out.sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
}

/** Save the places and keep every online period's size in step (a day whose size was changed by hand keeps it). */
export async function saveOnlineSeats(cfg: OnlineSeats) {
  const c = seatCounts(cfg);
  await db.transaction(async (tx) => {
    await setSetting("onlineSeats", cfg, tx);
    const online = (await tx.select({ id: schema.branches.id }).from(schema.branches).where(eq(schema.branches.isOnline, true))).map((b) => b.id);
    if (!online.length) return;
    await tx.update(schema.scheduleTemplates).set({ capacityRegular: c.regular, capacityUrgent: c.urgent }).where(inArray(schema.scheduleTemplates.branchId, online));
    await tx.update(schema.sessions).set({ capacityRegular: c.regular, capacityUrgent: c.urgent })
      .where(and(inArray(schema.sessions.branchId, online), eq(schema.sessions.status, "open"), sql`not ${sql.raw(SIZE_SET_FOR_DAY)}`, gte(schema.sessions.startsAt, new Date())));
  });
  await siteChanged();
}
