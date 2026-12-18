import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db, schema, type Tx } from "../db";
import { bookingCode } from "../lib/crypto";
import { fail, ServiceError } from "../lib/errors";
import { audit, rateLimit } from "../lib/audit";
import { expiryWithinHours, cairoTime, cairoDate, cairoToUtc, addDays } from "../lib/time";

/** Is `at` inside a daily Cairo-time window like 12:00–23:59? */
export function insideWindow(at: Date, open: string, close: string) {
  const t = cairoTime(at);
  return open <= close ? t >= open && t <= close : t >= open || t <= close;
}
import { getSetting, type OnlineRules } from "./settings";
import { onlineOffer, categoryFree, patientGroup, urgentPrice } from "./online-seats";
import { takenSeats, effectiveCapacity, closedForRest } from "./schedule";
import { notifyBooking } from "./notify";

export type Booking = typeof schema.bookings.$inferSelect;
export type VisitType = "regular" | "urgent" | "emergency";
export const ACTIVE_STATUSES = ["pending_payment", "awaiting_transfer", "confirmed"] as const;

export async function logEvent(tx: Tx, bookingId: string, type: string, from: string | null, to: string | null, actorId: string | null, data?: Record<string, unknown>) {
  await tx.insert(schema.bookingEvents).values({ bookingId, type, fromStatus: from, toStatus: to, actorId, data: data ?? null });
}

/** Lock a session row and return it. */
export /** `missing`: what to answer for a period that does not exist (patients get the same answer as for a full one). */
async function lockSession(tx: Tx, sessionId: string, missing: [string, number, Record<string, unknown>?] = ["session_not_found", 404]) {
  const rows = (await tx.execute(sql`select id from sessions where id = ${sessionId} for update`)) as unknown as { id: string }[];
  if (!rows.length) fail(missing[0], missing[1], missing[2]);
  const [s] = await tx.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId));
  return s;
}
async function lockBooking(tx: Tx, bookingId: string) {
  await tx.execute(sql`select id from bookings where id = ${bookingId} for update`);
  const [b] = await tx.select().from(schema.bookings).where(eq(schema.bookings.id, bookingId));
  if (!b) fail("booking_not_found", 404);
  return b!;
}

