import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor, branch, CONSENTS } from "./helpers";
import { addDays, cairoDate, cairoToUtc } from "@/server/lib/time";
import { REST_CYCLE_DEFAULT, isRestDay, nextRestWeeks, weekStart, withNewCycle, type RestCycle } from "@/server/lib/rest-cycle";
import { setSetting, getSetting, DEFAULTS } from "@/server/services/settings";
import { branchAvailability, forgetSessionsMemo, ensureSessions, restPeriodId } from "@/server/services/schedule";
import {
  createPatientHold, createManualBooking, rescheduleBooking, cancelByPatient, receiptReceived, confirmTransfer, sweepExpiredHolds,
  transferStrikes, resetTransferStrikes, overdueReviews, pendingTransfers, displayStatus,
} from "@/server/services/bookings";
import { availableMethods } from "@/server/services/payments";
import { addExtraPeriod, closeDate, updateTemplate } from "@/server/services/admin";
import { saveRestCycle, moveRestWeek, skipRestWeek, setRestClosedDate, mustInformList, markInformed, previewRestCycle } from "@/server/services/schedule-changes";
import { dayLook, periodLook } from "@/lib/availability-look";

// the public API reads the visitor's address from the request headers; outside a real request there are none
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }), cookies: async () => ({ get: () => undefined }) }));

const cyc = (anchor: string, extra: Partial<RestCycle> = {}): RestCycle => ({ ...REST_CYCLE_DEFAULT, enabled: true, workingWeeks: 3, restWeeks: 1, anchor, ...extra });
const booking = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];
const actorOf = (a: { id: string; perms: Set<string> }) => ({ id: a.id, isPatient: false, perms: a.perms });

/** A period on a given date (as if generated earlier), e.g. one that ended up inside a rest week. */
async function sessionOn(slug: string, date: string, start = "13:00", end = "15:00", cap: [number, number] = [13, 2], extra: Partial<typeof schema.sessions.$inferInsert> = {}) {
  const b = await branch(slug);
  const [s] = await db.insert(schema.sessions).values({ branchId: b.id, date, startTime: start, endTime: end, startsAt: cairoToUtc(date, start), endsAt: cairoToUtc(date, end), capacityRegular: cap[0], capacityUrgent: cap[1], ...extra }).returning();
  return s;
}

