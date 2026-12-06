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
    if (!(await verifyPassword(input.password, v.user.passwordHash))) fail("bad_current_password");
    const [taken] = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.email, email), ne(schema.users.id, v.user.id)));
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
    await db.update(schema.users).set({ email: row.payload!, emailVerifiedAt: new Date() }).where(eq(schema.users.id, v.user.id));
    await audit(v.user.id, "account.email_changed", "user", v.user.id);
  });
}

export async function deleteAccountAction(input: { password: string }) {
  return act(async () => {
    const v = await me();
    if (v.user.kind !== "patient") fail("forbidden", 403);
    if (!(await verifyPassword(input.password, v.user.passwordHash))) fail("bad_current_password");
    await anonymizeAccount(v.user.id, v.user.id);
    await clearSessionCookie();
  });
}
