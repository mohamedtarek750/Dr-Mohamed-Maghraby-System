"use server";
import { ServiceError } from "@/server/lib/errors";
import { z } from "zod";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { act, clientIp, currentViewer } from "@/server/web/current";
import { fail } from "@/server/lib/errors";
import { db, schema } from "@/server/db";
import { branchAvailability } from "@/server/services/schedule";
import { createProfile, myProfiles, removeProfile, updateProfile } from "@/server/services/patients";
/** Only these fields ever reach the patient's browser (never staff notes or internal flags). */
const safeProfile = (p: { id: string; fullName: string; age: number | null; phone: string; gender: string | null; fileNo?: number }) =>
  ({ id: p.id, fullName: p.fullName, age: p.age, phone: p.phone, gender: p.gender });
import { createPatientHold, cancelByPatient, rescheduleBooking, cancelPendingReschedule, onlineOrBranchPrice } from "@/server/services/bookings";
import { availableMethods, startGatewayPayment, mockCheckoutOutcome } from "@/server/services/payments";
import { storeUpload, addDocument, assertPatientCanUpload } from "@/server/services/documents";
import { notifyStaff } from "@/server/services/notify";

async function patient() {
  const v = await currentViewer();
  if (!v || v.user.kind !== "patient") fail("session_expired", 401);
  return v!;
}

export async function availabilityAction(branchId: string, who?: { residence: string; nationality: string }) {
  const cc = z.string().regex(/^[A-Z]{2}$/);
  return act(async () => {
    await (await import("@/server/lib/audit")).rateLimit(`avail:${await clientIp()}`, 120, 60); // the page computes every place on each look
    (await import("@/server/services/bookings")).sweepSoon(); // a freed place shows up (and the waiting list hears) without waiting for the morning job
    return branchAvailability(z.string().uuid().parse(branchId), new Date(), who ? { residence: cc.parse(who.residence), nationality: cc.parse(who.nationality) } : undefined);
  });
}

export async function wizardStateAction() {
  return act(async () => {
    const v = await currentViewer();
    if (!v || v.user.kind !== "patient") return { signedIn: false as const, staff: v?.user.kind === "staff" };
    return { signedIn: true as const, verified: !!v.user.emailVerifiedAt, profiles: await withVisited((await myProfiles(v.user.id)).map(safeProfile)), email: v.user.email };
  });
}

/** Patients who already attended a visit: the booking form does not ask "first visit or follow-up?" for them. */
async function withVisited<T extends { id: string }>(ps: T[]) {
  const { cameBefore } = await import("@/server/services/bookings");
  const { db } = await import("@/server/db");
  return Promise.all(ps.map(async (p) => ({ ...p, visited: await cameBefore(db, p.id) })));
}

const ProfileInput = z.object({ fullName: z.string().trim().min(5).max(150), age: z.coerce.number().int().min(0).max(120).nullable().optional(), phone: z.string().max(30), gender: z.enum(["male", "female", ""]).nullable().optional(),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => d <= new Date().toISOString().slice(0, 10) && d >= "1900-01-01").nullable().optional(),
  medications: z.string().trim().max(1500).nullable().optional() });

export async function createProfileAction(input: z.infer<typeof ProfileInput>) {
  return act(async () => {
    const v = await patient();
    const d = ProfileInput.parse(input);
    return safeProfile(await createProfile({ accountId: v.user.id, fullName: d.fullName, age: d.age ?? null, phone: d.phone, gender: d.gender || null, birthDate: d.birthDate, medications: d.medications, createdBy: v.user.id }));
  });
}
export async function updateProfileAction(id: string, input: z.infer<typeof ProfileInput>) {
  return act(async () => {
    const v = await patient();
    const d = ProfileInput.parse(input);
    const r = await updateProfile(v.user.id, z.string().uuid().parse(id), { fullName: d.fullName, age: d.age ?? null, phone: d.phone, gender: d.gender || null, birthDate: d.birthDate, medications: d.medications });
    return r && typeof r === "object" && "id" in r ? safeProfile(r as Parameters<typeof safeProfile>[0]) : r;
  });
}
/** Take a person off the account (the clinic keeps the file of anyone who has bookings). */
export async function removeProfileAction(id: string) {
  return act(async () => {
    const v = await patient();
    return removeProfile(v.user.id, z.string().uuid().parse(id));
  });
}

