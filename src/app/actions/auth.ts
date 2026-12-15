"use server";
import { z } from "zod";
import { cookies } from "next/headers";
import { act, clearSessionCookie, clientIp, currentSession, currentViewer, requireFreshSignIn, setSessionCookie, userAgent, SESSION_COOKIE } from "@/server/web/current";
import * as auth from "@/server/auth/core";
import { fail } from "@/server/lib/errors";
import { env } from "@/server/lib/env";
import { db, schema } from "@/server/db";
import { eq } from "drizzle-orm";
import { audit, rateLimit } from "@/server/lib/audit";

const Email = z.string().trim().email().max(200);

export async function signUpAction(input: { email: string; password: string; phone: string; name: string; locale: string; consent: boolean }) {
  return act(async () => {
    const d = z.object({ email: Email, password: z.string().min(1).max(200), phone: z.string().max(30), name: z.string().trim().min(2).max(120), locale: z.enum(["ar", "en"]), consent: z.boolean() }).parse(input);
    const { user, code } = await auth.signUp({ ...d, ip: await clientIp() });
    const token = await auth.createSession(user.id, "full", "patient", await userAgent());
    await setSessionCookie(token, "patient");
    return { devCode: code };
  });
}

export async function signInAction(input: { email: string; password: string; staff?: boolean }) {
  return act(async () => {
    const d = z.object({ email: Email, password: z.string().min(1).max(200), staff: z.boolean().optional() }).parse(input);
    const r = await auth.signIn({ ...d, staff: !!d.staff, ip: await clientIp(), userAgent: await userAgent() });
    await setSessionCookie(r.token, r.user.kind);
    return { stage: r.stage, method: r.method, devCode: r.code ?? null, mustChangePassword: r.user.mustChangePassword, needs2faSetup: r.user.kind === "staff" && env.staff2fa() && !r.user.totpEnabled, twoFactorPrompted: r.user.twoFactorPrompted };
  });
}

export async function twoFactorAction(input: { code: string }) {
  return act(async () => {
    const d = z.object({ code: z.string().trim().min(6).max(20) }).parse(input);
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) fail("session_expired", 401);
    const r = await auth.completeTwoFactor(token!, d.code, await userAgent());
    await setSessionCookie(r.token, r.user.kind);
    return { mustChangePassword: r.user.mustChangePassword };
  });
}

export async function signOutAction() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) await auth.destroySession(token);
  await clearSessionCookie();
  return { ok: true as const };
}

export async function signOutOthersAction() {
  return act(async () => {
    const v = await currentViewer();
    if (!v) fail("session_expired", 401);
    await auth.destroyOtherSessions(v!.user.id, v!.sessionId);
    await audit(v!.user.id, "auth.signed_out_others", "user", v!.user.id);
  });
}

export async function resendVerifyAction() {
  return act(async () => {
    const v = await currentViewer();
    if (!v) fail("session_expired", 401);
    return { devCode: await auth.sendVerifyEmail(v!.user.id, v!.user.email) };
  });
}
export async function verifyEmailAction(input: { code: string }) {
  return act(async () => {
    const v = await currentViewer();
    if (!v) fail("session_expired", 401);
    await auth.verifyEmail(v!.user.id, z.string().trim().length(6).parse(input.code));
  });
}

export async function forgotAction(input: { email: string; staff?: boolean }) {
  return act(async () => auth.requestPasswordReset(Email.parse(input.email), await clientIp(), input.staff === true));
}
export async function resetAction(input: { email: string; code: string; password: string; staff?: boolean }) {
  return act(async () => {
    const d = z.object({ email: Email, code: z.string().trim().length(6), password: z.string().min(1).max(200), staff: z.boolean().optional() }).parse(input);
    await auth.resetPassword(d.email, d.code, d.password, !!d.staff);
  });
}

export async function changePasswordAction(input: { current: string; next: string }) {
  return act(async () => {
    const v = await currentViewer();
    if (!v) fail("session_expired", 401);
    const d = z.object({ current: z.string().min(1).max(200), next: z.string().min(1).max(200) }).parse(input);
    await auth.changePassword(v!.user, d.current, d.next, v!.sessionId);
  });
}

