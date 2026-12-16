"use server";
import { z } from "zod";
import { and, eq, ne } from "drizzle-orm";
import { act, clearSessionCookie, currentViewer } from "@/server/web/current";
import { fail } from "@/server/lib/errors";
import { db, schema } from "@/server/db";
import { consumeCode, issueCode, normalizeEmail, normalizePhone } from "@/server/auth/core";
import { verifyPassword } from "@/server/lib/crypto";
import { sendEmail } from "@/server/providers/email";
import { env } from "@/server/lib/env";
import { audit, rateLimit } from "@/server/lib/audit";
import { anonymizeAccount } from "@/server/services/patients";

async function me() {
  const v = await currentViewer();
  if (!v) fail("session_expired", 401);
  return v!;
}

export async function updateBasicsAction(input: { name: string; phone: string; locale: string }) {
  return act(async () => {
    const v = await me();
    const d = z.object({ name: z.string().trim().min(2).max(120), phone: z.string().max(30), locale: z.enum(["ar", "en"]) }).parse(input);
    const phone = normalizePhone(d.phone);
    if (!phone) fail("phone_invalid");
    const { cleanName } = await import("@/server/services/patients");
    await db.update(schema.users).set({ name: cleanName(d.name), phone, locale: d.locale }).where(eq(schema.users.id, v.user.id));
    await audit(v.user.id, "account.updated", "user", v.user.id);
  });
}

export async function requestEmailChangeAction(input: { email: string; password: string }) {
  return act(async () => {
    const v = await me();
    const email = normalizeEmail(z.string().email().parse(input.email));
    await rateLimit(`pw:${v.user.id}`, 10, 900);
    if (!(await verifyPassword(input.password, v.user.passwordHash))) fail("bad_current_password");
    const [taken] = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.email, email), eq(schema.users.kind, v.user.kind), ne(schema.users.id, v.user.id)));
    if (taken) fail("email_taken");
    await rateLimit(`code:${v.user.id}`, 8, 3600);
    const code = await issueCode(v.user.id, "change_email", email);
    await sendEmail({ to: email, subject: "Confirm your new email / تأكيد البريد الجديد", text: `الرمز: ${code}\n\nCode: ${code}` });
    return { devCode: env.showCodesOnScreen() ? code : null };
  });
}
export async function confirmEmailChangeAction(input: { code: string }) {
  return act(async () => {
    const v = await me();
    const row = await consumeCode(v.user.id, "change_email", z.string().trim().length(6).parse(input.code));
    const old = v.user.email;
    await db.update(schema.users).set({ email: row.payload!, emailVerifiedAt: new Date() }).where(eq(schema.users.id, v.user.id));
    // every other signed-in device is signed out, and the old address hears about it (in case it was not the owner)
    await db.delete(schema.authSessions).where(and(eq(schema.authSessions.userId, v.user.id), ne(schema.authSessions.id, v.sessionId)));
    await sendEmail({ to: old, subject: "تم تغيير البريد الإلكتروني لحسابك / Your account e-mail was changed",
      text: `تم تغيير البريد الإلكتروني لحسابك إلى عنوان جديد. إن لم تكن أنت من فعل ذلك فتواصل مع العيادة فورًا.\n\nYour account e-mail was changed to a new address. If this was not you, contact the clinic at once.` });
    await audit(v.user.id, "account.email_changed", "user", v.user.id);
  });
}

export async function deleteAccountAction(input: { password: string }) {
  return act(async () => {
    const v = await me();
    if (v.user.kind !== "patient") fail("forbidden", 403);
    await rateLimit(`pw:${v.user.id}`, 10, 900);
    if (!(await verifyPassword(input.password, v.user.passwordHash))) fail("bad_current_password");
    await anonymizeAccount(v.user.id, v.user.id);
    await clearSessionCookie();
  });
}

async function patientMe() {
  const v = await me();
  if (v.user.kind !== "patient") fail("forbidden", 403);
  return v;
}

/** How much better the patient feels than at the visit before: -1 = worse, 0–10 = 0%–100%. */
export async function saveProgressAction(input: { bookingId: string; rating: number; note?: string | null }) {
  return act(async () => {
    const v = await patientMe();
    const d = z.object({ bookingId: z.string().uuid(), rating: z.number().int().min(-1).max(10), note: z.string().trim().max(500).nullable().optional() }).parse(input);
    const { saveProgress } = await import("@/server/services/portal");
    await saveProgress(v.user.id, d.bookingId, d.rating, d.note || null);
  });
}

/** Questions the patient wants to ask the doctor at this visit. */
export async function saveQuestionsAction(input: { bookingId: string; text: string }) {
  return act(async () => {
    const v = await patientMe();
    const d = z.object({ bookingId: z.string().uuid(), text: z.string().trim().max(1500) }).parse(input);
    const { saveQuestions } = await import("@/server/services/portal");
    await saveQuestions(v.user.id, d.bookingId, d.text || null);
  });
}

/** The patient opened the notifications page: nothing in it is new any more. */
export async function markNoticesSeenAction() {
  return act(async () => {
    const v = await patientMe();
    const { markNoticesSeen } = await import("@/server/services/portal");
    await markNoticesSeen(v.user.id);
  });
}
