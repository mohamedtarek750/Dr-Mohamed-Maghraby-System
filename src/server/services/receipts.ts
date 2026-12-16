import { asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/server/db";

/** Ways of paying that staff record by hand; online methods take their name from the payment methods list. */
const MANUAL: Record<string, [string, string]> = {
  cash: ["نقدًا في العيادة", "Cash at the clinic"],
  instapay: ["إنستاباي", "InstaPay"],
  vodafone_cash: ["فودافون كاش", "Vodafone Cash"],
  bank_transfer: ["تحويل بنكي", "Bank transfer"],
  international_transfer: ["تحويل بنكي دولي", "International bank transfer"],
  other: ["طريقة أخرى", "Other"],
};
const PURPOSE: Record<string, [string, string]> = {
  booking: ["قيمة الكشف", "Visit fee"],
  difference: ["فرق تغيير الموعد", "Difference for a changed appointment"],
  balance: ["باقي قيمة الكشف", "Rest of the visit fee"],
};

export type ReceiptLine = {
  id: string; at: Date; amount: number; currency: string;
  what: [string, string]; method: [string, string];
  /** paid through the online payment gateway (card, wallet…), not handed or transferred to the clinic */
  online: boolean;
  /** the number the patient can quote: the gateway's transaction number, or the transfer reference */
  ref: string | null;
  /** a payment made in test mode: no money moved */
  test: boolean;
};
export type Receipt = Awaited<ReturnType<typeof receiptOf>> & object;

/**
 * The receipt of a booking: every payment that went through and every amount sent back, straight from the money
 * records. Null when nothing was paid (an unpaid hold, a courtesy visit): there is nothing to receipt.
 */
export async function receiptOf(bookingId: string) {
  const [row] = await db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(eq(schema.bookings.id, bookingId));
  if (!row) return null;
  const pays = (await db.select().from(schema.payments).where(eq(schema.payments.bookingId, bookingId)).orderBy(asc(schema.payments.createdAt)))
    .filter((p) => p.status === "succeeded" && p.amount > 0);
  if (!pays.length) return null;
  const keys = [...new Set(pays.map((p) => p.method))];
  const names = new Map((await db.select().from(schema.paymentMethods).where(inArray(schema.paymentMethods.key, keys))).map((m) => [m.key, [m.nameAr, m.nameEn] as [string, string]]));
  const lines: ReceiptLine[] = pays.map((p) => ({
    id: p.id, at: p.processedAt ?? p.createdAt, amount: p.amount, currency: p.currency,
    what: PURPOSE[p.purpose] ?? PURPOSE.booking,
    method: MANUAL[p.method] ?? names.get(p.method) ?? [p.method, p.method],
    online: p.channel === "gateway",
    ref: (p.channel === "gateway" ? p.providerTxnId : p.reference) || null,
    test: p.provider === "mock",
  }));
  const returned = (await db.select().from(schema.refunds).where(eq(schema.refunds.bookingId, bookingId)))
    .filter((r) => r.status === "sent" && r.amount > 0)
    .map((r) => ({ id: r.id, at: r.sentAt ?? r.createdAt, amount: r.amount, method: r.method ? MANUAL[r.method] ?? [r.method, r.method] as [string, string] : null, ref: r.reference || null }))
    .sort((a, b) => +a.at - +b.at);
  const paid = lines.reduce((n, l) => n + l.amount, 0);
  const back = returned.reduce((n, r) => n + r.amount, 0);
  return {
    ...row, lines, returned, paid, back, net: paid - back,
    issuedAt: lines.at(-1)!.at,
    test: lines.some((l) => l.test),
  };
}

/** Whether a booking has a receipt to show (used to offer the button without building the receipt). */
export async function hasReceipt(bookingId: string) {
  const rows = await db.select({ status: schema.payments.status, amount: schema.payments.amount }).from(schema.payments).where(eq(schema.payments.bookingId, bookingId));
  return rows.some((p) => p.status === "succeeded" && p.amount > 0);
}