/* ---- two-factor setup ---- */
export async function startTotpAction() {
  return act(async () => {
    const v = await currentViewer();
    if (!v) fail("session_expired", 401);
    // first-time setup (also the forced one for staff) works in any session; replacing an existing one needs a recent sign-in
    if (v!.user.totpEnabled || v!.user.emailOtp2fa) requireFreshSignIn(v!);
    const { uri, secret } = await auth.startTotpSetup(v!.user.id, v!.user.email);
    const QR = (await import("qrcode")).default;
    return { qr: await QR.toDataURL(uri, { margin: 1, width: 220 }), secret };
  });
}
export async function confirmTotpAction(input: { code: string }) {
  return act(async () => {
    const v = await currentViewer();
    if (!v) fail("session_expired", 401);
    return { backupCodes: await auth.confirmTotpSetup(v!.user.id, z.string().trim().min(6).max(8).parse(input.code)) };
  });
}
export async function enableEmailOtpAction() {
  return act(async () => {
    const v = await currentViewer();
    if (!v) fail("session_expired", 401);
    if (v!.user.totpEnabled || v!.user.emailOtp2fa) requireFreshSignIn(v!);
    return { backupCodes: await auth.enableEmailOtp(v!.user.id) };
  });
}
export async function disable2faAction(input: { password: string }) {
  return act(async () => {
    const v = await currentViewer();
    if (!v) fail("session_expired", 401);
    if (v!.user.kind === "staff" && env.staff2fa()) fail("forbidden", 403);
    const { verifyPassword } = await import("@/server/lib/crypto");
    await rateLimit(`pw:${v!.user.id}`, 10, 900); // guessing the password here is limited like signing in
    if (!(await verifyPassword(input.password, v!.user.passwordHash))) fail("bad_current_password");
    await auth.disableTwoFactor(v!.user.id, v!.user.id);
  });
}
export async function skip2faPromptAction() {
  return act(async () => {
    const v = await currentViewer();
    if (!v) fail("session_expired", 401);
    await db.update(schema.users).set({ twoFactorPrompted: true }).where(eq(schema.users.id, v!.user.id));
  });
}

export async function acceptInviteAction(input: { token: string; password: string }) {
  return act(async () => {
    const d = z.object({ token: z.string().min(10).max(200), password: z.string().min(1).max(200) }).parse(input);
    const u = await auth.acceptInvite(d.token, d.password);
    const token = await auth.createSession(u.id, "full", "staff", await userAgent());
    await setSessionCookie(token, "staff");
  });
}

export async function whoAmI() {
  const s = await currentSession();
  if (!s || s.stage !== "full") return null;
  return { kind: s.user.kind, email: s.user.email, name: s.user.name, verified: !!s.user.emailVerifiedAt };
}

/** Lets someone stuck on the email-code step start again with a different email: removes the unverified, unused account. */
export async function discardUnverifiedAction() {
  return act(async () => {
    const v = await currentViewer();
    if (!v) return;
    if (v.user.kind !== "patient" || v.user.emailVerifiedAt) fail("forbidden", 403);
    const [b] = await db.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.accountId, v.user.id)).limit(1);
    if (!b) {
      // nothing was booked: the profiles (and any files) this unconfirmed sign-up made go with it
      const { removeFileIfUnused } = await import("@/server/services/documents");
      const profiles = await db.select({ id: schema.patientProfiles.id }).from(schema.patientProfiles).where(eq(schema.patientProfiles.accountId, v.user.id));
      for (const p of profiles) {
        const docs = await db.delete(schema.documents).where(eq(schema.documents.patientId, p.id)).returning({ fileId: schema.documents.fileId });
        for (const d of docs) await removeFileIfUnused(d.fileId);
        const [used] = await db.select({ id: schema.bookings.id }).from(schema.bookings).where(eq(schema.bookings.patientId, p.id)).limit(1);
        if (used) await db.update(schema.patientProfiles).set({ accountId: null }).where(eq(schema.patientProfiles.id, p.id));
        else await db.delete(schema.patientProfiles).where(eq(schema.patientProfiles.id, p.id));
      }
      await db.delete(schema.authSessions).where(eq(schema.authSessions.userId, v.user.id));
      await db.delete(schema.verificationCodes).where(eq(schema.verificationCodes.userId, v.user.id));
      await db.delete(schema.users).where(eq(schema.users.id, v.user.id));
      await audit(null, "auth.unverified_discarded", "user", v.user.id);
    } else {
      await auth.destroyOtherSessions(v.user.id, null);
    }
    await clearSessionCookie();
  });
}
