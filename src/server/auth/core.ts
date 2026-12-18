import { and, eq, gt, isNull, lt, ne, inArray, sql } from "drizzle-orm";
import { generateSecret, generateURI, verify as totpVerify } from "otplib";
import { db, schema } from "../db";
import { hashPassword, openTotpSecret, randomToken, sha256, sealTotpSecret, sixDigit, verifyPassword } from "../lib/crypto";
import { audit, rateLimit } from "../lib/audit";
import { fail } from "../lib/errors";
import { env } from "../lib/env";
import { sendEmail } from "../providers/email";
import { ALL_PERMISSIONS, FOLLOWS, type Permission } from "../lib/permissions";

export type User = typeof schema.users.$inferSelect;
export const PATIENT_SESSION_DAYS = 30;
export const STAFF_IDLE_MIN = 30;
export const CONSENT_VERSION = "2026-12-15";

export const passwordRule = (pw: string) => pw.length >= 10 && /[A-Za-z؀-ۿ]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9؀-ۿ]/.test(pw);
const patientPasswordRule = (pw: string) => pw.length >= 8;

/* ------------ sessions ------------ */
export async function createSession(userId: string, stage: "full" | "2fa", kind: string, userAgent?: string) {
  const token = randomToken();
  const ttl = kind === "staff" ? STAFF_IDLE_MIN * 60_000 : PATIENT_SESSION_DAYS * 86_400_000;
  await db.insert(schema.authSessions).values({
    id: sha256(token), userId, stage, expiresAt: new Date(Date.now() + (stage === "2fa" ? 10 * 60_000 : ttl)), userAgent,
  });
  return token;
}

export async function resolveSession(token: string | undefined) {
  if (!token) return null;
  const sid = sha256(token);
  const [row] = await db.select().from(schema.authSessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.authSessions.userId))
    .where(and(eq(schema.authSessions.id, sid), gt(schema.authSessions.expiresAt, new Date())));
  if (!row || !row.users.active) return null;
  // sliding idle expiry
  const ttl = row.users.kind === "staff" ? STAFF_IDLE_MIN * 60_000 : PATIENT_SESSION_DAYS * 86_400_000;
  if (row.auth_sessions.stage === "full" && Date.now() - row.auth_sessions.lastSeenAt.getTime() > 60_000) {
    await db.update(schema.authSessions).set({ lastSeenAt: new Date(), expiresAt: new Date(Date.now() + ttl) }).where(eq(schema.authSessions.id, sid));
  }
  return { sessionId: sid, stage: row.auth_sessions.stage, user: row.users, startedAt: row.auth_sessions.createdAt };
}

export async function destroySession(token: string) {
  await db.delete(schema.authSessions).where(eq(schema.authSessions.id, sha256(token)));
}
export async function destroyOtherSessions(userId: string, keepSid: string | null) {
  await db.delete(schema.authSessions).where(and(eq(schema.authSessions.userId, userId), keepSid ? ne(schema.authSessions.id, keepSid) : undefined));
}

/* ------------ permissions ------------ */
/** Active staff who receive one kind of automatic e-mail: offered by their job or allowed by the owner, and switched on. */
export async function staffRecipients(kind: import("../lib/staff-emails").StaffEmailKind): Promise<string[]> {
  const { wantsEmail } = await import("../lib/staff-emails");
  const { and, isNull } = await import("drizzle-orm");
  const staff = await db.select({ u: schema.users, isOwner: schema.roles.isOwner, roleKey: schema.roles.key }).from(schema.users)
    .innerJoin(schema.roles, eq(schema.roles.id, schema.users.roleId))
    .where(and(eq(schema.users.kind, "staff"), eq(schema.users.active, true), isNull(schema.users.removedAt)));
  const to: string[] = [];
  for (const { u, isOwner, roleKey } of staff) {
    const perms = await permissionsOf(u);
    if (wantsEmail(kind, u.emailPrefs, isOwner, (p) => perms.has(p as Permission), !!FOLLOWS[roleKey], u.emailAccess)) to.push(u.email);
  }
  return to;
}

