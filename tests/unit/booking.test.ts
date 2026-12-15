import { beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { resetDb, makePatient, makeSession, staffActor, CONSENTS, branch } from "./helpers";
import { confirmPaidBooking, createPatientHold, rescheduleBooking, cancelByPatient, approveRefund, markRefundSent, confirmTransfer, createManualBooking } from "@/server/services/bookings";
import { periodState, sessionsWithCounts, takenSeats } from "@/server/services/schedule";
import { startGatewayPayment, processGatewayResult, mockCheckoutOutcome } from "@/server/services/payments";
import { expiryWithinHours, cairoToUtc } from "@/server/lib/time";
import { setSetting, DEFAULTS } from "@/server/services/settings";

beforeEach(async () => { await resetDb(); });

async function fill(sessionId: string, vt: "regular" | "urgent", count: number) {
  const s = (await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId)))[0];
  for (let i = 0; i < count; i++) {
    const { patient } = await makePatient();
    await db.insert(schema.bookings).values({ code: `F-${sessionId.slice(0, 4)}-${vt}-${i}-${Math.random()}`, sessionId: s.id, visitType: vt, patientId: patient.id, status: "confirmed", price: 2000, amountPaid: 2000, source: "staff" });
  }
}
async function paidBooking(hours = 72, price = 2000) {
  const s = await makeSession("mohandessin", hours);
  const { user, patient } = await makePatient();
  const b = await createPatientHold({ accountId: user.id, patientId: patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
  const { paymentId } = await startGatewayPayment(user.id, b.id, "paymob_card");
  await mockCheckoutOutcome(user.id, paymentId, "succeed");
  const [nb] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, b.id));
  expect(nb.status).toBe("confirmed");
  expect(nb.amountPaid).toBe(price);
  return { session: s, user, patient, booking: nb };
}

