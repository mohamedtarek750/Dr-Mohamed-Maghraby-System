import { beforeEach, describe, expect, it } from "vitest";
import { and, asc, eq, gt } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, staffActor, branch } from "./helpers";
import { addDays, cairoDate } from "@/server/lib/time";
import { REST_CYCLE_DEFAULT } from "@/server/lib/rest-cycle";
import { setSetting } from "@/server/services/settings";
import { ensureSessions, forgetSessionsMemo } from "@/server/services/schedule";
import { createManualBooking, rescheduleBooking, cancelByPatient } from "@/server/services/bookings";
import { addExtraPeriod, removeException } from "@/server/services/admin";
import { mergePeriods, mustInformList, updateTemplate } from "@/server/services/schedule-changes";

const booking = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];
const sessionsOn = async (branchId: string, date: string) =>
  db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, branchId), eq(schema.sessions.date, date), eq(schema.sessions.status, "open"))).orderBy(asc(schema.sessions.startTime));

/** Mohandessin on Saturdays: 13:00–15:00 and 18:00–20:00. Returns the first Saturday more than a day away and the next one. */
async function saturday() {
  await setSetting("restCycle", { ...REST_CYCLE_DEFAULT, enabled: false });
  const owner = await staffActor("owner");
  const br = await branch("mohandessin");
  forgetSessionsMemo();
  await ensureSessions(cairoDate(), addDays(cairoDate(), 30), [br.id]);
  const [first] = await db.select().from(schema.sessions)
    .where(and(eq(schema.sessions.branchId, br.id), eq(schema.sessions.startTime, "13:00"), gt(schema.sessions.startsAt, new Date(Date.now() + 24 * 3600_000))))
    .orderBy(asc(schema.sessions.startsAt));
  const date = first.date;
  const day = await sessionsOn(br.id, date);
  expect(day.map((s) => s.startTime)).toEqual(["13:00", "18:00"]);
  return { owner, br, date, early: day[0], late: day[1] };
}

