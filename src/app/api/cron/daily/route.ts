import { NextResponse } from "next/server";
import { and, eq, gte, lt, ne } from "drizzle-orm";
import { sweepExpiredHolds } from "@/server/services/bookings";
import { cleanupAuth } from "@/server/auth/core";
import { db, schema } from "@/server/db";
import { notifyBooking } from "@/server/services/notify";
import { addDays, cairoDate } from "@/server/lib/time";
import { ensureSessions } from "@/server/services/schedule";
import { getSetting } from "@/server/services/settings";
import { sql } from "drizzle-orm";

export const maxDuration = 300;

/** The single daily cron: cleanup, expiry emails, next-day reminders. Correctness never depends on it; one failing step never stops the others. */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const failed: string[] = [];
  const safe = async <T,>(what: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
    try { return await fn(); } catch (e) { console.error(`cron: ${what} failed`, e); failed.push(what); return fallback; }
  };
  // the database is usually asleep at this hour: wake it first (a few tries) so the first real step does not time out
  for (let i = 0; i < 4; i++) {
    try { await db.execute(sql`select 1`); break; } catch (e) { console.error("cron: waking the database", (e as Error)?.message); await new Promise((r) => setTimeout(r, 5_000)); }
  }
  const expired = await safe("holds", () => sweepExpiredHolds(), 0 as Awaited<ReturnType<typeof sweepExpiredHolds>>);
  await safe("auth cleanup", () => cleanupAuth(), undefined);
  await safe("rate limits", () => db.execute(sql`delete from rate_limits where window_start < now() - interval '1 day'`), undefined);
  // keep records small: old email texts and very old activity entries are not needed
  await safe("prune", async () => {
    await db.execute(sql`update email_outbox set body = '(removed after 180 days)' where created_at < now() - interval '180 days' and body <> '(removed after 180 days)'`);
    await db.execute(sql`delete from audit_log where created_at < now() - interval '2 years'`);
    // "this week's summary was sent" markers are only needed for a few days
    await db.execute(sql`delete from settings where (key like 'weekly\\_digest\\_%' or key like 'weekly\\_alerts\\_%') and (value->>'at')::timestamptz < now() - interval '60 days'`);
    // the same for "sent today", "sent for this period" and "told that this period / day is full"
    await db.execute(sql`delete from settings where (key like 'daily\\_digest\\_%' or key like 'period\\_digest\\_%' or key like 'period\\_full\\_%' or key like 'day\\_full\\_%'
      or key like 'day\\_end\\_%' or key like 'period\\_quiet\\_%' or key like 'transfer\\_wait\\_%' or key like 'waitlist\\_%' or key like 'abroad\\_%') and (value->>'at')::timestamptz < now() - interval '45 days'`);
  }, undefined);
  const today = cairoDate();
  const tomorrow = addDays(today, 1);
  await safe("sessions", async () => { const policy = await getSetting("policy"); await ensureSessions(today, addDays(today, policy.bookingWindowDays)); }, undefined);
  const reminders = await safe("reminders", async () => {
    const rows = await db.select({ id: schema.bookings.id }).from(schema.bookings)
      .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
      .where(and(eq(schema.bookings.status, "confirmed"), ne(schema.sessions.status, "cancelled"), gte(schema.sessions.date, tomorrow), lt(schema.sessions.date, addDays(tomorrow, 1))));
    for (const r of rows) await notifyBooking(r.id, "reminder").catch((e) => console.error("reminder failed", e));
    return rows.length;
  }, 0);
  const D = await import("@/server/services/digest");
  // also sent by the hourly job at the hour the doctor chose; here it only catches a day that job missed
  const digests = await safe("digest", () => D.sendDailyDigestIfDue(), 0);
  const onlineAlerts = await safe("online alert", () => D.alertUnscheduledOnline(tomorrow), 0);
  const phoneCalls = await safe("phone call alert", () => D.alertPhoneCalls(today), 0);
  // online: the place kept for Egypt opens to patients abroad near the day; tell those waiting for it
  await safe("online waitlist", async () => {
    const W = await import("@/server/services/waitlist");
    const online = await db.select({ id: schema.branches.id }).from(schema.branches).where(eq(schema.branches.isOnline, true));
    for (const b of online) for (const d of [today, tomorrow]) await W.notifyWaitlistForDate(b.id, d);
  }, undefined);
  const reconciled = await safe("reconcile", async () => (await import("@/server/services/payments")).reconcileGatewayPayments(), null);
  const emailsRetried = await safe("email retry", async () => (await import("@/server/providers/email")).retryFailedEmails(), 0);
  const filesRemoved = await safe("orphan files", async () => (await import("@/server/services/documents")).cleanupOrphanFiles(), 0);
  // weekly backup every Saturday (Cairo)
  const saturday = new Date(`${today}T12:00:00Z`).getUTCDay() === 6;
  const backups = saturday ? await safe("backup", () => D.sendWeeklyBackup(today), 0) : 0;
  const monthly = await safe("monthly report", () => D.sendMonthlyReport(today), 0);
  // also sent by the hourly job at its chosen hour; here it only catches a week that job missed
  const weekly = await safe("weekly summary", () => D.sendWeeklyDigest(), 0);
  const weeklyAlerts = await safe("weekly alerts", () => D.sendWeeklyAlerts(), 0);
  const dayEnd = await safe("end of day", () => D.sendDayEnd(), 0);
  const quiet = await safe("quiet periods", () => D.sendQuietPeriods(), 0);
  const transfers = await safe("waiting transfers", () => D.sendTransferWaiting(), 0);
  return NextResponse.json({ expired, reminders, digests, onlineAlerts, phoneCalls, backups, monthly, weekly, weeklyAlerts, dayEnd, quiet, transfers, reconciled, emailsRetried, filesRemoved, failed });
}
