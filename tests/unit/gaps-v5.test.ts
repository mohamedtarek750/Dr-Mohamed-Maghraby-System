import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { createManualBooking, cancelByStaff, recordRefundReturned, onlineQuote } from "@/server/services/bookings";
import { branchAvailability } from "@/server/services/schedule";

beforeEach(resetDb);

describe("manual refunds by staff", () => {
  it("cancelling a paid booking records the money returned in one step", async () => {
    const yara = await staffActor("booking_staff");
    const owner = await staffActor("owner");
    const s = await makeSession();
    const p = await makePatient();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await cancelByStaff(yara, b.id, "patient asked", false, { amount: 1500, method: "instapay", reference: "T1" });
    const [after] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, b.id));
    expect(after.status).toBe("refunded");
    const refs = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id));
    expect(refs.map((r) => [r.amount, r.status])).toEqual([[1500, "sent"]]);
    const b2 = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await expect(cancelByStaff(yara, b2.id, "x", false, { amount: 99999, method: "cash" })).rejects.toThrow("invalid_amount");
  });

  it("a pending refund can be marked as sent by booking staff", async () => {
    const yara = await staffActor("booking_staff");
    const owner = await staffActor("owner");
    const s = await makeSession();
    const p = await makePatient();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await cancelByStaff(owner, b.id, "clinic");
    const [r] = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id));
    await recordRefundReturned(yara, r.id, { amount: r.amount, method: "cash" });
    const [after] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, b.id));
    expect(after.status).toBe("refunded");
  });
});

describe("online places follow residence", () => {
  it("manual online bookings use the residence price; availability is per group", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession("online", 240, [1, 1]); // more than a week away: normal prices
    await expect(createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" })).rejects.toThrow("residence_required");
    const abroad = await createManualBooking(owner, { sessionId: s.id, visitType: "urgent", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed", residenceCountry: "AE", nationality: "EG" });
    expect(abroad.price).toBe(5000);
    // the shared place is gone: an Egypt resident still has the regular place, someone abroad has nothing
    expect(await onlineQuote(s.id, "EG", "EG")).toMatchObject({ available: true, visitType: "regular", price: 3000 });
    expect((await onlineQuote(s.id, "DE", "DE")).available).toBe(false);
    const forAbroad = await branchAvailability(s.branchId, new Date(), { residence: "DE", nationality: "DE" });
    expect(forAbroad.days[s.date].periods.find((x) => x.id === s.id)?.state).toBe("full");
    const forEgypt = await branchAvailability(s.branchId, new Date(), { residence: "EG", nationality: "EG" });
    expect(forEgypt.days[s.date].periods.find((x) => x.id === s.id)?.state).toBe("available");
  });
});
