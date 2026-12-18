"use server";
import { z } from "zod";
import { and, eq, ne } from "drizzle-orm";
import { act, currentViewer } from "@/server/web/current";
import { fail } from "@/server/lib/errors";
import { env } from "@/server/lib/env";
import { db, schema } from "@/server/db";
import { audit } from "@/server/lib/audit";
import type { Permission } from "@/server/lib/permissions";
import * as B from "@/server/services/bookings";
import * as A from "@/server/services/admin";
import * as SC from "@/server/services/schedule-changes";
import * as B2 from "@/server/services/business";
import { recordManualPayment } from "@/server/services/payments";
import { createProfile, linkProfile, mergeIntoAccount, mergeProfiles, searchPatients } from "@/server/services/patients";
import { storeUpload, addDocument, documentUrl, receiptUrl, deleteDocument } from "@/server/services/documents";
import { setNewPassword } from "@/server/auth/core";
import { notifyBooking } from "@/server/services/notify";
import { sessionsWithCounts, ensureSessions, effectiveCapacity } from "@/server/services/schedule";
import { DEFAULTS, getSetting } from "@/server/services/settings";
import { cairoDate } from "@/server/lib/time";

/** Links shown to patients and staff (meeting, map, social pages): web addresses only, never javascript: or data: links. */
const SAFE_URL = z.string().trim().url().max(500).refine((u) => /^https?:\/\//i.test(u), "unsafe_url");

async function staff(perm?: Permission | Permission[]) {
  const v = await currentViewer();
  if (!v || v.user.kind !== "staff") fail("session_expired", 401);
  if (v!.user.mustChangePassword || (env.staff2fa() && !v!.user.totpEnabled)) fail("forbidden", 403);
  if (perm) { const l = Array.isArray(perm) ? perm : [perm]; if (!l.some((p) => v!.perms.has(p))) fail("forbidden", 403); }
  return { id: v!.user.id, perms: v!.perms as Set<string>, user: v!.user, sessionId: v!.sessionId };
}
const uuid = z.string().uuid();

/* ---------- first sign-in ---------- */
export async function setFirstPasswordAction(input: { password: string }) {
  return act(async () => {
    const v = await currentViewer();
    if (!v || v.user.kind !== "staff") fail("session_expired", 401);
    if (!v!.user.mustChangePassword) fail("forbidden", 403); // only the first sign-in with a temporary password; otherwise use "change password" (asks the current one)
    await setNewPassword(v!.user, z.string().min(1).max(200).parse(input.password), v!.sessionId);
  });
}

/* ---------- bookings ---------- */
const TransferInput = z.object({ method: z.enum(["instapay", "vodafone_cash", "international_transfer"]), reference: z.string().max(120).optional(),
  receiptFileId: z.string().uuid().nullable().optional(), amount: z.number().int().positive().max(1_000_000).optional(), acceptDifferent: z.boolean().optional() });
export async function confirmTransferAction(bookingId: string, input: { method: string; reference?: string; receiptFileId?: string | null; amount?: number; acceptDifferent?: boolean }) {
  return act(async () => {
    const a = await staff("bookings.confirm_transfer");
    const d = TransferInput.parse(input);
    // a different amount than the booking's remaining price needs the "change amount" permission (checked on the locked booking)
    return B.confirmTransfer(a.id, uuid.parse(bookingId), d, { mayOverride: a.perms.has("payments.override_amount") });
  });
}
export async function rejectTransferAction(bookingId: string, reason?: string) {
  return act(async () => { const a = await staff("bookings.confirm_transfer"); await B.rejectTransfer(a.id, uuid.parse(bookingId), reason); });
}
export async function reviveAction(bookingId: string) {
  return act(async () => { const a = await staff("bookings.confirm_transfer"); await B.reviveBooking(a.id, uuid.parse(bookingId)); });
}

const ManualInput = z.object({
  sessionId: uuid.optional(), emergency: z.object({ branchId: uuid, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }).optional(),
  visitType: z.enum(["regular", "urgent", "emergency"]), isFollowUp: z.boolean().optional(), allowSameDay: z.boolean().optional(),
  patient: z.union([z.object({ id: uuid }), z.object({ fullName: z.string().trim().min(3).max(150), age: z.coerce.number().int().min(0).max(120).nullable(), phone: z.string().max(30) })]),
  payment: z.object({ method: z.enum(["instapay", "vodafone_cash", "cash", "bank_transfer", "other"]), amount: z.coerce.number().int().min(0).optional(), reference: z.string().max(120).optional(), receiptFileId: uuid.nullable().optional() }).nullable(),
  saveAs: z.enum(["confirmed", "awaiting_transfer"]), notes: z.string().max(2000).optional(), complimentary: z.boolean().optional(),
  residenceCountry: z.string().regex(/^[A-Z]{2}$/).optional(), nationality: z.string().regex(/^[A-Z]{2}$/).optional(),
});
export async function manualBookingAction(input: z.infer<typeof ManualInput>) {
  return act(async () => {
    const a = await staff("bookings.create_manual");
    const d = ManualInput.parse(input);
    let patientId: string;
    if ("id" in d.patient) patientId = d.patient.id;
    else {
      if (!a.perms.has("patients.create")) fail("forbidden", 403);
      const made = await createProfile({ accountId: null, fullName: d.patient.fullName, age: d.patient.age, phone: d.patient.phone, createdBy: a.id });
      patientId = made.id;
      await (await import("@/server/services/owner-alerts")).alertPatientAdded(a.id, made);
    }
    const em = d.visitType === "emergency" ? d.emergency : undefined;
    if (d.visitType === "emergency" && !em) fail("invalid_input");
    if (d.visitType !== "emergency" && !d.sessionId) fail("invalid_input");
    const sessionId = em ? await B.emergencySession(em.branchId, em.date) : d.sessionId!;
    const b = await B.createManualBooking(a, { sessionId, emergencyTime: em?.time, visitType: d.visitType, patientId, isFollowUp: d.isFollowUp, payment: d.complimentary ? null : d.payment, saveAs: d.saveAs, notes: d.notes, allowSameDay: d.allowSameDay, residenceCountry: d.residenceCountry, nationality: d.nationality, complimentary: d.complimentary });
    return { id: b.id, code: b.code };
  });
}
/** A booking nobody paid for becomes a courtesy visit (no charge, never counted as income), or goes back to its listed price. */
export async function setComplimentaryAction(bookingId: string, on: boolean) {
  return act(async () => { const a = await staff("bookings.complimentary"); await B.setComplimentary(a, uuid.parse(bookingId), z.boolean().parse(on)); });
}
export async function findPatientsAction(q: string) {
  return act(async () => {
    const a = await staff("patients.view");
    const rows = await searchPatients(z.string().max(100).parse(q), 10);
    return Promise.all(rows.map(async (p) => ({ id: p.id, fileNo: p.fileNo, fullName: p.fullName, age: p.age, phone: a.perms.has("patients.view_contact") ? p.phone : "•••", hasAccount: !!p.accountId, cameBefore: await B.cameBefore(db, p.id), noShows: await B.noShowCount(db, p.id), upcoming: await B.upcomingFor(db, p.id) })));
  });
}
/** The days in the coming two months on which a branch has a period that can still take bookings. */
export async function workingDaysAction(branchId: string) {
  return act(async () => {
    await staff(["bookings.create_manual", "bookings.reschedule", "schedule.view"]);
    return (await import("@/server/services/schedule-changes")).workingDays(uuid.parse(branchId));
  });
}
export async function sessionsForDateAction(branchId: string, date: string, includeEnded = false, bookingId?: string, who?: { residence: string; nationality: string }) {
  return act(async () => {
    const a = await staff(["bookings.create_manual", "bookings.reschedule", "schedule.view"]);
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(date);
    await ensureSessions(date, date, [uuid.parse(branchId)]);
    const { restDay, restOpeners } = await import("@/server/services/schedule");
    const resting = await restDay(date);
    // rest week: only a one-off period added for that day can take bookings (not a merge or one-day time change of the usual periods)
    const all = await sessionsWithCounts({ from: date, to: date, branchId });
    const openers = resting ? await restOpeners(db, all.map((x) => x.exceptionId)) : new Set<string>();
    const list = all.filter((x) => ((includeEnded && x.date === cairoDate()) || new Date(x.endsAt) > new Date()) && (!resting || (!!x.exceptionId && openers.has(x.exceptionId))));
    const [pr] = await db.select().from(schema.branchPrices).where(and(eq(schema.branchPrices.branchId, branchId), eq(schema.branchPrices.visitType, "regular")));
    const [pu] = await db.select().from(schema.branchPrices).where(and(eq(schema.branchPrices.branchId, branchId), eq(schema.branchPrices.visitType, "urgent")));
    const [pe] = await db.select().from(schema.branchPrices).where(and(eq(schema.branchPrices.branchId, branchId), eq(schema.branchPrices.visitType, "emergency")));
    const occ = a.perms.has("bookings.view_occupancy");
    const prices = { regular: pr?.price ?? 0, urgent: pu?.offered ? pu.price : null as number | null, emergency: pe?.offered ? pe.price : null };
    const [brow] = await db.select({ isOnline: schema.branches.isOnline }).from(schema.branches).where(eq(schema.branches.id, branchId));
    let paid: number | null = null, needsResidence = false;
    let offers: Map<string, "regular" | "urgent" | null> | null = null;
    const cc = z.string().regex(/^[A-Z]{2}$/);
    if (bookingId) {
      // moving an existing booking: show the price this patient would really pay (online tiers by residence)
      const [bk] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, uuid.parse(bookingId)));
      if (bk) {
        paid = bk.amountPaid;
        const res = bk.residenceCountry ?? (who ? cc.parse(who.residence) : null), nat = bk.nationality ?? (who ? cc.parse(who.nationality) : null);
        needsResidence = !!brow?.isOnline && !bk.residenceCountry; // a clinic patient moving online: ask where they live
        if (brow?.isOnline) {
          // online: the place and price follow the patient's group, period by period
          const { onlineOffer, patientGroup, urgentPrice } = await import("@/server/services/online-seats");
          const cfg = await getSetting("onlineSeats");
          const group = patientGroup(res, nat);
          prices.regular = cfg.prices[group]; prices.urgent = urgentPrice(cfg, group);
          offers = new Map();
          for (const x of list) offers.set(x.id, (await onlineOffer(db, x, res, nat, bk.id))?.visitType ?? null);
        }
      }
    }
    // free places as the server counts them (unsold urgent places of a clinic period turn regular near the day)
    const rh = await B.releaseHoursFor(db, branchId);
    return {
      prices, paid, isOnline: !!brow?.isOnline, needsResidence, restDay: resting,
      sessions: list.map((s) => {
        const cap = effectiveCapacity(s, s.takenUrgent, rh);
        const allowR = offers ? offers.get(s.id) === "regular" : true, allowU = offers ? offers.get(s.id) === "urgent" : true;
        return { id: s.id, startTime: s.startTime, endTime: s.endTime, capR: cap.regular, capU: cap.urgent, takenR: occ ? s.takenRegular : null, takenU: occ ? s.takenUrgent : null,
          freeR: offers ? allowR : s.takenRegular < cap.regular, freeU: offers ? allowU : s.takenUrgent < cap.urgent };
      }),
    };
  });
}

