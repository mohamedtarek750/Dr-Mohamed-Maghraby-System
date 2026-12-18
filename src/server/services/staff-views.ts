import { shownAge } from "@/lib/age";
import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "../db";
import { cairoToUtc, addDays } from "../lib/time";

export type BookingFilter = {
  branchId?: string; from?: string; to?: string; status?: string; visitType?: string; source?: string; method?: string; callStatus?: string; q?: string; sessionId?: string;
};

export async function listBookings(f: BookingFilter, limit = 200) {
  const w: SQL[] = [];
  if (f.branchId) w.push(eq(schema.sessions.branchId, f.branchId));
  if (f.from) w.push(gte(schema.sessions.date, f.from));
  if (f.to) w.push(lte(schema.sessions.date, f.to));
  if (f.sessionId) w.push(eq(schema.bookings.sessionId, f.sessionId));
  if (f.status === "completed") w.push(and(eq(schema.bookings.status, "confirmed"), sql`${schema.sessions.startsAt} <= now()`)!);
  else if (f.status === "expired") w.push(sql`(${schema.bookings.status} = 'expired' or (${schema.bookings.status} in ('pending_payment','awaiting_transfer') and ${schema.bookings.holdExpiresAt} <= now()))`);
  else if (f.status === "active") w.push(sql`(${schema.bookings.status} = 'confirmed' or (${schema.bookings.status} in ('pending_payment','awaiting_transfer') and ${schema.bookings.holdExpiresAt} > now()))`);
  else if (f.status) w.push(eq(schema.bookings.status, f.status));
  if (f.visitType) w.push(eq(schema.bookings.visitType, f.visitType));
  if (f.source) w.push(eq(schema.bookings.source, f.source));
  if (f.callStatus) w.push(eq(schema.bookings.callStatus, f.callStatus));
  if (f.method) w.push(sql`exists (select 1 from payments p where p.booking_id = ${schema.bookings.id} and p.status = 'succeeded' and p.method = ${f.method})`);
  if (f.q) {
    const q = f.q.trim();
    w.push(or(ilike(schema.patientProfiles.fullName, `%${q}%`), ilike(schema.patientProfiles.phone, `%${q.replace(/\s/g, "")}%`), ilike(schema.bookings.code, `%${q.toUpperCase()}%`))!);
  }
  return db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(w.length ? and(...w) : undefined)
    .orderBy(desc(schema.sessions.startsAt), asc(schema.bookings.createdAt))
    .limit(limit);
}

export async function transferQueue() {
  return db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(or(eq(schema.bookings.status, "awaiting_transfer"), and(eq(schema.bookings.status, "expired"), eq(schema.bookings.holdKind, "transfer"), gte(schema.sessions.startsAt, new Date()))))
    // receipts under review first (oldest first), then holds by how soon they end
    .orderBy(sql`${schema.bookings.receiptAt} is null`, sql`coalesce(${schema.bookings.receiptAt}, ${schema.bookings.holdExpiresAt})`);
}

export async function callList(date: string) {
  return db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(and(eq(schema.sessions.date, date), eq(schema.bookings.status, "confirmed")))
    .orderBy(asc(schema.branches.sort), asc(schema.sessions.startTime), asc(schema.bookings.createdAt));
}

export async function patientFile(profileId: string) {
  const [p] = await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.id, profileId));
  if (!p) return null;
  const account = p.accountId ? (await db.select().from(schema.users).where(eq(schema.users.id, p.accountId)))[0] : null;
  const bookings = await db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches }).from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .where(eq(schema.bookings.patientId, profileId)).orderBy(desc(schema.sessions.startsAt));
  const ids = bookings.map((x) => x.b.id);
  const payments = ids.length ? await db.select().from(schema.payments).where(and(inArray(schema.payments.bookingId, ids), eq(schema.payments.status, "succeeded"))).orderBy(desc(sql`coalesce(${schema.payments.processedAt}, ${schema.payments.createdAt})`)) : [];
  const docs = await db.select({ d: schema.documents, f: { mime: schema.files.mime, size: schema.files.size } }).from(schema.documents)
    .innerJoin(schema.files, eq(schema.files.id, schema.documents.fileId)).where(eq(schema.documents.patientId, profileId)).orderBy(desc(schema.documents.createdAt));
  return { p, account, bookings, payments, docs };
}

export function dayRange(from: string, to: string) { return { start: cairoToUtc(from, "00:00"), end: cairoToUtc(addDays(to, 1), "00:00") }; }

