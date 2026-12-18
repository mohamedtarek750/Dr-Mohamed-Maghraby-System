import { beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor, branch, CONSENTS } from "./helpers";
import { addDays, cairoDate, cairoToUtc } from "@/server/lib/time";
import { weekStart } from "@/server/lib/rest-cycle";
import { setSetting, DEFAULTS } from "@/server/services/settings";
import { closedForRest, lockSessions } from "@/server/services/schedule";
import {
  createPatientHold, createManualBooking, rescheduleBooking, cancelByStaff, confirmTransfer, transferStrikes,
} from "@/server/services/bookings";
import { availableMethods } from "@/server/services/payments";
import { addExtraPeriod, closeDate } from "@/server/services/admin";
import { changePeriodForDay, mergePeriods, previewRestCycle, saveRestCycle } from "@/server/services/schedule-changes";

const booking = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];
const actorOf = (a: { id: string; perms: Set<string> }) => ({ id: a.id, isPatient: false, perms: a.perms });
const restSat = () => addDays(weekStart(cairoDate()), 7); // next week is the rest week in these tests
/** A working period in the week after the rest week (a fixed number of hours ahead lands inside the rest week on some weekdays). */
const afterRestWeek = () => makeSession("mohandessin", (cairoToUtc(addDays(restSat(), 8), "13:00").getTime() - Date.now()) / 3600_000);
const spec = () => ({ enabled: true, workingWeeks: 3, restWeeks: 1, anchor: restSat() });

/** A usual (weekly) period on a given date, as if generated from the weekly schedule. */
async function usualOn(date: string, start: string, end: string, cap: [number, number] = [5, 0]) {
  const b = await branch("mohandessin");
  const [t] = await db.insert(schema.scheduleTemplates).values({ branchId: b.id, weekday: new Date(`${date}T12:00:00Z`).getUTCDay(), startTime: start, endTime: end, capacityRegular: cap[0], capacityUrgent: cap[1], active: true }).returning();
  const [s] = await db.insert(schema.sessions).values({ branchId: b.id, date, startTime: start, endTime: end, startsAt: cairoToUtc(date, start), endsAt: cairoToUtc(date, end), capacityRegular: cap[0], capacityUrgent: cap[1], templateId: t.id }).returning();
  return s;
}
const sessionAt = async (date: string, start: string) => (await db.select().from(schema.sessions)
  .where(and(eq(schema.sessions.branchId, (await branch("mohandessin")).id), eq(schema.sessions.date, date), eq(schema.sessions.startTime, start))))[0];