/** Online consultation tier: lives in Egypt (any nationality) / Egyptian abroad / foreigner abroad. */
export type OnlineTier = "egypt" | "egyptianAbroad" | "foreignAbroad";
export function onlineTier(residence?: string | null, nationality?: string | null): OnlineTier {
  if (!residence || residence === "EG") return "egypt";
  return nationality === "EG" ? "egyptianAbroad" : "foreignAbroad";
}
/** Days from today (Cairo) to a period's date. */
export function daysUntil(date: string, now = new Date()) {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${cairoDate(now)}T00:00:00Z`)) / 86_400_000);
}
/** Patients living abroad pay the "soon" price when the appointment is close to the day they book. */
export function abroadSoon(rules: OnlineRules, tier: OnlineTier, date: string | null | undefined, now = new Date()) {
  return tier !== "egypt" && !!date && rules.abroadSoonPriceDays > 0 && daysUntil(date, now) <= rules.abroadSoonPriceDays;
}
export async function onlineOrBranchPrice(tx: Tx | typeof db, branchId: string, visitType: string, residence?: string | null, nationality?: string | null, sessionDate?: string | null) {
  const [br] = await tx.select().from(schema.branches).where(eq(schema.branches.id, branchId));
  const base = await priceFor(tx, branchId, visitType); // also enforces "offered"
  if (!br?.isOnline) return base;
  // online: the price belongs to the patient's group; an urgent booking never costs less than that
  const cfg = await getSetting("onlineSeats", tx as Tx), group = patientGroup(residence, nationality);
  return visitType === "urgent" ? urgentPrice(cfg, group) : cfg.prices[group];
}

export async function priceFor(tx: Tx | typeof db, branchId: string, visitType: string) {
  const [p] = await tx.select().from(schema.branchPrices).where(and(eq(schema.branchPrices.branchId, branchId), eq(schema.branchPrices.visitType, visitType)));
  if (!p || !p.offered) fail("visit_type_not_offered");
  return p!.price;
}

/** Capacity right now for a visit type, applying the urgent-release rule. */
export async function releaseHoursFor(tx: Tx | typeof db, branchId: string) {
  const [br] = await tx.select({ isOnline: schema.branches.isOnline }).from(schema.branches).where(eq(schema.branches.id, branchId));
  return br?.isOnline ? 0 /* online places are fixed: urgent never becomes regular */ : (await getSetting("policy", tx as Tx)).urgentReleaseHours;
}
export async function capacityNow(tx: Tx, s: typeof schema.sessions.$inferSelect, vt: string, excludeBookingId?: string) {
  const takenU = await takenSeats(tx, s.id, "urgent", excludeBookingId);
  const [br] = await tx.select({ isOnline: schema.branches.isOnline }).from(schema.branches).where(eq(schema.branches.id, s.branchId));
  const cutoff = ""; // same-day cutoff removed: urgent opens only when regular places are full
  const urgentOnly = cutoff ? { from: cairoToUtc(s.date, cutoff), takenRegular: await takenSeats(tx, s.id, "regular", excludeBookingId) } : undefined;
  const cap = effectiveCapacity(s, takenU, await releaseHoursFor(tx, s.branchId), new Date(), urgentOnly);
  return vt === "urgent" ? cap.urgent : cap.regular;
}

/** Throws `period_full` unless a seat is free (or overbooking is allowed). */
/** A place kept for a booking is still free (online: in its own group). */
async function seatStillFree(tx: Tx, s: typeof schema.sessions.$inferSelect, vt: string, category: string | null, excludeBookingId: string) {
  if (category) return categoryFree(tx, s, category, excludeBookingId, vt);
  return (await takenSeats(tx, s.id, vt, excludeBookingId)) < (await capacityNow(tx, s, vt, excludeBookingId));
}

async function assertSeat(tx: Tx, s: typeof schema.sessions.$inferSelect, vt: string, opts: { overbook?: boolean; excludeBookingId?: string } = {}) {
  const taken = await takenSeats(tx, s.id, vt, opts.excludeBookingId);
  const full = taken >= (await capacityNow(tx, s, vt, opts.excludeBookingId));
  if (full && !opts.overbook) fail("period_full", 409, { visitType: vt });
  return { taken, full };
}

/** Unpaid holds one account may keep at once when each is for a different family member. */
export const FAMILY_HOLDS = 3;

/**
 * A transfer whose receipt and reference arrived in time is "under review": its place stays held until staff confirm
 * or reject it and never runs out by itself. It is stored as a hold that ends in the far future, so every seat count
 * (which counts transfer holds that have not ended) keeps holding the place without special cases.
 */
export const UNDER_REVIEW = new Date("9999-12-31T00:00:00Z");
export const underReview = (b: Pick<Booking, "status" | "receiptAt">) => b.status === "awaiting_transfer" && !!b.receiptAt;

/** Manual-transfer places taken in a period right now: waiting for the receipt, or under review. */
export async function pendingTransfers(tx: Tx | typeof db, sessionId: string) {
  const [r] = (await tx.execute(sql`select count(*)::int as n from bookings where session_id = ${sessionId} and status = 'awaiting_transfer' and hold_expires_at > now()`)) as unknown as { n: number }[];
  return Number(r?.n ?? 0);
}

/**
 * Missed receipt windows on an account (online transfers whose receipt and reference did not arrive in time),
 * counted since staff last re-allowed transfers for it. Computed when read: nothing to keep in step.
 */
export async function transferStrikes(tx: Tx | typeof db, accountId: string) {
  const [r] = (await tx.execute(sql`select count(*)::int as n from bookings b join users u on u.id = b.account_id
    where b.account_id = ${accountId} and b.source = 'online' and b.hold_kind = 'transfer' and (u.transfer_reset_at is null or b.created_at > u.transfer_reset_at)
      and (
        (b.receipt_due_at is not null and b.receipt_due_at <= now() and (b.receipt_at is null or b.receipt_at > b.receipt_due_at) and b.status <> 'cancelled')
        -- a transfer the team rejected (no money arrived for the receipt sent) counts too
        or exists (select 1 from booking_events e where e.booking_id = b.id and e.type = 'transfer_rejected')
      )`)) as unknown as { n: number }[];
  return Number(r?.n ?? 0);
}

/** Why manual transfer is not offered to this patient for this period (null = it is offered). Online payment is unaffected. */
export async function transferBlock(tx: Tx | typeof db, opts: { accountId?: string | null; sessionId?: string | null }): Promise<"transfer_period_cap" | "transfer_strikes" | "transfer_too_late" | null> {
  const tr = await getSetting("transfer", tx);
  if (opts.sessionId) {
    // booking closes before the full receipt window would end: the window would be cut short (and a patient who
    // needs the usual time would be counted as missing it), so only online payment is offered for this period
    const [s] = await tx.select({ startsAt: schema.sessions.startsAt }).from(schema.sessions).where(eq(schema.sessions.id, opts.sessionId));
    const policy = await getSetting("policy", tx);
    if (s && s.startsAt.getTime() - policy.closeBeforeMin * 60_000 - Date.now() < tr.receiptWindowMin * 60_000) return "transfer_too_late";
  }
  if (opts.sessionId && tr.maxPendingPerPeriod >= 0 && (await pendingTransfers(tx, opts.sessionId)) >= tr.maxPendingPerPeriod) return "transfer_period_cap";
  if (opts.accountId && tr.strikeLimit > 0 && (await transferStrikes(tx, opts.accountId)) >= tr.strikeLimit) return "transfer_strikes";
  return null;
}

/** Staff (patients.edit) allow manual transfer again for an account that missed too many receipt windows. */
export async function resetTransferStrikes(actor: { id: string; perms: Set<string> }, accountId: string) {
  if (!actor.perms.has("patients.edit")) fail("forbidden", 403);
  const [u] = await db.update(schema.users).set({ transferResetAt: new Date() }).where(and(eq(schema.users.id, accountId), eq(schema.users.kind, "patient"))).returning({ id: schema.users.id });
  if (!u) fail("not_found", 404);
  await audit(actor.id, "patient.transfer_strikes_reset", "user", accountId, {});
}

/* ------------------------------------------------------------------ */
/* Patient: create a hold (payment step)                              */
/* ------------------------------------------------------------------ */
export async function createPatientHold(input: {
  accountId: string; patientId: string; sessionId: string; visitType: VisitType; holdKind: "online" | "transfer" | "kiosk";
  isFollowUp: boolean; consents: Record<string, string>; ip?: string; deviceId?: string; kioskExpiry?: Date;
  residenceCountry?: string | null; nationality?: string | null; passportDocId?: string | null;
}) {
  await rateLimit(`hold:${input.accountId}`, 10, 3600);
  if (input.ip) await rateLimit(`hold-ip:${input.ip}`, 120, 3600); // many patients share one mobile-network address; each account keeps its own limit above
  const policy = await getSetting("policy");
  const contact = await getSetting("contact");
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, input.accountId));
  if (!user || user.kind !== "patient") fail("forbidden", 403);
  if (user!.blocked) fail("account_blocked", 403);
  if (!user!.emailVerifiedAt) fail("email_not_verified", 403);
  const [patient] = await db.select().from(schema.patientProfiles).where(and(eq(schema.patientProfiles.id, input.patientId), eq(schema.patientProfiles.accountId, input.accountId)));
  if (!patient) fail("forbidden", 403);
  if (input.visitType === "emergency") fail("emergency_by_phone"); // emergencies are arranged by phone and recorded by staff
  const consentKeys = ["terms", "privacy"];
  for (const k of consentKeys) if (!input.consents[k]) fail("consent_required");

  return db.transaction(async (tx) => {
    // unpaid holds are serialised per account
    await tx.execute(sql`select id from users where id = ${input.accountId} for update`);
    // starting again for the same person replaces an unfinished card/wallet checkout (and frees the place it kept)
    await tx.execute(sql`update bookings set status = 'expired', hold_expires_at = null where account_id = ${input.accountId} and patient_id = ${input.patientId} and status = 'pending_payment'`);
    const active = sql`((b.status in ('awaiting_transfer', 'pending_payment') and b.hold_expires_at > now()) or b.pending_hold_expires_at > now())`;
    // the usual limit applies per person; family members on the same account may each hold one, up to FAMILY_HOLDS in all
    const [mine] = (await tx.execute(sql`select count(*)::int as n, count(*) filter (where b.patient_id = ${input.patientId})::int as same
      from bookings b where b.account_id = ${input.accountId} and ${active}`)) as unknown as { n: number; same: number }[];
    if (Number(mine.same) >= policy.maxUnpaidHolds || Number(mine.n) >= Math.max(policy.maxUnpaidHolds, FAMILY_HOLDS)) fail("too_many_holds", 429);
    // the same limit across other accounts: same device, same patient phone number; and a looser cap per network address
    const others = sql`b.account_id is distinct from ${input.accountId}`;
    const [byPhone] = (await tx.execute(sql`select count(*)::int as n from bookings b join patient_profiles p on p.id = b.patient_id
      where p.phone = (select phone from patient_profiles where id = ${input.patientId}) and ${others} and ${active}`)) as unknown as { n: number }[];
    if (Number(byPhone.n) >= policy.maxUnpaidHolds) fail("too_many_holds", 429);
    if (input.deviceId) {
      const [byDev] = (await tx.execute(sql`select count(*)::int as n from bookings b where b.device_id = ${input.deviceId} and ${others} and ${active}`)) as unknown as { n: number }[];
      if (Number(byDev.n) >= policy.maxUnpaidHolds) fail("too_many_holds", 429);
    }
    if (input.ip && input.ip !== "local") {
      const [byIp] = (await tx.execute(sql`select count(*)::int as n from bookings b where b.hold_ip = ${input.ip} and ${others} and ${active}`)) as unknown as { n: number }[];
      if (Number(byIp.n) >= 3) fail("too_many_holds", 429);
    }

    const s = await lockSession(tx, input.sessionId, ["period_full", 409, { visitType: input.visitType }]);
    // a rest day answers like a full period: patients never learn the reason
    if (await closedForRest(tx, s)) fail("period_full", 409, { visitType: input.visitType });
    if (await sameDayBooking(tx, input.patientId, s.date)) fail("already_booked_that_day", 409);
    const [branch] = await tx.select().from(schema.branches).where(eq(schema.branches.id, s.branchId));
    if (s.status !== "open" || !branch.active) fail("period_closed");
    if (branch.isOnline && !input.consents.telemedicine) fail("consent_required");
    if (branch.isOnline && (!input.residenceCountry || !input.nationality)) fail("residence_required");
    if (branch.isOnline && input.residenceCountry !== "EG" && !input.passportDocId) fail("passport_required"); // only patients living outside Egypt upload a passport
    if (input.passportDocId) {
      const [d] = await tx.select().from(schema.documents).where(and(eq(schema.documents.id, input.passportDocId), eq(schema.documents.patientId, input.patientId), eq(schema.documents.docType, "passport")));
      if (!d) fail("passport_required");
    }
    if (input.holdKind === "transfer") {
      const tr = await getSetting("transfer", tx);
      if (!insideWindow(new Date(), tr.windowOpen, tr.windowClose)) fail("transfer_closed_now");
      // at most N transfer places per period at once; and none after too many missed receipt windows (online payment stays open)
      const why = await transferBlock(tx, { accountId: input.accountId, sessionId: s.id });
      if (why) fail(why, 409);
    }
    const now = new Date();
    const closesAt = new Date(s.startsAt.getTime() - policy.closeBeforeMin * 60_000);
    if (now >= closesAt) fail("period_closed");
    // online: the place and its price follow the patient's group (never what the browser asked for)
    let visitType = input.visitType, price: number, seatCategory: string | null = null;
    if (branch.isOnline) {
      const o = await onlineOffer(tx, s, input.residenceCountry, input.nationality);
      if (!o) fail("period_full", 409, { visitType: input.visitType });
      visitType = o!.visitType; price = o!.price; seatCategory = o!.category;
    } else {
      if (input.visitType === "urgent") {
        const takenR = await takenSeats(tx, s.id, "regular");
        if (takenR < (await capacityNow(tx, s, "regular"))) fail("urgent_only_when_full");
      }
      price = await priceFor(tx, s.branchId, input.visitType);
      await assertSeat(tx, s, input.visitType);
    }

    let holdExpiresAt: Date;
    // transfer: a short window to send the receipt image and the transaction reference (then the place is held while staff review it)
    if (input.holdKind === "transfer") { const tr = await getSetting("transfer", tx); holdExpiresAt = new Date(Math.min(now.getTime() + tr.receiptWindowMin * 60_000, closesAt.getTime())); }
    else if (input.holdKind === "kiosk" && input.kioskExpiry) holdExpiresAt = input.kioskExpiry < closesAt ? input.kioskExpiry : closesAt;
    else holdExpiresAt = new Date(Math.min(now.getTime() + policy.holdOnlineMin * 60_000, closesAt.getTime()));

    const status = input.holdKind === "transfer" ? "awaiting_transfer" : "pending_payment";
    const [b] = await tx.insert(schema.bookings).values({
      code: bookingCode(), sessionId: s.id, visitType, seatCategory, patientId: patient!.id, accountId: input.accountId,
      status, holdExpiresAt, holdKind: input.holdKind, price, source: "online", receiptDueAt: input.holdKind === "transfer" ? holdExpiresAt : null, deviceId: input.deviceId ?? null, holdIp: input.ip ?? null, isFollowUp: input.isFollowUp,
      consents: input.consents, createdBy: input.accountId,
      residenceCountry: branch.isOnline ? input.residenceCountry : null, nationality: branch.isOnline ? input.nationality : null, passportDocId: input.passportDocId ?? null,
    }).returning();
    await logEvent(tx, b.id, "created", null, status, input.accountId, { holdKind: input.holdKind });
    return b;
  });
}

/* ------------------------------------------------------------------ */
/* Confirmation helpers                                               */
/* ------------------------------------------------------------------ */
export function holdActive(b: Pick<Booking, "status" | "holdExpiresAt">, now = new Date()) {
  return (b.status === "pending_payment" || b.status === "awaiting_transfer") && !!b.holdExpiresAt && b.holdExpiresAt > now;
}
/** Derived (not stored): confirmed bookings marked done, or whose period has started, are "completed" (one state). */
export function displayStatus(b: Pick<Booking, "status" | "holdExpiresAt"> & { noShowAt?: Date | null; seenAt?: Date | null; receiptAt?: Date | null }, startsAt: Date, now = new Date()) {
  if (b.status === "awaiting_transfer" && b.receiptAt) return "under_review";
  if (b.status === "confirmed" && b.noShowAt) return "no_show";
  if (b.status === "confirmed" && b.seenAt) return "completed";
  if (b.status === "confirmed" && startsAt <= now) return "completed";
  if ((b.status === "pending_payment" || b.status === "awaiting_transfer") && b.holdExpiresAt && b.holdExpiresAt <= now) return "expired";
  return b.status;
}

/**
 * Confirm a booking after money arrived. If the hold expired and no seat is free, the booking becomes
 * `needs_resolution`, staff are alerted and a refund request is opened.
 */
export async function confirmPaidBooking(tx: Tx, bookingId: string, paid: number, actorId: string | null, paymentId: string | null) {
  const b = await lockBooking(tx, bookingId);
  /** Money arrived that the booking does not need: keep it on record and ask the team to send it back. */
  const extraMoney = async (extra: number, kind: string, reason: string, msg: string) => {
    await tx.update(schema.bookings).set({ amountPaid: b.amountPaid + paid }).where(eq(schema.bookings.id, b.id));
    if (extra <= 0) return;
    await tx.insert(schema.refunds).values({ bookingId: b.id, paymentId, amount: extra, reason });
    await tx.insert(schema.staffAlerts).values({ kind, bookingId: b.id, message: `${msg} (${b.code}) — أرجع ${extra} جنيه للمريض ثم سجّلها من صفحة الحجز` });
    await logEvent(tx, b.id, kind, b.status, b.status, actorId, { paid, extra });
  };
  if (b.status === "confirmed") {
    // e.g. a second checkout (kiosk + card) both paid: only the part above the price is extra
    await extraMoney(Math.min(paid, b.amountPaid + paid - b.price), "paid_twice", "duplicate_payment", "وصل مبلغ زائد لحجز مؤكد ومدفوع بالفعل");
    return "already_confirmed" as const;
  }
  if (!["pending_payment", "awaiting_transfer", "expired"].includes(b.status)) {
    // the booking was cancelled/refunded/under review: never bring it back by itself
    await extraMoney(paid, "paid_after_cancel", "paid_after_cancellation", "وصل دفع لحجز ملغى أو قيد المراجعة");
    return "paid_after_cancel" as const;
  }
  const s = await lockSession(tx, b.sessionId);
  if (s.status === "cancelled" && actorId) {
    // staff confirmed money sent for a day the clinic closed: it is paid; the team moves it for free or refunds it
    await tx.update(schema.bookings).set({ status: "confirmed", amountPaid: b.amountPaid + paid, confirmedAt: new Date(), holdExpiresAt: null }).where(eq(schema.bookings.id, b.id));
    await tx.insert(schema.staffAlerts).values({ kind: "paid_closed_day", bookingId: b.id, message: `تأكد دفع حجز في يوم أغلقته العيادة (${b.code}) — انقلوا الموعد مجانًا أو ألغوه وأرجعوا المبلغ` });
    await logEvent(tx, b.id, "confirmed", b.status, "confirmed", actorId, { paid, closedDay: true });
    return "confirmed" as const;
  }
  // a gateway payment (no staff member) that lands after the period started, or for a day that is now a rest day,
  // is never confirmed by itself: the money is kept on record, a full refund is opened and staff decide
  if (!actorId) {
    const started = s.startsAt <= new Date();
    if (started || (await closedForRest(tx, s))) {
      await tx.update(schema.bookings).set({ status: "needs_resolution", amountPaid: b.amountPaid + paid, holdExpiresAt: null }).where(eq(schema.bookings.id, b.id));
      await logEvent(tx, b.id, "paid_needs_resolution", b.status, "needs_resolution", null, { paid, reason: started ? "period_started" : "day_closed" });
      await tx.insert(schema.staffAlerts).values({ kind: "paid_no_seat", bookingId: b.id, message: started
        ? `وصل دفع أونلاين بعد بداية الفترة (${b.code}) — انقلوا الموعد مجانًا أو أرجعوا المبلغ`
        : `وصل دفع أونلاين ليوم لم يعد متاحًا للحجز (${b.code}) — انقلوا الموعد مجانًا أو أرجعوا المبلغ` });
      await tx.insert(schema.refunds).values({ bookingId: b.id, paymentId, amount: b.amountPaid + paid, reason: started ? "paid_after_period_started" : "paid_for_unavailable_day" });
      return "needs_resolution" as const;
    }
  }
  const stillHeld = holdActive(b);
  // a hold that is still live (card/wallet checkout or transfer) already keeps its place; an ended one takes it only if still free
  // (a card/wallet hold counts only while its period is open: a day the clinic closed never confirms by itself)
  let seatFree = stillHeld && (b.status === "awaiting_transfer" || s.status === "open");
  if (!seatFree) seatFree = (await seatStillFree(tx, s, b.visitType, b.seatCategory, b.id)) && s.status === "open";
  // an older online checkout finished late while the patient already has another booking that day
  // (staff confirming a transfer or cash decide that themselves)
  const sameDay = seatFree && !actorId ? await sameDayBooking(tx, b.patientId, s.date, b.id) : null;
  if (sameDay) seatFree = false;
  if (seatFree) {
    await tx.update(schema.bookings).set({ status: "confirmed", amountPaid: b.amountPaid + paid, confirmedAt: new Date(), holdExpiresAt: null })
      .where(eq(schema.bookings.id, b.id));
    await logEvent(tx, b.id, "confirmed", b.status, "confirmed", actorId, { paid, lateConfirm: !stillHeld });
    return "confirmed" as const;
  }
  await tx.update(schema.bookings).set({ status: "needs_resolution", amountPaid: b.amountPaid + paid, holdExpiresAt: null }).where(eq(schema.bookings.id, b.id));
  await logEvent(tx, b.id, "paid_needs_resolution", b.status, "needs_resolution", actorId, { paid });
  await tx.insert(schema.staffAlerts).values({ kind: "paid_no_seat", bookingId: b.id, message: sameDay
    ? `وصل دفع متأخر لحجز قديم والمريض له حجز آخر في نفس اليوم (${sameDay}) — ${b.code}`
    : `Payment received after hold expired and the period is full (${b.code})` });
  await tx.insert(schema.refunds).values({ bookingId: b.id, paymentId, amount: b.amountPaid + paid, reason: sameDay ? "paid_late_same_day_booking" : "paid_after_hold_expired_no_seat" });
  return "needs_resolution" as const;
}

/* ------------------------------------------------------------------ */
/* Courtesy visits (no charge)                                        */
/* ------------------------------------------------------------------ */
/**
 * Turns a booking nobody paid for into a courtesy visit (confirmed, price 0, no payment), or back into a normal booking
 * at the listed price, which is then owed. Money already received is never touched: it has to be returned first.
 */
export async function setComplimentary(actor: { id: string; perms: Set<string> }, bookingId: string, on: boolean) {
  if (!actor.perms.has("bookings.complimentary")) fail("forbidden", 403);
  const confirmedNow = await db.transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    if (b.complimentary === on) return false;
    if (b.amountPaid > 0) fail("already_paid", 409);
    if (on) {
      if (!["confirmed", "awaiting_transfer", "pending_payment", "expired"].includes(b.status)) fail("invalid_status");
      await tx.update(schema.bookings).set({ complimentary: true, price: 0, pendingSessionId: null, pendingVisitType: null, pendingSeatCategory: null, pendingHoldExpiresAt: null, pendingPrice: null })
        .where(eq(schema.bookings.id, b.id));
      let confirmed = false;
      if (b.status !== "confirmed") {
        const s = await lockSession(tx, b.sessionId);
        if (s.status !== "open" && s.status !== "emergency") fail("period_closed");
        // the same check a payment goes through: the place is taken now if the hold had ended
        if ((await confirmPaidBooking(tx, b.id, 0, actor.id, null)) !== "confirmed") fail("period_full", 409, { visitType: b.visitType });
        confirmed = true;
      }
      await logEvent(tx, b.id, "made_complimentary", b.status, "confirmed", actor.id, { priceWas: b.price });
      await audit(actor.id, "booking.complimentary", "booking", b.id, { on: true, priceWas: b.price }, tx);
      return confirmed;
    }
    if (b.status !== "confirmed" || b.visitType === "emergency") fail("invalid_status");
    const s = await lockSession(tx, b.sessionId);
    const [br] = await tx.select({ isOnline: schema.branches.isOnline }).from(schema.branches).where(eq(schema.branches.id, s.branchId));
    let price: number;
    if (br?.isOnline) {
      const cfg = await getSetting("onlineSeats", tx);
      const group = patientGroup(b.residenceCountry ?? "EG", b.nationality ?? "EG");
      price = b.visitType === "urgent" ? urgentPrice(cfg, group) : cfg.prices[group];
    } else price = await priceFor(tx, s.branchId, b.visitType);
    await tx.update(schema.bookings).set({ complimentary: false, price }).where(eq(schema.bookings.id, b.id));
    await logEvent(tx, b.id, "complimentary_removed", b.status, b.status, actor.id, { price });
    await audit(actor.id, "booking.complimentary", "booking", b.id, { on: false, price }, tx);
    return false;
  });
  if (confirmedNow) await notifyBooking(bookingId, "confirmed");
  if (confirmedNow) await (await import("./owner-alerts")).afterBookingPlaced(bookingId);
  if (on) await (await import("./owner-alerts")).alertMoneyException(actor.id, bookingId, "courtesy");
}

/* ------------------------------------------------------------------ */
/* Manual transfer queue (staff)                                      */
/* ------------------------------------------------------------------ */
export async function confirmTransfer(actorId: string, bookingId: string,
  input: { method: string; reference?: string; receiptFileId?: string | null; amount?: number; acceptDifferent?: boolean },
  opts: { mayOverride?: boolean } = {}) {
  if (!["instapay", "vodafone_cash", "international_transfer"].includes(input.method)) fail("invalid_method");
  const res = await db.transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    if (b.status !== "awaiting_transfer" && b.status !== "expired") fail("invalid_status");
    if (input.amount != null && (!Number.isInteger(input.amount) || input.amount <= 0)) fail("invalid_amount");
    // patients' own transfers: staff type the transaction reference and the amount they see in the banking app
    if (b.source === "online") {
      if (!input.reference?.trim() || input.reference.trim().length < 4) fail("reference_required");
      if (input.amount == null) fail("amount_required");
    }
    const due = b.price - b.amountPaid;
    const amount = input.amount ?? due;
    // a different amount than what is owed: only with the "change amount" permission (checked here, against the locked
    // booking), and only once the staff member has seen the difference and confirmed it
    if (amount !== due) {
      if (!opts.mayOverride) fail("forbidden_override_amount", 403);
      if (!input.acceptDifferent) fail("transfer_amount_differs", 409, { expected: due, received: amount });
    }
    const [p] = await tx.insert(schema.payments).values({
      bookingId: b.id, provider: "manual", channel: "manual", method: input.method, amount, currency: b.currency, status: "succeeded",
      reference: input.reference, receiptFileId: input.receiptFileId ?? null, recordedBy: actorId, processedAt: new Date(),
    }).returning();
    // staff confirmed the money before the receipt window ended: the patient met it (never a missed window)
    if (!b.receiptAt && b.receiptDueAt && b.receiptDueAt > new Date()) await tx.update(schema.bookings).set({ receiptAt: new Date() }).where(eq(schema.bookings.id, b.id));
    const r = await confirmPaidBooking(tx, b.id, amount, actorId, p.id);
    const detail = { method: input.method, amount, expected: due, ...(amount !== due ? { difference: amount - due } : {}) };
    if (amount !== due && r !== "needs_resolution") {
      // the booking is confirmed either way; the difference is flagged for the team (and more than owed is to be returned)
      if (amount > due) await tx.insert(schema.refunds).values({ bookingId: b.id, paymentId: p.id, amount: amount - due, reason: "transfer_more_than_price" });
      await tx.insert(schema.staffAlerts).values({ kind: "transfer_amount_differs", bookingId: b.id, message: amount > due
        ? `تأكد تحويل (${b.code}) بمبلغ ${amount} جنيه والمطلوب ${due} — أرجع ${amount - due} جنيه للمريض ثم سجّلها من صفحة الحجز`
        : `تأكد تحويل (${b.code}) بمبلغ ${amount} جنيه والمطلوب ${due} — باقي ${due - amount} جنيه على المريض` });
    }
    // the hold had ended and the period is full: the money is recorded, a full refund is requested, and staff move the
    // booking to another period at no charge (the refund request is then dropped) or send the refund
    if (r === "needs_resolution") { await audit(actorId, "booking.transfer_confirmed_no_seat", "booking", b.id, detail, tx); return r; }
    await audit(actorId, "booking.transfer_confirmed", "booking", b.id, detail, tx);
    return r;
  });
  if (res !== "needs_resolution") await notifyBooking(bookingId, "confirmed");
  if (res !== "needs_resolution") await (await import("./owner-alerts")).afterBookingPlaced(bookingId);
  return res;
}

export async function rejectTransfer(actorId: string, bookingId: string, reason?: string) {
  await db.transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    if (b.status !== "awaiting_transfer") fail("invalid_status");
    await tx.update(schema.bookings).set({ status: "cancelled", holdExpiresAt: null, cancelReason: reason ?? "transfer_rejected", cancelledBy: "staff" }).where(eq(schema.bookings.id, b.id));
    await logEvent(tx, b.id, "transfer_rejected", b.status, "cancelled", actorId, { reason });
    await audit(actorId, "booking.transfer_rejected", "booking", b.id, { reason }, tx);
  });
  await notifyBooking(bookingId, "cancelled");
  await freed(bookingId);
}

/** Revive an expired transfer booking if a seat is still free. */
export async function reviveBooking(actorId: string, bookingId: string) {
  const policy = await getSetting("policy");
  const contact = await getSetting("contact");
  await db.transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    const expired = b.status === "expired" || ((b.status === "awaiting_transfer" || b.status === "pending_payment") && !holdActive(b));
    if (!expired) fail("invalid_status");
    const s = await lockSession(tx, b.sessionId);
    if (b.seatCategory) { if (!(await categoryFree(tx, s, b.seatCategory, b.id, b.visitType))) fail("period_full", 409, { visitType: b.visitType }); }
    else await assertSeat(tx, s, b.visitType, { excludeBookingId: b.id });
    const closesAt = new Date(s.startsAt.getTime() - policy.closeBeforeMin * 60_000);
    const exp = expiryWithinHours(new Date(), policy.holdTransferMin, contact.open, contact.close, closesAt > new Date() ? closesAt : s.startsAt);
    await tx.update(schema.bookings).set({ status: "awaiting_transfer", holdExpiresAt: exp, holdKind: "transfer" }).where(eq(schema.bookings.id, b.id));
    await logEvent(tx, b.id, "revived", b.status, "awaiting_transfer", actorId);
    await audit(actorId, "booking.revived", "booking", b.id, {}, tx);
  });
}

/* ------------------------------------------------------------------ */
/* Staff manual booking                                               */
/* ------------------------------------------------------------------ */
export async function createManualBooking(actor: { id: string; perms: Set<string> }, input: {
  sessionId: string; visitType: VisitType; patientId: string; isFollowUp?: boolean;
  payment: { method: string; amount?: number; reference?: string; receiptFileId?: string | null } | null;
  saveAs: "confirmed" | "awaiting_transfer"; notes?: string; allowSameDay?: boolean;
  /** emergency agreed by phone: any time, no place limit; the amount is what was agreed */
  emergencyTime?: string;
  /** online consultations: price and place follow where the patient lives */
  residenceCountry?: string | null; nationality?: string | null;
  /** a courtesy visit: confirmed at no charge and with no payment, so it is never counted as income */
  complimentary?: boolean;
}) {
  if (!actor.perms.has("bookings.create_manual")) fail("forbidden", 403);
  const courtesy = !!input.complimentary;
  if (courtesy && !actor.perms.has("bookings.complimentary")) fail("forbidden", 403);
  if (courtesy && (input.saveAs !== "confirmed" || input.payment)) fail("invalid_input");
  const policy = await getSetting("policy");
  const contact = await getSetting("contact");
  const result = await db.transaction(async (tx) => {
    const s = await lockSession(tx, input.sessionId);
    const emergency = input.visitType === "emergency";
    if (emergency && s.status !== "emergency") fail("invalid_input");
    // rest week: only a one-off period added for that day (schedule.manage_exceptions) takes bookings
    if (await closedForRest(tx, s)) fail("rest_week", 409);
    // emergencies are agreed by phone and only recorded here: no place limit, and today's finished periods are allowed
    if (!emergency && s.status !== "open") fail("period_closed");
    if (!emergency && s.endsAt <= new Date()) fail("period_closed"); // never book into a period that is over
    const [sbr] = await tx.select({ isOnline: schema.branches.isOnline }).from(schema.branches).where(eq(schema.branches.id, s.branchId));
    const online = !!sbr?.isOnline && !emergency;
    let visitType = input.visitType, seatCategory: string | null = null, price: number, full = false;
    if (online) {
      if (!input.residenceCountry || !input.nationality) fail("residence_required");
      // the place and price follow the patient's group; with "overbook" staff may still add them to a full period
      const o = await onlineOffer(tx, s, input.residenceCountry, input.nationality);
      if (o) { visitType = o.visitType; seatCategory = o.category; price = o.price; }
      else {
        if (!actor.perms.has("bookings.overbook")) fail("period_full", 409, { visitType: input.visitType });
        const cfg = await getSetting("onlineSeats", tx);
        const group = patientGroup(input.residenceCountry, input.nationality);
        seatCategory = input.visitType === "urgent" ? "urgent" : group;
        price = input.visitType === "urgent" ? urgentPrice(cfg, group) : cfg.prices[group]; full = true;
      }
    } else {
      price = emergency ? (input.payment?.amount ?? 0) : await priceFor(tx, s.branchId, input.visitType);
      if (!emergency) full = (await assertSeat(tx, s, input.visitType, { overbook: actor.perms.has("bookings.overbook") })).full;
    }
    if (courtesy) price = 0;
    const [patient] = await tx.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.id, input.patientId));
    if (!patient) fail("patient_not_found", 404);
    if (!input.allowSameDay && !emergency) { const dup = await sameDayBooking(tx, patient!.id, s.date); if (dup) fail("already_booked_that_day", 409, { code: dup }); }
    let amount = price;
    if (!emergency && input.payment?.amount != null && input.payment.amount !== price) {
      if (!actor.perms.has("payments.override_amount")) fail("forbidden_override_amount", 403);
      amount = input.payment.amount;
    }
    const confirmed = input.saveAs === "confirmed";
    if (confirmed && !courtesy && !input.payment) fail("payment_required");
    if (confirmed && !courtesy && !actor.perms.has("payments.record_manual")) fail("forbidden", 403);
    const closesAt = emergency ? s.endsAt : s.startsAt;
    const [b] = await tx.insert(schema.bookings).values({
      code: bookingCode(), sessionId: s.id, visitType, seatCategory, patientId: patient!.id, accountId: patient!.accountId,
      status: confirmed ? "confirmed" : "awaiting_transfer",
      holdExpiresAt: confirmed ? null : expiryWithinHours(new Date(), policy.holdTransferMin, contact.open, contact.close, closesAt),
      holdKind: confirmed ? null : "transfer", price, amountPaid: confirmed ? amount : 0, source: "staff", complimentary: courtesy,
      isFollowUp: !!input.isFollowUp || (await cameBefore(tx, patient.id)), createdBy: actor.id, confirmedAt: confirmed ? new Date() : null, overbooked: full,
      internalNotes: input.notes || null, appointmentTime: emergency ? input.emergencyTime ?? null : null,
      residenceCountry: online ? input.residenceCountry : null, nationality: online ? input.nationality : null,
    }).returning();
    if (confirmed && input.payment) {
      await tx.insert(schema.payments).values({
        bookingId: b.id, provider: "manual", channel: "manual", method: input.payment.method, amount, currency: "EGP", status: "succeeded",
        reference: input.payment.reference, receiptFileId: input.payment.receiptFileId ?? null, recordedBy: actor.id, processedAt: new Date(),
      });
    }
    await logEvent(tx, b.id, "created_by_staff", null, b.status, actor.id, { overbooked: full, ...(courtesy ? { complimentary: true } : {}) });
    await audit(actor.id, "booking.manual_created", "booking", b.id, { overbooked: full }, tx);
    if (courtesy) await audit(actor.id, "booking.complimentary", "booking", b.id, { on: true }, tx);
    return b;
  });
  if (result.accountId) await notifyBooking(result.id, result.status === "confirmed" ? "confirmed" : "awaiting_transfer");
  await (await import("./owner-alerts")).afterBookingPlaced(result.id, { byStaff: actor.id });
  return result;
}

/* ------------------------------------------------------------------ */
/* Reschedule                                                         */
/* ------------------------------------------------------------------ */
export type RescheduleResult = { kind: "moved"; booking: Booking } | { kind: "needs_payment"; booking: Booking; difference: number };

export async function rescheduleBooking(actor: { id: string; isPatient: boolean; perms: Set<string> }, bookingId: string, target: { sessionId: string; visitType: VisitType; reason?: string; appointmentTime?: string; callByPhone?: boolean; residenceCountry?: string; nationality?: string;
  /** moved by staff because the clinic changed the schedule: the patient goes on the "Must inform" list */
  scheduleChange?: boolean }): Promise<RescheduleResult> {
  const policy = await getSetting("policy");
  let fromDate = "", fromSession = "";
  const result = await db.transaction(async (tx): Promise<RescheduleResult> => {
    const b = await lockBooking(tx, bookingId);
    // patients change bookings through the clinic team, except the one free move after the clinic changed the period's time
    const free = actor.isPatient && b.accountId === actor.id && !!b.freeChangeUntil && b.freeChangeUntil > new Date();
    if (actor.isPatient && !free) fail("contact_clinic_to_reschedule", 403);
    if (!actor.isPatient && !actor.perms.has("bookings.reschedule")) fail("forbidden", 403);
    const resolving = !actor.isPatient && b.status === "needs_resolution";
    // a schedule change may also move a place that is still held (waiting for payment or for the transfer review)
    const movingHold = !actor.isPatient && !!target.scheduleChange && holdActive(b);
    if (b.status !== "confirmed" && !resolving && !movingHold) fail("invalid_status");
    if (b.sessionId === target.sessionId && b.visitType === target.visitType && !resolving) fail("same_slot");
    const [cur] = await tx.select().from(schema.sessions).where(eq(schema.sessions.id, b.sessionId));
    const now = new Date();
    const started = cur.startsAt <= now;
    const clinicClosed = cur.status === "cancelled"; // the clinic closed that day: free move, no limits
    if (actor.isPatient && !clinicClosed && !free) {
      if (started) fail("booking_locked");
      if (cur.startsAt.getTime() - policy.rescheduleCutoffHours * 3600_000 <= now.getTime()) fail("reschedule_cutoff_passed");
      if (b.rescheduleCount >= policy.maxReschedules) fail("reschedule_limit");
    } else if (started && !clinicClosed) {
      if (!actor.perms.has("bookings.reschedule_past")) fail("forbidden", 403);
      if (!target.reason?.trim()) fail("reason_required");
    }
    // lock both sessions in a stable order to avoid deadlocks
    for (const sid of [...new Set([b.sessionId, target.sessionId])].sort()) await lockSession(tx, sid, actor.isPatient ? ["period_full", 409, { visitType: target.visitType }] : undefined);
    const [tgt] = await tx.select().from(schema.sessions).where(eq(schema.sessions.id, target.sessionId));
    if (tgt.status !== "open") fail("period_closed");
    if (await closedForRest(tx, tgt)) fail(actor.isPatient ? "period_full" : "rest_week", 409);
    // the free move stays in the same clinic and visit type, so no price difference arises
    if (free && (tgt.branchId !== cur.branchId || target.visitType !== b.visitType)) fail("invalid_input");
    if (tgt.endsAt <= now) fail("period_closed"); // never move into a period that is over
    if (actor.isPatient && tgt.date !== cur.date && (await sameDayBooking(tx, b.patientId, tgt.date, b.id))) fail("already_booked_that_day", 409);
    if (actor.isPatient && tgt.startsAt.getTime() - policy.closeBeforeMin * 60_000 <= now.getTime()) fail("period_closed");
    const [tb] = await tx.select({ isOnline: schema.branches.isOnline }).from(schema.branches).where(eq(schema.branches.id, tgt.branchId));
    // online: the place and price follow where the patient lives (a clinic patient moving online must say so first)
    const residence = b.residenceCountry ?? target.residenceCountry ?? null, nationality = b.nationality ?? target.nationality ?? null;
    let targetPrice: number, overbooked = false, targetCategory: string | null = null;
    if (tb?.isOnline) {
      if (!residence || !nationality) fail("residence_required");
      const o = await onlineOffer(tx, tgt, residence, nationality, b.id);
      if (o) { target.visitType = o.visitType; targetCategory = o.category; targetPrice = o.price; }
      else {
        if (actor.isPatient || !actor.perms.has("bookings.overbook")) fail("period_full", 409, { visitType: target.visitType });
        const cfg = await getSetting("onlineSeats", tx);
        const group = patientGroup(residence, nationality);
        targetCategory = target.visitType === "urgent" ? "urgent" : group;
        targetPrice = target.visitType === "urgent" ? urgentPrice(cfg, group) : cfg.prices[group]; overbooked = true;
      }
    } else {
      targetPrice = await priceFor(tx, tgt.branchId, target.visitType);
      overbooked = (await assertSeat(tx, tgt, target.visitType, { excludeBookingId: b.id, overbook: !actor.isPatient && actor.perms.has("bookings.overbook") })).full;
    }
    if (b.complimentary) targetPrice = 0; // a courtesy visit stays one wherever it is moved
    const diff = targetPrice - b.amountPaid;

    if (diff > 0 && actor.isPatient && !clinicClosed && !free) {
      const exp = new Date(Math.min(now.getTime() + policy.holdOnlineMin * 60_000, tgt.startsAt.getTime() - policy.closeBeforeMin * 60_000));
      const [u] = await tx.update(schema.bookings).set({ pendingSessionId: tgt.id, pendingVisitType: target.visitType, pendingSeatCategory: targetCategory, pendingHoldExpiresAt: exp, pendingPrice: targetPrice })
        .where(eq(schema.bookings.id, b.id)).returning();
      await logEvent(tx, b.id, "reschedule_pending_payment", b.status, b.status, actor.id, { to: tgt.id, difference: diff });
      return { kind: "needs_payment", booking: u, difference: diff };
    }
    const keepTime = !actor.isPatient && tb?.isOnline && target.appointmentTime ? { appointmentTime: target.appointmentTime, callByPhone: !!target.callByPhone } : { appointmentTime: null };
    const [u] = await tx.update(schema.bookings).set({
      ...keepTime, overbooked, ...(tb?.isOnline ? { residenceCountry: residence, nationality } : {}), sessionId: tgt.id, visitType: target.visitType, seatCategory: targetCategory, price: free || target.scheduleChange || resolving ? b.price : targetPrice,
      // a move forced by a schedule change costs the patient nothing
      ...(resolving ? { status: "confirmed", confirmedAt: new Date() } : {}),
      rescheduleCount: b.rescheduleCount + (actor.isPatient && !clinicClosed && !free ? 1 : 0),
      ...(free ? { freeChangeUntil: null } : {}),
      pendingSessionId: null, pendingVisitType: null, pendingHoldExpiresAt: null, pendingPrice: null, meetingLink: null, callStatus: "not_called", noShowAt: null,
    }).where(eq(schema.bookings.id, b.id)).returning();
    // a paid booking without a place, now moved to a free one: the refund opened for it is no longer needed
    if (resolving) await tx.update(schema.refunds).set({ status: "rejected" }).where(and(eq(schema.refunds.bookingId, b.id), eq(schema.refunds.status, "requested"), inArray(schema.refunds.reason, ["paid_after_hold_expired_no_seat", "paid_late_same_day_booking"])));
    await logEvent(tx, b.id, free ? "free_reschedule_after_schedule_change" : "rescheduled", b.status, resolving ? "confirmed" : b.status, actor.id, { from: b.sessionId, to: tgt.id, reason: target.reason, staffDifference: !actor.isPatient ? diff : undefined });
    if (diff < 0 && policy.refundDifference && actor.isPatient && !free) {
      await tx.insert(schema.refunds).values({ bookingId: b.id, amount: -diff, reason: "reschedule_cheaper_difference" });
      await tx.insert(schema.staffAlerts).values({ kind: "money_to_return", bookingId: b.id, message: `نقل المريض حجزه ${b.code} إلى موعد أرخص: يجب رد ${-diff} جنيه له. اتفقوا معه على واتساب ثم سجّلوا المبلغ من صفحة الحجز.` });
    }
    if (!actor.isPatient) await audit(actor.id, started ? "booking.reschedule_past" : "booking.rescheduled", "booking", b.id, { reason: target.reason, from: b.sessionId, to: tgt.id }, tx);
    if (!actor.isPatient && target.scheduleChange) {
      const { addNotice, slotOf } = await import("./schedule-changes");
      await addNotice(tx, b.id, "moved", await slotOf(tx, cur.id), await slotOf(tx, tgt.id));
    }
    fromDate = cur.date; fromSession = cur.id;
    return { kind: "moved", booking: u };
  });
  if (result.kind === "moved") await notifyBooking(bookingId, "rescheduled", { note: `الموعد السابق كان يوم ${fromDate} وتم نقله للموعد الموضح أعلاه. / Your previous appointment was on ${fromDate}; it has been moved to the time above.` });
  // a booking moved by staff to clear a period for a schedule change (closing a day, removing a period) frees no place
  // anyone can take: the period is about to close, so nobody waiting for it is told a place opened
  if (result.kind === "moved" && fromSession && !(target.scheduleChange && !actor.isPatient)) await freed(bookingId, fromSession);
  if (result.kind === "moved") await (await import("./owner-alerts")).afterBookingPlaced(bookingId, { moved: true });
  return result;
}

/** Called when a difference payment succeeds: move to the held seat in the same transaction. */
export async function completeRescheduleAfterPayment(tx: Tx, bookingId: string, paid: number, paymentId: string) {
  const b = await lockBooking(tx, bookingId);
  if (!b.pendingSessionId || !b.pendingVisitType) {
    // e.g. a retry that succeeded after the first attempt failed and cleared the request: return the money
    await tx.insert(schema.refunds).values({ bookingId: b.id, paymentId, amount: paid, reason: "difference_paid_nothing_pending" });
    await tx.insert(schema.staffAlerts).values({ kind: "difference_no_seat", bookingId: b.id, message: `وصل دفع فرق نقل موعد ولا يوجد نقل معلّق (${b.code}) — أرجعوا ${paid} جنيه للمريض أو انقلوا الموعد يدويًا` });
    await logEvent(tx, b.id, "difference_paid_nothing_pending", b.status, b.status, null, { paid });
    return "refund_opened" as const;
  }
  const s = await lockSession(tx, b.pendingSessionId);
  const held = !!b.pendingHoldExpiresAt && b.pendingHoldExpiresAt > new Date();
  let ok = held;
  if (!ok) ok = (await seatStillFree(tx, s, b.pendingVisitType, b.pendingSeatCategory, b.id)) && s.status === "open";
  // never move into a period that already started, or into a day that is now a rest day
  if (ok && (s.startsAt <= new Date() || (await closedForRest(tx, s)))) ok = false;
  if (!ok || b.status !== "confirmed") {
    // original booking untouched; refund the difference
    await tx.update(schema.bookings).set({ pendingSessionId: null, pendingVisitType: null, pendingSeatCategory: null, pendingHoldExpiresAt: null, pendingPrice: null }).where(eq(schema.bookings.id, b.id));
    await tx.insert(schema.refunds).values({ bookingId: b.id, paymentId, amount: paid, reason: "difference_paid_no_seat" });
    await tx.insert(schema.staffAlerts).values({ kind: "difference_no_seat", bookingId: b.id, message: `Difference paid but target seat no longer free (${b.code})` });
    await logEvent(tx, b.id, "reschedule_failed_after_payment", b.status, b.status, null, { paid });
    return "refund_opened" as const;
  }
  await tx.update(schema.bookings).set({
    sessionId: s.id, visitType: b.pendingVisitType, seatCategory: b.pendingSeatCategory, price: b.pendingPrice ?? b.price, amountPaid: b.amountPaid + paid,
    rescheduleCount: b.rescheduleCount + 1, pendingSessionId: null, pendingVisitType: null, pendingSeatCategory: null, pendingHoldExpiresAt: null, pendingPrice: null,
    meetingLink: null, callStatus: "not_called",
  }).where(eq(schema.bookings.id, b.id));
  await logEvent(tx, b.id, "rescheduled", "confirmed", "confirmed", b.accountId, { from: b.sessionId, to: s.id, paidDifference: paid });
  return "moved" as const;
}

export async function cancelPendingReschedule(accountId: string, bookingId: string) {
  await db.update(schema.bookings).set({ pendingSessionId: null, pendingVisitType: null, pendingHoldExpiresAt: null, pendingPrice: null })
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.accountId, accountId)));
}

/* ------------------------------------------------------------------ */
/* Cancellation & refunds                                             */
/* ------------------------------------------------------------------ */
export async function cancelByPatient(accountId: string, bookingId: string) {
  const res = await db.transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    if (b.accountId !== accountId) fail("not_found", 404);
    if (b.status === "pending_payment" || b.status === "awaiting_transfer") {
      await tx.update(schema.bookings).set({ status: "cancelled", holdExpiresAt: null, cancelledBy: "patient" }).where(eq(schema.bookings.id, b.id));
      await logEvent(tx, b.id, "cancelled", b.status, "cancelled", accountId);
      return { refund: 0 };
    }
    if (b.status !== "confirmed") fail("invalid_status");
    // a paid booking is cancelled by the clinic team after agreeing the refund with the patient on WhatsApp
    // (also after a schedule change: the free move stays on the site, the full-refund cancel goes through WhatsApp)
    return fail("contact_clinic_to_cancel", 403);
  });
  await notifyBooking(bookingId, "cancelled", { amount: res.refund || undefined });
  await freed(bookingId);
  return res;
}

export type Returned = { amount: number; method: string; reference?: string };
export async function cancelByStaff(actor: { id: string; perms: Set<string> }, bookingId: string, reason: string, byClinic = false, returned?: Returned, opts: { scheduleChange?: boolean } = {}) {
  if (opts.scheduleChange) byClinic = true; // a schedule change is the clinic's doing: always a full refund
  if (!actor.perms.has("bookings.cancel")) fail("forbidden", 403);
  if (!reason.trim()) fail("reason_required");
  if (returned && !actor.perms.has("payments.record_manual") && !actor.perms.has("payments.refund")) fail("forbidden", 403);
  let sentAmount = 0;
  await db.transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    if (!["confirmed", "pending_payment", "awaiting_transfer", "needs_resolution"].includes(b.status)) fail("invalid_status");
    const [cs] = await tx.select().from(schema.sessions).where(eq(schema.sessions.id, b.sessionId));
    // a day the clinic closed can still be cancelled (and refunded) after its date has passed
    if (cs && cs.startsAt <= new Date() && cs.status !== "cancelled") fail("booking_locked");
    // what the clinic still holds for this booking (paid minus what already went back)
    const t = await refundTotals(tx, b.id);
    const room = Math.max(0, b.amountPaid - t.sent);
    if (returned && (!Number.isInteger(returned.amount) || returned.amount < 0 || returned.amount > room)) fail("invalid_amount");
    // staff already sent the money back by hand: record it now (no separate approval step)
    const to = room > 0 ? (returned ? (returned.amount > 0 ? "refunded" : "cancelled") : "refund_pending") : t.sent > 0 ? "refunded" : "cancelled";
    await tx.update(schema.bookings).set({ status: to, holdExpiresAt: null, cancelReason: reason, cancelledBy: byClinic ? "clinic" : "staff", pendingSessionId: null, pendingHoldExpiresAt: null }).where(eq(schema.bookings.id, b.id));
    if (room > 0) {
      const [pay] = await tx.select().from(schema.payments).where(and(eq(schema.payments.bookingId, b.id), eq(schema.payments.status, "succeeded"))).orderBy(desc(schema.payments.createdAt)).limit(1);
      if (returned) {
        // the money handed back now settles every refund still open on this booking
        await tx.update(schema.refunds).set({ status: "rejected" }).where(and(eq(schema.refunds.bookingId, b.id), inArray(schema.refunds.status, ["requested", "approved"])));
        if (returned.amount > 0) await tx.insert(schema.refunds).values({ bookingId: b.id, paymentId: pay?.id ?? null, amount: returned.amount, reason: byClinic ? "clinic_cancelled" : `staff: ${reason}`,
          status: "sent", method: returned.method, reference: returned.reference, approvedBy: actor.id, approvedAt: new Date(), sentAt: new Date() });
        sentAmount = returned.amount;
      } else if (room - t.open > 0) {
        await tx.insert(schema.refunds).values({ bookingId: b.id, paymentId: pay?.id ?? null, amount: room - t.open, reason: byClinic ? "clinic_cancelled" : `staff: ${reason}` });
        await tx.insert(schema.staffAlerts).values({ kind: "money_to_return", bookingId: b.id, message: `أُلغي الحجز ${b.code} ويجب رد ${room - t.open} جنيه للمريض: اتفقوا معه على واتساب، ثم سجّلوا المبلغ المردود من صفحة الحجز.` });
      }
    }
    await logEvent(tx, b.id, byClinic ? "cancelled_by_clinic" : "cancelled_by_staff", b.status, to, actor.id, { reason, returned });
    if (opts.scheduleChange && b.status === "confirmed") {
      const { addNotice, slotOf } = await import("./schedule-changes");
      await addNotice(tx, b.id, "cancelled", await slotOf(tx, b.sessionId), null);
    }
    await audit(actor.id, "booking.cancelled", "booking", b.id, { reason, byClinic, returned }, tx);
  });
  if (sentAmount > 0) await notifyBooking(bookingId, "refund_sent", { amount: sentAmount });
  if (sentAmount > 0) await (await import("./owner-alerts")).alertMoneyException(actor.id, bookingId, "refund", { amount: sentAmount, method: returned?.method });
  await notifyBooking(bookingId, "cancelled", { note: byClinic ? "يمكنك نقل موعدك مجانًا أو استرداد المبلغ كاملًا — تواصل مع العيادة. / You can move your appointment for free or get a full refund — contact the clinic." : undefined });
  // cancelled to clear a period for a schedule change: the period is about to close, so nobody waiting is told a place opened
  if (!opts.scheduleChange) await freed(bookingId);
}

export async function approveRefund(actor: { id: string; perms: Set<string> }, refundId: string, amount?: number) {
  if (!actor.perms.has("payments.refund")) fail("forbidden", 403);
  const { refund, payment } = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from refunds where id = ${refundId} for update`);
    const [r] = await tx.select().from(schema.refunds).where(eq(schema.refunds.id, refundId));
    if (!r || r.status !== "requested") fail("invalid_status");
    const amt = amount ?? r!.amount;
    if (!Number.isInteger(amt) || amt < 0) fail("invalid_amount");
    const [bk] = await tx.select({ paid: schema.bookings.amountPaid }).from(schema.bookings).where(eq(schema.bookings.id, r!.bookingId));
    if (amt > (await refundRoom(tx, r!.bookingId, bk?.paid ?? 0, r!.id))) fail("invalid_amount");
    const [p] = r!.paymentId ? await tx.select().from(schema.payments).where(eq(schema.payments.id, r!.paymentId)) : [];
    await tx.update(schema.refunds).set({ status: "approved", amount: amt, approvedBy: actor.id, approvedAt: new Date() }).where(eq(schema.refunds.id, r!.id));
    await audit(actor.id, "refund.approved", "refund", r!.id, { amount: amt }, tx);
    return { refund: { ...r!, amount: amt }, payment: p };
  });
  await notifyBooking(refund.bookingId, "refund_approved", { amount: refund.amount });
  void payment; // refunds are sent by hand (InstaPay, cash...) and then marked as sent
  if (refund.amount === 0) await markRefundSent(actor, refund.id, { method: "none" });
}