/**
 * The doctor's screen for one day: each period with its confirmed patients (emergencies sit in the period they fall in),
 * split by the doctor's "seen" mark.
 */
export async function clinicDay(date: string) {
  const periods = await db.select({ s: schema.sessions, br: schema.branches }).from(schema.sessions)
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .where(and(eq(schema.sessions.date, date), eq(schema.sessions.status, "open"))).orderBy(asc(schema.sessions.startsAt));
  const rows = await db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles }).from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(and(eq(schema.sessions.date, date), eq(schema.bookings.status, "confirmed"), sql`${schema.sessions.status} <> 'cancelled'`))
    .orderBy(asc(schema.patientProfiles.fullName));
  type P = { id: string; key: string; branchId: string; branchAr: string; branchEn: string; isOnline: boolean; startTime: string | null; endTime: string | null; startsAt: string | null; endsAt: string | null; patients: Visit[] };
  type Visit = { id: string; code: string; patientId: string; fileNo: number; name: string; age: number | null; visitType: string; isFollowUp: boolean; asks: boolean; progress: number | null; time: string | null; note: string | null; seenAt: string | null; noShowAt: string | null; returnBy: string | null; form: "submitted" | "draft" | null; flagged: boolean; account: string | null; with: string[] };
  const forms = await (await import("./visit-forms")).formStates(rows.map((r) => r.b.id));
  const follow = await (await import("./bookings")).followUpIds(rows.map((r) => r.b.id));
  const out: P[] = periods.map(({ s, br }) => ({ id: s.id, key: s.id, branchId: br.id, branchAr: br.nameAr, branchEn: br.nameEn, isOnline: br.isOnline, startTime: s.startTime, endTime: s.endTime, startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString(), patients: [] }));
  for (const { b, s, br, p } of rows) {
    const visit: Visit = { id: b.id, code: b.code, patientId: p.id, fileNo: p.fileNo, name: p.fullName, age: shownAge(p), visitType: b.visitType, isFollowUp: follow.has(b.id), asks: !!b.patientQuestions, progress: b.progressRating, time: b.appointmentTime, note: b.internalNotes, seenAt: b.seenAt?.toISOString() ?? null, noShowAt: b.noShowAt?.toISOString() ?? null, returnBy: b.returnBy ?? null,
      form: (forms.get(b.id)?.status as "submitted" | "draft" | undefined) ?? null, flagged: !!forms.get(b.id)?.flagged, account: b.accountId, with: [] };
    // an emergency is stored on a holder row: show it inside the period of that branch it falls in (or the first one that day)
    const same = out.filter((x) => x.branchId === s.branchId && x.startTime);
    const host = out.find((x) => x.id === s.id) ?? same.find((x) => b.appointmentTime && b.appointmentTime >= x.startTime!.slice(0, 5) && b.appointmentTime < x.endTime!.slice(0, 5)) ?? same[0];
    if (host) { host.patients.push(visit); continue; }
    let own = out.find((x) => x.key === `em-${br.id}`);
    if (!own) { own = { id: s.id, key: `em-${br.id}`, branchId: br.id, branchAr: br.nameAr, branchEn: br.nameEn, isOnline: br.isOnline, startTime: null, endTime: null, startsAt: null, endsAt: null, patients: [] }; out.push(own); }
    own.patients.push(visit);
  }
  // emergencies first, then online by their set time, then by name
  for (const x of out) {
    x.patients.sort((a, b) => Number(b.visitType === "emergency") - Number(a.visitType === "emergency") || (a.time ?? "").localeCompare(b.time ?? "") || a.name.localeCompare(b.name, "ar"));
    // people booked from the same account in the same period came together: name each other, and list them one after another
    const groups = new Map<string, Visit[]>();
    for (const v of x.patients) if (v.account) groups.set(v.account, [...(groups.get(v.account) ?? []), v]);
    for (const g of groups.values()) if (g.length > 1) for (const v of g) v.with = g.filter((o) => o !== v).map((o) => o.name);
    const placed = new Set<Visit>(); const ordered: Visit[] = [];
    for (const v of x.patients) {
      if (placed.has(v)) continue;
      const g = v.with.length && v.account ? groups.get(v.account)! : [v];
      for (const o of g) { placed.add(o); ordered.push(o); }
    }
    x.patients = ordered.map((v) => ({ ...v, account: null })); // the account id stays on the server
  }
  return out.filter((x) => x.patients.length);
}