export async function staffRescheduleAction(bookingId: string, sessionId: string, visitType: "regular" | "urgent", reason?: string, online?: { time?: string; byPhone?: boolean; force?: boolean; residence?: string; nationality?: string }) {
  return act(async () => {
    const a = await staff("bookings.reschedule");
    const time = online?.time ? z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).parse(online.time) : undefined;
    const cc = z.string().regex(/^[A-Z]{2}$/);
    const who = online?.residence && online?.nationality ? { residenceCountry: cc.parse(online.residence), nationality: cc.parse(online.nationality) } : undefined;
    if (time && !online?.force) { const c = await onlineClash(uuid.parse(sessionId), time, uuid.parse(bookingId)); if (c) fail("time_clash", 409, { name: c.name, code: c.code }); }
    await B.rescheduleBooking({ id: a.id, isPatient: false, perms: a.perms }, uuid.parse(bookingId), { sessionId: uuid.parse(sessionId), visitType: z.enum(["regular", "urgent"]).parse(visitType), reason, appointmentTime: time, callByPhone: online?.byPhone, ...who });
  });
}
const ReturnedInput = z.object({ amount: z.number().int().min(0), method: z.enum(["cash", "instapay", "vodafone_cash", "bank_transfer", "other"]), reference: z.string().max(120).optional() });
export async function staffCancelAction(bookingId: string, reason: string, byClinic: boolean, returned?: { amount: number; method: string; reference?: string }) {
  return act(async () => { const a = await staff("bookings.cancel"); await B.cancelByStaff(a, uuid.parse(bookingId), z.string().max(500).parse(reason), byClinic, returned ? ReturnedInput.parse(returned) : undefined); });
}
export async function refundReturnedAction(refundId: string, returned: { amount: number; method: string; reference?: string }) {
  return act(async () => { const a = await staff(["payments.record_manual", "payments.refund"]); await B.recordRefundReturned(a, uuid.parse(refundId), ReturnedInput.parse(returned)); });
}
export async function setCallStatusAction(bookingId: string, status: string, note?: string) {
  return act(async () => {
    const a = await staff("bookings.set_call_status");
    const st = z.enum(["not_called", "confirmed", "no_answer", "reschedule", "wont_come"]).parse(status);
    await db.update(schema.bookings).set({ callStatus: st, callNote: note?.slice(0, 500) ?? null }).where(eq(schema.bookings.id, uuid.parse(bookingId)));
    await db.insert(schema.bookingEvents).values({ bookingId, type: "call_status", data: { status: st, note }, actorId: a.id });
    await audit(a.id, "booking.call_status", "booking", bookingId, { status: st });
  });
}
export async function receiptReceivedAction(bookingId: string, reference?: string) {
  return act(async () => { const a = await staff("bookings.confirm_transfer"); await B.receiptReceived(a.id, uuid.parse(bookingId), reference ? z.string().max(60).parse(reference) : undefined); });
}
export async function markSeenAction(bookingId: string, seen: boolean) {
  return act(async () => { const a = await staff("visits.mark_seen"); await B.markSeen(a, uuid.parse(bookingId), z.boolean().parse(seen)); });
}
/** The doctor sets when the patient should come back (`null` clears it). Returns the date. */
export async function setReturnAction(bookingId: string, days: number | null) {
  return act(async () => { const a = await staff("visits.mark_seen"); return B.setReturn(a, uuid.parse(bookingId), days === null ? null : z.number().int().parse(days)); });
}
/** The signed-in person's own private note on a visit (empty text removes it). Nobody else can read it. */
export async function saveVisitNoteAction(bookingId: string, text: string) {
  return act(async () => {
    const a = await staff("visits.private_note");
    await (await import("@/server/services/visit-notes")).saveVisitNote(a, uuid.parse(bookingId), z.string().max(4000).parse(text));
  });
}
export async function setNoShowAction(bookingId: string, noShow: boolean) {
  return act(async () => { const a = await staff(["bookings.reschedule", "visits.mark_seen"]); await B.setNoShow(a, uuid.parse(bookingId), noShow); });
}
export async function editNotesAction(bookingId: string, notes: string) {
  return act(async () => {
    const a = await staff("bookings.edit_notes");
    await db.update(schema.bookings).set({ internalNotes: z.string().max(4000).parse(notes) }).where(eq(schema.bookings.id, uuid.parse(bookingId)));
    await audit(a.id, "booking.notes", "booking", bookingId);
  });
}
export async function setMeetingLinkAction(bookingId: string, link: string) {
  return act(async () => {
    const a = await staff("bookings.set_meeting_link");
    const url = link ? SAFE_URL.parse(link) : null;
    await db.update(schema.bookings).set({ meetingLink: url }).where(eq(schema.bookings.id, uuid.parse(bookingId)));
    await audit(a.id, "booking.meeting_link", "booking", bookingId);
    if (url) await notifyBooking(bookingId, "meeting_link");
  });
}
/** Online consultations have no fixed hours: booking staff set the exact time (and the Zoom link) per booking. */
/** Another online patient already given the same time that day (not counting this booking). */
async function onlineClash(sessionId: string, time: string, exceptId: string) {
  const [x] = await db.select({ name: schema.patientProfiles.fullName, code: schema.bookings.code }).from(schema.bookings)
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(and(eq(schema.bookings.sessionId, sessionId), eq(schema.bookings.appointmentTime, time), eq(schema.bookings.status, "confirmed"), ne(schema.bookings.id, exceptId))).limit(1);
  return x ?? null;
}
export async function setOnlineAppointmentAction(bookingId: string, time: string, link: string, byPhone = false, force = false) {
  return act(async () => {
    const a = await staff("bookings.set_meeting_link");
    const t = time ? z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).parse(time) : null;
    if (t && !force) {
      const [bk] = await db.select({ sessionId: schema.bookings.sessionId }).from(schema.bookings).where(eq(schema.bookings.id, uuid.parse(bookingId)));
      const c = bk ? await onlineClash(bk.sessionId, t, bookingId) : null;
      if (c) fail("time_clash", 409, { name: c.name, code: c.code });
    }
    const url = link ? SAFE_URL.parse(link) : null;
    await db.update(schema.bookings).set({ appointmentTime: t, meetingLink: byPhone ? null : url, callByPhone: !!byPhone }).where(eq(schema.bookings.id, uuid.parse(bookingId)));
    await db.insert(schema.bookingEvents).values({ bookingId, type: "online_appointment_set", data: { time: t, link: !!url, byPhone: !!byPhone }, actorId: a.id });
    await audit(a.id, "booking.online_appointment", "booking", bookingId, { time: t });
    if (t) await notifyBooking(bookingId, "meeting_link");
  });
}
export async function setSessionLinkAction(sessionId: string, link: string) {
  return act(async () => {
    const a = await staff("bookings.set_meeting_link");
    const url = link ? SAFE_URL.parse(link) : null;
    await db.update(schema.sessions).set({ meetingLink: url }).where(eq(schema.sessions.id, uuid.parse(sessionId)));
    await audit(a.id, "session.meeting_link", "session", sessionId);
  });
}
const PaymentInput = z.object({ method: z.string().max(40), amount: z.number().int().positive().max(1_000_000), reference: z.string().max(120).optional() });
export async function recordPaymentAction(bookingId: string, input: { method: string; amount: number; reference?: string }) {
  return act(async () => { const a = await staff("payments.record_manual"); await recordManualPayment(a, uuid.parse(bookingId), PaymentInput.parse(input)); });
}