export async function markRefundSent(actor: { id: string; perms: Set<string> }, refundId: string, input: { method: string; reference?: string; providerRef?: string }) {
  if (!actor.perms.has("payments.refund")) fail("forbidden", 403);
  const r = await db.transaction(async (tx) => {
    const [r] = await tx.select().from(schema.refunds).where(eq(schema.refunds.id, refundId));
    if (!r || r.status !== "approved") fail("invalid_status");
    await tx.update(schema.refunds).set({ status: "sent", method: input.method, reference: input.reference, providerRef: input.providerRef, sentAt: new Date() }).where(eq(schema.refunds.id, refundId));
    await settleRefundStatus(tx, r!.bookingId, actor.id, refundId);
    await audit(actor.id, "refund.sent", "refund", refundId, { method: input.method, reference: input.reference }, tx);
    return r!;
  });
  if (r.amount > 0) await notifyBooking(r.bookingId, "refund_sent", { amount: r.amount });
  if (r.amount > 0) await (await import("./owner-alerts")).alertMoneyException(actor.id, r.bookingId, "refund", { amount: r.amount, method: input.method });
}

export async function rejectRefund(actor: { id: string; perms: Set<string> }, refundId: string) {
  if (!actor.perms.has("payments.refund")) fail("forbidden", 403);
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(schema.refunds).where(eq(schema.refunds.id, refundId));
    if (!r || r.status !== "requested") fail("invalid_status");
    await tx.update(schema.refunds).set({ status: "rejected", approvedBy: actor.id, approvedAt: new Date() }).where(eq(schema.refunds.id, refundId));
    await settleRefundStatus(tx, r!.bookingId, actor.id, refundId);
    await audit(actor.id, "refund.rejected", "refund", refundId, {}, tx);
  });
}

