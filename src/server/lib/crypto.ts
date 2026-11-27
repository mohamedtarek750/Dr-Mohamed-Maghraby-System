import { createHash, createHmac, randomBytes, randomInt, scrypt as _scrypt, timingSafeEqual } from "node:crypto";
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