/** Short per-server cache of a staff member's permissions (saves 3 queries on every page). */
const permMemo = new Map<string, { at: number; perms: Set<Permission> }>();
export function forgetPermissions() { permMemo.clear(); }
export async function permissionsOf(user: Pick<User, "id" | "kind" | "roleId">): Promise<Set<Permission>> {
  if (user.kind !== "staff" || !user.roleId) return new Set();
  const mk = `${user.id}|${user.roleId}`; const hit = permMemo.get(mk);
  if (hit && hit.at > Date.now()) return new Set(hit.perms);
  const perms = await loadPermissions(user);
  permMemo.set(mk, { at: Date.now() + 30_000, perms });
  return new Set(perms);
}
/** What a role allows. A role that follows another (the developer follows the manager) has exactly that role's permissions. */
export async function rolePermissions(role: { id: string; key: string; isOwner: boolean }): Promise<string[]> {
  if (role.isOwner) return [...ALL_PERMISSIONS];
  let roleId = role.id;
  if (FOLLOWS[role.key]) {
    const [lead] = await db.select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.key, FOLLOWS[role.key]));
    if (!lead) return [];
    roleId = lead.id;
  }
  const rp = await db.select().from(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, roleId));
  return rp.map((r) => r.permission);
}
async function loadPermissions(user: Pick<User, "id" | "kind" | "roleId">): Promise<Set<Permission>> {
  if (!user.roleId) return new Set();
  const [role] = await db.select().from(schema.roles).where(eq(schema.roles.id, user.roleId));
  if (!role) return new Set();
  const perms = new Set<string>(await rolePermissions(role));
  if (!role.isOwner) {
    const ov = await db.select().from(schema.userPermissionOverrides).where(eq(schema.userPermissionOverrides.userId, user.id));
    // someone in a role that follows another is never given more than that role: only removals count
    for (const o of ov) o.granted ? (FOLLOWS[role.key] ? null : perms.add(o.permission)) : perms.delete(o.permission);
  }
  return perms as Set<Permission>;
}

/* ------------ codes ------------ */
export async function issueCode(userId: string, purpose: string, payload?: string, ttlMin = 15) {
  const code = sixDigit();
  await db.update(schema.verificationCodes).set({ usedAt: new Date() })
    .where(and(eq(schema.verificationCodes.userId, userId), eq(schema.verificationCodes.purpose, purpose), isNull(schema.verificationCodes.usedAt)));
  await db.insert(schema.verificationCodes).values({ userId, purpose, codeHash: sha256(code), payload, expiresAt: new Date(Date.now() + ttlMin * 60_000) });
  return code;
}
export async function consumeCode(userId: string, purpose: string, code: string) {
  const [row] = await db.select().from(schema.verificationCodes).where(and(
    eq(schema.verificationCodes.userId, userId), eq(schema.verificationCodes.purpose, purpose),
    isNull(schema.verificationCodes.usedAt), gt(schema.verificationCodes.expiresAt, new Date()),
  ));
  if (!row) fail("code_invalid");
  if (row!.attempts >= 5) fail("code_too_many_attempts");
  if (row!.codeHash !== sha256(code.trim())) {
    await db.update(schema.verificationCodes).set({ attempts: row!.attempts + 1 }).where(eq(schema.verificationCodes.id, row!.id));
    fail("code_invalid");
  }
  await db.update(schema.verificationCodes).set({ usedAt: new Date() }).where(eq(schema.verificationCodes.id, row!.id));
  return row!;
}

const codeEmail = (to: string, code: string, kind: "verify" | "reset" | "login" | "change") => {
  const subj = { verify: "Verify your email / تأكيد البريد الإلكتروني", reset: "Reset your password / إعادة تعيين كلمة المرور", login: "Your sign-in code / رمز الدخول", change: "Confirm your new email / تأكيد البريد الجديد" }[kind];
  return sendEmail({
    to, subject: subj,
    text: `${subj.split(" / ")[1]}\nالرمز: ${code}\nصالح لمدة 15 دقيقة. إذا لم تطلب هذا الرمز تجاهل الرسالة.\n\n— — —\n\n${subj.split(" / ")[0]}\nCode: ${code}\nValid for 15 minutes. If you did not request it, ignore this email.`,
  });
};

/* ------------ patient sign-up ------------ */
export const normalizeEmail = (e: string) => e.trim().toLowerCase();
export const EG_PHONE = /^01[0125]\d{8}$/;
export const INTL_PHONE = /^\+[1-9]\d{7,14}$/;
export function normalizePhone(p: string) {
  const s = p.replace(/[\s-]/g, "").replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  if (s.startsWith("+20") && EG_PHONE.test("0" + s.slice(3))) return "0" + s.slice(3);
  if (EG_PHONE.test(s) || INTL_PHONE.test(s)) return s;
  return null;
}