/** Marks expired holds (cosmetic: seat counting already ignores them). Sends expiry emails once. */
export async function sweepExpiredHolds() {
  // a receipt under review keeps its place only for a limited time: a fake receipt cannot hold a place forever.
  // The place is released with the other ended holds below, and the Owner is told (the money can still be confirmed)
  const tr = await getSetting("transfer");
  if (tr.reviewReleaseHours > 0) {
    const stale = await db.update(schema.bookings).set({ holdExpiresAt: new Date() })
      .where(and(eq(schema.bookings.status, "awaiting_transfer"), sql`${schema.bookings.receiptAt} is not null`, eq(schema.bookings.holdExpiresAt, UNDER_REVIEW),
        sql`${schema.bookings.receiptAt} <= now() - make_interval(hours => ${tr.reviewReleaseHours})`))
      .returning({ id: schema.bookings.id, code: schema.bookings.code });
    for (const r of stale) {
      await db.insert(schema.staffAlerts).values({ kind: "review_released", bookingId: r.id,
        message: `إيصال تحويل بقي قيد المراجعة أكثر من ${tr.reviewReleaseHours} ساعة دون تأكيد أو رفض (${r.code}) — تحرر المكان. إن وصل المال فأكّده من صفحة الحجز، وإلا فارفضه.` });
      await db.insert(schema.bookingEvents).values({ bookingId: r.id, type: "review_released", fromStatus: "awaiting_transfer", toStatus: "awaiting_transfer", data: { hours: tr.reviewReleaseHours } });
    }
  }
  const rows = await db.update(schema.bookings).set({ status: "expired" })
    .where(and(inArray(schema.bookings.status, ["pending_payment", "awaiting_transfer"]), sql`${schema.bookings.holdExpiresAt} <= now()`))
    .returning({ id: schema.bookings.id, status: schema.bookings.status });
  for (const r of rows) {
    await db.insert(schema.bookingEvents).values({ bookingId: r.id, type: "hold_expired", fromStatus: null, toStatus: "expired" });
    await notifyBooking(r.id, "hold_expired");
    await freed(r.id);
  }
  await db.update(schema.bookings).set({ pendingSessionId: null, pendingVisitType: null, pendingHoldExpiresAt: null, pendingPrice: null })
    .where(sql`${schema.bookings.pendingHoldExpiresAt} <= now()`);
  return rows.length;
}

