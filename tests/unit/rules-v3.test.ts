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
    const b = await createManualBooking(yara, { sessionId: now.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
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