describe("1. a one-day time change or a merge of usual periods does not open a rest week", () => {
  beforeEach(resetDb);

  it("a period changed for one day closes with the rest week; the cycle preview lists its bookings", async () => {
    const owner = await staffActor("owner");
    const R = addDays(restSat(), 1);
    const usual = await usualOn(R, "07:00", "09:00");
    await changePeriodForDay(owner, { branchId: usual.branchId, date: R, sessionId: usual.id, startTime: "08:00", endTime: "10:00", capacityRegular: 5, capacityUrgent: 0 });
    const changed = await sessionAt(R, "08:00");
    const [ex] = await db.select().from(schema.scheduleExceptions).where(eq(schema.scheduleExceptions.id, changed.exceptionId!));
    expect(ex.reason).toBe("day_change");
    const p = await makePatient();
    const b = await createManualBooking(owner, { sessionId: changed.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    // the rest cycle that puts this date in a rest week sees the booking (it used to be skipped)
    expect((await previewRestCycle(spec())).affected.map((x: { id: string }) => x.id)).toEqual([b.id]);
    await expect(saveRestCycle(owner, spec())).rejects.toThrow("affected_bookings");
    // once it is moved away the cycle saves, and the changed period takes no new booking
    await rescheduleBooking(actorOf(owner), b.id, { sessionId: (await afterRestWeek()).id, visitType: "regular", scheduleChange: true });
    await saveRestCycle(owner, spec());
    expect(await closedForRest(db, changed)).toBe(true);
    const q = await makePatient();
    await expect(createPatientHold({ accountId: q.user.id, patientId: q.patient.id, sessionId: changed.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS })).rejects.toThrow("period_full");
  });

  it("a one-off period added for a rest day still opens it after its time is changed for that day", async () => {
    const owner = await staffActor("owner");
    const R = addDays(restSat(), 2);
    await saveRestCycle(owner, spec());
    const br = await branch("mohandessin");
    await addExtraPeriod(owner, { branchId: br.id, date: R, startTime: "16:00", endTime: "18:00", capacityRegular: 3, capacityUrgent: 0 });
    const extra = await sessionAt(R, "16:00");
    await changePeriodForDay(owner, { branchId: br.id, date: R, sessionId: extra.id, startTime: "17:00", endTime: "19:00", capacityRegular: 3, capacityUrgent: 0 });
    const moved = await sessionAt(R, "17:00");
    const [ex] = await db.select().from(schema.scheduleExceptions).where(eq(schema.scheduleExceptions.id, moved.exceptionId!));
    expect(ex.reason).toBe("day_change_extra");
    expect(await closedForRest(db, moved)).toBe(false);
    const p = await makePatient();
    const ok = await createManualBooking(owner, { sessionId: moved.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    expect((await booking(ok.id)).status).toBe("confirmed");
  });

  it("bookings in a merge of usual periods are caught by a rest cycle that covers the date", async () => {
    const owner = await staffActor("owner");
    const R = addDays(restSat(), 3);
    const a = await usualOn(R, "06:00", "07:00"), b = await usualOn(R, "07:00", "08:00");
    await mergePeriods(owner, { branchId: a.branchId, date: R, sessionIds: [a.id, b.id], startTime: "06:00", endTime: "08:00", capacityRegular: 8, capacityUrgent: 0 });
    const merged = await sessionAt(R, "06:00");
    const x = await createManualBooking(owner, { sessionId: merged.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    expect((await previewRestCycle(spec())).affected.map((y: { id: string }) => y.id)).toEqual([x.id]);
  });
});

describe("2. no 'a place opened' email when staff clear a period for a schedule change", () => {
  beforeEach(resetDb);

  it("moving or cancelling for a schedule change tells nobody; a normal cancel still does", async () => {
    const { joinWaitlist } = await import("@/server/services/waitlist");
    const owner = await staffActor("owner");
    const s = await makeSession("mohandessin", 72, [2, 0]);
    const other = await makeSession("mohandessin", 96);
    const book = async () => createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    const b1 = await book(), b2 = await book();
    await joinWaitlist(s.id, "wait@test.local", null, "1.1.1.1");
    const told = async () => (await db.select().from(schema.emailOutbox)).filter((m) => m.to === "wait@test.local").length;
    await rescheduleBooking(actorOf(owner), b1.id, { sessionId: other.id, visitType: "regular", scheduleChange: true });
    await cancelByStaff(owner, b2.id, "schedule_change", true, undefined, { scheduleChange: true });
    expect(await told()).toBe(0);
    // the day is then closed: still nobody is told
    await closeDate(owner, { branchId: s.branchId, date: s.date });
    expect(await told()).toBe(0);
    // an ordinary cancel in another period still tells the people waiting for it
    const t = await makeSession("mohandessin", 120, [1, 0]);
    const b3 = await createManualBooking(owner, { sessionId: t.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await joinWaitlist(t.id, "wait@test.local", null, "1.1.1.1");
    await cancelByStaff(owner, b3.id, "patient asked");
    expect(await told()).toBe(1);
  });
});

describe("3–4. manual transfer receipt window", () => {
  beforeEach(async () => {
    await resetDb();
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "23:59" });
  });
  const hold = async (sessionId: string, p: Awaited<ReturnType<typeof makePatient>>) =>
    createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS });
  // an hour goes by for this booking: its receipt window (20 minutes) has ended. Both times move back together, as on a
  // real clock, so a receipt that came before the end of the window still comes before it
  const hourLater = (id: string) => db.execute(sql`update bookings set receipt_due_at = receipt_due_at - interval '1 hour', receipt_at = receipt_at - interval '1 hour' where id = ${id}`);

  it("staff confirming the money before the receipt window ends is never a missed window", async () => {
    const owner = await staffActor("owner");
    const p = await makePatient();
    const b = await hold((await makeSession("mohandessin", 72)).id, p);
    expect(await confirmTransfer(owner.id, b.id, { method: "instapay", reference: "IP-55555", amount: b.price })).toBe("confirmed");
    await hourLater(b.id);
    expect(await transferStrikes(db, p.user.id)).toBe(0);
    // a window that really ran out still counts
    const c = await hold((await makeSession("mohandessin", 96)).id, p);
    await hourLater(c.id);
    expect(await transferStrikes(db, p.user.id)).toBe(1);
  });

  it("transfer is not offered when booking closes before the full receipt window would end", async () => {
    const policy = DEFAULTS.policy;
    const br = await branch("mohandessin");
    const p = await makePatient();
    // booking closes in about 10 minutes, the window is 20
    const near = await makeSession("mohandessin", (policy.closeBeforeMin + 10) / 60);
    await expect(hold(near.id, p)).rejects.toThrow("transfer_too_late");
    expect((await availableMethods({ online: br.isOnline, atCheckout: true, sessionId: near.id, accountId: p.user.id })).some((m) => m.channel === "manual")).toBe(false);
    // online payment stays available for it
    const ok = await createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: near.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    expect(ok.status).toBe("pending_payment");
  });
});

describe("5. schedule changes lock the periods they touch", () => {
  beforeEach(resetDb);

  it("a booking that lands while a day is being closed stops the close instead of being left in a closed day", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession("mohandessin", 72);
    const p = await makePatient();
    // another request holds the period's lock and books into it; the close waits for it and then sees the booking
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => { locked = r; });
    const other = db.transaction(async (tx) => {
      await lockSessions(tx, [s.id]);
      locked();
      await gate;
      await tx.insert(schema.bookings).values({ code: `T${Date.now()}`, sessionId: s.id, visitType: "regular", patientId: p.patient.id, status: "confirmed", price: 500, source: "staff" } as never);
    });
    await isLocked;
    const closing = closeDate(owner, { branchId: s.branchId, date: s.date }).catch((e) => e);
    await new Promise((r) => setTimeout(r, 200));
    release();
    await other;
    expect((await closing).code).toBe("affected_bookings");
    expect((await db.select().from(schema.scheduleExceptions).where(and(eq(schema.scheduleExceptions.date, s.date), eq(schema.scheduleExceptions.kind, "closed")))).length).toBe(0);
  });
});

describe("6. a transfer amount different from what is owed", () => {
  beforeEach(async () => {
    await resetDb();
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "23:59" });
  });

  it("needs the permission, then an explicit confirmation; the team is alerted and extra money is to be returned", async () => {
    const owner = await staffActor("owner");
    const p = await makePatient();
    const b = await createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: (await makeSession("mohandessin", 72)).id, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS });
    const more = b.price + 100;
    await expect(confirmTransfer(owner.id, b.id, { method: "instapay", reference: "IP-12345", amount: more })).rejects.toThrow("forbidden_override_amount");
    await expect(confirmTransfer(owner.id, b.id, { method: "instapay", reference: "IP-12345", amount: more }, { mayOverride: true })).rejects.toThrow("transfer_amount_differs");
    expect(await confirmTransfer(owner.id, b.id, { method: "instapay", reference: "IP-12345", amount: more, acceptDifferent: true }, { mayOverride: true })).toBe("confirmed");
    const alerts = await db.select().from(schema.staffAlerts).where(eq(schema.staffAlerts.bookingId, b.id));
    expect(alerts.map((a) => a.kind)).toContain("transfer_amount_differs");
    const refunds = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id));
    expect(refunds.map((r) => [r.amount, r.reason])).toEqual([[100, "transfer_more_than_price"]]);
  });

  it("less than owed confirms the booking with the rest still owed and an alert", async () => {
    const owner = await staffActor("owner");
    const p = await makePatient();
    const b = await createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: (await makeSession("mohandessin", 72)).id, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS });
    expect(await confirmTransfer(owner.id, b.id, { method: "instapay", reference: "IP-12345", amount: b.price - 100, acceptDifferent: true }, { mayOverride: true })).toBe("confirmed");
    const r = await booking(b.id);
    expect(r.price - r.amountPaid).toBe(100);
    expect((await db.select().from(schema.staffAlerts).where(eq(schema.staffAlerts.bookingId, b.id))).map((a) => a.kind)).toContain("transfer_amount_differs");
  });
});
