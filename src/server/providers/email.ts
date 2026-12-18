import { db, schema } from "../db";
import { env } from "../lib/env";
import { brandedHtml } from "./email-html";

/** `html`: a ready-made designed body (the reports); without it the text is laid out in the clinic's frame. */
export interface EmailMessage { to: string; subject: string; text: string; html?: string; attachments?: { filename: string; content: string | Buffer }[] }
const htmlOf = (m: EmailMessage) => m.html ?? brandedHtml(m.subject, m.text);
/** `send` may return a note when the message went out another way than the first choice (kept beside it in the outbox). */
export interface EmailProvider { name: string; send(m: EmailMessage): Promise<void | { via: string; note: string }> }

class LogEmailProvider implements EmailProvider {
  name = "log";
  /** Stored in the outbox only. On a developer's machine, EMAIL_PREVIEW_DIR also keeps the designed page as a file to look at. */
  async send(m: EmailMessage) {
    const dir = process.env.EMAIL_PREVIEW_DIR;
    if (!dir || process.env.VERCEL) return;
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(dir, { recursive: true });
    await writeFile(`${dir}/${Date.now()}-${m.subject.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60)}.html`, htmlOf(m));
  }
}

const fromName = () => process.env.EMAIL_FROM_NAME || "Dr. Mohamed Maghraby";

/** Sends from the clinic's own domain. Replies go to the clinic mailbox, because nobody reads the sending address. */
class ResendEmailProvider implements EmailProvider {
  name = "resend";
  async send(m: EmailMessage) {
    const key = process.env.RESEND_API_KEY;
    const address = process.env.EMAIL_FROM;
    if (!key || !address) throw new Error("RESEND_API_KEY / EMAIL_FROM not configured");
    const from = address.includes("<") ? address : `${fromName()} <${address}>`;
    const replyTo = process.env.EMAIL_REPLY_TO || process.env.GMAIL_USER || undefined;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [m.to], reply_to: replyTo, subject: m.subject, text: m.text, html: htmlOf(m), attachments: m.attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString("base64") })) }),
      signal: AbortSignal.timeout(15_000),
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
    await t.sendMail({ from: `"${fromName()}" <${user}>`, to: m.to, subject: m.subject, text: m.text, html: htmlOf(m), attachments: m.attachments });
  }
}

/** The clinic domain first; if it refuses or is unreachable, the same message leaves from the clinic mailbox so nothing is lost. */
class DomainThenMailbox implements EmailProvider {
  name = "resend";
  constructor(private first: EmailProvider = new ResendEmailProvider(), private second: EmailProvider = new GmailEmailProvider()) {}
  async send(m: EmailMessage) {
    try { await this.first.send(m); return; } catch (e) {
      const why = String((e as Error).message);
      await this.second.send(m).catch((e2) => { throw new Error(`${why}; ${this.second.name}: ${String((e2 as Error).message)}`); });
      return { via: this.second.name, note: `${why} — sent from the clinic mailbox instead` };
    }
  }
}

const mailboxReady = () => !!process.env.GMAIL_USER && !!process.env.GMAIL_APP_PASSWORD;

export function emailProvider(): EmailProvider {
  const p = env.emailProvider() as string;
  if (p === "gmail") return new GmailEmailProvider();
  if (p === "resend") return mailboxReady() ? new DomainThenMailbox() : new ResendEmailProvider();
  return new LogEmailProvider();
}
export const __test = { DomainThenMailbox };

/** Sends an email and always records it in the outbox (without throwing on provider failure). */
export async function sendEmail(m: EmailMessage) {
  const p = emailProvider();
  let status = p.name === "log" ? "logged" : "sent";
  let error: string | null = null;
  let via = p.name;
  try {
    const other = await p.send(m);
    if (other) { via = other.via; error = other.note; console.error(`[email] ${p.name} FAILED: ${other.note}`); }
    console.log(`[email] ${via} sent`);
  } catch (e) { status = "failed"; error = String((e as Error).message); console.error(`[email] ${p.name} FAILED: ${error}`); }
  await db.insert(schema.emailOutbox).values({ to: m.to, subject: m.subject, body: m.text.replace(/^((?:الرمز|Code)\s*:\s*)\d{4,8}$/gm, "$1••••••") + (m.attachments?.length ? `\n\n[${m.attachments.map((a) => a.filename).join(", ")}]` : ""), provider: via, status, error });
}

/**
 * Daily: emails that failed are tried again (up to 3 tries in all, within two days). Emails with a hidden code or an
 * attachment are not repeated (the code has expired; the attachment was not kept). After the last try the team is told.
 */
export async function retryFailedEmails(limit = 50) {
  const { and, eq, gt, lt, sql } = await import("drizzle-orm");
  const rows = await db.select().from(schema.emailOutbox).where(and(eq(schema.emailOutbox.status, "failed"), lt(schema.emailOutbox.attempts, 3),
    gt(schema.emailOutbox.createdAt, new Date(Date.now() - 2 * 86_400_000)))).limit(limit);
  const p = emailProvider();
  let sent = 0;
  for (const m of rows) {
    const repeatable = p.name !== "log" && !m.body.includes("••••••") && !/\n\n\[[^\]]+\]$/.test(m.body);
    let error: string | null = repeatable ? null : "not repeatable";
    if (repeatable) { try { await p.send({ to: m.to, subject: m.subject, text: m.body }); sent++; } catch (e) { error = String((e as Error).message); } }
    const attempts = repeatable ? m.attempts + 1 : 3;
    await db.update(schema.emailOutbox).set({ status: error ? "failed" : "sent", error, attempts }).where(eq(schema.emailOutbox.id, m.id));
    if (error && attempts >= 3) await db.insert(schema.staffAlerts).values({ kind: "email_failed", message: `لم تصل رسالة "${m.subject}" إلى ${m.to} بعد عدة محاولات — تواصلوا معه بطريقة أخرى / Email could not be delivered` });
  }
  void sql;
  return sent;
}

/* ---- SMS (prepared, switched off) ---- */
export interface SmsProvider { name: string; send(to: string, text: string): Promise<void> }
export class NoSmsProvider implements SmsProvider {
  name = "none";
  async send() { throw new Error("SMS is not configured (PHONE_VERIFICATION_ENABLED=false)"); }
}
export const smsProvider = (): SmsProvider => new NoSmsProvider();