/**
 * The daily job runs once a day, so expired transfer holds (and the waiting-list emails they trigger) are also
 * swept during normal use: at most every few minutes per server, after the page has been sent.
 */
let lastSweep = 0;
export function sweepSoon() {
  if (Date.now() - lastSweep < 5 * 60_000) return;
  lastSweep = Date.now();
  const run = () => sweepExpiredHolds().catch((e) => console.error("hold sweep failed", e));
  import("next/server").then(({ after }) => { try { after(run); } catch { void run(); } }).catch(() => void run());
}

/** A seat may have been freed in this booking's period: tell the waiting list. */
async function freed(bookingId: string, sessionId?: string) {
  const sid = sessionId ?? (await db.select({ s: schema.bookings.sessionId }).from(schema.bookings).where(eq(schema.bookings.id, bookingId)))[0]?.s;
  if (sid) await (await import("./waitlist")).notifyWaitlist(sid);
}

export { ServiceError, gt };

/** Mark (or unmark) a confirmed booking whose period has started as "did not come". */
export async function setNoShow(actor: { id: string; perms: Set<string> }, bookingId: string, noShow: boolean) {
  if (!actor.perms.has("bookings.reschedule") && !actor.perms.has("visits.mark_seen")) fail("forbidden", 403);
  await db.transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    if (b.status !== "confirmed") fail("invalid_status");
    const [s] = await tx.select().from(schema.sessions).where(eq(schema.sessions.id, b.sessionId));
    if (s.startsAt > new Date()) fail("not_started_yet");
    await tx.update(schema.bookings).set(noShow ? { noShowAt: new Date(), seenAt: null, seenBy: null } : { noShowAt: null }).where(eq(schema.bookings.id, b.id));
    await logEvent(tx, b.id, noShow ? "no_show" : "no_show_undone", b.status, b.status, actor.id, {});
    await audit(actor.id, noShow ? "booking.no_show" : "booking.no_show_undone", "booking", b.id, {}, tx);
  });
}

