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

/** The single daily cron: cleanup, expiry emails, next-day reminders. Correctness never depends on it. */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const expired = await sweepExpiredHolds();
  await cleanupAuth();
  await db.execute(sql`delete from rate_limits where window_start < now() - interval '1 day'`);
  const policy = await getSetting("policy");
  const today = cairoDate();
  await ensureSessions(today, addDays(today, policy.bookingWindowDays));
  const tomorrow = addDays(today, 1);
  const rows = await db.select({ id: schema.bookings.id }).from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .where(and(eq(schema.bookings.status, "confirmed"), ne(schema.sessions.status, "cancelled"), gte(schema.sessions.date, tomorrow), lt(schema.sessions.date, addDays(tomorrow, 1))));
  for (const r of rows) await notifyBooking(r.id, "reminder");
  const D = await import("@/server/services/digest");
  const safe = (p: Promise<number>, what: string) => p.catch((e) => { console.error(`${what} failed`, e); return 0; });
  const digests = await safe(D.sendMorningDigest(today), "digest");
  const onlineAlerts = await safe(D.alertUnscheduledOnline(tomorrow), "online alert");
  const phoneCalls = await safe(D.alertPhoneCalls(today), "phone call alert");
  // online: the place kept for Egypt opens to patients abroad near the day; tell those waiting for it
  const W = await import("@/server/services/waitlist");
  const openedOnline = await safe((async () => {
    const online = await db.select({ id: schema.branches.id }).from(schema.branches).where(eq(schema.branches.isOnline, true));
    for (const b of online) for (const d of [today, tomorrow]) await W.notifyWaitlistForDate(b.id, d);
    return online.length;
  })(), "online waitlist");
  void openedOnline;
  const { reconcileGatewayPayments } = await import("@/server/services/payments");
  const reconciled = await reconcileGatewayPayments().catch((e) => { console.error("reconcile failed", e); return null; });
  // weekly backup every Saturday (Cairo)
  const saturday = new Date(`${today}T12:00:00Z`).getUTCDay() === 6;
  const backups = saturday ? await safe(D.sendWeeklyBackup(today), "backup") : 0;
  return NextResponse.json({ expired, reminders: rows.length, digests, onlineAlerts, phoneCalls, backups, reconciled });
}
