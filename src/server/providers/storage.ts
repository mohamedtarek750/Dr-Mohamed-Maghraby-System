import { createHash, createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { randomToken } from "../lib/crypto";

export type StorageKind = "db" | "blob" | "r2";
export interface StorageProvider {
  name: StorageKind;
  put(data: Buffer, mime: string): Promise<{ storage: StorageKind; blobPathname?: string; data?: Buffer }>;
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

/**
 * Private Cloudflare R2 bucket, reached through its S3-compatible API with request signing (AWS Signature V4) done
 * here with Node's own crypto: no extra package. The bucket is never public: files are read on the server after the
 * permission check and sent to the signed-in viewer through /api/files (short-lived signed link). The object key is
 * kept in files.blob_pathname; only metadata stays in the database.
 *
 * Environment (set in Vercel, never in the code): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET,
 * and R2_JURISDICTION=eu when the bucket was created with the EU jurisdiction.
 */
export function r2Configured() {
  return !!(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET);
}
const hex = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const hmac = (k: string | Buffer, v: string) => createHmac("sha256", k).update(v).digest();
const encodeKey = (k: string) => k.split("/").map((p) => encodeURIComponent(p).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join("/");

class R2Storage implements StorageProvider {
  name = "r2" as const;
  private host() {
    const jur = (process.env.R2_JURISDICTION || "").trim().toLowerCase();
    if (jur && !/^[a-z]+$/.test(jur)) throw new Error("r2_bad_jurisdiction");
    if (!/^[0-9a-f]{32}$/i.test(process.env.R2_ACCOUNT_ID || "")) throw new Error("r2_bad_account_id");
    return `${process.env.R2_ACCOUNT_ID}${jur ? `.${jur}` : ""}.r2.cloudflarestorage.com`;
  }
  /** One signed request to the bucket (path style: /bucket/key). */
  private async send(method: "PUT" | "GET" | "DELETE", key: string, body?: Buffer, contentType?: string) {
    const host = this.host();
    const path = `/${encodeURIComponent(process.env.R2_BUCKET!)}/${encodeKey(key)}`;
    const now = new Date();
    const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const day = amzDate.slice(0, 8);
    const payloadHash = hex(body ?? "");
    const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
    const canonical = [method, path, "", `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`, signedHeaders, payloadHash].join("\n");
    const scope = `${day}/auto/s3/aws4_request`;
    const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, hex(canonical)].join("\n");
    const kSigning = hmac(hmac(hmac(hmac(`AWS4${process.env.R2_SECRET_ACCESS_KEY}`, day), "auto"), "s3"), "aws4_request");
    const signature = createHmac("sha256", kSigning).update(toSign).digest("hex");
    const headers: Record<string, string> = {
      "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate,
      Authorization: `AWS4-HMAC-SHA256 Credential=${process.env.R2_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    };
    if (contentType) headers["Content-Type"] = contentType;
    return fetch(`https://${host}${path}`, { method, headers, body: body ? new Uint8Array(body) : undefined, cache: "no-store" });
  }
  async put(data: Buffer, mime: string) {
    const key = `private/${randomToken(16)}`;
    const res = await this.send("PUT", key, data, mime);
    if (!res.ok) throw new Error(`r2_put_${res.status}`);
    return { storage: "r2" as const, blobPathname: key };
  }
  async get(file: typeof schema.files.$inferSelect) {
    const res = await this.send("GET", file.blobPathname!);
    if (!res.ok) throw new Error(`r2_get_${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  async remove(file: typeof schema.files.$inferSelect) {
    if (!file.blobPathname) return;
    const res = await this.send("DELETE", file.blobPathname);
    if (!res.ok && res.status !== 404) throw new Error(`r2_delete_${res.status}`);
  }
}

/** New uploads go to R2 when it is set up, else to Vercel Blob when that is set up, else into the database. */
export function storage(): StorageProvider {
  if (process.env.STORAGE_PROVIDER === "db") return new DbStorage();
  if (r2Configured()) return new R2Storage();
  return process.env.BLOB_READ_WRITE_TOKEN ? new BlobStorage() : new DbStorage();
}
export function storageFor(kind: string): StorageProvider {
  return kind === "r2" ? new R2Storage() : kind === "blob" ? new BlobStorage() : new DbStorage();
}