export async function returnDifferenceAction(bookingId: string, input: { amount: number; method: string; reference?: string }) {
  return act(async () => {
    const a = await staff("payments.record_manual");
    const d = z.object({ amount: z.number().int().positive(), method: z.enum(["cash", "instapay", "vodafone_cash", "bank_transfer", "other"]), reference: z.string().max(120).optional() }).parse(input);
    await B.returnDifference(a, uuid.parse(bookingId), d);
  });
}

export async function resolveAlertAction(id: string) {
  return act(async () => { await staff("bookings.view"); await db.update(schema.staffAlerts).set({ resolvedAt: new Date() }).where(eq(schema.staffAlerts.id, uuid.parse(id))); });
}

/* ---------- patients & documents ---------- */
export async function staffUploadAction(form: FormData) {
  return act(async () => {
    const a = await staff(["documents.upload", "payments.record_manual", "bookings.confirm_transfer"]);
    const file = form.get("file");
    if (!(file instanceof File)) fail("file_type");
    const fileId = await storeUpload(Buffer.from(await (file as File).arrayBuffer()), a.id);
    const patientId = form.get("patientId");
    const docType = String(form.get("docType") || "other");
    if (patientId && docType !== "receipt") {
      if (!a.perms.has("documents.upload")) fail("forbidden", 403);
      await addDocument({ patientId: uuid.parse(patientId), fileId, docType, title: String(form.get("title") || "") || undefined, uploadedBy: a.id, bookingId: form.get("bookingId") ? uuid.parse(form.get("bookingId")) : null });
    } else if (patientId) {
      await addDocument({ patientId: uuid.parse(patientId), fileId, docType: "receipt", uploadedBy: a.id, bookingId: form.get("bookingId") ? uuid.parse(form.get("bookingId")) : null });
    }
    return { fileId };
  });
}
export async function openDocumentAction(documentId: string) {
  return act(async () => {
    const a = await staff(["documents.view", "payments.view_receipts"]);
    const [d] = await db.select().from(schema.documents).where(eq(schema.documents.id, uuid.parse(documentId)));
    if (!d) fail("not_found", 404);
    const adminDoc = d!.docType === "receipt" || d!.docType === "passport";
    if (adminDoc ? !a.perms.has("payments.view_receipts") && !a.perms.has("documents.view") : !a.perms.has("documents.view")) fail("forbidden", 403);
    return { url: await documentUrl(a.id, documentId) };
  });
}
export async function openReceiptFileAction(fileId: string) {
  return act(async () => {
    const a = await staff("payments.view_receipts");
    const id = uuid.parse(fileId);
    // this opener is for payment receipts only (other files need the documents permission)
    const [pay] = await db.select({ id: schema.payments.id }).from(schema.payments).where(eq(schema.payments.receiptFileId, id)).limit(1);
    const [doc] = pay ? [pay] : await db.select({ id: schema.documents.id }).from(schema.documents).where(and(eq(schema.documents.fileId, id), eq(schema.documents.docType, "receipt"))).limit(1);
    if (!doc) fail("forbidden", 403);
    await audit(a.id, "receipt.opened", "file", id);
    return { url: receiptUrl(id) };
  });
}
export async function deleteDocumentAction(documentId: string) {
  return act(async () => { const a = await staff("documents.delete"); await deleteDocument(a.id, uuid.parse(documentId)); });
}
export async function createPatientAction(input: { fullName: string; age: number | null; phone: string; gender?: string | null }) {
  return act(async () => {
    const a = await staff("patients.create");
    const made = await createProfile({ accountId: null, ...input, createdBy: a.id });
    await (await import("@/server/services/owner-alerts")).alertPatientAdded(a.id, made);
    return made;
  });
}
export async function editPatientAction(id: string, input: { fullName: string; age: number | null; phone: string; gender?: string | null; notes?: string }) {
  return act(async () => {
    const a = await staff("patients.edit");
    const { normalizePhone } = await import("@/server/auth/core");
    const phone = normalizePhone(input.phone); if (!phone) fail("phone_invalid");
    const [cur] = await db.select({ fullName: schema.patientProfiles.fullName }).from(schema.patientProfiles).where(eq(schema.patientProfiles.id, uuid.parse(id)));
    if (!cur) fail("not_found", 404);
    // an old name saved before the name rules came in can stay as it is; a changed name must follow them
    const fullName = input.fullName.trim() === cur!.fullName ? cur!.fullName : (await import("@/server/services/patients")).cleanName(input.fullName);
    await db.update(schema.patientProfiles).set({ fullName, age: input.age, phone: phone!, gender: input.gender || null, notes: input.notes ?? null }).where(eq(schema.patientProfiles.id, uuid.parse(id)));
    await audit(a.id, "patient.edited", "patient", id);
  });
}
/** Fix a patient's mistyped account email after confirming it with them by phone (logged in the audit trail). */
export async function fixPatientEmailAction(profileId: string, email: string) {
  return act(async () => {
    const a = await staff("patients.edit");
    const { normalizeEmail } = await import("@/server/auth/core");
    const e = normalizeEmail(z.string().trim().email().max(200).parse(email));
    const [p] = await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.id, uuid.parse(profileId)));
    if (!p?.accountId) fail("not_found", 404);
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, p!.accountId!));
    if (!u || u.kind !== "patient") fail("not_found", 404);
    const [taken] = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.email, e), eq(schema.users.kind, "patient")));
    if (taken && taken.id !== u!.id) fail("email_taken");
    // an email the patient already confirmed is a working address, not a typo: only a manager may replace it
    if (u!.emailVerifiedAt && !a.perms.has("users.manage")) fail("forbidden", 403);
    if (e === u!.email) return;
    // the new address is not confirmed by the team's word: the patient confirms it with the code sent there (booking and
    // uploads wait until then), and the old address is always told, so a wrong or unwanted change is noticed at once
    await db.update(schema.users).set({ email: e, emailVerifiedAt: null }).where(eq(schema.users.id, u!.id));
    await db.delete(schema.authSessions).where(eq(schema.authSessions.userId, u!.id)); // sign out everywhere
    await audit(a.id, "patient.email_fixed", "user", u!.id, { from: u!.email, to: e });
    const { sendVerifyEmail } = await import("@/server/auth/core");
    await sendVerifyEmail(u!.id, e).catch(() => {});
    const { sendEmail } = await import("@/server/providers/email");
    await sendEmail({ to: u!.email, subject: "تم تغيير بريد حسابك / Your account email was changed",
      text: `غيّر فريق العيادة البريد الإلكتروني لحسابك إلى ${e}. إذا لم تطلب ذلك، تواصل مع العيادة فورًا.\n\nThe clinic team changed your account email to ${e}. If you did not ask for this, contact the clinic right away.` }).catch(() => {});
  });
}
export async function resetTransferStrikesAction(userId: string) {
  return act(async () => { const a = await staff("patients.edit"); await B.resetTransferStrikes(a, uuid.parse(userId)); });
}
export async function blockPatientAction(userId: string, blocked: boolean) {
  return act(async () => {
    const a = await staff("patients.block");
    await db.update(schema.users).set({ blocked }).where(and(eq(schema.users.id, uuid.parse(userId)), eq(schema.users.kind, "patient")));
    await audit(a.id, blocked ? "patient.blocked" : "patient.unblocked", "user", userId);
  });
}
export async function deletePatientAction(profileId: string) {
  return act(async () => {
    const a = await staff("patients.delete");
    const [p] = await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.id, uuid.parse(profileId)));
    if (!p) fail("not_found", 404);
    const docs = await db.select().from(schema.documents).where(eq(schema.documents.patientId, p!.id));
    for (const d of docs) await deleteDocument(a.id, d.id);
    await db.delete(schema.visitForms).where(eq(schema.visitForms.patientId, p!.id));
    await db.update(schema.patientProfiles).set({ fullName: "—", phone: "—", age: null, gender: null, notes: null, anonymized: true }).where(eq(schema.patientProfiles.id, p!.id));
    await db.update(schema.bookings).set({ internalNotes: null, callNote: null }).where(eq(schema.bookings.patientId, p!.id));
    await audit(a.id, "patient.deleted", "patient", p!.id);
  });
}
export async function linkPatientAction(profileId: string, userId: string) {
  return act(async () => { const a = await staff("patients.link_account"); await linkProfile(a, uuid.parse(profileId), uuid.parse(userId)); });
}
export async function mergeIntoAccountAction(profileId: string, userId: string) {
  return act(async () => { const a = await staff("patients.link_account"); return mergeIntoAccount(a, uuid.parse(profileId), uuid.parse(userId)); });
}
export async function mergePatientsAction(keepId: string, dropId: string) {
  return act(async () => { const a = await staff("patients.link_account"); await mergeProfiles(a, uuid.parse(keepId), uuid.parse(dropId)); });
}

