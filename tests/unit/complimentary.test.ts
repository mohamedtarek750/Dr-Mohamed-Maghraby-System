import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor, CONSENTS } from "./helpers";
import { createManualBooking, createPatientHold, rescheduleBooking, setComplimentary, cancelByStaff } from "@/server/services/bookings";
import { recordManualPayment } from "@/server/services/payments";
import { financeReport } from "@/server/services/admin";
import { setSetting, DEFAULTS } from "@/server/services/settings";
import { cairoDate, addDays } from "@/server/lib/time";

const booking = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];
const payments = async (id: string) => db.select().from(schema.payments).where(eq(schema.payments.bookingId, id));

describe("courtesy visits: confirmed at no charge and never counted as income", () => {
  beforeEach(resetDb);

  it("a courtesy booking is confirmed, takes its place, records no money and stays out of the income", async () => {
    const yara = await staffActor("booking_staff");
    const jana = await staffActor("confirmation_staff");
    const s = await makeSession("mohandessin", 72, [1, 0]);
    const p = await makePatient();
    // only with the permission, and only as a confirmed booking with no payment beside it
    await expect(createManualBooking({ id: jana.id, perms: new Set([...jana.perms, "bookings.create_manual"]) }, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: null, saveAs: "confirmed", complimentary: true })).rejects.toThrow("forbidden");
    await expect(createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: null, saveAs: "awaiting_transfer", complimentary: true })).rejects.toThrow("invalid_input");
    await expect(createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: { method: "cash" }, saveAs: "confirmed", complimentary: true })).rejects.toThrow("invalid_input");
    const b = await createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: p.patient.id, payment: null, saveAs: "confirmed", complimentary: true, notes: "مجاملة: قريب الدكتور" });
    expect(b).toMatchObject({ status: "confirmed", complimentary: true, price: 0, amountPaid: 0 });
    expect((await payments(b.id)).length).toBe(0);
    // the place is really taken
    const q = await makePatient();
    await expect(createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: q.patient.id, payment: { method: "cash" }, saveAs: "confirmed" })).rejects.toThrow("period_full");
    // a paid visit the same day counts; the courtesy one is listed beside the income, not inside it
    const s2 = await makeSession("mohandessin", 73);
    const paid = await createManualBooking(yara, { sessionId: s2.id, visitType: "regular", patientId: q.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    const r = await financeReport(addDays(cairoDate(), -1), addDays(cairoDate(), 10));
    expect(r.total).toBe(paid.price);
    expect(r.count).toBe(1);
    expect(r.courtesy.map((c) => c.code)).toEqual([b.code]);
    // nothing is owed on it and nothing can be returned from it
    await cancelByStaff(yara, b.id, "x");
    expect((await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id))).length).toBe(0);
    expect((await financeReport(addDays(cairoDate(), -1), addDays(cairoDate(), 10))).courtesy.length).toBe(0);
  });

  it("moving a courtesy visit keeps it at no charge", async () => {
    const yara = await staffActor("booking_staff");
    const p = await makePatient();
    const b = await createManualBooking(yara, { sessionId: (await makeSession()).id, visitType: "regular", patientId: p.patient.id, payment: null, saveAs: "confirmed", complimentary: true });
    const t = await makeSession("mohandessin", 120);
    const r = await rescheduleBooking({ id: yara.id, isPatient: false, perms: yara.perms }, b.id, { sessionId: t.id, visitType: "urgent", reason: "x" });
    expect(r.kind).not.toBe("needs_payment");
    expect(await booking(b.id)).toMatchObject({ sessionId: t.id, visitType: "urgent", price: 0, amountPaid: 0, complimentary: true, status: "confirmed" });
  });

  it("an unpaid booking from the site becomes a courtesy visit, and can go back to its listed price", async () => {
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "23:59" });
    const yara = await staffActor("booking_staff");
    const jana = await staffActor("confirmation_staff");
    const s = await makeSession("mohandessin", 72, [1, 0]);
    const p = await makePatient();
    const b = await createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: s.id, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS });
    expect(b.status).toBe("awaiting_transfer");
    const listed = b.price;
    await expect(setComplimentary(jana, b.id, true)).rejects.toThrow("forbidden");
    await setComplimentary(yara, b.id, true);
    expect(await booking(b.id)).toMatchObject({ status: "confirmed", complimentary: true, price: 0, amountPaid: 0, holdExpiresAt: null });
    expect((await payments(b.id)).length).toBe(0);
    expect((await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id))).length).toBe(0);
    // by mistake: back to a normal booking that owes its listed price, which can then be recorded
    await setComplimentary(yara, b.id, false);
    expect(await booking(b.id)).toMatchObject({ status: "confirmed", complimentary: false, price: listed, amountPaid: 0 });
    await recordManualPayment(yara, b.id, { method: "cash", amount: listed });
    expect((await booking(b.id)).amountPaid).toBe(listed);
    // money was received: it has to be returned before the booking can be a courtesy one
    await expect(setComplimentary(yara, b.id, true)).rejects.toThrow("already_paid");
    expect((await financeReport(addDays(cairoDate(), -1), addDays(cairoDate(), 10))).total).toBe(listed);
  });

  it("a held booking whose place went to someone else is not turned into a courtesy visit", async () => {
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "23:59" });
    const yara = await staffActor("booking_staff");
    const s = await makeSession("mohandessin", 72, [1, 0]);
    const p = await makePatient();
    const b = await createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: s.id, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS });
    await db.update(schema.bookings).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.bookings.id, b.id));
    const q = await makePatient();
    await createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: q.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await expect(setComplimentary(yara, b.id, true)).rejects.toThrow("period_full");
    expect(await booking(b.id)).toMatchObject({ complimentary: false, price: b.price });
  });

  it("the doctor's morning summary lists yesterday's courtesy visits with who recorded them", async () => {
    const owner = await staffActor("owner");
    const yara = await staffActor("booking_staff");
    await db.update(schema.users).set({ name: "Yara" }).where(eq(schema.users.id, yara.id));
    const p = await makePatient();
    const b = await createManualBooking(yara, { sessionId: (await makeSession()).id, visitType: "regular", patientId: p.patient.id, payment: null, saveAs: "confirmed", complimentary: true, notes: "مجاملة: قريب الدكتور" });
    const { sendMorningDigest } = await import("@/server/services/digest");
    await sendMorningDigest(addDays(cairoDate(), 1));
    const mail = (await db.select().from(schema.emailOutbox).where(eq(schema.emailOutbox.to, owner.user.email))).map((m) => m.body).join("\n");
    expect(mail).toContain("مجاملات سُجّلت أمس");
    expect(mail).toContain(`${b.code} — Patient Test Name (سجّلها Yara) — قريب الدكتور`);
    expect(mail).not.toContain("حجوزات بخصم");
  });
});
