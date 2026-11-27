import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { randomToken } from "../lib/crypto";

export interface StorageProvider {
  name: "db" | "blob";
  put(data: Buffer, mime: string): Promise<{ storage: "db" | "blob"; blobPathname?: string; data?: Buffer }>;
  get(file: typeof schema.files.$inferSelect): Promise<Buffer>;
  remove(file: typeof schema.files.$inferSelect): Promise<void>;
}

/** Private Vercel Blob store (used when BLOB_READ_WRITE_TOKEN is set). Files are never public. */
class BlobStorage implements StorageProvider {
  name = "blob" as const;
  async put(data: Buffer, mime: string) {
    const { put } = await import("@vercel/blob");
    const res = await put(`private/${randomToken(16)}`, data, { access: "private", contentType: mime, addRandomSuffix: false });
    return { storage: "blob" as const, blobPathname: res.pathname };
  }
  async get(file: typeof schema.files.$inferSelect) {
    const blob = await import("@vercel/blob");
    const r = await (blob as unknown as { get: (p: string, o: { access: "private" }) => Promise<{ stream?: ReadableStream } | null> }).get(file.blobPathname!, { access: "private" });
    if (!r?.stream) throw new Error("blob_not_found");
    return Buffer.from(await new Response(r.stream).arrayBuffer());
  }
  async remove(file: typeof schema.files.$inferSelect) {
    const { del } = await import("@vercel/blob");
    if (file.blobPathname) await del(file.blobPathname);
  }
}

/** Fallback: bytes stored in Postgres (private by construction). */
class DbStorage implements StorageProvider {
  name = "db" as const;
  async put(data: Buffer) { return { storage: "db" as const, data }; }
  async get(file: typeof schema.files.$inferSelect) {
    const [row] = await db.select({ data: schema.files.data }).from(schema.files).where(eq(schema.files.id, file.id));
    return row?.data as Buffer;
  }
  async remove() { /* row deletion removes bytes */ }
}

export function storage(): StorageProvider {
  return process.env.BLOB_READ_WRITE_TOKEN && process.env.STORAGE_PROVIDER !== "db" ? new BlobStorage() : new DbStorage();
}
export function storageFor(kind: string): StorageProvider {
  return kind === "blob" ? new BlobStorage() : new DbStorage();
}