/* ---------- schedule ---------- */
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** A new weekly period: its day and times only (the number of places comes from the clinic settings). */
export async function addTemplateAction(input: { branchId: string; weekday: number; startTime: string; endTime: string }) {
  return act(async () => { const a = await staff("schedule.manage"); await A.addTemplate(a, z.object({ branchId: uuid, weekday: z.number().int().min(0).max(6), startTime: HHMM, endTime: HHMM }).parse(input)); });
}
export async function updateTemplateAction(id: string, input: { startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number; defaultMeetingLink?: string | null; active: boolean }, opts: { effectiveFrom?: string; bookedDates?: "apply" | "keep" } = {}) {
  return act(async () => { const a = await staff("schedule.manage"); return A.updateTemplate(a, uuid.parse(id), z.object({ startTime: HHMM, endTime: HHMM, capacityRegular: z.number().int().min(0), capacityUrgent: z.number().int().min(0), defaultMeetingLink: SAFE_URL.nullable().optional().or(z.literal("").transform(() => null)), active: z.boolean() }).parse(input), { effectiveFrom: opts.effectiveFrom ? DATE.parse(opts.effectiveFrom) : undefined, bookedDates: opts.bookedDates ? z.enum(["apply", "keep"]).parse(opts.bookedDates) : undefined }); });
}
export async function deleteTemplateAction(id: string) {
  return act(async () => { const a = await staff("schedule.manage"); await A.deleteTemplate(a, uuid.parse(id)); });
}
export async function closeDateAction(input: { branchId: string; date: string; reason?: string }) {
  return act(async () => { const a = await staff("schedule.manage_exceptions"); return A.closeDate(a, { branchId: uuid.parse(input.branchId), date: DATE.parse(input.date), reason: input.reason?.slice(0, 300) }); });
}