describe("capacity", () => {
  it("twenty card payments for the last regular seat at once: exactly one can start paying, nobody pays for nothing", async () => {
    const s = await makeSession("mohandessin", 72, [13, 2]);
    await fill(s.id, "regular", 12);
    const patients = await Promise.all(Array.from({ length: 20 }, () => makePatient()));
    // a card/wallet checkout keeps the place while the patient pays: only the first one gets to the payment page
    const tries = await Promise.allSettled(patients.map(({ user, patient }) =>
      createPatientHold({ accountId: user.id, patientId: patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS })));
    const holds = tries.filter((t) => t.status === "fulfilled").map((t) => (t as PromiseFulfilledResult<Awaited<ReturnType<typeof createPatientHold>>>).value);
    expect(holds.length).toBe(1);
    expect(tries.filter((t) => t.status === "rejected" && String((t as PromiseRejectedResult).reason?.message ?? (t as PromiseRejectedResult).reason).includes("period_full")).length).toBe(19);
    expect(await takenSeats(db as never, s.id, "regular")).toBe(13);
    expect(await db.transaction((tx) => confirmPaidBooking(tx as never, holds[0].id, holds[0].price, null, null))).toBe("confirmed");
    expect(await takenSeats(db as never, s.id, "regular")).toBe(13);
  });

  it("period states: available, regular full with urgent available, both full", async () => {
    const s = await makeSession("mohandessin", 72, [2, 1]);
    const get = async () => (await sessionsWithCounts({ from: s.date, to: s.date })).find((x) => x.id === s.id)!;
    expect(periodState(await get(), 60, true)).toBe("available");
    await fill(s.id, "regular", 2);
    expect(periodState(await get(), 60, true)).toBe("urgent_only");
    await fill(s.id, "urgent", 1);
    expect(periodState(await get(), 60, true)).toBe("full");
  });

  it("a card payment in progress keeps the place until its hold ends; then the place is free again", async () => {
    const s = await makeSession("mohandessin", 72, [1, 0]);
    const a = await makePatient();
    const b = await createPatientHold({ accountId: a.user.id, patientId: a.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    const c = await makePatient();
    // the last place is kept for the first patient while they pay
    await expect(createPatientHold({ accountId: c.user.id, patientId: c.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS })).rejects.toThrow("period_full");
    // the first patient's hold ends without payment: the place opens again
    await db.update(schema.bookings).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.bookings.id, b.id));
    const d = await createPatientHold({ accountId: c.user.id, patientId: c.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    expect(await db.transaction((tx) => confirmPaidBooking(tx as never, d.id, d.price, null, null))).toBe("confirmed");
    // the first patient pays late: no place is left, so the money is set aside for a refund
    expect(await db.transaction((tx) => confirmPaidBooking(tx as never, b.id, b.price, null, null))).toBe("needs_resolution");
  });

  it("a gateway payment that lands after the period started is never confirmed by itself", async () => {
    const s = await makeSession("mohandessin", 72, [5, 0]);
    const a = await makePatient();
    const h = await createPatientHold({ accountId: a.user.id, patientId: a.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    const pay = await startGatewayPayment(a.user.id, h.id, "paymob_card");
    // the callback was lost; the daily check finds the payment after the period already took place
    await db.update(schema.sessions).set({ startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() - 600_000) }).where(eq(schema.sessions.id, s.id));
    expect(await processGatewayResult({ paymentId: pay.paymentId, txnId: "t-late", amountCents: h.price * 100, currency: "EGP", success: true, pending: false, raw: {} })).toBe("needs_resolution");
    const [after] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, h.id));
    expect(after.status).toBe("needs_resolution");
    const refunds = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, h.id));
    expect(refunds.map((r) => r.reason)).toContain("paid_after_period_started");
  });

  it("the rest of a confirmed booking's price can be paid online", async () => {
    const { user, booking } = await paidBooking();
    // the team moved the booking to a dearer period: 500 is still owed
    await db.update(schema.bookings).set({ price: booking.price + 500 }).where(eq(schema.bookings.id, booking.id));
    const pay = await startGatewayPayment(user.id, booking.id, "paymob_card");
    const [row] = await db.select().from(schema.payments).where(eq(schema.payments.id, pay.paymentId));
    expect(row.purpose).toBe("balance");
    expect(row.amount).toBe(500);
    expect(await processGatewayResult({ paymentId: pay.paymentId, txnId: "t-bal", amountCents: 50000, currency: "EGP", success: true, pending: false, raw: {} })).toBe("already_confirmed");
    const [after] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, booking.id));
    expect(after.status).toBe("confirmed");
    expect(after.amountPaid).toBe(after.price);
    expect(await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, booking.id))).toHaveLength(0);
    // nothing is owed any more: no further payment can be started
    await expect(startGatewayPayment(user.id, booking.id, "paymob_card")).rejects.toThrow("hold_expired");
  });

  it("test payments can never be completed once the site runs on the real gateway", async () => {
    const s = await makeSession("mohandessin", 72, [5, 0]);
    const a = await makePatient();
    const h = await createPatientHold({ accountId: a.user.id, patientId: a.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    const { paymentId } = await startGatewayPayment(a.user.id, h.id, "paymob_card");
    process.env.PAYMENT_PROVIDER = "paymob";
    try {
      await expect(mockCheckoutOutcome(a.user.id, paymentId, "succeed")).rejects.toThrow("not_found");
    } finally { process.env.PAYMENT_PROVIDER = "mock"; }
    const [after] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, h.id));
    expect(after.status).toBe("pending_payment");
  });

  it("manual-transfer hold counts only inside contact hours", () => {
    const created = cairoToUtc("2026-12-01", "22:30");
    const exp = expiryWithinHours(created, 120, "13:00", "23:00");
    expect(exp.getTime()).toBe(cairoToUtc("2026-12-02", "14:30").getTime());
    const cap = cairoToUtc("2026-12-02", "14:00");
    expect(expiryWithinHours(created, 120, "13:00", "23:00", cap).getTime()).toBe(cap.getTime());
    const morning = cairoToUtc("2026-12-01", "09:00");
    expect(expiryWithinHours(morning, 120, "13:00", "23:00").getTime()).toBe(cairoToUtc("2026-12-01", "15:00").getTime());
  });

  it("leaving the payment page and starting again simply replaces the unfinished payment", async () => {
    const s = await makeSession();
    const a = await makePatient();
    const first = await createPatientHold({ accountId: a.user.id, patientId: a.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    await createPatientHold({ accountId: a.user.id, patientId: a.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    const [old] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, first.id));
    expect(old.status).toBe("expired");
  });
});