/** The doctor finished seeing a patient (or undoes it). Only on the day of the visit or after it. */
export async function markSeen(actor: { id: string; perms: Set<string> }, bookingId: string, seen: boolean) {
  if (!actor.perms.has("visits.mark_seen")) fail("forbidden", 403);
  await db.transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    if (b.status !== "confirmed") fail("invalid_status");
    const [s] = await tx.select().from(schema.sessions).where(eq(schema.sessions.id, b.sessionId));
    if (s.date > cairoDate()) fail("not_started_yet");
    if (seen === !!b.seenAt) return; // already so (two screens, double tap)
    await tx.update(schema.bookings).set(seen ? { seenAt: new Date(), seenBy: actor.id, noShowAt: null } : { seenAt: null, seenBy: null }).where(eq(schema.bookings.id, b.id));
    await logEvent(tx, b.id, seen ? "seen" : "seen_undone", b.status, b.status, actor.id, {});
    await audit(actor.id, seen ? "booking.completed" : "booking.completed_undone", "booking", b.id, {}, tx);
  });
}

/** How long the doctor wants before the next visit: the choices offered on the clinic-day screen, in days. */
export const RETURN_CHOICES = [7, 14, 30, 60, 90, 180] as const;

/**
 * The doctor sets when this patient should come back ("in two weeks"), counted from the visit's own day; `null`
 * clears it. Only on a visit that has taken place or is taking place today.
 */
