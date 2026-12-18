import { ageFrom } from "@/lib/age";
import { and, eq, inArray, isNull, ne, or, ilike, sql, desc } from "drizzle-orm";
import { db, schema } from "../db";
import { fail } from "../lib/errors";
import { normalizePhone } from "../auth/core";
import { audit } from "../lib/audit";

/** Patient files one account can hold (the patient and family members). */
export const MAX_PROFILES = 10;

export async function myProfiles(accountId: string) {
  return db.select().from(schema.patientProfiles).where(and(eq(schema.patientProfiles.accountId, accountId), eq(schema.patientProfiles.anonymized, false))).orderBy(schema.patientProfiles.createdAt);
}

/** A person's name: no links, no markup and no spreadsheet formulas (names end up in emails and Excel files). */
export function cleanName(raw: string) {
  const name = raw.trim().replace(/\s+/g, " ");
  if (/(https?:|:\/\/|www\.|[<>{}\[\]\\|`]|\.(com|net|org|io|xyz|me|link|app)\b)/i.test(name) || /^[=+\-@]/.test(name)) fail("name_invalid");
  return name;
}

export async function createProfile(input: { accountId: string | null; fullName: string; age?: number | null; phone: string; gender?: string | null; birthDate?: string | null; medications?: string | null; createdBy: string }) {
  const phone = normalizePhone(input.phone);
  if (!phone) fail("phone_invalid");
  const name = cleanName(input.fullName);
  if (name.split(" ").length < (input.accountId ? 3 : 2)) fail("name_three_parts");
  if (input.accountId) {
    const [c] = (await db.execute(sql`select count(*)::int as n from patient_profiles where account_id = ${input.accountId} and anonymized = false`)) as unknown as { n: number }[];
    if (Number(c?.n ?? 0) >= MAX_PROFILES) fail("too_many_profiles");
  }
  const [p] = await db.insert(schema.patientProfiles).values({
    accountId: input.accountId, fullName: name, age: ageFrom(input.birthDate) ?? input.age ?? null, phone: phone!, gender: input.gender || null, createdBy: input.createdBy,
    birthDate: input.birthDate || null, medications: input.medications || null,
  }).returning();
  return p;
}

export async function updateProfile(accountId: string, id: string, input: { fullName: string; age?: number | null; phone: string; gender?: string | null; birthDate?: string | null; medications?: string | null }) {
  const phone = normalizePhone(input.phone);
  if (!phone) fail("phone_invalid");
  const [p] = await db.update(schema.patientProfiles).set({ fullName: cleanName(input.fullName), age: ageFrom(input.birthDate) ?? input.age ?? null, phone: phone!, gender: input.gender || null,
      // left out = unchanged (older screens do not send them)
      ...(input.birthDate !== undefined ? { birthDate: input.birthDate || null } : {}), ...(input.medications !== undefined ? { medications: input.medications || null } : {}) })
    .where(and(eq(schema.patientProfiles.id, id), eq(schema.patientProfiles.accountId, accountId))).returning();
  if (!p) fail("not_found", 404);
  return p;
}

/**
 * The account holder takes a person off their account (someone added by mistake, or no longer booked for).
 * Never booked: the record and anything uploaded for it are deleted.
 * Has bookings: visits, payments and medical papers are the clinic's records, so the file stays with the clinic and only
 * leaves the account (with its bookings). Refused while a booking is still in progress, and for the only person left.
 */
export async function removeProfile(accountId: string, id: string) {
  const mine = await myProfiles(accountId);
  const p = mine.find((x) => x.id === id);
  if (!p) fail("not_found", 404);
  if (mine.length < 2) fail("last_profile", 409);
  const [open] = (await db.execute(sql`select b.id from bookings b join sessions s on s.id = b.session_id where b.patient_id = ${id} and (
      (b.status = 'confirmed' and s.ends_at > now())
      or b.status in ('needs_resolution', 'refund_pending')
      or (b.status in ('pending_payment', 'awaiting_transfer') and (b.hold_expires_at > now() or b.receipt_at is not null))) limit 1`)) as unknown as { id: string }[];
  if (open) fail("profile_open_booking", 409);
  const [has] = await db.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.patientId, id)).limit(1);
  const fileIds: string[] = [];
  await db.transaction(async (tx) => {
    if (has) {
      await tx.update(schema.patientProfiles).set({ accountId: null, leftAccountAt: new Date() }).where(eq(schema.patientProfiles.id, id));
      await tx.update(schema.bookings).set({ accountId: null }).where(and(eq(schema.bookings.patientId, id), eq(schema.bookings.accountId, accountId)));
    } else {
      const docs = await tx.select({ fileId: schema.documents.fileId }).from(schema.documents).where(eq(schema.documents.patientId, id));
      fileIds.push(...docs.map((d) => d.fileId));
      await tx.delete(schema.patientProfiles).where(eq(schema.patientProfiles.id, id)); // its papers and forms go with it
    }
  });
  const { removeFileIfUnused } = await import("./documents");
  for (const f of fileIds) await removeFileIfUnused(f);
  await audit(accountId, "patient.removed_from_account", "patient", id, { name: p!.fullName, keptByClinic: !!has });
  return { keptByClinic: !!has };
}

/** Staff-created records with no account that share a phone number with a signed-up patient (never linked automatically). */
/** Staff-created records (no account) whose phone matches an account's phone or one of its patient records. */
export async function possibleMatches(limit = 50) {
  // a record to merge into is offered only when the account has exactly one person with that phone: a family account
  // often has several people on one parent's phone, and picking one of them would mix two people's files
  return db.execute(sql`select distinct on (p.id, u.id) p.id as profile_id, p.full_name, p.phone, u.id as user_id, u.email, u.name as account_name,
      (select case when count(*) = 1 then min(ap.id::text)::uuid end from patient_profiles ap where ap.account_id = u.id and ap.phone = p.phone and ap.anonymized = false) as account_profile_id,
      (select case when count(*) = 1 then min(ap.full_name) end from patient_profiles ap where ap.account_id = u.id and ap.phone = p.phone and ap.anonymized = false) as account_profile_name
    from patient_profiles p
    join users u on u.kind = 'patient' and u.active and (u.phone = p.phone or exists (select 1 from patient_profiles ap where ap.account_id = u.id and ap.phone = p.phone))
    where p.account_id is null and p.anonymized = false and p.left_account_at is null limit ${limit}`) as unknown as Promise<{ profile_id: string; full_name: string; phone: string; user_id: string; email: string; account_name: string; account_profile_id: string | null; account_profile_name: string | null }[]>;
}

/** Link a staff-created record to an account; if the account already has a record with the same phone, merge into it. */
export async function mergeIntoAccount(actor: { id: string; perms: Set<string> }, profileId: string, userId: string) {
  await linkProfile(actor, profileId, userId);
  const [p] = await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.id, profileId));
  if (!p) return { mergedInto: null };
  const same = await db.select().from(schema.patientProfiles).where(and(eq(schema.patientProfiles.accountId, userId), eq(schema.patientProfiles.phone, p.phone), eq(schema.patientProfiles.anonymized, false), sql`${schema.patientProfiles.id} <> ${profileId}`)).limit(2);
  // several people on the account share that phone (e.g. a parent and children): only linked, never merged into a guess
  if (same.length !== 1) return { mergedInto: null };
  const keep = same[0];
  await mergeProfiles(actor, keep.id, profileId);
  return { mergedInto: keep.id };
}

export async function linkProfile(actor: { id: string; perms: Set<string> }, profileId: string, userId: string) {
  if (!actor.perms.has("patients.link_account")) fail("forbidden", 403);
  const [u] = await db.select().from(schema.users).where(and(eq(schema.users.id, userId), eq(schema.users.kind, "patient")));
  if (!u) fail("not_found", 404);
  await db.update(schema.patientProfiles).set({ accountId: userId, leftAccountAt: null }).where(and(eq(schema.patientProfiles.id, profileId), isNull(schema.patientProfiles.accountId)));
  await db.update(schema.bookings).set({ accountId: userId }).where(and(eq(schema.bookings.patientId, profileId), isNull(schema.bookings.accountId)));
  await audit(actor.id, "patient.linked", "patient", profileId, { userId });
}

export async function mergeProfiles(actor: { id: string; perms: Set<string> }, keepId: string, dropId: string) {
  if (!actor.perms.has("patients.link_account")) fail("forbidden", 403);
  if (keepId === dropId) fail("invalid_input");
  const rows = await db.select().from(schema.patientProfiles).where(inArray(schema.patientProfiles.id, [keepId, dropId]));
  const keep = rows.find((r) => r.id === keepId), drop = rows.find((r) => r.id === dropId);
  if (!keep || !drop) fail("not_found", 404);
  if (keep!.anonymized || drop!.anonymized) fail("invalid_input");
  // two people's files are never mixed: the record that goes away is either a staff-made record with no account, or
  // another record on the very same account
  if (drop!.accountId && drop!.accountId !== keep!.accountId) fail("merge_different_accounts", 409);
  await db.transaction(async (tx) => {
    await tx.update(schema.bookings).set({ patientId: keepId }).where(eq(schema.bookings.patientId, dropId));
    await tx.update(schema.documents).set({ patientId: keepId }).where(eq(schema.documents.patientId, dropId));
    await tx.update(schema.visitForms).set({ patientId: keepId }).where(eq(schema.visitForms.patientId, dropId));
    await tx.delete(schema.patientProfiles).where(eq(schema.patientProfiles.id, dropId));
  });
  await audit(actor.id, "patient.merged", "patient", keepId, { dropped: dropId });
}

export async function searchPatients(q: string, limit = 30, opts: { byPhone?: boolean } = {}) {
  const term = q.trim();
  const base = db.select().from(schema.patientProfiles);
  if (!term) return base.where(eq(schema.patientProfiles.anonymized, false)).orderBy(desc(schema.patientProfiles.createdAt)).limit(limit);
  const fileMatch = term.match(/^p-?0*(\d+)$/i);
  if (fileMatch) return base.where(and(eq(schema.patientProfiles.anonymized, false), eq(schema.patientProfiles.fileNo, Number(fileMatch[1])))).limit(limit);
  const phone = term.replace(/\s/g, "");
  // a booking code finds the patient it belongs to (the full bookings list is gone: bookings are reached from here)
  const code = sql`exists (select 1 from bookings b where b.patient_id = ${schema.patientProfiles.id} and b.code = ${term.toUpperCase()})`;
  // someone not allowed to see phone numbers must not be able to find a person by one either
  const byPhone = opts.byPhone !== false && /\d{3}/.test(phone) ? ilike(schema.patientProfiles.phone, `%${phone}%`) : undefined;
  return base.where(and(eq(schema.patientProfiles.anonymized, false), or(ilike(schema.patientProfiles.fullName, `%${term}%`), byPhone, code))).limit(limit);
}

/** Patient-requested deletion: delete personal and medical data, keep anonymised financial records. */
export async function anonymizeAccount(actorId: string, userId: string) {
  const fileIds: string[] = [];
  await db.transaction(async (tx) => {
    const [u] = await tx.select().from(schema.users).where(eq(schema.users.id, userId));
    if (!u) fail("not_found", 404);
    // money still in play (a paid visit ahead, a transfer under review, a refund not yet sent) must be settled first
    const [busy] = (await tx.execute(sql`select b.id from bookings b join sessions s on s.id = b.session_id where b.account_id = ${userId} and (
        (b.status = 'confirmed' and s.starts_at > now())
        or b.status in ('needs_resolution', 'refund_pending')
        or (b.status = 'awaiting_transfer' and b.hold_expires_at > now())) limit 1`)) as unknown as { id: string }[];
    if (busy) fail("account_has_open_bookings");
    // unpaid card/wallet checkouts simply end
    await tx.update(schema.bookings).set({ status: "cancelled", holdExpiresAt: null, cancelReason: "account_deleted", cancelledBy: "patient" })
      .where(and(eq(schema.bookings.accountId, userId), eq(schema.bookings.status, "pending_payment")));
    const profiles = await tx.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.accountId, userId));
    for (const p of profiles) {
      const docs = await tx.select().from(schema.documents).where(eq(schema.documents.patientId, p.id));
      for (const d of docs) { await tx.delete(schema.documents).where(eq(schema.documents.id, d.id)); fileIds.push(d.fileId); }
      await tx.delete(schema.visitForms).where(eq(schema.visitForms.patientId, p.id));
      // a doctor's private notes about this person's visits go too
      await tx.execute(sql`delete from visit_notes where booking_id in (select id from bookings where patient_id = ${p.id})`);
      await tx.update(schema.patientProfiles).set({ fullName: "—", phone: "—", age: null, gender: null, notes: null, anonymized: true, accountId: null }).where(eq(schema.patientProfiles.id, p.id));
    }
    await tx.update(schema.bookings).set({ accountId: null, internalNotes: null, callNote: null, holdIp: null, deviceId: null }).where(eq(schema.bookings.accountId, userId));
    await tx.delete(schema.waitlist).where(or(eq(schema.waitlist.userId, userId), eq(schema.waitlist.email, u!.email)));
    // copies of emails sent to the account (names, codes, links) are no longer kept
    // (kept when the same address also holds a staff account: those copies belong to that account)
    const [shared] = await tx.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.email, u!.email), ne(schema.users.id, userId))).limit(1);
    if (!shared) await tx.update(schema.emailOutbox).set({ to: `deleted-${userId}@deleted.invalid`, subject: "(removed)", body: "(removed: account deleted)" }).where(eq(schema.emailOutbox.to, u!.email));
    await tx.update(schema.users).set({ email: `deleted-${userId}@deleted.invalid`, name: "", phone: null, passwordHash: null, active: false, totpSecret: null, backupCodes: [] }).where(eq(schema.users.id, userId));
    await tx.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
    await tx.delete(schema.verificationCodes).where(eq(schema.verificationCodes.userId, userId));
  });
  // stored files go too (a transfer receipt stays while the clinic's payment record points to it)
  const { removeFileIfUnused } = await import("./documents");
  for (const id of fileIds) await removeFileIfUnused(id);
  await audit(actorId, "patient.account_deleted", "user", userId);
}

export async function exportAccount(userId: string) {
  const [u] = await db.select({ email: schema.users.email, name: schema.users.name, phone: schema.users.phone, createdAt: schema.users.createdAt, consentAt: schema.users.consentAt, consentVersion: schema.users.consentVersion }).from(schema.users).where(eq(schema.users.id, userId));
  const profiles = await db.select().from(schema.patientProfiles).where(eq(schema.patientProfiles.accountId, userId));
  const bookings = await db.select({ code: schema.bookings.code, status: schema.bookings.status, price: schema.bookings.price, amountPaid: schema.bookings.amountPaid, date: schema.sessions.date, start: schema.sessions.startTime, branch: schema.branches.nameEn, createdAt: schema.bookings.createdAt })
    .from(schema.bookings).innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId)).innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .where(eq(schema.bookings.accountId, userId));
  const docs = await db.select({ type: schema.documents.docType, title: schema.documents.title, createdAt: schema.documents.createdAt }).from(schema.documents)
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.documents.patientId)).where(eq(schema.patientProfiles.accountId, userId));
  const forms = await db.select({ kind: schema.visitForms.kind, answers: schema.visitForms.answers, status: schema.visitForms.status, submittedAt: schema.visitForms.submittedAt })
    .from(schema.visitForms).innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.visitForms.patientId)).where(eq(schema.patientProfiles.accountId, userId));
  return { visitForms: forms, account: u, profiles: profiles.map(({ id, fullName, age, phone, gender, createdAt }) => ({ id, fullName, age, phone, gender, createdAt })), bookings, documents: docs };
}