export async function signUp(input: { email: string; password: string; phone: string; name: string; locale: string; ip: string; consent: boolean }) {
  // per network address, and roomy on purpose: mobile networks put thousands of people behind one address, so a low
  // number here would turn real patients away on a busy day. Each new account still has to confirm its e-mail.
  await rateLimit(`signup:${input.ip}`, 40, 3600);
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  if (!phone) fail("phone_invalid");
  if (!patientPasswordRule(input.password)) fail("password_weak");
  if (!input.consent) fail("consent_required");
  // a staff member may also be a patient: only another patient account on the address stands in the way
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.email, email), eq(schema.users.kind, "patient")));
  if (exists) fail("email_taken");
  const [user] = await db.insert(schema.users).values({
    kind: "patient", email, phone, name: (await import("../services/patients")).cleanName(input.name), locale: input.locale, passwordHash: await hashPassword(input.password),
    consentAt: new Date(), consentVersion: CONSENT_VERSION,
  }).returning();
  await audit(user.id, "auth.signup", "user", user.id, { consentVersion: CONSENT_VERSION });
  const code = await sendVerifyEmail(user.id, email);
  return { user, code };
}

export async function sendVerifyEmail(userId: string, email: string) {
  await rateLimit(`code:${userId}`, 8, 3600);
  const code = await issueCode(userId, "verify_email");
  await codeEmail(email, code, "verify");
  return env.showCodesOnScreen() ? code : null;
}
export async function verifyEmail(userId: string, code: string) {
  await consumeCode(userId, "verify_email", code);
  await db.update(schema.users).set({ emailVerifiedAt: new Date() }).where(eq(schema.users.id, userId));
  await audit(userId, "auth.email_verified", "user", userId);
}

/** How many times a rate-limit key was used inside its current window (without counting this call). */
async function recentCount(key: string, windowSec: number) {
  const rows = (await db.execute(sql`select count from rate_limits where key = ${key} and window_start >= now() - make_interval(secs => ${windowSec})`)) as unknown as { count: number }[];
  return Number(rows[0]?.count ?? 0);
}

/* ------------ sign-in ------------ */
/** A correct password (or a reset) wipes the wrong-password counters of that account. */
export async function clearSignInFailures(email: string) {
  await db.execute(sql`delete from rate_limits where key = ${`signin-fail-acct:${email}`} or key like ${`signin-fail:${email.replace(/[\\%_]/g, "\\$&")}:%`}`);
}
export type SignInResult = { token: string; stage: "full" | "2fa"; method?: "totp" | "email"; code?: string | null; user: User };

export async function signIn(input: { email: string; password: string; ip: string; staff: boolean; userAgent?: string }): Promise<SignInResult> {
  // per network address: only a brake on floods (many patients share one mobile-network address).
  // Guessing a password is stopped by the per-account limits below, which stay as they were.
  await rateLimit(`signin:${input.ip}`, 120, 900);
  const email = normalizeEmail(input.email);
  // wrong passwords are limited per account AND network address (5), and per account from anywhere (30),
  // so guessing from many places is slowed while a correct sign-in is never blocked by someone else's attempts elsewhere
  const failKey = `signin-fail:${email}:${input.ip}`, acctKey = `signin-fail-acct:${email}`;
  if ((await recentCount(failKey, 900)) >= 5) fail("too_many_attempts", 429);
  // many failures on the account from elsewhere never lock out the real owner: the password is still checked,
  // only a wrong one is refused as "too many attempts"
  const acctBusy = (await recentCount(acctKey, 900)) >= 30;
  const failed = async () => { await rateLimit(failKey, 1_000, 900).catch(() => {}); await rateLimit(acctKey, 1_000, 900).catch(() => {}); };
  // one address may hold a patient account and a staff account: each sign-in page opens only its own
  const [user] = await db.select().from(schema.users).where(and(eq(schema.users.email, email), eq(schema.users.kind, input.staff ? "staff" : "patient")));
  if (!user || !user.active) {
    await verifyPassword(input.password, "scrypt$AAAA$AAAA"); // equalise timing
    await failed();
    fail(acctBusy ? "too_many_attempts" : "bad_credentials", acctBusy ? 429 : 400);
  }
  const ok = await verifyPassword(input.password, user!.passwordHash);
  if (!ok) {
    await db.update(schema.users).set({ failedLogins: user!.failedLogins + 1 }).where(eq(schema.users.id, user!.id));
    await audit(user!.id, "auth.signin_failed", "user", user!.id);
    await failed();
    fail(acctBusy ? "too_many_attempts" : "bad_credentials", acctBusy ? 429 : 400);
  }
  await db.update(schema.users).set({ failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, user!.id));
  await clearSignInFailures(email);
  const u = user!;
  if (u.totpEnabled || u.emailOtp2fa) {
    const token = await createSession(u.id, "2fa", u.kind, input.userAgent);
    let code: string | null = null;
    if (!u.totpEnabled && u.emailOtp2fa) {
      const c = await issueCode(u.id, "login_2fa", undefined, 10);
      await codeEmail(u.email, c, "login");
      code = env.showCodesOnScreen() ? c : null;
    }
    return { token, stage: "2fa", method: u.totpEnabled ? "totp" : "email", code, user: u };
  }
  const token = await createSession(u.id, "full", u.kind, input.userAgent);
  await audit(u.id, "auth.signin", "user", u.id);
  return { token, stage: "full", user: u };
}

