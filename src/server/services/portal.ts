import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { fail } from "@/server/lib/errors";
import { audit } from "@/server/lib/audit";
import { patientBookings } from "./views";
import { myProfiles } from "./patients";
import { listDocuments, readFile } from "./documents";
import { followUpIds } from "./bookings";
import { getSetting } from "./settings";

export type PortalRow = Awaited<ReturnType<typeof patientBookings>>[number];

/** A visit that took place: confirmed, in a period that was not cancelled, already started, not marked "did not come". */
export const attended = (r: PortalRow, now = new Date()) =>
  r.b.status === "confirmed" && r.s.status !== "cancelled" && !r.b.noShowAt && r.s.startsAt <= now;

/** Everything the patient's home page and visits pages need, in one read. */
export async function portalData(accountId: string) {
  const now = new Date();
  const [rows, profiles, rules] = await Promise.all([patientBookings(accountId), myProfiles(accountId), getSetting("clinicRules")]);
  const docs = await listDocuments(profiles.map((p) => p.id));
  const visits = rows.filter((r) => attended(r, now)); // newest first
  const upcoming = rows
    .filter((r) => r.s.endsAt > now && r.s.status !== "cancelled" && ["confirmed", "pending_payment", "awaiting_transfer"].includes(r.b.status))
    .sort((a, b) => +a.s.startsAt - +b.s.startsAt);
  const follow = await followUpIds(rows.map((r) => r.b.id));
  let pendingForms: PortalRow[] = [];
  /** per upcoming booking: whether its visit form was sent (null when the clinic does not use visit forms) */
  let formSent: Map<string, boolean> | null = null;
  if (rules.visitForms) {
    const { formStates } = await import("./visit-forms");
    const st = await formStates(upcoming.map((r) => r.b.id));
    formSent = new Map(upcoming.map((r) => [r.b.id, st.get(r.b.id)?.status === "submitted"]));
    pendingForms = upcoming.filter((r) => r.b.status === "confirmed" && r.s.startsAt > now && st.get(r.b.id)?.status !== "submitted");
  }
  const prescriptionsOf = (bookingId: string) => docs.filter(({ d }) => d.bookingId === bookingId && d.docType === "prescription");
  // a person becomes a patient of the clinic, with a card, at their first confirmed booking (not when merely added to the account)
  const cardHolders = profiles.filter((p) => rows.some((r) => r.p.id === p.id && r.b.status === "confirmed" && r.s.status !== "cancelled"));
  // each patient's own ratings ("how much better than at the visit before"), oldest first
  const progressOf = (patientId: string) => rows
    .filter((r) => r.p.id === patientId && r.b.progressRating != null && r.b.status === "confirmed" && !r.b.noShowAt && r.s.status !== "cancelled")
    .map((r) => ({ id: r.b.id, date: r.s.date, rating: r.b.progressRating! }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    rows, profiles, docs, visits, upcoming, follow, pendingForms, formSent, prescriptionsOf, cardHolders, progressOf,
    next: upcoming[0] ?? null,
    first: visits.at(-1) ?? null,
    last: visits[0] ?? null,
  };
}

async function ownBooking(accountId: string, bookingId: string) {
  const [r] = await db.select({ b: schema.bookings, s: schema.sessions }).from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.accountId, accountId)));
  if (!r) fail("not_found", 404);
  return r!;
}

/**
 * The patient's own rating of how much better they feel than at the visit before (-1 = worse, 0–10 = 0%–100%).
 * Only for a follow-up visit, from a week before it until any time after (not for a visit they missed).
 */