async function book(owner: { id: string; perms: Set<string> }, sessionId: string, visitType: "regular" | "urgent" = "regular") {
  const p = await makePatient();
  const b = await createManualBooking(owner, { sessionId, visitType, patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
  await db.update(schema.bookings).set({ accountId: p.user.id }).where(eq(schema.bookings.id, b.id));
  return { ...p, booking: b };
}

describe("joining a day's periods into one", () => {
  beforeEach(resetDb);

  it("moves everybody from both periods into 15:00–18:00, tells each of them, and keeps the old periods away on that date only", async () => {
    const { owner, br, date, early, late } = await saturday();
    const a = await book(owner, early.id), b = await book(owner, early.id);
    const c = await book(owner, late.id, "urgent");
    // a patient holding a place while the transfer is checked moves too
    const d = await book(owner, late.id);
    await db.update(schema.bookings).set({ status: "awaiting_transfer", holdExpiresAt: new Date(Date.now() + 3600_000) }).where(eq(schema.bookings.id, d.booking.id));
    const alertsBefore = (await db.select().from(schema.staffAlerts)).length;

    const r = await mergePeriods(owner, { branchId: br.id, date, sessionIds: [early.id, late.id], startTime: "15:00", endTime: "18:00", capacityRegular: 20, capacityUrgent: 2 });
    expect(r.moved).toBe(4);

    const [target] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, r.sessionId));
    expect([target.startTime, target.endTime, target.capacityRegular, target.capacityUrgent, target.status]).toEqual(["15:00", "18:00", 20, 2, "open"]);
    expect(target.exceptionId).not.toBeNull();
    for (const x of [a, b, c, d]) {
      const now = await booking(x.booking.id);
      expect(now.sessionId).toBe(target.id);
      expect(now.callStatus).toBe("not_called");
      expect(now.freeChangeUntil!.getTime()).toBe(target.startsAt.getTime());
    }
    expect((await booking(d.booking.id)).status).toBe("awaiting_transfer");
    expect((await booking(c.booking.id)).visitType).toBe("urgent");

    // every patient is on the Must inform list with the old and the new time
    const list = await mustInformList();
    const of = (id: string) => list.find((n) => n.bookingId === id)!;
    expect(of(a.booking.id).before.startTime).toBe("13:00");
    expect(of(c.booking.id).before.startTime).toBe("18:00");
    expect(of(a.booking.id).after!.startTime).toBe("15:00");
    expect(of(a.booking.id).message).toContain("نقله مرة واحدة مجانًا");
    // an e-mail per patient and an alert for staff
    const mails = await db.select().from(schema.emailOutbox);
    expect(mails.filter((m) => [a, b, c, d].some((x) => m.to === x.user.email)).length).toBeGreaterThanOrEqual(4);
    expect((await db.select().from(schema.staffAlerts)).length).toBe(alertsBefore + 1);

    // only the merged period is held that day, even after the periods are generated again
    forgetSessionsMemo();
    await ensureSessions(cairoDate(), addDays(cairoDate(), 30), [br.id]);
    expect((await sessionsOn(br.id, date)).map((s) => `${s.startTime}-${s.endTime}`)).toEqual(["15:00-18:00"]);
    // the following Saturday is untouched
    expect((await sessionsOn(br.id, addDays(date, 7))).map((s) => s.startTime)).toEqual(["13:00", "18:00"]);

    // a patient may move once for free (outside the usual limits); a full-refund cancel goes through WhatsApp
    const next = (await sessionsOn(br.id, addDays(date, 7)))[0];
    const moved = await rescheduleBooking({ id: a.user.id, isPatient: true, perms: new Set() }, a.booking.id, { sessionId: next.id, visitType: "regular" });
    expect(moved.kind).toBe("moved");
    expect((await booking(a.booking.id)).rescheduleCount).toBe(0);
    await expect(cancelByPatient(b.user.id, b.booking.id)).rejects.toThrow("contact_clinic_to_cancel");
  });

  it("a merged period that starts with the first one keeps that row, and the weekly schedule edited later does not bring the old period back", async () => {
    const { owner, br, date, early, late } = await saturday();
    const a = await book(owner, late.id);
    const r = await mergePeriods(owner, { branchId: br.id, date, sessionIds: [early.id, late.id], startTime: "13:00", endTime: "20:00", capacityRegular: 26, capacityUrgent: 4 });
    expect(r.sessionId).toBe(early.id);
    expect((await booking(a.booking.id)).sessionId).toBe(early.id);
    expect((await sessionsOn(br.id, date)).map((s) => `${s.startTime}-${s.endTime}`)).toEqual(["13:00-20:00"]);

    // the 18:00 weekly period is edited from an earlier date: the merged date still does not get it back
    const [tpl] = await db.select().from(schema.scheduleTemplates).where(and(eq(schema.scheduleTemplates.branchId, br.id), eq(schema.scheduleTemplates.weekday, 6), eq(schema.scheduleTemplates.startTime, "18:00")));
    await updateTemplate(owner, tpl.id, { ...tpl, capacityRegular: 10, active: true }, { effectiveFrom: addDays(date, -1) });
    forgetSessionsMemo();
    await ensureSessions(cairoDate(), addDays(cairoDate(), 30), [br.id]);
    expect((await sessionsOn(br.id, date)).map((s) => `${s.startTime}-${s.endTime}`)).toEqual(["13:00-20:00"]);

    // undoing the "not held" entry is refused while the merged period covers that time
    const removed = await db.select().from(schema.scheduleExceptions).where(and(eq(schema.scheduleExceptions.branchId, br.id), eq(schema.scheduleExceptions.date, date), eq(schema.scheduleExceptions.kind, "removed")));
    expect(removed.map((e) => e.startTime).sort()).toEqual(["13:00", "18:00"]);
    await expect(removeException(owner, removed.find((e) => e.startTime === "18:00")!.id)).rejects.toThrow("period_overlap");
    // and the merged period cannot be removed while patients are booked in it
    const [merged] = await db.select().from(schema.scheduleExceptions).where(and(eq(schema.scheduleExceptions.branchId, br.id), eq(schema.scheduleExceptions.date, date), eq(schema.scheduleExceptions.kind, "extra")));
    expect(merged.reason).toBe("merged");
    await expect(removeException(owner, merged.id)).rejects.toThrow("affected_bookings");
  });

  it("is refused without the permission, with too few places, with one period, or when the new time runs into another period", async () => {
    const { owner, br, date, early, late } = await saturday();
    await book(owner, early.id); await book(owner, early.id); await book(owner, late.id, "urgent");
    const base = { branchId: br.id, date, sessionIds: [early.id, late.id], startTime: "15:00", endTime: "18:00", capacityRegular: 13, capacityUrgent: 2 };

    const yara = await staffActor("booking_staff");
    if (!yara.perms.has("schedule.manage_exceptions")) await expect(mergePeriods(yara, base)).rejects.toThrow("forbidden");

    const short = await mergePeriods(owner, { ...base, capacityRegular: 1 }).catch((e) => e);
    expect(short.code).toBe("merge_capacity_short");
    expect(short.details).toEqual({ regular: 2, urgent: 1 });
    await expect(mergePeriods(owner, { ...base, capacityUrgent: 0 })).rejects.toThrow("merge_capacity_short");
    await expect(mergePeriods(owner, { ...base, sessionIds: [early.id] })).rejects.toThrow("merge_needs_two");
    await expect(mergePeriods(owner, { ...base, endTime: "14:00" })).rejects.toThrow("invalid_input");

    await addExtraPeriod(owner, { branchId: br.id, date, startTime: "20:00", endTime: "22:00", capacityRegular: 5, capacityUrgent: 0 });
    const clash = await mergePeriods(owner, { ...base, endTime: "20:30" }).catch((e) => e);
    expect(clash.code).toBe("period_overlap");

    // nothing changed by any refusal
    expect((await sessionsOn(br.id, date)).map((s) => s.startTime)).toEqual(["13:00", "18:00", "20:00"]);
    expect(await mustInformList()).toEqual([]);
  });
});