describe("reschedule", () => {
  it("patients cannot move a booking themselves; staff move it", async () => {
    const { user, booking } = await paidBooking();
    const t = await makeSession("mohandessin", 96);
    await expect(rescheduleBooking({ id: user.id, isPatient: true, perms: new Set() }, booking.id, { sessionId: t.id, visitType: "regular" })).rejects.toThrow("contact_clinic_to_reschedule");
    const owner = await staffActor("owner");
    const r = await rescheduleBooking({ id: owner.id, isPatient: false, perms: owner.perms }, booking.id, { sessionId: t.id, visitType: "regular" });
    expect(r.kind).toBe("moved");
    expect(r.booking.sessionId).toBe(t.id);
  });

  it("staff move to a dearer slot leaves the difference due; to a cheaper one lets staff record money returned", async () => {
    const { booking } = await paidBooking(); // 2,000 at mohandessin
    const owner = await staffActor("owner");
    const dear = await makeSession("fifth-settlement", 96); // 2,500
    await rescheduleBooking({ id: owner.id, isPatient: false, perms: owner.perms }, booking.id, { sessionId: dear.id, visitType: "regular" });
    let [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, booking.id));
    expect(b.price - b.amountPaid).toBe(500);
    await db.update(schema.bookings).set({ amountPaid: 2500 }).where(eq(schema.bookings.id, booking.id));
    const cheap = await makeSession("mohandessin", 120);
    await rescheduleBooking({ id: owner.id, isPatient: false, perms: owner.perms }, booking.id, { sessionId: cheap.id, visitType: "regular" });
    const { returnDifference } = await import("@/server/services/bookings");
    await expect(returnDifference(owner, booking.id, { amount: 600, method: "cash" })).rejects.toThrow("invalid_amount");
    await returnDifference(owner, booking.id, { amount: 500, method: "cash" });
    [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, booking.id));
    expect(b.amountPaid).toBe(b.price);
    const refunds = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, booking.id));
    expect(refunds.map((r) => [r.amount, r.status])).toEqual([[500, "sent"]]);
  });

  it("a started period can be moved only with the right permission and a reason", async () => {
    const t3 = await makeSession("mohandessin", 100);
    const past = await paidBooking(2);
    await db.update(schema.sessions).set({ startsAt: new Date(Date.now() - 60_000) }).where(eq(schema.sessions.id, past.session.id));
    const owner = await staffActor("owner");
    const jana = await staffActor("confirmation_staff");
    await expect(rescheduleBooking({ id: jana.id, isPatient: false, perms: jana.perms }, past.booking.id, { sessionId: t3.id, visitType: "regular", reason: "x" })).rejects.toThrow("forbidden");


    await expect(rescheduleBooking({ id: owner.id, isPatient: false, perms: owner.perms }, past.booking.id, { sessionId: t3.id, visitType: "regular" })).rejects.toThrow("reason_required");
    const r = await rescheduleBooking({ id: owner.id, isPatient: false, perms: owner.perms }, past.booking.id, { sessionId: t3.id, visitType: "regular", reason: "patient missed" });
    expect(r.kind).toBe("moved");
    const logs = await db.select().from(schema.auditLog).where(eq(schema.auditLog.action, "booking.reschedule_past"));
    expect(logs.length).toBe(1);
  });
});

describe("cancellation and refunds", () => {
  it("patients cannot cancel a paid booking themselves; refunds are approved then sent by hand", async () => {
    const { user, booking } = await paidBooking(200);
    await expect(cancelByPatient(user.id, booking.id)).rejects.toThrow("contact_clinic_to_cancel");
    const owner = await staffActor("owner");
    const { cancelByStaff } = await import("@/server/services/bookings");
    await cancelByStaff(owner, booking.id, "patient request");
    const [ref] = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, booking.id));
    await approveRefund(owner, ref.id);
    const [ref2] = await db.select().from(schema.refunds).where(eq(schema.refunds.id, ref.id));
    expect(ref2.status).toBe("approved"); // no automatic gateway refund
    await markRefundSent(owner, ref.id, { method: "instapay", reference: "x" });
    const [b2] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, booking.id));
    expect(b2.status).toBe("refunded");
  });

  it("manual refunds are approved then recorded as sent", async () => {
    const s = await makeSession();
    const owner = await staffActor("owner");
    const { patient } = await makePatient();
    const b = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    const { cancelByStaff } = await import("@/server/services/bookings");
    await cancelByStaff(owner, b.id, "patient request");
    const [ref] = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, b.id));
    await approveRefund(owner, ref.id, 1500);
    await markRefundSent(owner, ref.id, { method: "instapay", reference: "TX1" });
    const [r2] = await db.select().from(schema.refunds).where(eq(schema.refunds.id, ref.id));
    expect(r2.status).toBe("sent");
    expect(r2.amount).toBe(1500);
  });
});

