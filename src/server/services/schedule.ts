import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db, schema, type DbOrTx } from "../db";
import { addDays, cairoDate, cairoToUtc, weekdayOf } from "../lib/time";
import { getSetting } from "./settings";
import { isRestDay, type RestCycle } from "../lib/rest-cycle";
import { createHash } from "node:crypto";

/** A weekly period is in force on a date (an edit "effective from" a date splits it into two rows). */
export function templateOn(t: { validFrom: string | null; validTo: string | null }, date: string) {
  return (!t.validFrom || date >= t.validFrom) && (!t.validTo || date <= t.validTo);
}

/** Is this date one of the doctor's rest days? (read from settings each time; no job needed) */
export async function restDay(date: string, tx: DbOrTx = db, cycle?: RestCycle) {
  return isRestDay(cycle ?? (await getSetting("restCycle", tx)), date);
}

/**
 * A one-off period the clinic added for one date is the only thing that opens a rest day. A merge of usual periods or a
 * one-day time change of a usual period is stored the same way, but it only rearranges the usual periods of that date:
 * if the date is (or later becomes) a rest day it stays closed like the usual periods themselves. A merge or time change
 * made from one-off periods keeps opening the day ("merged_extra" / "day_change_extra").
 */
export function opensRestDay(e: { kind: string; reason: string | null }) {
  return e.kind === "extra" && e.reason !== "merged" && e.reason !== "day_change";
}

/** Which of these one-off periods open a rest day (see opensRestDay). */
export async function restOpeners(tx: DbOrTx, exceptionIds: (string | null)[]) {
  const ids = [...new Set(exceptionIds.filter((x): x is string => !!x))];
  if (!ids.length) return new Set<string>();
  const rows = await tx.select({ id: schema.scheduleExceptions.id, kind: schema.scheduleExceptions.kind, reason: schema.scheduleExceptions.reason })
    .from(schema.scheduleExceptions).where(inArray(schema.scheduleExceptions.id, ids));
  return new Set(rows.filter(opensRestDay).map((r) => r.id));
}

/**
 * New bookings are refused in a session that falls on a rest day, unless it is a one-off period the clinic added
 * for that day (the only way in). Emergencies follow the same rule: allowed only if the branch has a one-off period that day.
 */
export async function closedForRest(tx: DbOrTx, s: { branchId: string; date: string; exceptionId: string | null }) {
  if (!(await restDay(s.date, tx))) return false;
  const extras = await tx.select({ id: schema.scheduleExceptions.id, kind: schema.scheduleExceptions.kind, reason: schema.scheduleExceptions.reason })
    .from(schema.scheduleExceptions)
    .where(and(eq(schema.scheduleExceptions.branchId, s.branchId), eq(schema.scheduleExceptions.date, s.date), eq(schema.scheduleExceptions.kind, "extra")));
  // a period made by a merge or a one-day time change of the usual periods does not open a rest day
  if (s.exceptionId) return !extras.some((e) => e.id === s.exceptionId && opensRestDay(e));
  return !extras.some(opensRestDay);
}