export async function paymentOptionsAction(branchId: string, sessionId?: string) {
  return act(async () => {
    const [b] = await db.select().from(schema.branches).where(eq(schema.branches.id, z.string().uuid().parse(branchId)));
    const v = await currentViewer();
    const sid = sessionId && z.string().uuid().safeParse(sessionId).success ? sessionId : null;
    const methods = await availableMethods({ online: !!b?.isOnline, atCheckout: true, sessionId: sid, accountId: v?.user.kind === "patient" ? v.user.id : null });
    return methods.map((m) => ({ key: m.key, nameAr: m.nameAr, nameEn: m.nameEn, channel: m.channel, instant: m.instant, group: m.group, instructionsAr: m.instructionsAr, instructionsEn: m.instructionsEn }));
  });
}

const HoldInput = z.object({
  sessionId: z.string().uuid(), visitType: z.enum(["regular", "urgent"]), patientId: z.string().uuid(), isFollowUp: z.boolean(),
  consents: z.object({ terms: z.boolean(), privacy: z.boolean(), telemedicine: z.boolean().optional() }),
  method: z.string().min(2).max(60),
  residenceCountry: z.string().regex(/^[A-Z]{2}$/).optional().nullable(),
  nationality: z.string().regex(/^[A-Z]{2}$/).optional().nullable(),
  passportDocId: z.string().uuid().optional().nullable(),
});

/** Payment step: re-checks availability on the server; the seat hold starts here. */
export async function createHoldAction(input: z.infer<typeof HoldInput>) {
  return act(async () => {
    const v = await patient();
    const d = HoldInput.parse(input);
    const now = new Date().toISOString();
    const consents: Record<string, string> = {};
    if (d.consents.terms) consents.terms = now;
    if (d.consents.privacy) consents.privacy = now;
    if (d.consents.telemedicine) consents.telemedicine = now;
    const [s] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, d.sessionId));
    if (!s) fail("period_full", 409, { visitType: d.visitType }); // unknown periods (e.g. on a rest day) answer exactly like a full one
    const [br] = await db.select({ isOnline: schema.branches.isOnline }).from(schema.branches).where(eq(schema.branches.id, s!.branchId));
    const methods = await availableMethods({ online: !!br?.isOnline, atCheckout: true }); // online-only methods are not offered for clinic visits
    const m = methods.find((x) => x.key === d.method);
    if (!m) fail(["instapay", "vodafone_cash", "international_transfer"].includes(d.method) ? "transfer_closed_now" : "invalid_method");
    // (the per-period cap and the missed-receipt rule are checked inside createPatientHold, under the period lock)
    const manual = m!.channel === "manual";
    const kiosk = m!.key === "paymob_kiosk";
    const { cookies } = await import("next/headers");
    const jar = await cookies();
    let deviceId = jar.get("mm_dev")?.value;
    if (!deviceId || !/^[A-Za-z0-9_-]{20,64}$/.test(deviceId)) {
      deviceId = (await import("node:crypto")).randomBytes(18).toString("base64url");
      jar.set("mm_dev", deviceId, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 365 * 86400, path: "/" });
    }
    const b = await createPatientHold({ deviceId,
      accountId: v.user.id, patientId: d.patientId, sessionId: d.sessionId, visitType: d.visitType, isFollowUp: d.isFollowUp, consents,
      holdKind: manual ? "transfer" : kiosk ? "kiosk" : "online", ip: await clientIp(),
      kioskExpiry: kiosk ? new Date(Date.now() + 24 * 3600_000) : undefined,
      residenceCountry: d.residenceCountry ?? null, nationality: d.nationality ?? null, passportDocId: d.passportDocId ?? null,
    });
    if (manual) { await notifyStaff(b.id, "awaiting_transfer").catch(() => {}); return { bookingId: b.id, redirectUrl: null as string | null }; }
    const p = await startGatewayPayment(v.user.id, b.id, m!.key);
    return { bookingId: b.id, redirectUrl: p.redirectUrl };
  });
}

