import { db, schema } from "../db";
import { env } from "../lib/env";

export interface EmailMessage { to: string; subject: string; text: string }
export interface EmailProvider { name: string; send(m: EmailMessage): Promise<void> }

class LogEmailProvider implements EmailProvider {
  name = "log";
  async send() { /* stored in outbox only */ }
}

class ResendEmailProvider implements EmailProvider {
  name = "resend";
  async send(m: EmailMessage) {
    const key = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!key || !from) throw new Error("RESEND_API_KEY / EMAIL_FROM not configured");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text }),
    });
    if (!res.ok) throw new Error(`resend ${res.status}`);
  }
}

export function emailProvider(): EmailProvider {
  return env.emailProvider() === "resend" ? new ResendEmailProvider() : new LogEmailProvider();
}

/** Sends an email and always records it in the outbox (without throwing on provider failure). */
export async function sendEmail(m: EmailMessage) {
  const p = emailProvider();
  let status = p.name === "log" ? "logged" : "sent";
  let error: string | null = null;
  try { await p.send(m); } catch (e) { status = "failed"; error = String((e as Error).message); }
  await db.insert(schema.emailOutbox).values({ to: m.to, subject: m.subject, body: m.text, provider: p.name, status, error });
}

/* ---- SMS (prepared, switched off) ---- */
export interface SmsProvider { name: string; send(to: string, text: string): Promise<void> }
export class NoSmsProvider implements SmsProvider {
  name = "none";
  async send() { throw new Error("SMS is not configured (PHONE_VERIFICATION_ENABLED=false)"); }
}
export const smsProvider = (): SmsProvider => new NoSmsProvider();