/* ---------- rest weeks (A) ---------- */
const CycleInput = z.object({ enabled: z.boolean(), workingWeeks: z.number().int().min(1).max(12), restWeeks: z.number().int().min(1).max(4), anchor: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/) });
export async function previewRestCycleAction(spec: z.infer<typeof CycleInput>) {
  return act(async () => { await staff("schedule.manage"); return SC.previewRestCycle(CycleInput.parse(spec)); });
}
export async function saveRestCycleAction(spec: z.infer<typeof CycleInput>) {
  return act(async () => { const a = await staff("schedule.manage"); return SC.saveRestCycle(a, CycleInput.parse(spec)); });
}
export async function moveRestWeekAction(from: string, to: string) {
  return act(async () => { const a = await staff("schedule.manage_exceptions"); return SC.moveRestWeek(a, DATE.parse(from), DATE.parse(to)); });
}
export async function skipRestWeekAction(saturday: string, skip: boolean) {
  return act(async () => { const a = await staff("schedule.manage_exceptions"); return SC.skipRestWeek(a, DATE.parse(saturday), !!skip); });
}
export async function restClosedDateAction(date: string, closed: boolean) {
  return act(async () => { const a = await staff("schedule.manage_exceptions"); return SC.setRestClosedDate(a, DATE.parse(date), !!closed); });
}

/* ---------- bookings a schedule change touches (B) ---------- */
export async function activeBranchesAction() {
  return act(async () => { await staff(); return db.select({ id: schema.branches.id, nameAr: schema.branches.nameAr, nameEn: schema.branches.nameEn }).from(schema.branches).where(eq(schema.branches.active, true)).orderBy(schema.branches.sort); });
}
export async function resolveMoveAction(bookingId: string, sessionId: string, visitType: "regular" | "urgent") {
  return act(async () => {
    const a = await staff("bookings.reschedule");
    await B.rescheduleBooking({ id: a.id, isPatient: false, perms: a.perms }, uuid.parse(bookingId), { sessionId: uuid.parse(sessionId), visitType: z.enum(["regular", "urgent"]).parse(visitType), reason: "schedule_change", scheduleChange: true });
  });
}
export async function resolveCancelAction(bookingId: string) {
  return act(async () => { const a = await staff("bookings.cancel"); await B.cancelByStaff(a, uuid.parse(bookingId), "schedule_change", true, undefined, { scheduleChange: true }); });
}
export async function markInformedAction(noticeId: string) {
  return act(async () => { const a = await staff("bookings.set_call_status"); await SC.markInformed(a, uuid.parse(noticeId)); });
}
export async function extraPeriodAction(input: { branchId: string; date: string; startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number }) {
  return act(async () => { const a = await staff("schedule.manage_exceptions"); await A.addExtraPeriod(a, { ...input, capacityRegular: z.number().int().min(0).max(500).parse(input.capacityRegular), capacityUrgent: z.number().int().min(0).max(500).parse(input.capacityUrgent), branchId: uuid.parse(input.branchId), date: DATE.parse(input.date), startTime: HHMM.parse(input.startTime), endTime: HHMM.parse(input.endTime) }); });
}
export async function mergePeriodsAction(input: { branchId: string; date: string; sessionIds: string[]; startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number }) {
  return act(async () => {
    const a = await staff("schedule.manage_exceptions");
    const v = z.object({ branchId: uuid, date: DATE, sessionIds: z.array(uuid).min(2).max(10), startTime: HHMM, endTime: HHMM, capacityRegular: z.number().int().min(0).max(500), capacityUrgent: z.number().int().min(0).max(500) }).parse(input);
    return SC.mergePeriods(a, v);
  });
}
export async function changePeriodForDayAction(input: { branchId: string; date: string; sessionId: string; startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number }) {
  return act(async () => {
    const a = await staff("schedule.manage_exceptions");
    const v = z.object({ branchId: uuid, date: DATE, sessionId: uuid, startTime: HHMM, endTime: HHMM, capacityRegular: z.number().int().min(0).max(500), capacityUrgent: z.number().int().min(0).max(500) }).parse(input);
    return SC.changePeriodForDay(a, v);
  });
}
export async function capacityOverrideAction(sessionId: string, r: number, u: number) {
  return act(async () => { const a = await staff("schedule.manage"); await A.overrideCapacity(a, uuid.parse(sessionId), { capacityRegular: z.number().int().min(0).parse(r), capacityUrgent: z.number().int().min(0).parse(u) }); });
}
export async function removeExceptionAction(id: string) {
  return act(async () => { const a = await staff("schedule.manage_exceptions"); await A.removeException(a, uuid.parse(id)); });
}

