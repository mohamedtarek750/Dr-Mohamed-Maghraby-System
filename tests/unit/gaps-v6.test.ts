import { beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor, CONSENTS } from "./helpers";
import { createPatientHold, createManualBooking, cancelByStaff, recordRefundReturned, rescheduleBooking, confirmTransfer, receiptReceived } from "@/server/services/bookings";
import { startGatewayPayment, processGatewayResult } from "@/server/services/payments";
import { closeDate } from "@/server/services/admin";
import { ensureSessions } from "@/server/services/schedule";
import { cleanName } from "@/server/services/patients";
import { PaymobPaymentProvider } from "@/server/providers/payment";
import { signIn } from "@/server/auth/core";
import { hashPassword } from "@/server/lib/crypto";

beforeEach(resetDb);

async function cardHold() {
  const { user, patient } = await makePatient();
  const s = await makeSession();
  const b = await createPatientHold({ accountId: user.id, patientId: patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
  const { paymentId } = await startGatewayPayment(user.id, b.id, "paymob_card");
  return { user, patient, s, b, paymentId };
}
const paid = (paymentId: string, txnId: string, amount: number, success = true) =>
  processGatewayResult({ paymentId, txnId, amountCents: amount * 100, currency: "EGP", success, pending: false, method: "card", raw: {} });
const booking = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];

describe("gateway money", () => {
  it("a successful retry after a declined card still confirms the booking", async () => {
    const { b, paymentId } = await cardHold();
    expect(await paid(paymentId, "t-declined", b.price, false)).toBe("failed");
    expect(await paid(paymentId, "t-declined", b.price, false)).toBe("ignored_duplicate");
    expect(await paid(paymentId, "t-ok", b.price)).toBe("confirmed");
    expect((await booking(b.id)).status).toBe("confirmed");
  });

  it("paying twice opens a refund for the extra money and alerts the team", async () => {
    const { user, b, paymentId } = await cardHold();
    const { paymentId: second } = await startGatewayPayment(user.id, b.id, "paymob_card");
    expect(await paid(paymentId, "t1", b.price)).toBe("confirmed");
    expect(await paid(second, "t2", b.price)).toBe("already_confirmed");
    const refunds = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id));
    expect(refunds.map((r) => [r.amount, r.status, r.reason])).toEqual([[b.price, "requested", "duplicate_payment"]]);
    expect((await db.select().from(schema.staffAlerts).where(eq(schema.staffAlerts.kind, "paid_twice"))).length).toBe(1);
  });

  it("a payment that arrives for a cancelled booking never brings it back", async () => {
    const { b, paymentId } = await cardHold();
    const yara = await staffActor("booking_staff");
    await cancelByStaff(yara, b.id, "patient changed mind");
    expect(await paid(paymentId, "t1", b.price)).toBe("paid_after_cancel");
    const after = await booking(b.id);
    expect(after.status).toBe("cancelled");
    const [r] = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id));
    expect([r.amount, r.reason]).toEqual([b.price, "paid_after_cancellation"]);
  });

  it("a callback can only settle a payment of its own gateway, and Paymob callbacks need the secret", async () => {
    const { b, paymentId } = await cardHold();
    expect(await processGatewayResult({ paymentId, txnId: "x", amountCents: b.price * 100, currency: "EGP", success: true, pending: false, method: "card", raw: {} }, "paymob")).toBe("rejected_unknown");
    const old = process.env.PAYMOB_HMAC_SECRET;
    delete process.env.PAYMOB_HMAC_SECRET;
    try {
      expect(new PaymobPaymentProvider().parseWebhook({ type: "TRANSACTION", obj: { id: 1 } }, new URLSearchParams("hmac=abc"))).toBeNull();
    } finally { process.env.PAYMOB_HMAC_SECRET = old; }
  });
});

describe("staff money entries", () => {
  it("transfer amounts must be real numbers; refunds can never exceed what was paid", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession();
    const { patient } = await makePatient();
    const t = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: null, saveAs: "awaiting_transfer" });
    await expect(confirmTransfer(owner.id, t.id, { method: "instapay", amount: -5 })).rejects.toThrow("invalid_amount");
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await cancelByStaff(owner, b.id, "clinic");
    const [r] = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id));
    await expect(recordRefundReturned(owner, r.id, { amount: b.price * 10, method: "cash" })).rejects.toThrow("invalid_amount");
    await recordRefundReturned(owner, r.id, { amount: b.price, method: "cash" });
  });
});