export async function setReturn(actor: { id: string; perms: Set<string> }, bookingId: string, days: number | null) {
  if (!actor.perms.has("visits.mark_seen")) fail("forbidden", 403);
  if (days !== null && !(RETURN_CHOICES as readonly number[]).includes(days)) fail("invalid_input");
  return db.transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    if (b.status !== "confirmed") fail("invalid_status");
    const [s] = await tx.select().from(schema.sessions).where(eq(schema.sessions.id, b.sessionId));
    if (s.date > cairoDate()) fail("not_started_yet");
    const returnBy = days === null ? null : addDays(s.date, days);
    await tx.update(schema.bookings).set({ returnBy, returnSetBy: returnBy ? actor.id : null }).where(eq(schema.bookings.id, b.id));
    await audit(actor.id, returnBy ? "booking.return_set" : "booking.return_cleared", "booking", b.id, { days, returnBy }, tx);
    return returnBy;
  });
}

/** Follow-up is automatic: the patient already attended a visit (confirmed, period started, not marked as no-show). */
export async function cameBefore(tx: Tx | typeof db, patientId: string) {
  const rows = (await tx.execute(sql`select 1 from bookings b join sessions s on s.id = b.session_id
    where b.patient_id = ${patientId} and b.status = 'confirmed' and b.no_show_at is null and s.status <> 'cancelled' and s.starts_at <= now() limit 1`)) as unknown as unknown[];
  return rows.length > 0;
}

/**
 * A visit is a follow-up when the patient already had a visit before it (confirmed, in a period that was not cancelled,
 * starting earlier, not marked as "did not come"), or when it was booked as one. Worked out when read, never stored,
 * so a booking made before the first visit, or answered wrongly in the booking form, still shows the right form.
 */
export const FOLLOW_UP_SQL = (b: string) => sql.raw(`(${b}.is_follow_up or exists (select 1 from bookings o join sessions os on os.id = o.session_id
  where o.patient_id = ${b}.patient_id and o.id <> ${b}.id and o.status = 'confirmed' and o.no_show_at is null and os.status <> 'cancelled'
    and os.starts_at < (select bs.starts_at from sessions bs where bs.id = ${b}.session_id)))`);

/** The ids (of those given) that are follow-up visits. */
export async function followUpIds(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = (await db.execute(sql`select b.id from bookings b where b.id = any(${`{${ids.join(",")}}`}::uuid[]) and ${FOLLOW_UP_SQL("b")}`)) as unknown as { id: string }[];
  return new Set(rows.map((r) => r.id));
}
export async function isFollowUpVisit(id: string) { return (await followUpIds([id])).has(id); }

/** How many times this patient was marked as "did not come". */
export async function noShowCount(tx: Tx | typeof db, patientId: string) {
  const [r] = (await tx.execute(sql`select count(*)::int as n from bookings where patient_id = ${patientId} and no_show_at is not null`)) as unknown as { n: number }[];
  return Number(r?.n ?? 0);
}

/**
 * The receipt arrived inside the receipt window (uploaded by the patient with the transaction reference, or the
 * booking staff got it on WhatsApp): the booking is "under review" and keeps its place until staff confirm or reject it.
 */
export async function receiptReceived(actorId: string | null, bookingId: string, reference?: string) {
  return db.transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    if (b.status !== "awaiting_transfer") fail("invalid_status");
    if (b.receiptAt) return false; // already under review
    if (!b.holdExpiresAt || b.holdExpiresAt <= new Date()) fail("hold_expired");
    const byPatient = !!actorId && actorId === b.accountId;
    const ref = reference?.trim() || null;
    if (byPatient && (!ref || ref.length < 4)) fail("reference_required");
    await tx.update(schema.bookings).set({ receiptAt: new Date(), transferRef: ref ?? b.transferRef, holdExpiresAt: UNDER_REVIEW }).where(eq(schema.bookings.id, b.id));
    await logEvent(tx, b.id, "receipt_received", b.status, b.status, actorId, { byPatient, reference: ref });
    return true;
  });
}