/* ---------- clinic settings ---------- */
export async function setBranchActiveAction(branchId: string, active: boolean) {
  return act(async () => { const a = await staff(); await A.setBranchActive(a, uuid.parse(branchId), z.boolean().parse(active)); });
}
export async function saveBranchAction(id: string | null, input: { slug: string; nameAr: string; nameEn: string; addressAr: string; addressEn: string; landmarksAr: string; landmarksEn: string; mapUrl: string | null; isOnline: boolean; active: boolean; sort: number }, prices?: { regular: number; urgent: number | null }) {
  return act(async () => {
    const a = await staff("branches.manage");
    const d = z.object({ slug: z.string().regex(/^[a-z0-9-]{2,40}$/), nameAr: z.string().min(2).max(120), nameEn: z.string().min(2).max(120), addressAr: z.string().max(300), addressEn: z.string().max(300), landmarksAr: z.string().max(300), landmarksEn: z.string().max(300), mapUrl: SAFE_URL.nullable().or(z.literal("").transform(() => null)), isOnline: z.boolean(), active: z.boolean(), sort: z.number().int() }).parse(input);
    const pr = prices ? z.object({ regular: z.number().int().min(0).max(1_000_000), urgent: z.number().int().min(0).max(1_000_000).nullable() }).parse(prices) : undefined;
    return A.saveBranch(a, id ? uuid.parse(id) : null, d, pr);
  });
}
export async function savePriceAction(branchId: string, visitType: string, price: number, offered: boolean) {
  return act(async () => { const a = await staff("prices.manage"); await A.savePrice(a, uuid.parse(branchId), z.enum(["regular", "urgent", "emergency"]).parse(visitType), z.number().int().min(0).max(1_000_000).parse(price), offered); });
}
export async function saveMethodAction(key: string, input: { enabled: boolean; instructionsAr?: string | null; instructionsEn?: string | null }) {
  const MethodEdit = z.object({ enabled: z.boolean(), instructionsAr: z.string().max(2000).nullable().optional(), instructionsEn: z.string().max(2000).nullable().optional() });
  return act(async () => { const a = await staff("payment_methods.manage"); await A.saveMethod(a, z.string().max(60).parse(key), MethodEdit.parse(input)); });
}
export async function savePolicyAction(v: typeof DEFAULTS.policy) {
  return act(async () => {
    const a = await staff("policies.manage");
    const n = z.number().int().min(0).max(100000);
    await A.saveSetting(a, "policy", z.object({ holdOnlineMin: n, holdTransferMin: n, bookingWindowDays: n, closeBeforeMin: n, rescheduleCutoffHours: n, maxReschedules: n, cancelCutoffHours: n, refundPercent: z.number().int().min(0).max(100), refundDifference: z.boolean(), maxUnpaidHolds: z.number().int().min(1).max(10), urgentReleaseHours: n }).parse(v));
  });
}
export async function saveContactAction(v: typeof DEFAULTS.contact) {
  return act(async () => { const a = await staff("contact.manage"); await A.saveSetting(a, "contact", z.object({ numbers: z.array(z.string().regex(/^0\d{10}$/)).min(1).max(8), open: HHMM, close: HHMM, helpline: z.string().max(60), email: z.string().max(200), emergency: z.string().max(30) }).parse(v)); });
}
export async function saveTransferAction(v: typeof DEFAULTS.transfer) {
  return act(async () => { const a = await staff("payment_methods.manage"); await A.saveSetting(a, "transfer", z.object({ number: z.string().min(5).max(30), accountName: z.string().min(2).max(100), whatsapp: z.string().regex(/^0\d{10}$/), windowOpen: HHMM, windowClose: HHMM,
    receiptWindowMin: z.number().int().min(5).max(240), reviewAlertMin: z.number().int().min(10).max(2000), reviewReleaseHours: z.number().int().min(0).max(240), maxPendingPerPeriod: z.number().int().min(0).max(50), strikeLimit: z.number().int().min(0).max(20) }).parse(v)); });
}
export async function saveClinicRulesAction(v: typeof DEFAULTS.clinicRules) {
  return act(async () => { const a = await staff(); await A.saveSetting(a, "clinicRules", z.object({ markAttendance: z.boolean(), visitForms: z.boolean(), siteQuestions: z.boolean() }).parse(v)); });
}
export async function saveMonthlyReportAction(v: typeof DEFAULTS.monthlyReport) {
  return act(async () => { const a = await staff(); await A.saveSetting(a, "monthlyReport", z.object({ enabled: z.boolean(), mode: z.enum(["month_start", "with_weekly"]) }).parse(v)); });
}
/** The doctor's choices for the daily summary: the hour, one e-mail for the day, one before each period, or both. */
export async function saveDailyDigestAction(v: typeof DEFAULTS.dailyDigest) {
  return act(async () => {
    const a = await staff();
    const d = z.object({ hour: z.number().int().min(0).max(23), wholeDay: z.boolean(), perPeriod: z.boolean(), leadHours: z.number().int().min(1).max(6) }).parse(v);
    if (!d.wholeDay && !d.perPeriod) fail("validation", 400);
    await A.saveSetting(a, "dailyDigest", d);
  });
}
/** How many months without a visit make a patient "stopped coming", and the weekly income below which the doctor is told. */
export async function saveMailAlertsAction(v: typeof DEFAULTS.mailAlerts) {
  return act(async () => {
    const a = await staff();
    await A.saveSetting(a, "mailAlerts", z.object({ lapsedMonths: z.number().int().min(1).max(36), incomeFloorWeekly: z.number().int().min(0).max(10_000_000), quietBelow: z.number().int().min(1).max(50), waitlistAtLeast: z.number().int().min(1).max(50) }).parse(v));
  });
}
export async function saveWeeklyDigestAction(v: typeof DEFAULTS.weeklyDigest) {
  return act(async () => {
    const a = await staff();
    const flag = z.boolean();
    await A.saveSetting(a, "weeklyDigest", z.object({
      enabled: flag, day: z.number().int().min(0).max(6), hour: z.number().int().min(0).max(23),
      sections: z.object({ visits: flag, absent: flag, money: flag, compare: flag.default(true), progress: flag, upcoming: flag }),
    }).parse(v));
  });
}
/**
 * Online places: how many, who may take each one, when an empty one opens to others, and the price of each group.
 * Unless `force`, nothing is saved while upcoming days hold more bookings than the new places take: the days come back.
 */
