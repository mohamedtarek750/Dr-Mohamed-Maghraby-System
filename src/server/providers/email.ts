import { db, schema } from "../db";
import { env } from "../lib/env";
import { brandedHtml } from "./email-html";

export interface EmailMessage { to: string; subject: string; text: string; attachments?: { filename: string; content: string | Buffer }[] }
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
      body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text, html: brandedHtml(m.subject, m.text), attachments: m.attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString("base64") })) }),
    });
    if (!res.ok) throw new Error(`resend ${res.status}`);
  }
}

/** Gmail SMTP with an App Password — works to any recipient without owning a domain. */
class GmailEmailProvider implements EmailProvider {
  name = "gmail";
  async send(m: EmailMessage) {
    const user = process.env.GMAIL_USER;
    const pass = (process.env.GMAIL_APP_PASSWORD || "").replace(/\s/g, "");
    if (!user || !pass) throw new Error("GMAIL_USER / GMAIL_APP_PASSWORD not configured");
    const nodemailer = (await import("nodemailer")).default;
    const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
    await t.sendMail({ from: `"${process.env.EMAIL_FROM_NAME || "Dr. Mohamed Maghraby"}" <${user}>`, to: m.to, subject: m.subject, text: m.text, html: brandedHtml(m.subject, m.text), attachments: m.attachments });
  }
}

export function emailProvider(): EmailProvider {
  const p = env.emailProvider() as string;
  if (p === "gmail") return new GmailEmailProvider();
  return p === "resend" ? new ResendEmailProvider() : new LogEmailProvider();
}

/** Sends an email and always records it in the outbox (without throwing on provider failure). */
export async function sendEmail(m: EmailMessage) {
  const p = emailProvider();
  let status = p.name === "log" ? "logged" : "sent";
  let error: string | null = null;
  try { await p.send(m); console.log(`[email] ${p.name} sent`); } catch (e) { status = "failed"; error = String((e as Error).message); console.error(`[email] ${p.name} FAILED: ${error}`); }
  await db.insert(schema.emailOutbox).values({ to: m.to, subject: m.subject, body: m.text.replace(/^((?:الرمز|Code)\s*:\s*)\d{4,8}$/gm, "$1••••••") + (m.attachments?.length ? `\n\n[${m.attachments.map((a) => a.filename).join(", ")}]` : ""), provider: p.name, status, error });
}

/* ---- SMS (prepared, switched off) ---- */
export interface SmsProvider { name: string; send(to: string, text: string): Promise<void> }
export class NoSmsProvider implements SmsProvider {
  name = "none";
  async send() { throw new Error("SMS is not configured (PHONE_VERIFICATION_ENABLED=false)"); }
}
export const smsProvider = (): SmsProvider => new NoSmsProvider();
