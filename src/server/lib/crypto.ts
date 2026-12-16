import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, scrypt as _scrypt, timingSafeEqual } from "node:crypto";
import { env } from "./env";

function scrypt(pw: string, salt: Buffer): Promise<Buffer> {
  return new Promise((res, rej) =>
    _scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))),
  );
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}
export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [alg, s, k] = stored.split("$");
  if (alg !== "scrypt" || !s || !k) return false;
  const key = await scrypt(pw, Buffer.from(s, "base64"));
  const exp = Buffer.from(k, "base64");
  return exp.length === key.length && timingSafeEqual(exp, key);
}
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const randomToken = (n = 32) => randomBytes(n).toString("base64url");
export function sign(payload: string, secret = env.authSecret()): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function sixDigit() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}
const ALPH = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function bookingCode() {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPH[randomInt(0, ALPH.length)];
  return `MM-${s.slice(0, 4)}-${s.slice(4)}`;
}
export function signedFileToken(fileId: string, ttlSec = 300) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `${exp}.${sign(`file:${fileId}:${exp}`)}`;
}
export function verifyFileToken(fileId: string, token: string) {
  const [exp, sig] = token.split(".");
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  return safeEqual(sig, sign(`file:${fileId}:${exp}`));
}

/**
 * The authenticator-app secret is kept encrypted (AES-256-GCM with a key derived from AUTH_SECRET), so a copy of the
 * database alone (a backup, a preview copy) cannot produce sign-in codes. Older plain values are still read.
 * Changing AUTH_SECRET means staff set up the authenticator app again (or use a backup code).
 */
function totpKey() {
  return createHash("sha256").update(`totp-secret:v1:${env.authSecret()}`).digest();
}
export function sealTotpSecret(secret: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", totpKey(), iv);
  const enc = Buffer.concat([c.update(secret, "utf8"), c.final()]);
  return `enc:v1:${iv.toString("base64url")}:${c.getAuthTag().toString("base64url")}:${enc.toString("base64url")}`;
}
export function openTotpSecret(stored: string) {
  if (!stored.startsWith("enc:v1:")) return stored;
  const [, , iv, tag, enc] = stored.split(":");
  const d = createDecipheriv("aes-256-gcm", totpKey(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
}

/**
 * Free text only its author may read (a doctor's private visit note): AES-256-GCM with a key derived from AUTH_SECRET,
 * so a backup or a preview copy of the database does not reveal it. Changing AUTH_SECRET makes older notes unreadable.
 */
function privateKey() {
  return createHash("sha256").update(`private-text:v1:${env.authSecret()}`).digest();
}
export function sealPrivate(text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", privateKey(), iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return `enc:v1:${iv.toString("base64url")}:${c.getAuthTag().toString("base64url")}:${enc.toString("base64url")}`;
}
/** null when the text cannot be opened (the secret changed, or the value was altered). */
export function openPrivate(stored: string): string | null {
  try {
    const [, , iv, tag, enc] = stored.split(":");
    const d = createDecipheriv("aes-256-gcm", privateKey(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(enc, "base64url")), d.final()]).toString("utf8");
  } catch { return null; }
}