export async function saveProgress(accountId: string, bookingId: string, rating: number, note: string | null) {
  const r = await ownBooking(accountId, bookingId);
  if (r.b.status !== "confirmed" || r.b.noShowAt || r.s.status === "cancelled") fail("not_allowed", 409);
  if (+r.s.startsAt - Date.now() > 7 * 86400_000) fail("too_early", 409);
  if (!(await followUpIds([r.b.id])).has(r.b.id)) fail("not_allowed", 409);
  await db.update(schema.bookings).set({ progressRating: rating, progressNote: note, progressAt: new Date() }).where(eq(schema.bookings.id, r.b.id));
  await audit(accountId, "booking.progress_rated", "booking", r.b.id, { rating });
  // told once per visit: changing the words of an answer that was already "worse" says nothing new
  if (rating < 0 && !(r.b.progressRating != null && r.b.progressRating < 0)) await (await import("./owner-alerts")).alertPatientWorse(r.b.id);
}

/** Questions for the doctor, written before the visit (until it ends). */
export async function saveQuestions(accountId: string, bookingId: string, text: string | null) {
  const r = await ownBooking(accountId, bookingId);
  if (!["confirmed", "pending_payment", "awaiting_transfer"].includes(r.b.status) || r.s.endsAt <= new Date()) fail("not_allowed", 409);
  await db.update(schema.bookings).set({ patientQuestions: text }).where(eq(schema.bookings.id, r.b.id));
  await audit(accountId, "booking.questions_saved", "booking", r.b.id);
}

/** Every file of every patient in the account, in one zip. */
export async function filesZip(accountId: string) {
  const profiles = await myProfiles(accountId);
  const docs = await listDocuments(profiles.map((p) => p.id));
  const { ZipWriter, Uint8ArrayWriter, Uint8ArrayReader } = await import("@zip.js/zip.js");
  const w = new ZipWriter(new Uint8ArrayWriter());
  const used = new Set<string>();
  const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" };
  const TYPE: Record<string, string> = { prescription: "روشتة", lab: "تحليل", scan: "أشعة", receipt: "إيصال", other: "ملف" };
  for (const { d, f } of docs) {
    const file = await readFile(d.fileId);
    if (!file) continue;
    const who = profiles.find((p) => p.id === d.patientId)?.fullName ?? "";
    const base = `${who}/${d.createdAt.toISOString().slice(0, 10)} ${TYPE[d.docType] ?? "ملف"}${d.title ? ` - ${d.title}` : ""}`.replace(/[\\:*?"<>|]/g, "");
    let name = `${base}.${EXT[f.mime] ?? "bin"}`;
    for (let i = 2; used.has(name); i++) name = `${base} (${i}).${EXT[f.mime] ?? "bin"}`;
    used.add(name);
    await w.add(name, new Uint8ArrayReader(new Uint8Array(file.bytes)));
  }
  await audit(accountId, "patient.files_downloaded", "user", accountId, { count: docs.length });
  return Buffer.from(await w.close());
}

/** One of the account's own files, for the patient to open. */
export async function ownDocumentFile(accountId: string, documentId: string) {
  const profiles = await myProfiles(accountId);
  const [d] = await db.select().from(schema.documents).where(and(eq(schema.documents.id, documentId), inArray(schema.documents.patientId, profiles.map((p) => p.id).concat(["00000000-0000-0000-0000-000000000000"]))));
  if (!d) return null;
  return readFile(d.fileId);
}

/** Messages the clinic sent about the account's bookings, newest first. */
export async function notices(accountId: string, limit = 60) {
  return db.select().from(schema.patientNotices).where(eq(schema.patientNotices.accountId, accountId)).orderBy(desc(schema.patientNotices.createdAt)).limit(limit);
}
export async function unseenNotices(accountId: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.patientNotices).where(and(eq(schema.patientNotices.accountId, accountId), isNull(schema.patientNotices.seenAt)));
  return r?.n ?? 0;
}
export async function markNoticesSeen(accountId: string) {
  await db.update(schema.patientNotices).set({ seenAt: new Date() }).where(and(eq(schema.patientNotices.accountId, accountId), isNull(schema.patientNotices.seenAt)));
}
