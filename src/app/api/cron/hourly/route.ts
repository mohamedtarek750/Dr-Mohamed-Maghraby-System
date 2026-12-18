import { NextResponse } from "next/server";
import { sendDailyDigestIfDue, sendDayEnd, sendPeriodDigests, sendQuietPeriods, sendTransferWaiting, sendWeeklyAlerts, sendWeeklyDigest } from "@/server/services/digest";

export const maxDuration = 60;

/**
 * Runs every hour for the e-mails that have an hour of their own, all chosen by the doctor: the daily summary, the
 * e-mail before each period, the weekly summary and the weekly alerts, the end-of-day report, coming periods that
 * are almost empty and transfers waiting too long. Most runs do nothing but read those choices.
 * The daily job calls the same functions, so a missed hour (or a hosting plan that only allows the daily job) delays
 * an e-mail instead of losing it. One failing step never stops the others.
 */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const failed: string[] = [];
  const safe = async (what: string, fn: () => Promise<number>) => {
    try { return await fn(); } catch (e) { console.error(`cron: ${what} failed`, e); failed.push(what); return 0; }
  };
  const daily = await safe("daily summary", () => sendDailyDigestIfDue());
  const periods = await safe("period summaries", () => sendPeriodDigests());
  const weekly = await safe("weekly summary", () => sendWeeklyDigest());
  const weeklyAlerts = await safe("weekly alerts", () => sendWeeklyAlerts());
  const dayEnd = await safe("end of day", () => sendDayEnd());
  const quiet = await safe("quiet periods", () => sendQuietPeriods());
  const transfers = await safe("waiting transfers", () => sendTransferWaiting());
  return NextResponse.json({ daily, periods, weekly, weeklyAlerts, dayEnd, quiet, transfers, failed }, { status: failed.length ? 500 : 200 });
}