export async function completeTwoFactor(sessionToken: string, code: string, userAgent?: string) {
  const s = await resolveSession(sessionToken);
  if (!s || s.stage !== "2fa") fail("session_expired", 401);
  const u = s!.user;
  await rateLimit(`2fa:${u.id}`, 10, 900);
  let ok = false;
  const clean = code.replace(/\s/g, "");
  if (u.totpEnabled && u.totpSecret && /^\d{6}$/.test(clean)) {
    ok = (await totpVerify({ secret: openTotpSecret(u.totpSecret), token: clean, epochTolerance: 30 })).valid;
    // a code works once: the same code seen again within its time window (e.g. read over a shoulder) is refused
    if (ok) { try { await rateLimit(`totp-used:${u.id}:${clean}`, 1, 120); } catch { ok = false; } }
  }
  if (!ok && u.emailOtp2fa && /^\d{6}$/.test(clean)) {
    try { await consumeCode(u.id, "login_2fa", clean); ok = true; } catch { ok = false; }
  }
  if (!ok && clean.length >= 8) {
    const h = sha256(clean.toUpperCase());
    if (u.backupCodes.includes(h)) {
      ok = true;
      await db.update(schema.users).set({ backupCodes: u.backupCodes.filter((x) => x !== h) }).where(eq(schema.users.id, u.id));
    }
  }
  if (!ok) fail("code_invalid");
  await db.delete(schema.authSessions).where(eq(schema.authSessions.id, s!.sessionId));
  const token = await createSession(u.id, "full", u.kind, userAgent);
  await audit(u.id, "auth.signin", "user", u.id, { twoFactor: true });
  return { token, user: u };
}

/* ------------ two-factor setup ------------ */
export async function startTotpSetup(userId: string, email: string) {
  const secret = generateSecret();
  await db.update(schema.users).set({ totpSecret: sealTotpSecret(secret), totpEnabled: false }).where(eq(schema.users.id, userId));
  const uri = generateURI({ issuer: "Dr. Mohamed Maghraby", label: email, secret });
  return { secret, uri };
}
export async function confirmTotpSetup(userId: string, code: string) {
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
  if (!u?.totpSecret) fail("code_invalid");
  const ok = (await totpVerify({ secret: openTotpSecret(u.totpSecret!), token: code.replace(/\s/g, ""), epochTolerance: 30 })).valid;
  if (!ok) fail("code_invalid");
  const codes = Array.from({ length: 8 }, () => randomToken(6).replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase().padEnd(8, "X"));
  await db.update(schema.users).set({ totpEnabled: true, emailOtp2fa: false, twoFactorPrompted: true, backupCodes: codes.map(sha256) }).where(eq(schema.users.id, userId));
  await audit(userId, "auth.2fa_enabled", "user", userId, { method: "totp" });
  return codes;
}
export async function enableEmailOtp(userId: string) {
  const codes = Array.from({ length: 8 }, () => randomToken(6).replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase().padEnd(8, "X"));
  await db.update(schema.users).set({ emailOtp2fa: true, totpEnabled: false, totpSecret: null, twoFactorPrompted: true, backupCodes: codes.map(sha256) }).where(eq(schema.users.id, userId));
  await audit(userId, "auth.2fa_enabled", "user", userId, { method: "email" });
  return codes;
}
export async function disableTwoFactor(userId: string, actorId: string) {
  await db.update(schema.users).set({ totpEnabled: false, totpSecret: null, emailOtp2fa: false, backupCodes: [] }).where(eq(schema.users.id, userId));
  await audit(actorId, "auth.2fa_disabled", "user", userId);
}

