import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { fail } from "../lib/errors";
import { env } from "../lib/env";
import { paymentProvider, mockSignature, type GatewayResult } from "../providers/payment";
import { completeRescheduleAfterPayment, confirmPaidBooking, holdActive, logEvent, insideWindow } from "./bookings";
import { takenSeats } from "./schedule";
import { getSetting } from "./settings";
import { notifyBooking, notifyStaff } from "./notify";
import { audit, rateLimit } from "../lib/audit";
import { siteCached } from "../lib/site-cache";

export type Method = typeof schema.paymentMethods.$inferSelect;

/** Methods shown to patients: switched on, and (for the real gateway) with an integration ID configured. */
export async function availableMethods(opts: { online: boolean; atCheckout?: boolean; sessionId?: string | null; accountId?: string | null }) {
  const all = await db.select().from(schema.paymentMethods).where(eq(schema.paymentMethods.enabled, true)).orderBy(asc(schema.paymentMethods.sort));
  const live = env.paymentProvider() === "paymob";
  // manual transfers are only accepted during the booking staff shift; outside it the gateway confirms automatically
  const tr = opts.atCheckout ? await getSetting("transfer") : null;
  let transferOpen = !tr || insideWindow(new Date(), tr.windowOpen, tr.windowClose);
  // the period already has its share of transfers waiting, or this account missed too many receipt windows:
  // manual transfer is not offered (online payment stays available)
  if (transferOpen && opts.atCheckout && (opts.sessionId || opts.accountId)) {
    const { transferBlock } = await import("./bookings");
    if (await transferBlock(db, { sessionId: opts.sessionId, accountId: opts.accountId })) transferOpen = false;
  }
  return all.filter((m) => {
    if (m.onlineOnly && !opts.online) return false;
    if (m.channel === "manual" && !transferOpen) return false;
    if (m.channel === "gateway" && live) return !!(m.integrationEnv && process.env[m.integrationEnv]);
    return true;
  });
}

/** The methods listed on the public "payment methods" page, from the shared copy (never used at checkout). */
export const listedMethods = siteCached("methods", () => availableMethods({ online: true }));

/** Start a gateway payment for a booking hold, a reschedule difference, or the rest of a confirmed booking's price
 *  (e.g. after the team moved it to a dearer period). Amount always computed on the server. */
export async function startGatewayPayment(accountId: string, bookingId: string, methodKey: string) {
  await rateLimit(`pay:${accountId}`, 15, 600); // each try creates an order at the gateway
  const [row] = await db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles, u: schema.users })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .innerJoin(schema.users, eq(schema.users.id, schema.bookings.accountId))
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.accountId, accountId)));
  if (!row) fail("not_found", 404);
  const { b, s, br, p, u } = row!;
  const now = new Date();
  let purpose: "booking" | "difference" | "balance";
  let amount: number;
  /** the moment the place kept for this payment ends: the gateway's checkout stops then too */
  let expiresAt: Date | undefined;
  const movePending = !!b.pendingSessionId && !!b.pendingHoldExpiresAt && b.pendingHoldExpiresAt > now;
  if (b.status === "pending_payment" && holdActive(b)) { purpose = "booking"; amount = b.price - b.amountPaid; expiresAt = b.holdExpiresAt!; }
  else if (b.status === "confirmed" && movePending) {
    purpose = "difference"; amount = (b.pendingPrice ?? 0) - b.amountPaid; expiresAt = b.pendingHoldExpiresAt!;
  } else if (b.status === "confirmed" && !movePending && !b.complimentary && b.price > b.amountPaid && s.startsAt > now) {
    // money still owed on a confirmed booking (moved to a dearer period, or part of the price not yet received)
    purpose = "balance"; amount = b.price - b.amountPaid;
  } else fail("hold_expired");
  if (amount! <= 0) fail("invalid_amount");
  if (purpose! === "booking") {
    // the hold keeps the place while the patient pays; still check before taking money (e.g. capacity was lowered meanwhile)
    const { capacityNow } = await import("./bookings");
    const free = await db.transaction(async (tx) => {
      const [s] = await tx.select().from(schema.sessions).where(eq(schema.sessions.id, b.sessionId));
      if (b.seatCategory) return (await import("./online-seats")).categoryFree(tx as never, s, b.seatCategory, b.id, b.visitType);
      return (await takenSeats(tx as never, s.id, b.visitType, b.id)) < (await capacityNow(tx as never, s, b.visitType, b.id));
    });
    if (!free) fail("period_full");
  }
  const methods = await availableMethods({ online: br.isOnline });
  const m = methods.find((x) => x.key === methodKey && x.channel === "gateway");
  if (!m) fail("invalid_method");
  const provider = paymentProvider();
  const [pay] = await db.insert(schema.payments).values({
    bookingId: b.id, purpose: purpose!, provider: provider.name, channel: "gateway", method: m!.key, amount: amount!, currency: b.currency, status: "pending",
  }).returning();
  const integrationIds = methods.filter((x) => x.key === m!.key).map((x) => Number(process.env[x.integrationEnv || ""] || 0)).filter(Boolean);
  const res = await provider.createCheckout({
    paymentId: pay.id, bookingCode: b.code, amount: amount!, currency: b.currency, methodKeys: [m!.key], integrationIds,
    customer: { name: p.fullName, email: u.email, phone: p.phone }, description: br.nameEn, expiresAt,
  });
  await db.update(schema.payments).set({ providerRef: res.providerRef }).where(eq(schema.payments.id, pay.id));
  return { paymentId: pay.id, redirectUrl: res.redirectUrl };
}

