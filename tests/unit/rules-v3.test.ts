import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { createManualBooking, cancelByStaff, rescheduleBooking, setNoShow, displayStatus } from "@/server/services/bookings";
import { possibleMatches, mergeIntoAccount } from "@/server/services/patients";

describe("rules v3", () => {
  beforeEach(resetDb);

  it("a past appointment cannot be cancelled but booking staff can move it", async () => {
    const yara = await staffActor("booking_staff");
    const past = await makeSession("mohandessin", -1);
    const next = await makeSession("mohandessin", 72);
    const { patient } = await makePatient();
    const b = await createManualBooking(yara, { sessionId: past.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await expect(cancelByStaff(yara, b.id, "no show")).rejects.toThrow("booking_locked");
    const r = await rescheduleBooking({ ...yara, isPatient: false }, b.id, { sessionId: next.id, visitType: "regular", reason: "did not come" });
    expect(r.kind).toBe("moved");
    const mails = await db.select().from(schema.emailOutbox);
    expect(mails.some((m) => m.subject.includes("تم تغيير موعدك"))).toBe(true);
  });

  it("booking staff merge a staff-created record into the patient's account", async () => {
    const yara = await staffActor("booking_staff");
    const { user, patient } = await makePatient();
    const [walkIn] = await db.insert(schema.patientProfiles).values({ fullName: "Walk in", phone: patient.phone }).returning();
    const s = await makeSession();
    const b = await createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: walkIn.id, payment: { method: "cash" }, saveAs: "confirmed" });
    const m = (await possibleMatches()).find((x) => x.profile_id === walkIn.id)!;
    expect(m.account_profile_id).toBe(patient.id);
    await mergeIntoAccount(yara, walkIn.id, user.id);
    const [moved] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, b.id));
    expect(moved).toMatchObject({ patientId: patient.id, accountId: user.id });
    expect(await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.id, walkIn.id))).toHaveLength(0);
  });
});