export async function saveOnlineSeatsAction(v: typeof DEFAULTS.onlineSeats, force = false) {
  return act(async () => {
    const a = await staff("prices.manage");
    const money = z.number().int().min(0).max(1_000_000), kind = z.enum(["egypt", "egyptianAbroad", "foreignAbroad", "urgent"]);
    const d = z.object({
      places: z.array(z.object({ accepts: z.array(kind).min(1).max(4), releaseHours: z.number().int().min(0).max(24 * 30), releaseTo: z.array(kind).max(4) })).min(1).max(50),
      prices: z.object({ egypt: money, egyptianAbroad: money, foreignAbroad: money, urgent: money }),
    }).parse(v);
    // tidy: no doubles, nothing opened to a kind the place already takes, no hours without anybody to open to
    const cfg = { prices: d.prices, places: d.places.map((p) => {
      const accepts = [...new Set(p.accepts)], releaseTo = [...new Set(p.releaseTo)].filter((k) => !accepts.includes(k));
      return { accepts, releaseTo: p.releaseHours ? releaseTo : [], releaseHours: releaseTo.length ? p.releaseHours : 0 };
    }) };
    const seats = await import("@/server/services/online-seats");
    if (!force) { const conflicts = await seats.seatConflicts(cfg); if (conflicts.length) return { conflicts }; }
    const before = await getSetting("onlineSeats");
    await seats.saveOnlineSeats(cfg);
    await audit(a.id, "settings.onlineSeats_changed", "settings", "onlineSeats", { before, after: cfg });
    return { conflicts: [] };
  });
}
/** Places in every period of a clinic branch (set beside its prices, never in the schedule). */
export async function saveBranchPlacesAction(branchId: string, regular: number, urgent: number) {
  return act(async () => {
    const a = await staff("prices.manage");
    const n = z.number().int().min(0).max(500);
    return A.saveBranchPlaces(a, uuid.parse(branchId), { regular: n.parse(regular), urgent: n.parse(urgent) });
  });
}
export async function saveOnlinePricingAction(v: typeof DEFAULTS.onlinePricing) {
  return act(async () => {
    const a = await staff("prices.manage");
    const n = z.number().int().min(0).max(10_000_000);
    await A.saveSetting(a, "onlinePricing", z.object({ egypt: n, egyptianAbroad: n, foreignAbroad: n, urgentEgypt: n, urgentEgyptianAbroad: n, urgentForeignAbroad: n }).parse(v));
  });
}
export async function saveOnlineRulesAction(v: typeof DEFAULTS.onlineRules) {
  return act(async () => {
    const a = await staff("prices.manage");
    const t = z.object({ egypt: z.boolean(), egyptianAbroad: z.boolean(), foreignAbroad: z.boolean() });
    await A.saveSetting(a, "onlineRules", z.object({ urgentReleaseHours: z.number().int().min(0).max(24 * 30), regularTiers: t, urgentTiers: t, sameDayUrgentFrom: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/).default(""),
      abroadRegularOpenHours: z.number().int().min(0).max(24 * 30), abroadSoonPriceDays: z.number().int().min(0).max(60) }).parse(v));
  });
}
/** The doctor or booking staff set the time after which today's online places are offered as urgent only. */
export async function saveOnlineCutoffAction(time: string) {
  return act(async () => {
    const a = await staff(["schedule.manage", "bookings.set_meeting_link"]);
    const t = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/).parse(time);
    const { getSetting } = await import("@/server/services/settings");
    const cur = await getSetting("onlineRules");
    await db.insert(schema.settings).values({ key: "onlineRules", value: { ...cur, sameDayUrgentFrom: t } }).onConflictDoUpdate({ target: schema.settings.key, set: { value: { ...cur, sameDayUrgentFrom: t } } });
    await (await import("@/server/lib/site-cache")).siteChanged();
    await audit(a.id, "settings.online_cutoff", "setting", null, { time: t });
  });
}
export async function saveIdentityAction(v: typeof DEFAULTS.identity) {
  return act(async () => { const a = await staff("content.manage"); await A.saveSetting(a, "identity", z.object({ nameAr: z.string().min(2).max(200), nameEn: z.string().min(2).max(200), doctorAr: z.string().min(2).max(80), doctorEn: z.string().min(2).max(80), facebook: SAFE_URL, facebook2: SAFE_URL.or(z.literal("")), instagram: SAFE_URL.or(z.literal("")), youtube: SAFE_URL.or(z.literal("")), tiktok: SAFE_URL.or(z.literal("")) }).parse(v)); });
}
export async function setQuestionHiddenAction(slug: string, hidden: boolean) {
  return act(async () => { const a = await staff("content.manage"); await A.setQuestionHidden(a, z.string().regex(/^[a-z0-9-]{1,80}$/).parse(slug), z.boolean().parse(hidden)); });
}
export async function saveContentAction(key: string, ar: string, en: string) {
  return act(async () => { const a = await staff("content.manage"); await A.saveContent(a, z.string().regex(/^[a-z.]+$/).parse(key), z.string().max(50000).parse(ar), z.string().max(50000).parse(en)); });
}

/* ---------- users & roles ---------- */
/** The owner takes a deactivated staff member off the list; their past actions stay in the log under their name. */
export async function removeStaffAction(userId: string) {
  return act(async () => { const a = await staff("users.manage"); await A.removeStaff(a, uuid.parse(userId)); });
}
/** Each staff member switches their own automatic e-mails on or off (the kinds their job covers, and those the owner allowed them). */
export async function setEmailPrefAction(kind: string, on: boolean) {
  return act(async () => {
    const a = await staff();
    const { emailChoices } = await import("@/server/lib/staff-emails");
    const [role] = a.user.roleId ? await db.select({ isOwner: schema.roles.isOwner }).from(schema.roles).where(eq(schema.roles.id, a.user.roleId)) : [];
    const k = z.string().max(40).parse(kind);
    if (!emailChoices(a.user.emailPrefs, !!role?.isOwner, (p) => a.perms.has(p), false, a.user.emailAccess).some((c) => c.key === k)) fail("forbidden", 403);
    await db.update(schema.users).set({ emailPrefs: { ...a.user.emailPrefs, [k]: z.boolean().parse(on) } }).where(eq(schema.users.id, a.id));
    await audit(a.id, "account.email_choice", "user", a.id, { kind: k, on });
    // the weekly summary and the monthly report also have a clinic-wide switch: anyone entitled to one switching it on turns that on too
    if (on && (k === "weekly_digest" || k === "monthly_report")) {
      const key = k === "weekly_digest" ? "weeklyDigest" : "monthlyReport";
      const cur = await getSetting(key);
      if (!cur.enabled) {
        const { setSetting } = await import("@/server/services/settings");
        await setSetting(key, { ...cur, enabled: true } as never);
        await audit(a.id, `settings.${key}_changed`, "settings", key, { before: cur, after: { ...cur, enabled: true } });
      }
    }
  });
}
/** The owner lets a staff member switch an e-mail kind on for themself, or takes the offer back. */
export async function setEmailAccessAction(userId: string, kind: string, on: boolean) {
  return act(async () => { const a = await staff(); await A.setEmailAccess(a, uuid.parse(userId), z.string().max(40).parse(kind), z.boolean().parse(on)); });
}
export async function inviteStaffAction(input: { email: string; name: string; roleId: string; salary?: number | null }) {
  return act(async () => {
    const a = await staff("users.manage");
    const name = z.string().min(1).max(100).parse(input.name);
    const salary = z.number().int().min(0).max(10_000_000).nullish().parse(input.salary) ?? 0;
    if (salary > 0 && !a.perms.has("expenses.manage")) fail("forbidden", 403);
    const r = await A.inviteStaff(a, { email: z.string().email().parse(input.email), name, roleId: uuid.parse(input.roleId) });
    // a salary typed while adding the person goes straight to the salaries list, from this month
    if (salary > 0) {
      const [role] = await db.select({ nameAr: schema.roles.nameAr }).from(schema.roles).where(eq(schema.roles.id, r.user.roleId!));
      await B2.saveEmployee(a, null, { name, title: role?.nameAr ?? "", monthlySalary: salary, startMonth: cairoDate().slice(0, 7), endMonth: null });
    }
    return { link: r.link };
  });
}
// only these fields, each checked (an empty role from the form means "unchanged")
const StaffEdit = z.object({ name: z.string().trim().min(1).max(120).optional(), email: z.string().trim().email().max(200).optional(),
  roleId: z.union([z.string().uuid(), z.literal("")]).optional().transform((x) => x || undefined), active: z.boolean().optional() });
