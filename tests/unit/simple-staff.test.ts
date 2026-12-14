import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor } from "./helpers";
import { createManualBooking, cancelByPatient, cancelByStaff, recordRefundReturned } from "@/server/services/bookings";
import { searchPatients } from "@/server/services/patients";

const booking = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];

describe("refunds go through WhatsApp; no approval queue", () => {
  beforeEach(resetDb);

  it("a patient cannot cancel a paid booking; staff cancel and record the money they returned in one step", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    const s = await makeSession("mohandessin", 72);
    const p = await makePatient();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await db.update(schema.bookings).set({ accountId: p.user.id }).where(eq(schema.bookings.id, b.id));
    await expect(cancelByPatient(p.user.id, b.id)).rejects.toThrow("contact_clinic_to_cancel");

    expect(yara.perms.has("bookings.cancel") && (yara.perms.has("payments.record_manual") || yara.perms.has("payments.refund"))).toBe(true);
    await cancelByStaff(yara, b.id, "patient asked on WhatsApp", false, { amount: b.price, method: "instapay", reference: "123456" });
    const after = await booking(b.id);
    expect(after.status).toBe("refunded");
    const refunds = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id));
    expect(refunds.map((r) => [r.amount, r.status])).toEqual([[b.price, "sent"]]);
  });

  it("money still owed after a cancel shows on the booking with an alert, and is recorded there once sent", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession("mohandessin", 72);
    const p = await makePatient();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await cancelByStaff(owner, b.id, "schedule_change", true);
    expect((await booking(b.id)).status).toBe("refund_pending");
    const [open] = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id));
    expect(open.status).toBe("requested");
    const alerts = await db.select().from(schema.staffAlerts).where(eq(schema.staffAlerts.bookingId, b.id));
    expect(alerts.some((x) => x.kind === "money_to_return" && x.message.includes("واتساب"))).toBe(true);
    const yara = await staffActor("booking_staff");
    await recordRefundReturned(yara, open.id, { amount: b.price, method: "vodafone_cash" });
    expect((await booking(b.id)).status).toBe("refunded");
  });
});

describe("finding a booking without the full bookings list", () => {
  beforeEach(resetDb);

  it("the Patients search finds a patient by booking code", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession("mohandessin", 72);
    const p = await makePatient();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    expect((await searchPatients(b.code)).map((x) => x.id)).toEqual([p.patient.id]);
    expect((await searchPatients(b.code.toLowerCase())).map((x) => x.id)).toEqual([p.patient.id]);
  });
});