describe("no bookings in the past", () => {
  beforeEach(resetDb);
  it("staff cannot book or move into a period that is over", async () => {
    const owner = await staffActor("owner");
    const old = await makeSession("mohandessin", -72);
    const next = await makeSession("mohandessin", 72);
    const { patient } = await makePatient();
    await expect(createManualBooking(owner, { sessionId: old.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" })).rejects.toThrow("period_closed");
    const b = await createManualBooking(owner, { sessionId: next.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await expect(rescheduleBooking({ ...owner, isPatient: false }, b.id, { sessionId: old.id, visitType: "regular", reason: "x" })).rejects.toThrow("period_closed");
  });
});

describe("did not come", () => {
  beforeEach(resetDb);
  it("marks a started booking, shows it and clears it when moved", async () => {
    const yara = await staffActor("booking_staff");
    const jana = await staffActor("confirmation_staff");
    const now = await makeSession("mohandessin", -1);
    const later = await makeSession("mohandessin", 2);
    const next = await makeSession("mohandessin", 72);
    const { patient } = await makePatient();
    const f = await createManualBooking(yara, { sessionId: later.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await expect(setNoShow(yara, f.id, true)).rejects.toThrow("not_started_yet");
    const b = await createManualBooking(yara, { sessionId: now.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed", allowSameDay: true });
    await expect(setNoShow(jana, b.id, true)).rejects.toThrow("forbidden");
    await setNoShow(yara, b.id, true);
    let [row] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, b.id));
    expect(displayStatus(row, now.startsAt)).toBe("no_show");
    await rescheduleBooking({ ...yara, isPatient: false }, b.id, { sessionId: next.id, visitType: "regular", reason: "did not come" });
    [row] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, b.id));
    expect(row.noShowAt).toBeNull();
  });
});

describe("automatic follow-up", () => {
  beforeEach(resetDb);
  it("a patient who already came is booked as follow-up", async () => {
    const yara = await staffActor("booking_staff");
    const { patient } = await makePatient();
    const first = await createManualBooking(yara, { sessionId: (await makeSession("mohandessin", 72)).id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    expect(first.isFollowUp).toBe(false);
    await createManualBooking(yara, { sessionId: (await makeSession("mohandessin", -1)).id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    const again = await createManualBooking(yara, { sessionId: (await makeSession("mohandessin", 96)).id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    expect(again.isFollowUp).toBe(true);
  });
});

describe("waitlist, no-show count and morning digest", () => {
  beforeEach(resetDb);
  it("waiting patients get one email when a seat frees up", async () => {
    const { joinWaitlist, notifyWaitlist } = await import("@/server/services/waitlist");
    const owner = await staffActor("owner");
    const s = await makeSession("mohandessin", 72, [1, 0]);
    const { patient } = await makePatient();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await joinWaitlist(s.id, "Wait@Test.local", null, "1.1.1.1");
    expect(await notifyWaitlist(s.id)).toBe(0); // still full
    await cancelByStaff(owner, b.id, "patient asked");
    const mails = await db.select().from(schema.emailOutbox);
    expect(mails.filter((m) => m.to === "wait@test.local")).toHaveLength(1);
    expect(await notifyWaitlist(s.id)).toBe(0); // told only once
  });
  it("counts no-shows and sends the doctor a morning summary", async () => {
    const { noShowCount } = await import("@/server/services/bookings");
    const { sendMorningDigest } = await import("@/server/services/digest");
    const yara = await staffActor("booking_staff");
    const owner = await staffActor("owner");
    await db.update(schema.users).set({ active: true }).where(eq(schema.users.id, owner.id));
    const s = await makeSession("mohandessin", -1);
    const { patient } = await makePatient();
    const b = await createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await setNoShow(yara, b.id, true);
    expect(await noShowCount(db, patient.id)).toBe(1);
    expect(await sendMorningDigest(s.date)).toBeGreaterThan(0);
    const mails = await db.select().from(schema.emailOutbox);
    expect(mails.some((m) => m.subject.startsWith("ملخص اليوم"))).toBe(true);
  });
});

describe("round 4: receipt hold, closing a booked day, attendance", () => {
  beforeEach(resetDb);
  it("a screenshot inside the hold keeps the place until Yara decides", async () => {
    const { createPatientHold, receiptReceived, sweepExpiredHolds } = await import("@/server/services/bookings");
    const { setSetting, DEFAULTS } = await import("@/server/services/settings");
    const { CONSENTS } = await import("./helpers");
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "23:59" });
    const s = await makeSession("mohandessin", 100);
    const p = await makePatient();
    const h = await createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: s.id, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS });
    const id = (h as { booking?: { id: string }; id?: string }).booking?.id ?? (h as { id: string }).id;
    await receiptReceived(null, id);
    const [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, id));
    expect(b.holdExpiresAt!.getTime()).toBe(s.startsAt.getTime());
    await sweepExpiredHolds();
    const [still] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, id));
    expect(still.status).toBe("awaiting_transfer");
  });
  it("closing a booked day asks first, then emails patients who can move for free", async () => {
    const { closeDate, attendanceFor } = await import("@/server/services/admin");
    const owner = await staffActor("owner");
    const s = await makeSession("mohandessin", 100);
    const next = await makeSession("mohandessin", 200);
    const p = await makePatient();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await expect(closeDate(owner, { branchId: s.branchId, date: s.date })).rejects.toThrow("affected_bookings");
    const r = await closeDate(owner, { branchId: s.branchId, date: s.date, withBookings: true });
    expect(r.affected).toBe(1);
    const [cs] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, s.id));
    expect(cs.status).toBe("cancelled");
    // patient moves for free, not counted against the limit
    await db.update(schema.bookings).set({ rescheduleCount: 2 }).where(eq(schema.bookings.id, b.id));
    const m = await rescheduleBooking({ id: p.user.id, isPatient: true, perms: new Set() }, b.id, { sessionId: next.id, visitType: "regular" });
    expect(m.kind).toBe("moved");
    expect(await attendanceFor(next.date)).toHaveLength(1);
  });
});

describe("patient file number", () => {
  beforeEach(resetDb);
  it("each patient gets a sequential file number that can be searched", async () => {
    const { searchPatients } = await import("@/server/services/patients");
    const a = await makePatient(); const b = await makePatient();
    expect(b.patient.fileNo).toBeGreaterThan(a.patient.fileNo);
    const found = await searchPatients(`P-${String(b.patient.fileNo).padStart(5, "0")}`);
    expect(found.map((x) => x.id)).toEqual([b.patient.id]);
  });
});

describe("gap fixes: unpaid transfer limits and same-day duplicates", () => {
  it("limits unpaid transfer holds per device and blocks a second booking the same day", async () => {
    const { createPatientHold: hold, createManualBooking: manual } = await import("@/server/services/bookings");
    const { makePatient: mk, makeSession: ms, staffActor: sa, CONSENTS: C } = await import("./helpers");
    const { setSetting: ss, DEFAULTS: D } = await import("@/server/services/settings");
    await ss("transfer", { ...D.transfer, windowOpen: "00:00", windowClose: "23:59" });
    const s = await ms("mohandessin", 100, [13, 2]);
    const tr = (p: { user: { id: string }; patient: { id: string } }, deviceId: string) => hold({ accountId: p.user.id, patientId: p.patient.id, sessionId: s.id, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: C, deviceId } as never);
    const a = await mk(); await tr(a, "dev2");
    const q = await mk();
    await expect(tr(q, "dev2")).rejects.toThrow("too_many_holds");
    await expect(tr(a, "dev3")).rejects.toThrow();
    const owner = await sa("owner");
    const b = await mk();
    await manual(owner, { sessionId: s.id, visitType: "regular", patientId: b.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await expect(manual(owner, { sessionId: s.id, visitType: "regular", patientId: b.patient.id, payment: { method: "cash" }, saveAs: "confirmed" })).rejects.toThrow("already_booked_that_day");
    await manual(owner, { sessionId: s.id, visitType: "regular", patientId: b.patient.id, payment: { method: "cash" }, saveAs: "confirmed", allowSameDay: true });
  });
});

describe("online rules and emergencies", () => {
  it("patients cannot book emergencies on the site; online prices are settings", async () => {
    const { createPatientHold: hold, createManualBooking: manual } = await import("@/server/services/bookings");
    const { makePatient: mk, makeSession: ms, staffActor: sa, CONSENTS: C } = await import("./helpers");
    const { getSetting: gs } = await import("@/server/services/settings");
    expect((await gs("onlinePricing")).urgentForeignAbroad).toBe(11000);
    const s = await ms("mohandessin", 100, [1, 0]);
    const p = await mk();
    await expect(hold({ accountId: p.user.id, patientId: p.patient.id, sessionId: s.id, visitType: "emergency", holdKind: "online", isFollowUp: false, consents: C } as never)).rejects.toThrow("emergency_by_phone");
    const yara = await sa("booking_staff");
    const a = await mk();
    await manual(yara, { sessionId: s.id, visitType: "regular", patientId: a.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    // an emergency is never attached to a normal period (staff record it with its own day and time)
    await expect(manual(yara, { sessionId: s.id, visitType: "emergency", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" })).rejects.toThrow("invalid_input");
  });
});

describe("online same-day cut-off, emergencies and phone consultations", () => {
  it("after the cut-off today's free online places are urgent only", async () => {
    const { effectiveCapacity: ec } = await import("@/server/services/schedule");
    const s = { startsAt: new Date(Date.now() + 5 * 3600_000), capacityRegular: 1, capacityUrgent: 1 };
    expect(ec(s, 0, 0, new Date(), { from: new Date(Date.now() - 60_000), takenRegular: 0 })).toMatchObject({ regular: 0, urgent: 2 });
    expect(ec(s, 0, 0, new Date(), { from: new Date(Date.now() + 60_000), takenRegular: 0 })).toMatchObject({ regular: 1, urgent: 1 });
  });

  it("booking staff record an emergency at any time with no place limit and the agreed amount", async () => {
    const { createManualBooking: manual, emergencySession } = await import("@/server/services/bookings");
    const { sessionsWithCounts } = await import("@/server/services/schedule");
    const { makePatient: mk, staffActor: sa, branch: br } = await import("./helpers");
    const yara = await sa("booking_staff");
    const b = await br("mohandessin");
    const { cairoDate } = await import("@/server/lib/time");
    const day = cairoDate();
    const sid = await emergencySession(b.id, day);
    expect(await emergencySession(b.id, day)).toBe(sid);
    const p = await mk();
    const e = await manual(yara, { sessionId: sid, visitType: "emergency", emergencyTime: "03:15", patientId: p.patient.id, payment: { method: "instapay", amount: 4000 }, saveAs: "confirmed" });
    expect(e).toMatchObject({ price: 4000, amountPaid: 4000, appointmentTime: "03:15", status: "confirmed" });
    const q = await mk();
    await manual(yara, { sessionId: sid, visitType: "emergency", emergencyTime: "03:20", patientId: q.patient.id, payment: { method: "cash", amount: 5000 }, saveAs: "confirmed" });
    // the holder row never shows up as a period
    expect((await sessionsWithCounts({ from: day, to: day })).some((x) => x.id === sid)).toBe(false);
  });
});
