import { beforeEach, describe, expect, it } from "vitest";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, CONSENTS } from "./helpers";
import { eq } from "drizzle-orm";
import { createPatientHold } from "@/server/services/bookings";
import { setSetting, DEFAULTS } from "@/server/services/settings";
import { clinicDay } from "@/server/services/staff-views";

describe("booking family members into the same period", () => {
  beforeEach(resetDb);

  it("each family member may hold one unpaid transfer, up to three per account; the same person only one", async () => {
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "23:59" });
    const s = await makeSession("mohandessin", 100, [13, 2]);
    const { user, patient } = await makePatient();
    // relatives share the parent's phone number and device
    const kin = await db.insert(schema.patientProfiles).values([1, 2, 3].map((i) => ({ accountId: user.id, fullName: `Child Number ${i}`, age: 10 + i, phone: patient.phone }))).returning();
    const hold = (patientId: string, sessionId = s.id) => createPatientHold({ accountId: user.id, patientId, sessionId, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS, deviceId: "family-phone" });
    await hold(patient.id);
    const other = await makeSession("mohandessin", 130, [13, 2]);
    await expect(hold(patient.id, other.id)).rejects.toThrow("too_many_holds"); // same person: still one at a time
    await hold(kin[0].id);
    await hold(kin[1].id);
    await expect(hold(kin[2].id)).rejects.toThrow("too_many_holds"); // three per account
    // another account on the same device is still limited
    const stranger = await makePatient();
    await expect(createPatientHold({ accountId: stranger.user.id, patientId: stranger.patient.id, sessionId: s.id, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS, deviceId: "family-phone" })).rejects.toThrow("too_many_holds");
  });

  it("a new card checkout for one person leaves the other person's checkout alone", async () => {
    const s = await makeSession("mohandessin", 100, [13, 2]);
    const { user, patient } = await makePatient();
    const [kid] = await db.insert(schema.patientProfiles).values({ accountId: user.id, fullName: "Child Of Parent", age: 9, phone: patient.phone }).returning();
    const card = (patientId: string) => createPatientHold({ accountId: user.id, patientId, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    const a = await card(patient.id);
    await card(kid.id);
    const [still] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, a.id));
    expect(still.status).toBe("pending_payment");
  });

  it("the clinic-day screen names who came together and lists them one after another", async () => {
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "23:59" });
    const s = await makeSession("mohandessin", 100, [13, 2]);
    const { user, patient } = await makePatient();
    const [kid] = await db.insert(schema.patientProfiles).values({ accountId: user.id, fullName: "Zeyad Patient Test", age: 9, phone: patient.phone }).returning();
    const lone = await makePatient();
    await db.update(schema.patientProfiles).set({ fullName: "Mona Alone Here" }).where(eq(schema.patientProfiles.id, lone.patient.id));
    for (const [acc, pid] of [[user.id, patient.id], [user.id, kid.id], [lone.user.id, lone.patient.id]]) {
      const b = await createPatientHold({ accountId: acc, patientId: pid, sessionId: s.id, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS });
      await db.update(schema.bookings).set({ status: "confirmed", amountPaid: b.price, holdExpiresAt: null }).where(eq(schema.bookings.id, b.id));
    }
    const day = await clinicDay(s.date);
    const list = day.find((p) => p.id === s.id)!.patients;
    expect(list).toHaveLength(3);
    const parent = list.find((v) => v.patientId === patient.id)!;
    expect(parent.with).toEqual(["Zeyad Patient Test"]);
    expect(list.find((v) => v.patientId === lone.patient.id)!.with).toEqual([]);
    // the two family members sit next to each other
    const i = list.findIndex((v) => v.patientId === patient.id), j = list.findIndex((v) => v.patientId === kid.id);
    expect(Math.abs(i - j)).toBe(1);
    expect(list.every((v) => (v as { account?: unknown }).account == null)).toBe(true);
  });
});
