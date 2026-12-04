import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "../db";
import { fail } from "../lib/errors";
import { rateLimit } from "../lib/audit";
import { sendEmail } from "../providers/email";
import { env } from "../lib/env";
import { fmtDate } from "../lib/time";
import { effectiveCapacity, takenSeats } from "./schedule";
import { getSetting } from "./settings";

/** A patient asks to be told when a place frees up in a full period. */
export async function joinWaitlist(sessionId: string, emailRaw: string, userId: string | null, ip: string, who?: { residence: string; nationality: string }) {
  await rateLimit(`waitlist:${ip}`, 20, 3600);
  const email = emailRaw.trim().toLowerCase();
  const [s] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId));
  if (!s || s.status !== "open" || s.startsAt <= new Date()) fail("period_closed");
  await db.insert(schema.waitlist).values({ sessionId, email, userId, residenceCountry: who?.residence ?? null, nationality: who?.nationality ?? null })
    .onConflictDoUpdate({ target: [schema.waitlist.sessionId, schema.waitlist.email], set: { notifiedAt: null, residenceCountry: who?.residence ?? null, nationality: who?.nationality ?? null } });
}

/** Called whenever a seat may have been freed: emails everyone waiting for that period once. */
export async function notifyWaitlist(sessionId: string) {
  try {
    const [s] = await db.select().from(schema.sessions).where(eq(schema.sessions.id, sessionId));
    if (!s || s.status !== "open" || s.startsAt <= new Date()) return 0;
    const policy = await getSetting("policy");
    const takenU = await takenSeats(db, s.id, "urgent");
    const takenR = await takenSeats(db, s.id, "regular");
    const cap = effectiveCapacity(s, takenU, policy.urgentReleaseHours);
    if (takenR >= cap.regular && takenU >= cap.urgent) return 0;
    const waiting = await db.select().from(schema.waitlist).where(and(eq(schema.waitlist.sessionId, s.id), isNull(schema.waitlist.notifiedAt)));
    if (!waiting.length) return 0;
    const [br] = await db.select().from(schema.branches).where(eq(schema.branches.id, s.branchId));
    const link = `${env.appUrl()}/book`;
    const { onlineQuote } = await import("./bookings");
    for (const w of waiting) {
      // online: tell only the people the freed place actually suits (their residence group)
      if (br.isOnline && w.residenceCountry && w.nationality && !(await onlineQuote(s.id, w.residenceCountry, w.nationality)).available) continue;
      await sendEmail({
        to: w.email, subject: "توفر مكان في الموعد الذي طلبته / A place opened up",
        text: `توفر مكان في ${br.nameAr} يوم ${fmtDate(s.date, "ar")}. الأماكن تُحجز بالأسبقية، فاحجز الآن: ${link}\n\nA place opened up at ${br.nameEn} on ${fmtDate(s.date, "en")}. Places go first come, first served — book now: ${link}`,
      });
      await db.update(schema.waitlist).set({ notifiedAt: new Date() }).where(eq(schema.waitlist.id, w.id));
    }
    return waiting.length;
  } catch (e) { console.error("waitlist notify failed", e); return 0; }
}