/* ================================================================== */
/* A. Rest-week dates                                                  */
/* ================================================================== */
describe("rest-week dates (pure date arithmetic)", () => {
  it("repeats every 28 days across several cycles and across a year boundary", () => {
    const c = cyc("2026-12-26"); // Saturday that starts a rest week
    expect(nextRestWeeks(c, "2026-12-20", 6)).toEqual([
      { start: "2026-12-26", end: "2027-01-01" },
      { start: "2027-01-23", end: "2027-01-29" },
      { start: "2027-02-20", end: "2027-02-26" },
      { start: "2027-03-20", end: "2027-03-26" },
      { start: "2027-04-17", end: "2027-04-23" },
      { start: "2027-05-15", end: "2027-05-21" },
    ]);
    // the whole rest week, Saturday to Friday, crossing into the new year; nothing on the day before or after
    for (let d = "2026-12-26"; d <= "2027-01-01"; d = addDays(d, 1)) expect(isRestDay(c, d)).toBe(true);
    expect(isRestDay(c, "2026-12-25")).toBe(false);
    expect(isRestDay(c, "2027-01-02")).toBe(false);
    // a year of cycles later still lands on the same 28-day rhythm; and dates before the anchor follow it too
    expect(isRestDay(c, addDays("2026-12-26", 28 * 13))).toBe(true);
    expect(isRestDay(c, addDays("2026-12-26", 28 * 13 + 7))).toBe(false);
    expect(isRestDay(c, "2026-11-28")).toBe(true);
    expect(weekStart("2027-01-01")).toBe("2026-12-26");
    // another cycle shape: 2 working weeks, 2 rest weeks
    const c2 = cyc("2027-01-02", { workingWeeks: 2, restWeeks: 2 });
    expect(nextRestWeeks(c2, "2027-01-02", 4).map((w) => w.start)).toEqual(["2027-01-02", "2027-01-09", "2027-01-30", "2027-02-06"]);
    // switched off: no rest days at all
    expect(isRestDay({ ...c, enabled: false }, "2026-12-27")).toBe(false);
  });

  it("a moved and a skipped rest week change only those weeks", () => {
    const c = cyc("2026-12-26", { moved: [{ from: "2027-01-23", to: "2027-01-30" }], skipped: ["2027-02-20"] });
    expect(isRestDay(c, "2027-01-24")).toBe(false); // moved away
    expect(isRestDay(c, "2027-01-31")).toBe(true); // moved here
    expect(isRestDay(c, "2027-02-21")).toBe(false); // skipped: the doctor works
    expect(isRestDay(c, "2027-03-21")).toBe(true); // the cycle itself is unchanged
    expect(nextRestWeeks(c, "2026-12-26", 3)).toEqual([
      { start: "2026-12-26", end: "2027-01-01" },
      { start: "2027-01-30", end: "2027-02-05", moved: true },
      { start: "2027-03-20", end: "2027-03-26" },
    ]);
    // a separate closed date, outside the cycle
    expect(isRestDay({ ...c, closedDates: ["2027-01-12"] }, "2027-01-12")).toBe(true);
  });

  it("changing the anchor affects future dates only", () => {
    const old = cyc("2026-12-26");
    const next = withNewCycle(old, { enabled: true, workingWeeks: 3, restWeeks: 1, anchor: "2027-01-30" }, "2027-01-10");
    expect(isRestDay(next, "2026-12-28")).toBe(true); // before the change: old cycle
    expect(isRestDay(next, "2027-01-24")).toBe(false); // old cycle's next rest week is gone
    expect(isRestDay(next, "2027-01-31")).toBe(true); // new anchor
    expect(isRestDay(next, "2027-02-27")).toBe(true);
  });
});