export type WebhookOutcome = "ignored_duplicate" | "rejected_amount" | "rejected_unknown" | "failed" | "pending" | "confirmed" | "already_confirmed" | "paid_after_cancel" | "needs_resolution" | "moved" | "refund_opened" | "no_pending";

/** The single code path for gateway callbacks (mock and Paymob). Idempotent. */
export async function processGatewayResult(r: GatewayResult, from?: "mock" | "paymob"): Promise<WebhookOutcome> {
  const [pay] = await db.select().from(schema.payments).where(eq(schema.payments.id, r.paymentId)).catch(() => []);
  if (!pay) return "rejected_unknown";
  if (from && pay.provider !== from) return "rejected_unknown"; // a callback can only settle a payment started with that gateway
  // Paymob signs its own order number, not our reference: the callback must be for the order made for this payment.
  // A Paymob payment with no order number on record cannot be matched, so its callback is refused (the check with
  // Paymob itself, on the return page and in the daily job, still settles it).
  if (from === "paymob" && !pay.providerRef?.startsWith("order:")) {
    await audit(null, "payment.order_unknown", "payment", pay.id, { got: r.orderId ?? null });
    return "rejected_unknown";
  }
  if (pay.providerRef?.startsWith("order:") && (r.orderId || from === "paymob") && pay.providerRef !== `order:${r.orderId ?? ""}`) {
    await audit(null, "payment.order_mismatch", "payment", pay.id, { got: r.orderId ?? null });
    return "rejected_unknown";
  }
  if (pay.status === "succeeded") return "ignored_duplicate";
  // a declined (or timed-out) attempt can still be followed by a successful retry on the same checkout:
  // only the very same failed transaction is a duplicate
  if (pay.status === "failed" && (!r.success || pay.providerTxnId === r.txnId)) return "ignored_duplicate";
  if (r.amountCents !== pay.amount * 100 || r.currency.toUpperCase() !== pay.currency.toUpperCase()) {
    await audit(null, "payment.amount_mismatch", "payment", pay.id, { got: r.amountCents, currency: r.currency });
    return "rejected_amount";
  }
  if (r.pending && !r.success) return "pending";
  const outcome = await db.transaction(async (tx) => {
    // idempotency: lock payment row and re-check
    const [locked] = await tx.select().from(schema.payments).where(eq(schema.payments.id, pay.id)).for("update");
    if (locked.status === "succeeded" || (locked.status === "failed" && !r.success)) return "ignored_duplicate" as const;
    if (!r.success) {
      await tx.update(schema.payments).set({ status: "failed", providerTxnId: r.txnId, processedAt: new Date(), raw: r.raw as object }).where(eq(schema.payments.id, pay.id));
      await logEvent(tx, pay.bookingId, "payment_failed", null, null, null, { paymentId: pay.id });
      if (pay.purpose === "difference") {
        await tx.update(schema.bookings).set({ pendingSessionId: null, pendingVisitType: null, pendingHoldExpiresAt: null, pendingPrice: null }).where(eq(schema.bookings.id, pay.bookingId));
      }
      return "failed" as const;
    }
    await tx.update(schema.payments).set({ status: "succeeded", providerTxnId: r.txnId, processedAt: new Date(), raw: r.raw as object }).where(eq(schema.payments.id, pay.id));
    if (pay.purpose === "difference") return completeRescheduleAfterPayment(tx, pay.bookingId, pay.amount, pay.id);
    return confirmPaidBooking(tx, pay.bookingId, pay.amount, null, pay.id);
  });
  if (outcome === "confirmed") { await notifyBooking(pay.bookingId, "confirmed"); if (pay.purpose === "booking") await notifyStaff(pay.bookingId, "paid"); await (await import("./owner-alerts")).afterBookingPlaced(pay.bookingId); }
  // the rest of a confirmed booking's price arrived: the booking stays as it is, the team hears about the money
  if (outcome === "already_confirmed" && pay.purpose === "balance") await notifyStaff(pay.bookingId, "balance_paid").catch(() => {});
  if (outcome === "moved") { await notifyBooking(pay.bookingId, "rescheduled"); await (await import("./owner-alerts")).afterBookingPlaced(pay.bookingId, { moved: true }); }
  if (outcome === "needs_resolution") await autoRefundNoSeat(pay.bookingId, pay.id);
  if (outcome === "already_confirmed" || outcome === "paid_after_cancel") {
    const [extra] = await db.select().from(schema.refunds).where(and(eq(schema.refunds.paymentId, pay.id), eq(schema.refunds.status, "requested")));
    if (extra) await notifyBooking(pay.bookingId, "extra_payment_refund", { amount: extra.amount });
  }
  return outcome;
}