/** A stable id for a period shown on a rest day, shaped like every other period id. */
export function restPeriodId(branchId: string, date: string, startTime: string) {
  const h = createHash("sha256").update(`rest|${branchId}|${date}|${startTime}|${process.env.AUTH_SECRET ?? ""}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${"89ab"[parseInt(h[16], 16) % 4]}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export type Session = typeof schema.sessions.$inferSelect;
export type PeriodState = "available" | "urgent_only" | "full" | "closed";

/** SQL fragment: seats taken in a session for a visit type, computed from timestamps at read time. */
export const takenSeatsSql = (sessionId: unknown, visitType: unknown) => sql<number>`(
  (select count(*) from bookings b where b.session_id = ${sessionId} and b.visit_type = ${visitType}
     and (b.status = 'confirmed' or (b.status in ('awaiting_transfer', 'pending_payment') and b.hold_expires_at > now())))
  + (select count(*) from bookings b where b.pending_session_id = ${sessionId} and b.pending_visit_type = ${visitType}
     and b.pending_hold_expires_at > now())
)::int`;

export async function takenSeats(tx: DbOrTx, sessionId: string, visitType: string, excludeBookingId?: string) {
  const rows = (await tx.execute(sql`select (
    (select count(*) from bookings b where b.session_id = ${sessionId} and b.visit_type = ${visitType}
       and (b.status = 'confirmed' or (b.status in ('awaiting_transfer', 'pending_payment') and b.hold_expires_at > now()))
       and b.id <> ${excludeBookingId ?? "00000000-0000-0000-0000-000000000000"})
    + (select count(*) from bookings b where b.pending_session_id = ${sessionId} and b.pending_visit_type = ${visitType}
       and b.pending_hold_expires_at > now() and b.id <> ${excludeBookingId ?? "00000000-0000-0000-0000-000000000000"})
  )::int as n`)) as unknown as { n: number }[];
  return Number(rows[0].n);
}

/** Make sure session rows exist for every planned period in [from, to] (Cairo dates). Idempotent. */
/** Periods already generated recently on this server: skip regenerating them on every page view. */
const sessionsMemo = new Map<string, number>();
export function forgetSessionsMemo() { sessionsMemo.clear(); }
export async function ensureSessions(from: string, to: string, branchIds?: string[], tx: DbOrTx = db) {
  const key = `${from}|${to}|${branchIds?.slice().sort().join(",") ?? "*"}`;
  if (tx === db && (sessionsMemo.get(key) ?? 0) > Date.now()) return;
  if (tx === db) sessionsMemo.set(key, Date.now() + 2 * 60_000);
  const branches = await tx.select().from(schema.branches).where(and(eq(schema.branches.active, true), branchIds ? inArray(schema.branches.id, branchIds) : undefined));
  if (!branches.length) return;
  const ids = branches.map((b) => b.id);
  const templates = await tx.select().from(schema.scheduleTemplates).where(and(inArray(schema.scheduleTemplates.branchId, ids), eq(schema.scheduleTemplates.active, true)));
  const exceptions = await tx.select().from(schema.scheduleExceptions).where(and(inArray(schema.scheduleExceptions.branchId, ids), gte(schema.scheduleExceptions.date, from), lte(schema.scheduleExceptions.date, to)));
  const cycle = await getSetting("restCycle", tx);
  const values: (typeof schema.sessions.$inferInsert)[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const wd = weekdayOf(d);
    // the doctor's rest days: every branch is closed; only a one-off period added for that day opens
    const resting = isRestDay(cycle, d);
    for (const b of branches) {
      const exs = exceptions.filter((e) => e.branchId === b.id && e.date === d);
      if (exs.some((e) => e.kind === "closed")) continue;
      // a weekly period merged into another period on this date only does not come back that day
      const removed = new Set(exs.filter((e) => e.kind === "removed" && e.templateId).map((e) => e.templateId!));
      const kept = exs.filter((e) => e.kind === "keep" && e.startTime && e.endTime && !removed.has(e.templateId!));
      for (const t of resting ? [] : templates.filter((t) => t.branchId === b.id && t.weekday === wd && templateOn(t, d))) {
        if (removed.has(t.id)) continue;
        // a date left as it was when this weekly period was edited: the old period is generated below instead
        if (kept.some((e) => e.templateId === t.id)) continue;
        const ov = exs.find((e) => e.kind === "capacity" && e.startTime === t.startTime);
        values.push({
          branchId: b.id, date: d, startTime: t.startTime, endTime: t.endTime,
          startsAt: cairoToUtc(d, t.startTime), endsAt: cairoToUtc(d, t.endTime),
          capacityRegular: ov?.capacityRegular ?? t.capacityRegular, capacityUrgent: ov?.capacityUrgent ?? t.capacityUrgent,
          templateId: t.id, meetingLink: t.defaultMeetingLink,
        });
      }
      for (const e of resting ? [] : kept) {
        values.push({
          branchId: b.id, date: d, startTime: e.startTime!, endTime: e.endTime!,
          startsAt: cairoToUtc(d, e.startTime!), endsAt: cairoToUtc(d, e.endTime!),
          capacityRegular: e.capacityRegular ?? 0, capacityUrgent: e.capacityUrgent ?? 0, templateId: e.templateId, exceptionId: null,
        });
      }
      // on a rest day only a one-off period opens it (not a merge or one-day time change of the usual periods)
      for (const e of exs.filter((e) => e.kind === "extra" && e.startTime && e.endTime && (!resting || opensRestDay(e)))) {
        values.push({
          branchId: b.id, date: d, startTime: e.startTime!, endTime: e.endTime!,
          startsAt: cairoToUtc(d, e.startTime!), endsAt: cairoToUtc(d, e.endTime!),
          capacityRegular: e.capacityRegular ?? 0, capacityUrgent: e.capacityUrgent ?? 0, exceptionId: e.id,
        });
      }
    }
  }
  for (let i = 0; i < values.length; i += 200) {
    await tx.insert(schema.sessions).values(values.slice(i, i + 200)).onConflictDoNothing();
  }
  // A planned period whose row was set aside earlier (template switched off/changed, day closed, extra removed)
  // comes back when it is planned again: reopen it with today's settings instead of leaving it hidden.
  const byKey = new Map(values.map((v) => [`${v.branchId}|${v.date}|${v.startTime}`, v]));
  const setAside = await tx.select().from(schema.sessions)
    .where(and(inArray(schema.sessions.branchId, ids), gte(schema.sessions.date, from), lte(schema.sessions.date, to), eq(schema.sessions.status, "cancelled"), gte(schema.sessions.startsAt, new Date())));
  for (const c of setAside) {
    const v = byKey.get(`${c.branchId}|${c.date}|${c.startTime}`);
    if (!v) continue;
    await tx.update(schema.sessions).set({ status: "open", endTime: v.endTime, endsAt: v.endsAt, capacityRegular: v.capacityRegular, capacityUrgent: v.capacityUrgent,
      templateId: v.templateId ?? null, exceptionId: v.exceptionId ?? null, meetingLink: v.meetingLink ?? c.meetingLink })
      // never reopen a day closed meanwhile (the close may have happened after the list above was read)
      .where(and(eq(schema.sessions.id, c.id), sql`not exists (select 1 from schedule_exceptions e where e.branch_id = ${c.branchId} and e.date = ${c.date} and e.kind = 'closed')`));
  }
  // Reconcile: upcoming periods that no longer match the weekly schedule or a one-off period are removed
  // (only when nobody booked them; booked ones stay visible to staff so they can be moved or cancelled).
  const wanted = new Set(values.map((v) => `${v.branchId}|${v.date}|${v.startTime}`));
  const existing = await tx.select({ id: schema.sessions.id, branchId: schema.sessions.branchId, date: schema.sessions.date, startTime: schema.sessions.startTime })
    .from(schema.sessions)
    .where(and(inArray(schema.sessions.branchId, ids), gte(schema.sessions.date, from), lte(schema.sessions.date, to), eq(schema.sessions.status, "open"), gte(schema.sessions.startsAt, new Date())));
  const stale = existing.filter((x) => !wanted.has(`${x.branchId}|${x.date}|${x.startTime}`)).map((x) => x.id);
  if (stale.length) {
    await tx.execute(sql`delete from sessions s where s.id in (${sql.join(stale.map((x) => sql`${x}`), sql`, `)})
      and not exists (select 1 from bookings b where b.session_id = s.id or b.pending_session_id = s.id)`);
  }
}

export type SessionWithCounts = Session & { takenRegular: number; takenUrgent: number };

export async function sessionsWithCounts(where: { from: string; to: string; branchId?: string }, tx: DbOrTx = db): Promise<SessionWithCounts[]> {
  return tx.select({
    s: schema.sessions,
    takenRegular: takenSeatsSql(sql.raw(`"sessions"."id"`), "regular"),
    takenUrgent: takenSeatsSql(sql.raw(`"sessions"."id"`), "urgent"),
  }).from(schema.sessions)
    .where(and(gte(schema.sessions.date, where.from), lte(schema.sessions.date, where.to), eq(schema.sessions.status, "open"), where.branchId ? eq(schema.sessions.branchId, where.branchId) : undefined))
    .orderBy(asc(schema.sessions.startsAt))
    .then((rows) => rows.map((r) => ({ ...r.s, takenRegular: Number(r.takenRegular), takenUrgent: Number(r.takenUrgent) })));
}

/**
 * Effective capacity at a moment. Urgent places are sold until `releaseHours` before the period;
 * after that any unsold urgent place becomes a regular place and no more urgent bookings are taken.
 */
export function effectiveCapacity(s: { startsAt: Date; capacityRegular: number; capacityUrgent: number }, takenUrgent: number, releaseHours: number, now = new Date(), urgentOnly?: { from: Date | null; takenRegular: number }) {
  // online, same day after the cut-off time: no more regular bookings; every free place is sold as urgent
  if (urgentOnly?.from && now >= urgentOnly.from) {
    const total = s.capacityRegular + s.capacityUrgent;
    return { regular: urgentOnly.takenRegular, urgent: Math.max(0, total - urgentOnly.takenRegular), released: false };
  }
  const released = s.startsAt.getTime() - releaseHours * 3600_000 <= now.getTime();
  if (!released) return { regular: s.capacityRegular, urgent: s.capacityUrgent, released };
  return { regular: s.capacityRegular + Math.max(0, s.capacityUrgent - takenUrgent), urgent: 0, released };
}

export function periodState(s: SessionWithCounts, closeBeforeMin: number, urgentOffered: boolean, now = new Date(), releaseHours = 48, urgentOnlyFrom: Date | null = null): PeriodState {
  if (s.startsAt.getTime() - closeBeforeMin * 60_000 <= now.getTime()) return "closed";
  const cap = effectiveCapacity(s, s.takenUrgent, urgentOffered ? releaseHours : 0, now, urgentOffered ? { from: urgentOnlyFrom, takenRegular: s.takenRegular } : undefined);
  const reg = s.takenRegular < cap.regular;
  const urg = urgentOffered && s.takenUrgent < cap.urgent;
  if (reg) return "available";
  if (urg) return "urgent_only";
  return "full";
}

/** Public availability for a branch: never exposes counts. */
export async function branchAvailability(branchId: string, now = new Date(), who?: { residence: string; nationality: string }) {
  const policy = await getSetting("policy");
  const from = cairoDate(now);
  const to = addDays(from, policy.bookingWindowDays);
  await ensureSessions(from, to, [branchId]);
  const [urgent] = await db.select().from(schema.branchPrices).where(and(eq(schema.branchPrices.branchId, branchId), eq(schema.branchPrices.visitType, "urgent")));
  const urgentOffered = !!urgent?.offered;
  const [br] = await db.select({ isOnline: schema.branches.isOnline }).from(schema.branches).where(eq(schema.branches.id, branchId));
  const online = !!br?.isOnline;
  const releaseHours = online ? 0 : policy.urgentReleaseHours;
  const cycle = await getSetting("restCycle");
  // on a rest day only a one-off period added for that day is real; anything else there is never offered
  const all = await sessionsWithCounts({ from, to, branchId });
  const openers = await restOpeners(db, all.map((s) => s.exceptionId));
  const list = all.filter((s) => (s.exceptionId && openers.has(s.exceptionId)) || !isRestDay(cycle, s.date));
  const days: Record<string, { state: "available" | "full" | "none"; periods: { id: string; startTime: string; endTime: string; startsAt: string; state: PeriodState }[] }> = {};
  for (let d = from; d <= to; d = addDays(d, 1)) days[d] = { state: "none", periods: [] };
  // online: what this patient can actually book (their group, the places open to it now, the places left)
  const seats = online ? await import("./online-seats") : null;
  const seatCfg = online ? await getSetting("onlineSeats") : null;
  const takenCats = seats ? await seats.takenByCategory(db, list.map((s) => s.id)) : null;
  for (const s of list) {
    let st = periodState(s, policy.closeBeforeMin, online || urgentOffered, now, releaseHours, null);
    if (seats && seatCfg && st !== "closed") {
      if (who) {
        const o = seats.pickSeat(seatCfg, seats.patientGroup(who.residence, who.nationality), takenCats!.get(s.id) ?? {}, s.startsAt, now, { regular: s.capacityRegular, urgent: s.capacityUrgent });
        st = !o ? "full" : o.visitType === "urgent" ? "urgent_only" : "available";
      } else st = s.takenRegular + s.takenUrgent < s.capacityRegular + s.capacityUrgent ? "available" : "full";
    }
    days[s.date]?.periods.push({ id: s.id, startTime: s.startTime, endTime: s.endTime, startsAt: s.startsAt.toISOString(), state: st });
  }
  // A rest day looks exactly like a fully booked day: the usual periods of that weekday, each "full"
  // (or "closed" once booking would have closed anyway), with ids shaped like any other. Nothing tells the reason.
  const tpls = await db.select().from(schema.scheduleTemplates).where(and(eq(schema.scheduleTemplates.branchId, branchId), eq(schema.scheduleTemplates.active, true)));
  for (const [d, info] of Object.entries(days)) {
    if (!isRestDay(cycle, d) || info.periods.length) continue;
    for (const t of tpls.filter((t) => t.weekday === weekdayOf(d) && templateOn(t, d)).sort((a, b) => a.startTime.localeCompare(b.startTime))) {
      const startsAt = cairoToUtc(d, t.startTime);
      info.periods.push({ id: restPeriodId(branchId, d, t.startTime), startTime: t.startTime, endTime: t.endTime, startsAt: startsAt.toISOString(),
        state: startsAt.getTime() - policy.closeBeforeMin * 60_000 <= now.getTime() ? "closed" : "full" });
    }
  }
  for (const d of Object.values(days)) {
    if (!d.periods.length) continue;
    d.state = d.periods.some((p) => p.state === "available" || p.state === "urgent_only") ? "available" : "full";
  }
  return { from, to, urgentOffered, days };
}

/* ---------------- Schedule management with affected-booking checks ---------------- */
const ACTIVE = ["confirmed", "pending_payment", "awaiting_transfer"] as const;

export async function affectedBookings(sessionIds: string[], tx: DbOrTx = db) {
  if (!sessionIds.length) return [];
  return tx.select({ booking: schema.bookings, patient: schema.patientProfiles, session: schema.sessions })
    .from(schema.bookings)
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .where(and(inArray(schema.bookings.sessionId, sessionIds), sql`(${schema.bookings.status} = 'confirmed' or (${schema.bookings.status} in ('pending_payment','awaiting_transfer') and ${schema.bookings.holdExpiresAt} > now()))`));
}
void ACTIVE;

/**
 * Lock these periods (in a fixed order) for the rest of the transaction. Every booking, hold and move locks its period
 * first, so a schedule change that locks the periods it touches and then reads their bookings cannot miss one that
 * lands at the same moment.
 */
export async function lockSessions(tx: DbOrTx, sessionIds: string[]) {
  const ids = [...new Set(sessionIds)].sort();
  if (!ids.length) return;
  await tx.execute(sql`select id from sessions where id in (${sql.join(ids.map((x) => sql`${x}`), sql`, `)}) order by id for update`);
}

/** The second list has a booking the first did not (one booked or moved in meanwhile). One that left is fine. */
export function hasNewBookings(before: { booking: { id: string } }[], after: { booking: { id: string } }[]) {
  const known = new Set(before.map((r) => r.booking.id));
  return after.some((r) => !known.has(r.booking.id));
}

export async function futureSessionsOfTemplate(templateId: string) {
  return db.select().from(schema.sessions).where(and(eq(schema.sessions.templateId, templateId), gte(schema.sessions.startsAt, new Date()), eq(schema.sessions.status, "open")));
}