/* ================================================================== */
/* A. Rest weeks in the booking system                                 */
/* ================================================================== */
describe("rest weeks close everything; patients only ever see «unavailable»", () => {
  beforeEach(resetDb);
  const restSat = () => addDays(weekStart(cairoDate()), 7); // next week is a rest week
  /** A working period in the week after the rest week (a fixed number of hours ahead lands inside the rest week on some weekdays). */
  const afterRestWeek = () => makeSession("mohandessin", (cairoToUtc(addDays(restSat(), 8), "13:00").getTime() - Date.now()) / 3600_000);

  it("a rest day and a fully booked day look exactly the same to patients, in the UI and in the public API", async () => {
    const owner = await staffActor("owner");
    const br = await branch("mohandessin");
    const R = addDays(restSat(), 1); // Sunday in the rest week
    const F = addDays(restSat(), 8); // Sunday the week after: a working day
    // one regular place per Sunday period so the working Sunday can be filled
    await db.update(schema.scheduleTemplates).set({ capacityRegular: 1, capacityUrgent: 0 }).where(and(eq(schema.scheduleTemplates.branchId, br.id), eq(schema.scheduleTemplates.weekday, 0)));
    await saveRestCycle(owner, { enabled: true, workingWeeks: 3, restWeeks: 1, anchor: restSat() });
    forgetSessionsMemo();
    await ensureSessions(cairoDate(), addDays(cairoDate(), 30), [br.id]);
    const full = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, br.id), eq(schema.sessions.date, F)));
    expect(full.length).toBe(2);
    for (const s of full) await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed", allowSameDay: true });
    // no real period exists on the rest day
    expect(await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, br.id), eq(schema.sessions.date, R)))).toHaveLength(0);

    const a = await branchAvailability(br.id);
    const rest = a.days[R], booked = a.days[F];
    const shape = (d: typeof rest) => ({ state: d.state, periods: d.periods.map((p) => ({ keys: Object.keys(p).sort(), startTime: p.startTime, endTime: p.endTime, state: p.state, idShape: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.id) })) });
    expect(shape(rest)).toEqual(shape(booked));
    expect(rest.state).toBe("full");
    expect(rest.periods.map((p) => p.state)).toEqual(["full", "full"]);
    // the wizard shows both the same way: greyed out, «غير متاح», can still open to join the waiting list
    expect(dayLook(rest)).toEqual(dayLook(booked));
    expect(dayLook(rest).label).toEqual(["غير متاح", "Unavailable"]);
    expect(rest.periods.map(periodLook)).toEqual(booked.periods.map(periodLook));

    // the public API returns the same status for both, and never a word that gives the reason away
    const { GET } = await import("@/app/api/v1/branches/[id]/availability/route");
    const res = await GET(new Request("http://x/api/v1/branches/" + br.id + "/availability"), { params: Promise.resolve({ id: br.id }) });
    const text = await res.text();
    const body = JSON.parse(text) as { ok: boolean; data: typeof a };
    expect(body.ok).toBe(true);
    expect(shape(body.data.days[R])).toEqual(shape(body.data.days[F]));
    expect(text).not.toMatch(/rest|leave|vacation|holiday|راحة|إجازة|اجازة/i);
    // the ids of rest-day periods are stable and shaped like real ones (holding one answers "period_full")
    expect(rest.periods[0].id).toBe(restPeriodId(br.id, R, "13:00"));
  });

  it("booking, rescheduling and manual staff booking are all refused inside a rest week; a one-off period lets staff in", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "23:59" });
    const R = addDays(restSat(), 1);
    await saveRestCycle(owner, { enabled: true, workingWeeks: 3, restWeeks: 1, anchor: restSat() });
    const p = await makePatient();
    // a rest-day period that no longer exists, and one left over in the database: both answer like a full period
    await expect(createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: restPeriodId((await branch("mohandessin")).id, R, "13:00"), visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS })).rejects.toThrow("period_full");
    const s = await sessionOn("mohandessin", R, "13:00", "15:00");
    await expect(createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS })).rejects.toThrow("period_full");
    await expect(createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" })).rejects.toThrow("rest_week");
    await expect(createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" })).rejects.toThrow("rest_week");
    // a confirmed booking elsewhere cannot be moved into the rest week, by staff or by the patient's free change
    const work = await afterRestWeek();
    const b = await createManualBooking(owner, { sessionId: work.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed", allowSameDay: true });
    await db.update(schema.bookings).set({ accountId: p.user.id, freeChangeUntil: work.startsAt }).where(eq(schema.bookings.id, b.id));
    await expect(rescheduleBooking(actorOf(owner), b.id, { sessionId: s.id, visitType: "regular" })).rejects.toThrow("rest_week");
    await expect(rescheduleBooking({ id: p.user.id, isPatient: true, perms: new Set() }, b.id, { sessionId: s.id, visitType: "regular" })).rejects.toThrow("period_full");
    // the only way in: a one-off period added by someone allowed to manage exceptions
    await expect(addExtraPeriod(await staffActor("confirmation_staff"), { branchId: s.branchId, date: R, startTime: "16:00", endTime: "18:00", capacityRegular: 3, capacityUrgent: 0 })).rejects.toThrow();
    await addExtraPeriod(owner, { branchId: s.branchId, date: R, startTime: "16:00", endTime: "18:00", capacityRegular: 3, capacityUrgent: 0 });
    const [extra] = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, s.branchId), eq(schema.sessions.date, R), eq(schema.sessions.startTime, "16:00")));
    const ok = await createManualBooking(yara, { sessionId: extra.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    expect((await booking(ok.id)).status).toBe("confirmed");
  });

  it("saving a cycle that puts existing bookings in a rest week shows them and waits until each is resolved", async () => {
    const owner = await staffActor("owner");
    const R = addDays(restSat(), 2);
    const s = await sessionOn("mohandessin", R, "13:00", "15:00");
    const p = await makePatient();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    const spec = { enabled: true, workingWeeks: 3, restWeeks: 1, anchor: restSat() };
    // the preview lists the next six rest weeks and the bookings in them
    const pv = await previewRestCycle(spec);
    expect(pv.upcoming).toHaveLength(6);
    expect(pv.upcoming[0]).toEqual({ start: restSat(), end: addDays(restSat(), 6) });
    expect(pv.upcoming[1].start).toBe(addDays(restSat(), 28));
    expect(pv.affected.map((x: { id: string }) => x.id)).toEqual([b.id]);
    await expect(saveRestCycle(owner, { ...spec, anchor: addDays(restSat(), 1) })).rejects.toThrow("anchor_not_saturday");
    const err = await saveRestCycle(owner, spec).catch((e) => e);
    expect(err.code).toBe("affected_bookings");
    expect((await getSetting("restCycle")).enabled).toBe(false);
    const next = await afterRestWeek();
    await rescheduleBooking(actorOf(owner), b.id, { sessionId: next.id, visitType: "regular", scheduleChange: true });
    await saveRestCycle(owner, spec);
    expect((await getSetting("restCycle")).enabled).toBe(true);
    // the move is on the "Must inform" list
    expect((await mustInformList()).some((n) => n.bookingId === b.id && n.kind === "moved")).toBe(true);
  });

  it("the Owner or the clinic manager moves or skips a single rest week and closes separate dates without changing the cycle", async () => {
    const owner = await staffActor("owner");
    await saveRestCycle(owner, { enabled: true, workingWeeks: 3, restWeeks: 1, anchor: restSat() });
    const w1 = restSat(), w2 = addDays(restSat(), 28);
    await expect(moveRestWeek(await staffActor("confirmation_staff"), w1, addDays(w1, 7))).rejects.toThrow();
    await expect(moveRestWeek(owner, addDays(w1, 7), addDays(w1, 14))).rejects.toThrow("not_rest_week");
    await moveRestWeek(owner, w1, addDays(w1, 7));
    await skipRestWeek(owner, w2);
    await setRestClosedDate(owner, addDays(w1, 3));
    const c = await getSetting("restCycle");
    expect(isRestDay(c, addDays(w1, 1))).toBe(false);
    expect(isRestDay(c, addDays(w1, 3))).toBe(true); // the separate closed date
    expect(isRestDay(c, addDays(w1, 8))).toBe(true);
    expect(isRestDay(c, addDays(w2, 1))).toBe(false);
    expect(isRestDay(c, addDays(w2, 29))).toBe(true);
    expect(c.anchor).toBe(restSat());
  });
});