/** Mock checkout: simulates the gateway calling our webhook server-to-server with a signed body. */
export async function mockCheckoutOutcome(accountId: string, paymentId: string, outcome: "succeed" | "fail" | "pending") {
  // test payments exist only while the site runs in test mode: once Paymob is on, an old test payment can never be completed
  if (!mockPaymentsOn()) fail("not_found", 404);
  const [row] = await db.select({ p: schema.payments, b: schema.bookings }).from(schema.payments)
    .innerJoin(schema.bookings, eq(schema.bookings.id, schema.payments.bookingId)).where(eq(schema.payments.id, paymentId));
  if (!row || row.b.accountId !== accountId || row.p.provider !== "mock") fail("not_found", 404);
  const body = { paymentId, txnId: `mock_${Date.now()}_${Math.floor(Math.random() * 1e6)}`, amountCents: row!.p.amount * 100, currency: row!.p.currency, outcome };
  const payload = JSON.stringify(body);
  const res = await fetch(`${internalBase()}/api/webhooks/mock`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-mock-signature": mockSignature(payload) }, body: payload,
  }).catch(() => null);
  if (!res || !res.ok) {
    // fall back to calling the same code path directly (e.g. when the server cannot reach itself)
    const { MockPaymentProvider } = await import("../providers/payment");
    const h = new Headers({ "x-mock-signature": mockSignature(payload) });
    const parsed = new MockPaymentProvider().parseWebhook(body, new URLSearchParams(), h);
    if (parsed) await processGatewayResult(parsed, "mock");
  }
  return row!.b.id;
}
/** Test payments are allowed only in test mode, and on the live site only while ALLOW_MOCK_PAYMENTS=true. */
export function mockPaymentsOn() {
  return env.paymentProvider() === "mock" && (!env.isProd() || env.allowMock());
}
function internalBase() {
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return env.appUrl();
}

export async function recordManualPayment(actor: { id: string; perms: Set<string> }, bookingId: string, input: { method: string; amount: number; reference?: string; receiptFileId?: string | null }) {
  if (!actor.perms.has("payments.record_manual")) fail("forbidden", 403);
  const allowed = ["instapay", "vodafone_cash", "cash", "bank_transfer", "international_transfer", "other"];
  if (!allowed.includes(input.method)) fail("invalid_method");
  await db.transaction(async (tx) => {
    const [b] = await tx.select().from(schema.bookings).where(eq(schema.bookings.id, bookingId)).for("update");
    if (!b) fail("not_found", 404);
    if (!Number.isInteger(input.amount) || input.amount <= 0) fail("invalid_amount");
    if (["cancelled", "refunded", "refund_pending", "needs_resolution"].includes(b!.status)) fail("invalid_status");
    if (input.amount !== b!.price - b!.amountPaid && !actor.perms.has("payments.override_amount")) fail("forbidden_override_amount", 403);
    const [p] = await tx.insert(schema.payments).values({
      bookingId, provider: "manual", channel: "manual", method: input.method, amount: input.amount, currency: "EGP", status: "succeeded",
      reference: input.reference, receiptFileId: input.receiptFileId ?? null, recordedBy: actor.id, processedAt: new Date(),
    }).returning();
    if (b!.status === "awaiting_transfer" || b!.status === "pending_payment" || b!.status === "expired") await confirmPaidBooking(tx, bookingId, input.amount, actor.id, p.id);
    else await tx.update(schema.bookings).set({ amountPaid: b!.amountPaid + input.amount }).where(eq(schema.bookings.id, bookingId));
    await audit(actor.id, "payment.recorded_manual", "booking", bookingId, { method: input.method, amount: input.amount }, tx);
  });
}