/**
 * Receipts under review for longer than `reviewAlertMin` minutes of contact hours: shown to the Owner in the dashboard.
 */
export async function overdueReviews(now = new Date()) {
  const tr = await getSetting("transfer");
  const contact = await getSetting("contact");
  const rows = await db.select({ id: schema.bookings.id, code: schema.bookings.code, receiptAt: schema.bookings.receiptAt, name: schema.patientProfiles.fullName })
    .from(schema.bookings).innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(and(eq(schema.bookings.status, "awaiting_transfer"), sql`${schema.bookings.receiptAt} is not null`));
  return rows.filter((r) => expiryWithinHours(r.receiptAt!, tr.reviewAlertMin, contact.open, contact.close) <= now)
    .map((r) => ({ ...r, receiptAt: r.receiptAt!.toISOString() }));
}

/** Does this patient (same file or same phone) already hold or have a booking on that date? */
/** Emergencies have no periods: each branch/day gets one hidden holder row (never shown to patients or in schedules). */
export async function emergencySession(branchId: string, date: string) {
  const [br] = await db.select().from(schema.branches).where(eq(schema.branches.id, branchId));
  if (!br) fail("not_found", 404);
  await db.insert(schema.sessions).values({ branchId, date, startTime: "00:00", endTime: "23:59", startsAt: cairoToUtc(date, "00:00"), endsAt: cairoToUtc(date, "23:59"),
    capacityRegular: 0, capacityUrgent: 0, status: "emergency" }).onConflictDoNothing();
  const [s] = await db.select().from(schema.sessions).where(and(eq(schema.sessions.branchId, branchId), eq(schema.sessions.date, date), eq(schema.sessions.startTime, "00:00")));
  if (!s || s.status !== "emergency") fail("invalid_input");
  return s!.id;
}

/** Upcoming bookings of this patient (same record or same phone), so staff do not book them twice on another day. */
export async function upcomingFor(tx: Tx | typeof db, patientId: string) {
  return (await tx.execute(sql`select b.id, b.code, s.date, s.start_time, br.name_ar, br.name_en, b.status from bookings b
    join sessions s on s.id = b.session_id join branches br on br.id = s.branch_id join patient_profiles p on p.id = b.patient_id
    where s.date >= ${cairoDate()} and (b.patient_id = ${patientId} or p.phone = (select phone from patient_profiles where id = ${patientId}))
      and (b.status = 'confirmed' or (b.status = 'awaiting_transfer' and b.hold_expires_at > now()))
    order by s.date, s.start_time limit 5`)) as unknown as { id: string; code: string; date: string; start_time: string; name_ar: string; name_en: string; status: string }[];
}

export async function sameDayBooking(tx: Tx | typeof db, patientId: string, date: string, excludeBookingId?: string) {
  const rows = (await tx.execute(sql`select b.code from bookings b join sessions s on s.id = b.session_id join patient_profiles p on p.id = b.patient_id
    where s.date = ${date} and (b.patient_id = ${patientId} or (p.phone, p.full_name) = (select phone, full_name from patient_profiles where id = ${patientId}))
      and b.id <> ${excludeBookingId ?? "00000000-0000-0000-0000-000000000000"}
      and (b.status = 'confirmed' or (b.status = 'awaiting_transfer' and b.hold_expires_at > now())) limit 1`)) as unknown as { code: string }[];
  return rows[0]?.code ?? null;
}

/** Staff moved a booking to a cheaper slot and handed the patient the extra money: record it (already sent). */
export async function returnDifference(actor: { id: string; perms: Set<string> }, bookingId: string, input: { amount: number; method: string; reference?: string }) {
  if (!actor.perms.has("payments.record_manual")) fail("forbidden", 403);
  await db.transaction(async (tx) => {
    const b = await lockBooking(tx, bookingId);
    const extra = await extraHeld(tx, b); // a duplicate payment already has its own refund: never return it twice
    if (b.status !== "confirmed" || extra <= 0) fail("invalid_status");
    if (!Number.isInteger(input.amount) || input.amount <= 0 || input.amount > extra) fail("invalid_amount");
    await tx.insert(schema.refunds).values({ bookingId: b.id, amount: input.amount, reason: "reschedule_difference_returned", status: "sent", method: input.method, reference: input.reference, approvedBy: actor.id, approvedAt: new Date(), sentAt: new Date() });
    await tx.update(schema.bookings).set({ amountPaid: b.amountPaid - input.amount }).where(eq(schema.bookings.id, b.id));
    await logEvent(tx, b.id, "difference_returned", b.status, b.status, actor.id, { amount: input.amount, method: input.method });
    await audit(actor.id, "booking.difference_returned", "booking", b.id, { amount: input.amount, method: input.method, reference: input.reference }, tx);
  });
  await (await import("./owner-alerts")).alertMoneyException(actor.id, bookingId, "refund", { amount: input.amount, method: input.method });
}

/** Online: which place this patient gets in a period and at what price (they never choose regular/urgent). */
export async function onlineQuote(sessionId: string, residence: string, nationality: string) {
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId));
    // an unknown period (e.g. one shown on a rest day) answers exactly like a full one
    if (!s || (await closedForRest(tx, s))) return { available: false as const };
    const o = await onlineOffer(tx, s, residence, nationality);
    if (!o) return { available: false as const };
    return { available: true as const, visitType: o.visitType, urgentOnly: o.visitType === "urgent", price: o.price, soon: false, soonDays: 0, laterPrice: null as number | null };
  });
}

/** Refunds of a booking already sent back, and still open (requested/approved). "Difference returned" lowers amountPaid itself. */
async function refundTotals(tx: Tx | typeof db, bookingId: string, exceptRefundId?: string) {
  const [r] = (await tx.execute(sql`select coalesce(sum(amount) filter (where status = 'sent'), 0)::int as sent,
      coalesce(sum(amount) filter (where status in ('requested','approved')), 0)::int as open,
      count(*) filter (where status in ('requested','approved'))::int as open_count
    from refunds where booking_id = ${bookingId} and reason <> 'reschedule_difference_returned' and id <> ${exceptRefundId ?? "00000000-0000-0000-0000-000000000000"}`)) as unknown as { sent: number; open: number; open_count: number }[];
  return { sent: Number(r?.sent ?? 0), open: Number(r?.open ?? 0), openCount: Number(r?.open_count ?? 0) };
}
/** The most that can still be returned for a booking: what was paid minus what was already sent back. */
async function refundRoom(tx: Tx, bookingId: string, amountPaid: number, exceptRefundId?: string) {
  return Math.max(0, amountPaid - (await refundTotals(tx, bookingId, exceptRefundId)).sent);
}
/** Money held above the price that no refund (sent or open) covers yet: what "return the difference" may still return. */
export async function extraHeld(tx: Tx | typeof db, b: Pick<Booking, "id" | "amountPaid" | "price">) {
  const t = await refundTotals(tx, b.id);
  return Math.max(0, b.amountPaid - b.price - t.sent - t.open);
}
/** For the staff booking page: money the clinic still holds, and the part above the price no refund covers yet. */
export async function bookingMoney(b: Pick<Booking, "id" | "amountPaid" | "price">) {
  const t = await refundTotals(db, b.id);
  return { held: Math.max(0, b.amountPaid - t.sent), extra: Math.max(0, b.amountPaid - b.price - t.sent - t.open) };
}
/** After a refund is sent or rejected: a cancelled booking is "refunded" once nothing is open and something went back. */
async function settleRefundStatus(tx: Tx, bookingId: string, actorId: string, exceptRefundId: string) {
  const b = await lockBooking(tx, bookingId);
  if (b.status !== "refund_pending" && b.status !== "needs_resolution") return;
  const t = await refundTotals(tx, b.id, exceptRefundId);
  const [me] = await tx.select().from(schema.refunds).where(eq(schema.refunds.id, exceptRefundId));
  if (t.openCount > 0) return; // another refund of this booking is still to be sent
  const sentSomething = t.sent > 0 || (me?.status === "sent" && me.amount > 0);
  if (b.status === "needs_resolution" && !sentSomething) return; // nothing went back: the team still decides
  const to = sentSomething ? "refunded" : "cancelled";
  await tx.update(schema.bookings).set({ status: to }).where(eq(schema.bookings.id, b.id));
  await logEvent(tx, b.id, to, b.status, to, actorId, {});
}

/** Staff sent a pending refund by hand (e.g. a late payer who lost the last place): approve and record it in one step. */
export async function recordRefundReturned(actor: { id: string; perms: Set<string> }, refundId: string, input: Returned) {
  if (!actor.perms.has("payments.record_manual") && !actor.perms.has("payments.refund")) fail("forbidden", 403);
  const r = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from refunds where id = ${refundId} for update`);
    const [r] = await tx.select().from(schema.refunds).where(eq(schema.refunds.id, refundId));
    if (!r || !["requested", "approved"].includes(r.status)) fail("invalid_status");
    if (!Number.isInteger(input.amount) || input.amount < 0) fail("invalid_amount");
    const [bk] = await tx.select({ paid: schema.bookings.amountPaid }).from(schema.bookings).where(eq(schema.bookings.id, r!.bookingId));
    if (input.amount > (await refundRoom(tx, r!.bookingId, bk?.paid ?? 0, r!.id))) fail("invalid_amount");
    await tx.update(schema.refunds).set({ status: "sent", amount: input.amount, method: input.method, reference: input.reference, approvedBy: actor.id, approvedAt: new Date(), sentAt: new Date() }).where(eq(schema.refunds.id, r!.id));
    await settleRefundStatus(tx, r!.bookingId, actor.id, r!.id);
    await audit(actor.id, "refund.returned_by_staff", "refund", r!.id, { ...input }, tx);
    return { ...r!, amount: input.amount };
  });
  if (r.amount > 0) await notifyBooking(r.bookingId, "refund_sent", { amount: r.amount });
  if (r.amount > 0) await (await import("./owner-alerts")).alertMoneyException(actor.id, r.bookingId, "refund", { amount: r.amount, method: input.method });
}