describe("closed days and schedules", () => {
  it("closing a day with held transfers is blocked until each one is moved or cancelled", async () => {
    const owner = await staffActor("owner");
    const s = await makeSession("mohandessin", 72);
    const { patient } = await makePatient();
    const t = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: null, saveAs: "awaiting_transfer" });
    await receiptReceived(owner.id, t.id);
    const u = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: null, saveAs: "awaiting_transfer" });
    const err = await closeDate(owner, { branchId: s.branchId, date: s.date }).catch((e) => e);
    expect(err.code).toBe("affected_bookings");
    expect((err.details.bookings as { id: string }[]).map((x) => x.id).sort()).toEqual([t.id, u.id].sort());
    // resolve: the transfer under review moves to another period (still held), the other is cancelled
    const other = await makeSession("mohandessin", 96);
    const { rescheduleBooking, cancelByStaff } = await import("@/server/services/bookings");
    await rescheduleBooking({ id: owner.id, isPatient: false, perms: owner.perms }, t.id, { sessionId: other.id, visitType: "regular", scheduleChange: true });
    await cancelByStaff(owner, u.id, "schedule_change", true, undefined, { scheduleChange: true });
    await closeDate(owner, { branchId: s.branchId, date: s.date });
    const moved = await booking(t.id);
    expect(moved.status).toBe("awaiting_transfer");
    expect(moved.sessionId).toBe(other.id);
    expect((await booking(u.id)).status).toBe("cancelled");
  });

  it("a period set aside earlier comes back when it is planned again", async () => {
    const [br] = await db.select().from(schema.branches).where(eq(schema.branches.slug, "mohandessin"));
    const { cairoDate, addDays } = await import("@/server/lib/time");
    const from = addDays(cairoDate(), 2), to = addDays(cairoDate(), 9);
    await ensureSessions(from, to, [br.id]);
    const [x] = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, br.id), eq(schema.sessions.status, "open")));
    await db.update(schema.sessions).set({ status: "cancelled" }).where(eq(schema.sessions.id, x.id));
    const { forgetSessionsMemo } = await import("@/server/services/schedule");
    forgetSessionsMemo();
    await ensureSessions(from, to, [br.id]);
    expect((await db.select().from(schema.sessions).where(eq(schema.sessions.id, x.id)))[0].status).toBe("open");
  });
});

describe("online moves by staff follow residence", () => {
  it("a clinic patient moved online must give their residence, and groups keep to their places", async () => {
    const owner = await staffActor("owner");
    const clinic = await makeSession();
    const online = await makeSession("online", 100, [1, 1]);
    const b = await createManualBooking(owner, { sessionId: clinic.id, visitType: "regular", patientId: (await makePatient()).patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    await expect(rescheduleBooking({ id: owner.id, isPatient: false, perms: owner.perms }, b.id, { sessionId: online.id, visitType: "regular" })).rejects.toThrow("residence_required");
    await expect(rescheduleBooking({ id: owner.id, isPatient: false, perms: owner.perms }, b.id, { sessionId: online.id, visitType: "regular", residenceCountry: "DE", nationality: "DE" })).rejects.toThrow("online_regular_not_for_you");
    const r = await rescheduleBooking({ id: owner.id, isPatient: false, perms: owner.perms }, b.id, { sessionId: online.id, visitType: "urgent", residenceCountry: "DE", nationality: "DE" });
    expect(r.kind).toBe("moved");
    const after = await booking(b.id);
    expect([after.price, after.residenceCountry]).toEqual([11000, "DE"]); // within a week: near-date price
  });
});

describe("security", () => {
  it("names cannot carry links or spreadsheet formulas", () => {
    expect(cleanName("  محمد   أحمد علي ")).toBe("محمد أحمد علي");
    expect(() => cleanName("Ahmed Ali https://evil.example/login")).toThrow("name_invalid");
    expect(() => cleanName("=HYPERLINK(\"x\")")).toThrow("name_invalid");
  });

  it("wrong passwords from one place do not lock the real owner out from another", async () => {
    const [u] = await db.insert(schema.users).values({ kind: "staff", email: "doc@staff.local", passwordHash: await hashPassword("Right-Pass-123"), name: "Doc" }).returning();
    for (let i = 0; i < 5; i++) await expect(signIn({ email: u.email, password: "wrong", ip: "1.1.1.1", staff: true })).rejects.toThrow("bad_credentials");
    await expect(signIn({ email: u.email, password: "Right-Pass-123", ip: "1.1.1.1", staff: true })).rejects.toThrow("too_many_attempts");
    const ok = await signIn({ email: u.email, password: "Right-Pass-123", ip: "2.2.2.2", staff: true });
    expect(ok.stage).toBe("full");
  });
});