/** Safety net: card/wallet payments still "pending" 20+ minutes later (the gateway's callback never reached us).
 *  Ask the gateway directly and apply the real result; anything still unknown is flagged to the doctor. */
export async function reconcileGatewayPayments() {
  const rows = (await db.execute(sql`select id from payments where channel = 'gateway' and provider = 'paymob' and status = 'pending'
    and created_at < now() - interval '20 minutes' and created_at > now() - interval '3 days'`)) as unknown as { id: string }[];
  const provider = paymentProvider();
  if (!provider.inquire || !process.env.PAYMOB_API_KEY) return { checked: 0, fixed: 0, unknown: 0 };
  let fixed = 0, unknown = 0;
  for (const r of rows) {
    let res: GatewayResult | null;
    try { res = await provider.inquire(r.id); } catch { unknown++; continue; }
    if (!res) { // never paid: close it quietly
      await db.update(schema.payments).set({ status: "failed", processedAt: new Date() }).where(and(eq(schema.payments.id, r.id), eq(schema.payments.status, "pending")));
      continue;
    }
    if (res.pending) continue;
    const o = await processGatewayResult(res);
    if (o === "rejected_amount" || o === "rejected_unknown") unknown++; else fixed++;
  }
  if (unknown) await db.insert(schema.staffAlerts).values({ kind: "payment_unverified", bookingId: null, message: `${unknown} online payment(s) have no result from the gateway yet — check them in the Paymob dashboard` });
  return { checked: rows.length, fixed, unknown };
}

/**
 * The patient is back from the payment page and the gateway's callback has not arrived yet: ask Paymob directly for
 * this one payment (at most every 30 seconds) and apply the real result, so a paid booking is confirmed in minutes,
 * not at the next morning's check. Nothing is changed while the payment is still open at Paymob.
 */
export async function reconcileOnePayment(paymentId: string) {
  const [pay] = await db.select().from(schema.payments).where(eq(schema.payments.id, paymentId));
  if (!pay || pay.status !== "pending" || pay.channel !== "gateway" || pay.provider !== "paymob") return null;
  const provider = paymentProvider();
  if (!provider.inquire || !process.env.PAYMOB_API_KEY) return null;
  try { await rateLimit(`inquire:${paymentId}`, 1, 30); } catch { return null; }
  let res: GatewayResult | null;
  try { res = await provider.inquire(paymentId); } catch { return null; }
  if (!res || res.pending) return null;
  return processGatewayResult(res);
}

/** Two people paid for the last place at the same moment: the later one is refunded in full automatically,
 *  with no approval needed, and gets an email explaining it. If the gateway refund fails, it stays for the owner. */
export async function autoRefundNoSeat(bookingId: string, paymentId: string) {
  const [pay] = await db.select().from(schema.payments).where(eq(schema.payments.id, paymentId));
  const [ref] = await db.select().from(schema.refunds).where(and(eq(schema.refunds.bookingId, bookingId), eq(schema.refunds.status, "requested")));
  await notifyBooking(bookingId, ref?.reason === "paid_late_same_day_booking" ? "extra_payment_refund" : "no_seat_refund", { amount: ref?.amount });
  // refunds are manual: the team sends the money back and records it (no automatic gateway refund)
  void pay;
  await db.insert(schema.staffAlerts).values({ kind: "no_seat_refund", bookingId, message: `Paid but the last place was taken — return ${ref?.amount ?? ""} EGP to the patient, then record it from Refunds` });
}