describe("webhook", () => {
  async function pending() {
    const s = await makeSession();
    const { user, patient } = await makePatient();
    const b = await createPatientHold({ accountId: user.id, patientId: patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    const { paymentId } = await startGatewayPayment(user.id, b.id, "paymob_card");
    return { s, user, b, paymentId };
  }
  it("rejects a bad signature", async () => {
    const { PaymobPaymentProvider } = await import("@/server/providers/payment");
    const p = new PaymobPaymentProvider();
    expect(p.parseWebhook({ type: "TRANSACTION", obj: { id: 1, amount_cents: 200000, success: true } }, new URLSearchParams("hmac=bad"))).toBeNull();
  });
  it("accepts a correctly signed Paymob callback, ignores a duplicate, rejects an amount mismatch", async () => {
    const { PaymobPaymentProvider, paymobHmac } = await import("@/server/providers/payment");
    const { paymentId, b } = await pending();
    const obj = { id: 991, amount_cents: 200000, created_at: "2026-11-27T10:00:00", currency: "EGP", error_occured: false, has_parent_transaction: false,
      integration_id: 1, is_3d_secure: true, is_auth: false, is_capture: false, is_refunded: false, is_standalone_payment: true, is_voided: false,
      order: { id: 5, merchant_order_id: paymentId }, owner: 1, pending: false, source_data: { pan: "2346", sub_type: "MasterCard", type: "card" }, success: true };
    const q = new URLSearchParams({ hmac: paymobHmac(obj, "hmac-test") });
    const parsed = new PaymobPaymentProvider().parseWebhook({ type: "TRANSACTION", obj }, q);
    expect(parsed).not.toBeNull();
    expect(await processGatewayResult(parsed!)).toBe("confirmed");
    expect(await processGatewayResult(parsed!)).toBe("ignored_duplicate");
    const [bb] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, b.id));
    expect(bb.amountPaid).toBe(2000);

    const second = await pending();
    const bad = { paymentId: second.paymentId, txnId: "x1", amountCents: 100, currency: "EGP", success: true, pending: false, raw: {} };
    expect(await processGatewayResult(bad)).toBe("rejected_amount");
  });
  it("a signed Paymob callback is only accepted for the Paymob order made for that payment", async () => {
    const { PaymobPaymentProvider, paymobHmac } = await import("@/server/providers/payment");
    const a = await pending();
    const b2 = await pending();
    await db.update(schema.payments).set({ providerRef: "order:700" }).where(eq(schema.payments.id, a.paymentId));
    await db.update(schema.payments).set({ providerRef: "order:800" }).where(eq(schema.payments.id, b2.paymentId));
    const obj = (ref: string) => ({ id: 992, amount_cents: 200000, created_at: "2026-11-27T10:00:00", currency: "EGP", error_occured: false, has_parent_transaction: false,
      integration_id: 1, is_3d_secure: true, is_auth: false, is_capture: false, is_refunded: false, is_standalone_payment: true, is_voided: false,
      order: { id: 700, merchant_order_id: ref }, owner: 1, pending: false, source_data: { pan: "2346", sub_type: "MasterCard", type: "card" }, success: true });
    // the payment for order 700, re-sent with another booking's reference: same signature, must not confirm that other booking
    const forged = obj(b2.paymentId);
    const p = new PaymobPaymentProvider();
    const parsedForged = p.parseWebhook({ type: "TRANSACTION", obj: forged }, new URLSearchParams({ hmac: paymobHmac(forged, "hmac-test") }));
    expect(parsedForged?.orderId).toBe("700");
    expect(await processGatewayResult(parsedForged!)).toBe("rejected_unknown");
    const real = obj(a.paymentId);
    const parsed = p.parseWebhook({ type: "TRANSACTION", obj: real }, new URLSearchParams({ hmac: paymobHmac(real, "hmac-test") }));
    expect(await processGatewayResult(parsed!)).toBe("confirmed");
  });
  it("a success after the hold expired: confirm if a seat is free, else needs resolution", async () => {
    const a = await pending();
    await db.update(schema.bookings).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.bookings.id, a.b.id));
    expect(await processGatewayResult({ paymentId: a.paymentId, txnId: "t-a", amountCents: 200000, currency: "EGP", success: true, pending: false, raw: {} })).toBe("confirmed");

    const s = await makeSession("mohandessin", 72, [1, 0]);
    const p1 = await makePatient();
    const h = await createPatientHold({ accountId: p1.user.id, patientId: p1.patient.id, sessionId: s.id, visitType: "regular", holdKind: "online", isFollowUp: false, consents: CONSENTS });
    const pay = await startGatewayPayment(p1.user.id, h.id, "paymob_card");
    await db.update(schema.bookings).set({ holdExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.bookings.id, h.id));
    await fill(s.id, "regular", 1);
    expect(await processGatewayResult({ paymentId: pay.paymentId, txnId: "t-b", amountCents: 200000, currency: "EGP", success: true, pending: false, raw: {} })).toBe("needs_resolution");
    const alerts = await db.select().from(schema.staffAlerts).where(eq(schema.staffAlerts.bookingId, h.id));
    expect(alerts.length).toBe(2); // needs resolution + return the money by hand
    const refunds = await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, h.id));
    expect(refunds[0].amount).toBe(2000);
    // refunds are manual: the team returns the money and records it
    expect(refunds[0].status).toBe("requested");
    const [after] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, h.id));
    expect(after.status).toBe("needs_resolution");
    const mails = await db.select().from(schema.emailOutbox);
    expect(mails.some((m) => m.subject.includes("سنرد المبلغ كاملًا"))).toBe(true);
  });
});

