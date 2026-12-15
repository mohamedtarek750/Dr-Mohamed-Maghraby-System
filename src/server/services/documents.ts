import { and, desc, eq, sql } from "drizzle-orm";
import { fileTypeFromBuffer } from "file-type";
import { db, schema } from "../db";
import { fail } from "../lib/errors";
import { audit, rateLimit } from "../lib/audit";
import { storage, storageFor } from "../providers/storage";
import { signedFileToken } from "../lib/crypto";

export const MAX_UPLOAD = 4 * 1024 * 1024; // the hosting limit for one request is about 4.5 MB
/** Per patient account: stored files are capped so one account cannot fill the clinic's storage. */
export const ACCOUNT_FILES = { count: 60, bytes: 150 * 1024 * 1024 };

/** Before a patient uploads: verified email, and room left in the account's quota. */
export async function assertPatientCanUpload(user: { id: string; emailVerifiedAt: Date | null }) {
  if (!user.emailVerifiedAt) fail("email_not_verified", 403);
  const [r] = (await db.execute(sql`select count(*)::int as n, coalesce(sum(f.size), 0)::bigint as bytes
    from documents d join files f on f.id = d.file_id where d.uploaded_by = ${user.id}`)) as unknown as { n: number; bytes: string }[];
  if (Number(r?.n ?? 0) >= ACCOUNT_FILES.count || Number(r?.bytes ?? 0) >= ACCOUNT_FILES.bytes) fail("upload_quota");
}

/** A file can be shared by a document and a payment (a transfer receipt): remove it only when nothing points to it. */
export async function removeFileIfUnused(fileId: string) {
  const [used] = (await db.execute(sql`select 1 from documents where file_id = ${fileId}
    union all select 1 from payments where receipt_file_id = ${fileId} limit 1`)) as unknown as unknown[];
  if (used) return false;
  const [f] = await db.select().from(schema.files).where(eq(schema.files.id, fileId));
  if (!f) return false;
  await storageFor(f.storage).remove(f).catch(() => {});
  await db.delete(schema.files).where(eq(schema.files.id, f.id));
  return true;
}

/** Files nobody points to any more (an upload whose booking step failed, a deleted document...), older than a day. */
export async function cleanupOrphanFiles(limit = 200) {
  const rows = (await db.execute(sql`select f.id from files f where f.created_at < now() - interval '1 day'
    and not exists (select 1 from documents d where d.file_id = f.id)
    and not exists (select 1 from payments p where p.receipt_file_id = f.id) limit ${limit}`)) as unknown as { id: string }[];
  let n = 0;
  for (const r of rows) if (await removeFileIfUnused(r.id)) n++;
  return n;
}
const IMAGE = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif"];

/** Validates by content, re-encodes images (dropping all metadata), stores privately. */
export async function storeUpload(buf: Buffer, actorKey: string) {
  await rateLimit(`upload:${actorKey}`, 30, 3600);
  if (buf.length === 0) fail("file_type");
  if (buf.length > MAX_UPLOAD) fail("file_too_large");
  const ft = await fileTypeFromBuffer(buf);
  let data = buf;
  let mime: string;
  if (ft && IMAGE.includes(ft.mime)) {
    const sharp = (await import("sharp")).default;
    // .rotate() applies EXIF orientation; sharp drops EXIF/GPS metadata by default on output
    data = await sharp(buf, { failOn: "error" }).rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
    mime = "image/jpeg";
  } else if (ft?.mime === "application/pdf") {
    mime = "application/pdf";
  } else fail("file_type");
  const st = storage();
  const res = await st.put(data, mime!);
  const [f] = await db.insert(schema.files).values({ storage: res.storage, blobPathname: res.blobPathname, data: res.data ?? null, mime: mime!, size: data.length }).returning({ id: schema.files.id });
  return f.id;
}

export async function addDocument(input: { patientId: string; bookingId?: string | null; fileId: string; docType: string; title?: string; uploadedBy: string }) {
  const types = ["prescription", "lab", "scan", "other", "receipt", "passport"];
  if (!types.includes(input.docType)) fail("file_type");
  const [d] = await db.insert(schema.documents).values({ ...input, bookingId: input.bookingId ?? null }).returning();
  await audit(input.uploadedBy, "document.uploaded", "document", d.id, { patientId: input.patientId, type: input.docType });
  return d;
}

/** A prescription the account holder uploaded on its own is filed under the visit it was written at (their upload, the same person's visit). */
export async function filePrescriptionUnderVisit(accountId: string, documentId: string, bookingId: string) {
  const [d] = await db.select().from(schema.documents).where(and(eq(schema.documents.id, documentId), eq(schema.documents.uploadedBy, accountId), eq(schema.documents.docType, "prescription")));
  if (!d) fail("not_found", 404);
  const [b] = await db.select().from(schema.bookings).where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.accountId, accountId)));
  if (!b || b.patientId !== d!.patientId) fail("visit_not_yours");
  await db.update(schema.documents).set({ bookingId: b!.id }).where(eq(schema.documents.id, d!.id));
  await audit(accountId, "document.filed_under_visit", "document", d!.id, { bookingId: b!.id, patientId: d!.patientId });
}

export async function listDocuments(patientIds: string[]) {
  if (!patientIds.length) return [];
  const { inArray } = await import("drizzle-orm");
  return db.select({ d: schema.documents, f: { mime: schema.files.mime, size: schema.files.size } }).from(schema.documents)
    .innerJoin(schema.files, eq(schema.files.id, schema.documents.fileId))
    .where(inArray(schema.documents.patientId, patientIds)).orderBy(desc(schema.documents.createdAt));
}

/** Short-lived signed URL to our own authorised route. Logged to the audit trail. */
export async function documentUrl(viewerId: string, documentId: string) {
  const [d] = await db.select().from(schema.documents).where(eq(schema.documents.id, documentId));
  if (!d) fail("not_found", 404);
  await audit(viewerId, "document.opened", "document", d!.id, { patientId: d!.patientId });
  return `/api/files/${d!.fileId}?t=${signedFileToken(d!.fileId, 300)}`;
}
export function receiptUrl(fileId: string) {
  return `/api/files/${fileId}?t=${signedFileToken(fileId, 300)}`;
}

export async function readFile(fileId: string) {
  const [f] = await db.select({ id: schema.files.id, storage: schema.files.storage, blobPathname: schema.files.blobPathname, mime: schema.files.mime, size: schema.files.size, createdAt: schema.files.createdAt, data: schema.files.data }).from(schema.files).where(eq(schema.files.id, fileId));
  if (!f) return null;
  const bytes = f.storage === "db" ? (f.data as Buffer) : await storageFor(f.storage).get(f as typeof schema.files.$inferSelect);
  return { mime: f.mime, bytes };
}

export async function deleteDocument(actorId: string, documentId: string) {
  const [d] = await db.select().from(schema.documents).where(eq(schema.documents.id, documentId));
  if (!d) fail("not_found", 404);
  await db.delete(schema.documents).where(eq(schema.documents.id, d!.id));
  await removeFileIfUnused(d!.fileId); // a transfer receipt stays while its payment points to it
  await audit(actorId, "document.deleted", "document", d!.id, { patientId: d!.patientId });
}