/* ================================================================== */
/* B. Changing a period that has bookings                              */
/* ================================================================== */
describe("changing a period that has bookings", () => {
  beforeEach(resetDb);

  async function bookedTemplate(n = 2) {
    const owner = await staffActor("owner");
    const br = await branch("mohandessin");
    await ensureSessions(cairoDate(), addDays(cairoDate(), 30), [br.id]);
    const [tpl] = await db.select().from(schema.scheduleTemplates).where(and(eq(schema.scheduleTemplates.branchId, br.id), eq(schema.scheduleTemplates.weekday, 6), eq(schema.scheduleTemplates.startTime, "13:00")));
    const { gt, asc } = await import("drizzle-orm");
    const sess = await db.select().from(schema.sessions).where(and(eq(schema.sessions.templateId, tpl.id), gt(schema.sessions.startsAt, new Date(Date.now() + 24 * 3600_000)))).orderBy(asc(schema.sessions.startsAt));
    const people = [];
    for (let i = 0; i < n; i++) {
      const p = await makePatient();
      const b = await createManualBooking(owner, { sessionId: sess[0].id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
      await db.update(schema.bookings).set({ accountId: p.user.id }).where(eq(schema.bookings.id, b.id));
      people.push({ ...p, booking: b });
    }
    return { owner, br, tpl, sess, people };
  }

  it("B1: a time change moves bookings with the period; each patient may move once for free, and cancelling for a full refund goes through WhatsApp", async () => {
    const { owner, br, tpl, sess, people } = await bookedTemplate(2);
    // the normal rules would refuse both: cutoffs far away and the change limit already used up
    await setSetting("policy", { ...DEFAULTS.policy, rescheduleCutoffHours: 10_000, cancelCutoffHours: 10_000, maxReschedules: 1 });
    for (const x of people) await db.update(schema.bookings).set({ rescheduleCount: 1 }).where(eq(schema.bookings.id, x.booking.id));
    const r = await updateTemplate(owner, tpl.id, { ...tpl, startTime: "12:00", endTime: "14:00", active: true }, { bookedDates: "apply" });
    expect(r.moved).toBe(2);
    const [a, c] = people;
    const ab = await booking(a.booking.id);
    const [newSess] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, ab.sessionId));
    expect(newSess.startTime).toBe("12:00");
    expect(ab.freeChangeUntil!.getTime()).toBe(newSess.startsAt.getTime());
    // free move: same clinic, any other period; does not count toward the limit
    const other = await sessionOn("mohandessin", sess[1].date, "18:30", "20:30");
    const m = await rescheduleBooking({ id: a.user.id, isPatient: true, perms: new Set() }, a.booking.id, { sessionId: other.id, visitType: "regular" });
    expect(m.kind).toBe("moved");
    const moved = await booking(a.booking.id);
    expect(moved.sessionId).toBe(other.id);
    expect(moved.rescheduleCount).toBe(1);
    expect(moved.freeChangeUntil).toBeNull();
    expect(moved.price).toBe(ab.price);
    // only once
    await expect(rescheduleBooking({ id: a.user.id, isPatient: true, perms: new Set() }, a.booking.id, { sessionId: sess[1].id, visitType: "regular" })).rejects.toThrow("contact_clinic_to_reschedule");
    // cancelling for a full refund goes through WhatsApp: the patient cannot do it on the site; staff record the money returned
    await expect(cancelByPatient(c.user.id, c.booking.id)).rejects.toThrow("contact_clinic_to_cancel");
    const { cancelByStaff } = await import("@/server/services/bookings");
    await cancelByStaff(owner, c.booking.id, "schedule_change", true, { amount: c.booking.price, method: "instapay" }, { scheduleChange: true });
    expect((await booking(c.booking.id)).status).toBe("refunded");
    const [ref] = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, c.booking.id));
    expect([ref.amount, ref.status]).toEqual([c.booking.price, "sent"]);
    void br;
  });

  it("B2: removing a period is blocked until each booking is moved or cancelled with a full refund", async () => {
    const { owner, tpl, people } = await bookedTemplate(2);
    const err = await updateTemplate(owner, tpl.id, { ...tpl, active: false }, { bookedDates: "apply" }).catch((e) => e);
    expect(err.code).toBe("affected_bookings");
    expect((err.details.bookings as { id: string }[]).map((x) => x.id).sort()).toEqual(people.map((x) => x.booking.id).sort());
    const { cancelByStaff } = await import("@/server/services/bookings");
    const to = await makeSession("mohandessin", 30);
    await rescheduleBooking(actorOf(owner), people[0].booking.id, { sessionId: to.id, visitType: "regular", scheduleChange: true });
    await cancelByStaff(owner, people[1].booking.id, "schedule_change", true, undefined, { scheduleChange: true });
    expect((await booking(people[1].booking.id)).status).toBe("refund_pending");
    const [ref] = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, people[1].booking.id));
    expect(ref.amount).toBe(people[1].booking.price); // full refund
    await updateTemplate(owner, tpl.id, { ...tpl, active: false }, { bookedDates: "apply" });
    const [t] = await db.select().from(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.id, tpl.id));
    expect(t.active).toBe(false);
    // closing a date works the same way
    const s = await makeSession("mohandessin", 100);
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await expect(closeDate(owner, { branchId: s.branchId, date: s.date })).rejects.toThrow("affected_bookings");
    await cancelByStaff(owner, b.id, "schedule_change", true, undefined, { scheduleChange: true });
    await closeDate(owner, { branchId: s.branchId, date: s.date });
  });

  it("B3: capacity lowered below current bookings keeps them, stops new ones, and warns", async () => {
    const { owner, tpl, sess, people } = await bookedTemplate(2);
    const r = await updateTemplate(owner, tpl.id, { ...tpl, capacityRegular: 1, capacityUrgent: 0, active: true }, { bookedDates: "apply" });
    expect(r.warnings?.some((w) => w.date === sess[0].date && w.booked === 2)).toBe(true);
    for (const x of people) expect((await booking(x.booking.id)).status).toBe("confirmed");
    const yara = await staffActor("booking_staff");
    await expect(createManualBooking(yara, { sessionId: sess[0].id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" })).rejects.toThrow("period_full");
  });

  it("B4: editing the weekly template asks from which date, lists booked dates, and can leave them unchanged", async () => {
    const { owner, tpl, sess, people } = await bookedTemplate(1);
    const from = sess[0].date;
    const ask = await updateTemplate(owner, tpl.id, { ...tpl, startTime: "14:00", endTime: "16:00", active: true }, { effectiveFrom: from }).catch((e) => e);
    expect(ask.code).toBe("affected_bookings");
    expect(ask.details.needsChoice).toBe(true);
    expect(ask.details.dates).toEqual([{ date: from, startTime: "13:00", endTime: "15:00", count: 1 }]);
    // leave the booked date as it was; every other date from then on changes
    const r = await updateTemplate(owner, tpl.id, { ...tpl, startTime: "14:00", endTime: "16:00", active: true }, { effectiveFrom: from, bookedDates: "keep" });
    expect(r.kept).toBe(1);
    const b = await booking(people[0].booking.id);
    const [same] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, b.sessionId));
    expect(same.date).toBe(from);
    expect(same.startTime).toBe("13:00");
    expect(b.freeChangeUntil).toBeNull();
    forgetSessionsMemo();
    await ensureSessions(cairoDate(), addDays(cairoDate(), 30), [tpl.branchId]);
    const later = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, tpl.branchId), eq(schema.sessions.date, sess[1].date)));
    expect(later.map((s) => s.startTime)).toContain("14:00");
    expect(later.map((s) => s.startTime)).not.toContain("13:00");
    // a later effective date splits the template: dates before it keep the old time
    const { gt } = await import("drizzle-orm");
    const rows = await db.select().from(schema.scheduleTemplates).where(and(eq(schema.scheduleTemplates.branchId, tpl.branchId), eq(schema.scheduleTemplates.weekday, 6), gt(schema.scheduleTemplates.startTime, "00:00")));
    const r2 = await updateTemplate(owner, rows.find((x) => x.startTime === "14:00" && !x.validTo)!.id, { ...tpl, startTime: "15:00", endTime: "17:00", active: true }, { effectiveFrom: sess[2].date, bookedDates: "apply" });
    void r2;
    const split = await db.select().from(schema.scheduleTemplates).where(and(eq(schema.scheduleTemplates.branchId, tpl.branchId), eq(schema.scheduleTemplates.weekday, 6)));
    expect(split.some((x) => x.startTime === "14:00" && x.validTo === addDays(sess[2].date, -1))).toBe(true);
    expect(split.some((x) => x.startTime === "15:00" && x.validFrom === sess[2].date)).toBe(true);
  });

  it("B5: every affected booking is on the Must inform list until someone allowed marks it informed", async () => {
    const { owner, tpl, people } = await bookedTemplate(1);
    await updateTemplate(owner, tpl.id, { ...tpl, startTime: "12:00", endTime: "14:00", active: true }, { bookedDates: "apply" });
    const list = await mustInformList();
    const n = list.find((x) => x.bookingId === people[0].booking.id)!;
    expect(n.kind).toBe("time_changed");
    expect(n.before.startTime.slice(0, 5)).toBe("13:00");
    expect(n.after!.startTime.slice(0, 5)).toBe("12:00");
    expect(n.message).toMatch(/[؀-ۿ]/); // Arabic text with the old and new details
    const doctor = await staffActor("doctor").catch(() => null);
    const finance = await staffActor("accountant").catch(() => null);
    const noPerm = [doctor, finance].find((x) => x && !x.perms.has("bookings.set_call_status"));
    if (noPerm) await expect(markInformed(noPerm, n.id)).rejects.toThrow("forbidden");
    const jana = await staffActor("confirmation_staff");
    expect(jana.perms.has("bookings.set_call_status")).toBe(true);
    await markInformed(jana, n.id);
    expect((await mustInformList()).some((x) => x.id === n.id)).toBe(false);
  });
});