describe("manual transfer and staff bookings", () => {
  it("booking staff confirms a transfer; overbooking requires the permission", async () => {
    await setSetting("transfer", { ...DEFAULTS.transfer, windowOpen: "00:00", windowClose: "23:59" });
    const s = await makeSession("mohandessin", 72, [1, 0]);
    const p = await makePatient();
    const b = await createPatientHold({ accountId: p.user.id, patientId: p.patient.id, sessionId: s.id, visitType: "regular", holdKind: "transfer", isFollowUp: false, consents: CONSENTS });
    expect(b.status).toBe("awaiting_transfer");
    const yara = await staffActor("booking_staff");
    // a patient's own transfer needs the reference and the amount received, typed from the banking app
    await expect(confirmTransfer(yara.id, b.id, { method: "instapay" })).rejects.toThrow("reference_required");
    await expect(confirmTransfer(yara.id, b.id, { method: "instapay", reference: "IP-1001" })).rejects.toThrow("amount_required");
    await confirmTransfer(yara.id, b.id, { method: "instapay", reference: "IP-1001", amount: b.price });
    const [bb] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, b.id));
    expect(bb.status).toBe("confirmed");
    const q = await makePatient();
    await expect(createManualBooking(yara, { sessionId: s.id, visitType: "regular", patientId: q.patient.id, payment: { method: "cash" }, saveAs: "confirmed" })).rejects.toThrow("period_full");
    const owner = await staffActor("owner");
    const ob = await createManualBooking(owner, { sessionId: s.id, visitType: "regular", patientId: q.patient.id, payment: { method: "cash" }, saveAs: "confirmed" });
    expect(ob.overbooked).toBe(true);
    await expect(createManualBooking(yara, { sessionId: (await makeSession()).id, visitType: "regular", patientId: q.patient.id, payment: { method: "cash", amount: 100 }, saveAs: "confirmed", allowSameDay: true })).rejects.toThrow("forbidden_override_amount");
  });
});

describe("prices", () => {
  it("a price change leaves existing bookings unchanged", async () => {
    const { booking } = await paidBooking();
    const br = await branch("mohandessin");
    await db.update(schema.branchPrices).set({ price: 2600 }).where(and(eq(schema.branchPrices.branchId, br.id), eq(schema.branchPrices.visitType, "regular")));
    const [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, booking.id));
    expect(b.price).toBe(2000);
    await setSetting("policy", { ...DEFAULTS.policy });
    void sql;
  });
});
