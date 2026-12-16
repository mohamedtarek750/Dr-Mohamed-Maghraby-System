import { NextResponse } from "next/server";
import { sendWeeklyDigest } from "@/server/services/digest";

export const maxDuration = 60;

/**
 * Runs every hour for the one job that has an hour of its own: the weekly summary, on the weekday and hour the doctor
 * chose. Most runs do nothing but read that choice. The daily job calls the same function, so a missed hour (or a
 * hosting plan that only allows the daily job) delays the summary instead of losing it.
 */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ weekly: await sendWeeklyDigest() });
  } catch (e) {
    console.error("cron: weekly summary failed", e);
    return NextResponse.json({ failed: ["weekly summary"] }, { status: 500 });
  }
}