/* ------------ passwords ------------ */
export async function changePassword(user: User, current: string, next: string, keepSid: string | null) {
  await rateLimit(`pw:${user.id}`, 10, 900);
  if (!(await verifyPassword(current, user.passwordHash))) fail("bad_current_password");
  await setNewPassword(user, next, keepSid);
}
export async function setNewPassword(user: User, next: string, keepSid: string | null) {
  const rule = user.kind === "staff" ? passwordRule : patientPasswordRule;
  if (!rule(next)) fail("password_weak");
  if (user.initialPasswordHash && (await verifyPassword(next, user.initialPasswordHash))) fail("password_same_as_initial");
  if (await verifyPassword(next, user.passwordHash)) fail("password_same_as_current");
  await db.update(schema.users).set({ passwordHash: await hashPassword(next), mustChangePassword: false }).where(eq(schema.users.id, user.id));
  await destroyOtherSessions(user.id, keepSid);
  await audit(user.id, "auth.password_changed", "user", user.id);
}

export async function requestPasswordReset(emailRaw: string, ip: string, staff = false) {
  await rateLimit(`reset:${ip}`, 30, 3600); // shared mobile-network addresses; each account still gets 8 codes an hour at most
  const email = normalizeEmail(emailRaw);
  const [u] = await db.select().from(schema.users).where(and(eq(schema.users.email, email), eq(schema.users.kind, staff ? "staff" : "patient")));
  if (!u || !u.active) return { code: null };
  await rateLimit(`code:${u.id}`, 8, 3600);
  const code = await issueCode(u.id, "reset_password");
  await codeEmail(u.email, code, "reset");
  // anyone may ask for any address: the code goes only to that inbox, never back to the screen (dev outbox shows it locally)
  void code;
  return { code: null };
}
export async function resetPassword(emailRaw: string, code: string, next: string, staff = false) {
  const [u] = await db.select().from(schema.users).where(and(eq(schema.users.email, normalizeEmail(emailRaw)), eq(schema.users.kind, staff ? "staff" : "patient")));
  if (!u) fail("code_invalid");
  await consumeCode(u!.id, "reset_password", code);
  const rule = u!.kind === "staff" ? passwordRule : patientPasswordRule;
  if (!rule(next)) fail("password_weak");
  await db.update(schema.users).set({ passwordHash: await hashPassword(next), failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, u!.id));
  await clearSignInFailures(u!.email);
  await destroyOtherSessions(u!.id, null);
  await audit(u!.id, "auth.password_reset", "user", u!.id);
}

/* ------------ staff invitations ------------ */
export async function acceptInvite(token: string, password: string) {
  const [u] = await db.select().from(schema.users).where(and(eq(schema.users.inviteTokenHash, sha256(token)), gt(schema.users.inviteExpiresAt, new Date())));
  if (!u || !u.active) fail("invite_invalid"); // a deactivated member cannot bring the account back with an old link
  if (!passwordRule(password)) fail("password_weak");
  await db.update(schema.users).set({ passwordHash: await hashPassword(password), inviteTokenHash: null, inviteExpiresAt: null, mustChangePassword: false, emailVerifiedAt: new Date() }).where(eq(schema.users.id, u!.id));
  await audit(u!.id, "auth.invite_accepted", "user", u!.id);
  return u!;
}

export async function cleanupAuth() {
  await db.delete(schema.authSessions).where(lt(schema.authSessions.expiresAt, new Date()));
  await db.delete(schema.verificationCodes).where(lt(schema.verificationCodes.expiresAt, new Date(Date.now() - 86_400_000)));
  void inArray;
}