export async function payAgainAction(bookingId: string, method: string) {
  return act(async () => {
    const v = await patient();
    return startGatewayPayment(v.user.id, z.string().uuid().parse(bookingId), z.string().parse(method));
  });
}

export async function mockOutcomeAction(paymentId: string, outcome: "succeed" | "fail" | "pending") {
  return act(async () => {
    const v = await patient();
    const bookingId = await mockCheckoutOutcome(v.user.id, z.string().uuid().parse(paymentId), z.enum(["succeed", "fail", "pending"]).parse(outcome));
    return { bookingId };
  });
}

export async function uploadPatientDocumentAction(form: FormData) {
  return act(async () => {
    const v = await patient();
    const file = form.get("file");
    const patientId = z.string().uuid().parse(form.get("patientId"));
    const docType = z.enum(["prescription", "lab", "scan", "other", "receipt", "passport"]).parse(form.get("docType"));
    const bookingId = form.get("bookingId") ? z.string().uuid().parse(form.get("bookingId")) : null;
    if (!(file instanceof File)) fail("file_type");
    const [p] = await db.select().from(schema.patientProfiles).where(and(eq(schema.patientProfiles.id, patientId), eq(schema.patientProfiles.accountId, v.user.id)));
    if (!p) fail("forbidden", 403);
    if (bookingId) {
      const [b] = await db.select().from(schema.bookings).where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.accountId, v.user.id)));
      if (!b) fail("forbidden", 403);
      if (b!.patientId !== patientId) fail("visit_not_yours"); // a paper is filed under a visit of the same person
    }
    await assertPatientCanUpload(v.user);
    // a transfer receipt for a held place: needs the transaction reference, and must arrive inside the receipt window
    let forHold = false;
    const ref = String(form.get("transferRef") || "").trim().slice(0, 60);
    if (bookingId && docType === "receipt") {
      const [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, bookingId));
      if (b?.status === "awaiting_transfer" && !b.receiptAt) {
        if (!b.holdExpiresAt || b.holdExpiresAt <= new Date()) fail("receipt_window_passed");
        if (ref.length < 4) fail("reference_required");
        forHold = true;
      }
    }
    const fileId = await storeUpload(Buffer.from(await (file as File).arrayBuffer()), v.user.id);
    if (bookingId && docType === "receipt") {
      const { receiptReceived } = await import("@/server/services/bookings");
      if (forHold) await receiptReceived(v.user.id, bookingId, ref); // under review: the place is kept until staff decide
      await notifyStaff(bookingId, "receipt_uploaded").catch(() => {});
    }
    const doc = await addDocument({ patientId, bookingId, fileId, docType, title: String(form.get("title") || "").slice(0, 120) || undefined, uploadedBy: v.user.id });
    return { documentId: doc.id };
  });
}

/** A prescription the patient uploaded on its own: file it under the visit it was written at. */
export async function linkPrescriptionAction(documentId: string, bookingId: string) {
  return act(async () => {
    const v = await patient();
    const { filePrescriptionUnderVisit } = await import("@/server/services/documents");
    await filePrescriptionUnderVisit(v.user.id, z.string().uuid().parse(documentId), z.string().uuid().parse(bookingId));
  });
}

/** Online price preview from residence and nationality (the server recomputes it when the booking is made). */
export async function onlinePriceAction(branchId: string, visitType: "regular" | "urgent", residence: string, nationality: string) {
  return act(async () => onlineOrBranchPrice(db, z.string().uuid().parse(branchId), z.enum(["regular", "urgent"]).parse(visitType), z.string().regex(/^[A-Z]{2}$/).parse(residence), z.string().regex(/^[A-Z]{2}$/).parse(nationality)));
}