/* ================================================================== */
/* C. Manual transfer limits                                           */
/* ================================================================== */
describe("manual transfer (InstaPay / Vodafone Cash) limits", () => {
  beforeEach(async () => {
    await resetDb();
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "23:59" });
  });
  const hold = async (sessionId: string, p?: Awaited<ReturnType<typeof makePatient>>) => {
    const x = p ?? (await makePatient());
    return { p: x, b: await createPatientHold({ accountId: x.user.id, patientId: x.patient.id, sessionId, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS }) };
  };
  const age = (id: string, minutes: number) => db.execute(sql`update bookings set created_at = created_at - make_interval(mins => ${minutes}), receipt_due_at = receipt_due_at - make_interval(mins => ${minutes}), hold_expires_at = case when receipt_at is null then hold_expires_at - make_interval(mins => ${minutes}) else hold_expires_at end, receipt_at = receipt_at - make_interval(mins => ${minutes}) where id = ${id}`);

  it("the patient has 20 minutes to upload the receipt and reference; then the place is released but the booking kept", async () => {
    expect(DEFAULTS.transfer.receiptWindowMin).toBe(20);
    const s = await makeSession("mohandessin", 72);
    const t0 = Date.now();
    const { p, b } = await hold(s.id);
    expect(b.status).toBe("awaiting_transfer");
    expect(Math.abs(b.holdExpiresAt!.getTime() - (t0 + 20 * 60_000))).toBeLessThan(5_000);
    expect(b.receiptDueAt!.getTime()).toBe(b.holdExpiresAt!.getTime());
    await expect(receiptReceived(p.user.id, b.id)).rejects.toThrow("reference_required");
    // no receipt in time
    await age(b.id, 21);
    await expect(receiptReceived(p.user.id, b.id, "IP-77881")).rejects.toThrow("hold_expired");
    await sweepExpiredHolds();
    const gone = await booking(b.id);
    expect(gone.status).toBe("expired"); // the record is kept
    expect(await pendingTransfers(db, s.id)).toBe(0); // the place is free
    // the money arrives later and a place is still free: staff confirm it (reference and amount required)
    const owner = await staffActor("owner");
    expect(await confirmTransfer(owner.id, b.id, { method: "instapay", reference: "IP-77881", amount: b.price })).toBe("confirmed");
  });

  it("a receipt uploaded in time is under review and keeps its seat however late staff review it; the Owner is alerted", async () => {
    await setSetting("contact", { ...DEFAULTS.contact, open: "00:00", close: "23:59" });
    const s = await makeSession("mohandessin", 72, [1, 0]);
    const { p, b } = await hold(s.id);
    await receiptReceived(p.user.id, b.id, "VF-123456");
    const r = await booking(b.id);
    expect(r.receiptAt).not.toBeNull();
    expect(r.transferRef).toBe("VF-123456");
    expect(displayStatus(r, s.startsAt)).toBe("under_review");
    // many hours later, still not reviewed: never expires, the seat stays taken, the Owner sees an alert
    await age(b.id, 600);
    await sweepExpiredHolds();
    expect((await booking(b.id)).status).toBe("awaiting_transfer");
    const other = await makePatient();
    await expect(createPatientHold({ accountId: other.user.id, patientId: other.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS })).rejects.toThrow("period_full");
    expect((await overdueReviews()).map((x) => x.id)).toContain(b.id);
    // staff confirm with the reference and the amount from the banking app
    const yara = await staffActor("booking_staff");
    await expect(confirmTransfer(yara.id, b.id, { method: "vodafone_cash", reference: "VF-123456" })).rejects.toThrow("amount_required");
    expect(await confirmTransfer(yara.id, b.id, { method: "vodafone_cash", reference: "VF-123456", amount: b.price })).toBe("confirmed");
    expect((await overdueReviews()).map((x) => x.id)).not.toContain(b.id);
  });

  it("at most 3 seats per period may wait for a transfer or review; then transfer is hidden and online payment stays", async () => {
    const s = await makeSession("mohandessin", 72);
    const br = await branch("mohandessin");
    const a = await hold(s.id);
    await receiptReceived(a.p.user.id, a.b.id, "IP-00001"); // under review still counts
    await hold(s.id); await hold(s.id);
    expect(await pendingTransfers(db, s.id)).toBe(3);
    await expect(hold(s.id)).rejects.toThrow("transfer_period_cap");
    const p = await makePatient();
    const methods = await availableMethods({ online: br.isOnline, atCheckout: true, sessionId: s.id, accountId: p.user.id });
    expect(methods.some((m) => m.channel === "manual")).toBe(false);
    expect(methods.some((m) => m.channel === "gateway")).toBe(true);
    const online = await createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    expect(online.status).toBe("pending_payment");
    // another period is unaffected
    const s2 = await makeSession("mohandessin", 96);
    expect((await availableMethods({ online: br.isOnline, atCheckout: true, sessionId: s2.id, accountId: p.user.id })).some((m) => m.channel === "manual")).toBe(true);
    // the Owner switching manual transfer off removes it from the payment step; staff bookings are unaffected
    await db.update(schema.paymentMethods).set({ enabled: false }).where(eq(schema.paymentMethods.channel, "manual"));
    expect((await availableMethods({ online: br.isOnline, atCheckout: true, sessionId: s2.id })).some((m) => m.channel === "manual")).toBe(false);
    const owner = await staffActor("owner");
    const staffMade = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: null, saveAs: "awaiting_transfer" });
    expect(staffMade.status).toBe("awaiting_transfer");
  });

  it("two missed receipt windows switch manual transfer off for the account until someone allowed resets it", async () => {
    const br = await branch("mohandessin");
    const p = await makePatient();
    for (const h of [72, 96]) {
      const s = await makeSession("mohandessin", h);
      const { b } = await hold(s.id, p);
      await age(b.id, 25);
    }
    expect(await transferStrikes(db, p.user.id)).toBe(2);
    const s = await makeSession("mohandessin", 120);
    await expect(hold(s.id, p)).rejects.toThrow("transfer_strikes");
    expect((await availableMethods({ online: br.isOnline, atCheckout: true, sessionId: s.id, accountId: p.user.id })).some((m) => m.channel === "manual")).toBe(false);
    // online payment stays available
    const ok = await createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    expect(ok.status).toBe("pending_payment");
    // only patients.edit can reset it
    const jana = await staffActor("confirmation_staff");
    if (!jana.perms.has("patients.edit")) await expect(resetTransferStrikes(jana, p.user.id)).rejects.toThrow("forbidden");
    const owner = await staffActor("owner");
    await resetTransferStrikes(owner, p.user.id);
    expect(await transferStrikes(db, p.user.id)).toBe(0);
    const s3 = await makeSession("mohandessin", 144);
    expect((await hold(s3.id, p)).b.status).toBe("awaiting_transfer");
  });
});

/* ================================================================== */
/* D. Working days                                                     */
/* ================================================================== */
describe("working days", () => {
  beforeEach(resetDb);
  it("online consultations are seeded on Sunday and Tuesday 20:30–22:30; nothing on Thursday or Friday", async () => {
    const online = await branch("online");
    const active = await db.select().from(schema.scheduleTemplates).where(and(eq(schema.scheduleTemplates.branchId, online.id), eq(schema.scheduleTemplates.active, true)));
    expect(active.map((t) => [t.weekday, t.startTime.slice(0, 5), t.endTime.slice(0, 5)]).sort()).toEqual([[0, "20:30", "22:30"], [2, "20:30", "22:30"]]);
    const all = await db.select().from(schema.scheduleTemplates).where(eq(schema.scheduleTemplates.active, true));
    expect(all.some((t) => t.weekday === 4 || t.weekday === 5)).toBe(false); // the doctor works Saturday to Wednesday
  });
});