export async function updateStaffAction(userId: string, input: { name?: string; email?: string; roleId?: string; active?: boolean }) {
  return act(async () => { const a = await staff("users.manage"); return A.updateStaff(a, uuid.parse(userId), StaffEdit.parse(input)); });
}
export async function resetStaffPasswordAction(userId: string) {
  return act(async () => { const a = await staff("users.manage"); return { temp: await A.resetStaffPassword(a, uuid.parse(userId)) }; });
}
export async function resetStaff2faAction(userId: string) {
  return act(async () => { const a = await staff("users.manage"); await A.resetStaff2fa(a, uuid.parse(userId)); });
}
export async function setOverrideAction(userId: string, permission: string, mode: "grant" | "revoke" | "inherit") {
  return act(async () => { const a = await staff("roles.manage"); await A.setUserOverride(a, uuid.parse(userId), permission as Permission, mode); });
}
export async function createRoleAction(nameAr: string, nameEn: string) {
  return act(async () => { const a = await staff("roles.manage"); await A.createRole(a, { nameAr: z.string().min(2).max(80).parse(nameAr), nameEn: z.string().max(80).parse(nameEn) }); });
}
export async function setRolePermAction(roleId: string, permission: string, on: boolean) {
  return act(async () => { const a = await staff("roles.manage"); await A.setRolePermission(a, uuid.parse(roleId), permission as Permission, on); });
}
export async function deleteRoleAction(roleId: string) {
  return act(async () => { const a = await staff("roles.manage"); await A.deleteRole(a, uuid.parse(roleId)); });
}

/* ---------- expenses & payroll (Yara and the doctor) ---------- */
const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export async function saveEmployeeAction(id: string | null, v: { name: string; title: string; monthlySalary: number; startMonth: string; endMonth: string | null }) {
  return act(async () => { const a = await staff("expenses.manage"); await B2.saveEmployee(a, id ? uuid.parse(id) : null, z.object({ name: z.string().trim().min(2).max(100), title: z.string().max(100), monthlySalary: z.number().int().min(0).max(10_000_000), startMonth: MONTH, endMonth: MONTH.nullable() }).parse(v)); });
}
export async function deleteEmployeeAction(id: string) {
  return act(async () => { const a = await staff("expenses.manage"); await B2.deleteEmployee(a, uuid.parse(id)); });
}
export async function saveRecurringAction(id: string | null, v: { name: string; category: string; monthlyAmount: number; startMonth: string; endMonth: string | null }) {
  return act(async () => { const a = await staff("expenses.manage"); await B2.saveRecurring(a, id ? uuid.parse(id) : null, z.object({ name: z.string().trim().min(2).max(100), category: z.enum(["rent", "installment", "other"]), monthlyAmount: z.number().int().min(0).max(100_000_000), startMonth: MONTH, endMonth: MONTH.nullable() }).parse(v)); });
}
export async function deleteRecurringAction(id: string) {
  return act(async () => { const a = await staff("expenses.manage"); await B2.deleteRecurring(a, uuid.parse(id)); });
}
export async function saveExpenseAction(id: string | null, v: { date: string; category: string; amount: number; note: string | null }) {
  return act(async () => { const a = await staff("expenses.manage"); await B2.saveExpense(a, id ? uuid.parse(id) : null, z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), category: z.enum(["supplies", "bills", "maintenance", "marketing", "other"]), amount: z.number().int().min(0).max(100_000_000), note: z.string().max(300).nullable() }).parse(v)); });
}
export async function deleteExpenseAction(id: string) {
  return act(async () => { const a = await staff("expenses.manage"); await B2.deleteExpense(a, uuid.parse(id)); });
}

/* ---------- visit forms ---------- */
export async function saveVisitFormStaffAction(bookingId: string, answers: unknown, submit: boolean) {
  return act(async () => {
    const a = await staff("forms.fill");
    const { saveForm } = await import("@/server/services/visit-forms");
    return saveForm({ kind: "staff", id: a.id, perms: a.perms }, uuid.parse(bookingId), answers, !!submit);
  });
}
export async function readVisitFormAction(bookingId: string) {
  return act(async () => {
    const a = await staff("forms.view");
    const { readForm } = await import("@/server/services/visit-forms");
    return readForm(a, uuid.parse(bookingId));
  });
}

/**
 * The search box at the top of every page: patients by name, file number, booking code or (for those who may see
 * numbers) mobile; and a booking by its code. Each part only for those allowed to open what it links to.
 */
export async function quickSearchAction(q: string) {
  return act(async () => {
    const a = await staff(["patients.view", "bookings.view"]);
    const term = z.string().max(80).parse(q).trim();
    if (term.length < 2) return { patients: [], bookings: [] };
    const contact = a.perms.has("patients.view_contact");
    const patients = a.perms.has("patients.view")
      ? (await (await import("@/server/services/patients")).searchPatients(term, 6, { byPhone: contact })).map((p) => ({ id: p.id, name: p.fullName, fileNo: p.fileNo, phone: contact ? p.phone : null }))
      : [];
    const bookings = a.perms.has("bookings.view") && /^[a-z]{2}-?\d{3,}$/i.test(term)
      ? (await db.select({ id: schema.bookings.id, code: schema.bookings.code, name: schema.patientProfiles.fullName, date: schema.sessions.date }).from(schema.bookings)
          .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId)).innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
          .where(eq(schema.bookings.code, term.toUpperCase().replace(/^([A-Z]{2})(\d)/, "$1-$2"))).limit(3))
      : [];
    return { patients, bookings };
  });
}

/** The doctor's income target for the month (0 removes it). */
export async function setMonthTargetAction(amount: number) {
  return act(async () => {
    const a = await staff("reports.profit");
    await A.saveSetting(a, "monthTarget", { amount: z.number().int().min(0).max(100_000_000).parse(amount) });
  });
}

