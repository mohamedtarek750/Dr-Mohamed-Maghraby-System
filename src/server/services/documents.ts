import { and, desc, eq } from "drizzle-orm";
import { fileTypeFromBuffer } from "file-type";
import { db, schema } from "../db";
import { fail } from "../lib/errors";
import { audit, rateLimit } from "../lib/audit";
import { storage, storageFor } from "../providers/storage";
import { signedFileToken } from "../lib/crypto";

export const MAX_UPLOAD = 10 * 1024 * 1024;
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
  const [f] = await db.select().from(schema.files).where(eq(schema.files.id, d!.fileId));
  await db.delete(schema.documents).where(eq(schema.documents.id, d!.id));
  if (f) { await storageFor(f.storage).remove(f).catch(() => {}); await db.delete(schema.files).where(eq(schema.files.id, f.id)); }
  await audit(actorId, "document.deleted", "document", d!.id, { patientId: d!.patientId });
}
void and;