export async function cancelBookingAction(bookingId: string) {
  return act(async () => {
    const v = await patient();
    return cancelByPatient(v.user.id, z.string().uuid().parse(bookingId));
  });
}

export async function rescheduleAction(bookingId: string, sessionId: string, visitType: "regular" | "urgent") {
  return act(async () => {
    const v = await patient();
    const r = await rescheduleBooking({ id: v.user.id, isPatient: true, perms: new Set() }, z.string().uuid().parse(bookingId), { sessionId: z.string().uuid().parse(sessionId), visitType: z.enum(["regular", "urgent"]).parse(visitType) });
    return r.kind === "moved" ? { kind: "moved" as const } : { kind: "needs_payment" as const, difference: r.difference };
  });
}
export async function cancelPendingRescheduleAction(bookingId: string) {
  return act(async () => {
    const v = await patient();
    await cancelPendingReschedule(v.user.id, z.string().uuid().parse(bookingId));
  });
}

export async function joinWaitlistAction(input: { sessionId: string; email?: string; residence?: string; nationality?: string }) {
  return act(async () => {
    const v = await currentViewer();
    const mine = v?.user.kind === "patient" ? v.user : null;
    if (!mine?.email) throw new ServiceError("unauthorized", 401); // only verified account holders can join
    if (!mine.emailVerifiedAt) throw new ServiceError("email_not_verified", 403); // the emails go to a confirmed address only
    const email = mine.email;
    const { joinWaitlist } = await import("@/server/services/waitlist");
    const cc = z.string().regex(/^[A-Z]{2}$/);
    const who = input.residence && input.nationality ? { residence: cc.parse(input.residence), nationality: cc.parse(input.nationality) } : undefined;
    await joinWaitlist(z.string().uuid().parse(input.sessionId), email, mine.id, await clientIp(), who);
  });
}

/** Last residence/nationality this patient used online, and a passport already on file (so it is not asked again). */
export async function lastResidenceAction(patientId: string) {
  return act(async () => {
    const v = await patient();
    const id = z.string().uuid().parse(patientId);
    const [p] = await db.select({ id: schema.patientProfiles.id }).from(schema.patientProfiles).where(and(eq(schema.patientProfiles.id, id), eq(schema.patientProfiles.accountId, v.user.id)));
    if (!p) fail("forbidden", 403);
    const [b] = await db.select({ country: schema.bookings.residenceCountry, nationality: schema.bookings.nationality }).from(schema.bookings)
      .where(and(eq(schema.bookings.patientId, id), isNotNull(schema.bookings.residenceCountry))).orderBy(desc(schema.bookings.createdAt)).limit(1);
    const [d] = await db.select({ id: schema.documents.id }).from(schema.documents)
      .where(and(eq(schema.documents.patientId, id), eq(schema.documents.docType, "passport"))).orderBy(desc(schema.documents.createdAt)).limit(1);
    return { country: b?.country ?? "", nationality: b?.nationality ?? "", passportDocId: d?.id ?? null };
  });
}

export async function onlineQuoteAction(sessionId: string, residence: string, nationality: string) {
  return act(async () => {
    const { onlineQuote } = await import("@/server/services/bookings");
    return onlineQuote(z.string().uuid().parse(sessionId), z.string().regex(/^[A-Z]{2}$/).parse(residence), z.string().regex(/^[A-Z]{2}$/).parse(nationality));
  });
}

/* ---------- visit form (filled by the patient before the visit) ---------- */
export async function saveVisitFormAction(bookingId: string, answers: unknown, submit: boolean) {
  return act(async () => {
    const v = await patient();
    const { saveForm } = await import("@/server/services/visit-forms");
    return saveForm({ kind: "patient", userId: v.user.id }, z.string().uuid().parse(bookingId), answers, !!submit);
  });
}
