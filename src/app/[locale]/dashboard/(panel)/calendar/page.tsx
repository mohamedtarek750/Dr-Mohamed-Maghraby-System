import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { getClinicFresh as getClinic } from "@/server/services/clinic";
import { ensureSessions, sessionsWithCounts } from "@/server/services/schedule";
import { addDays, cairoDate, fmtShortDate, fmtTime12, weekdayOf } from "@/server/lib/time";
import { occParts, occLabel } from "@/lib/occupancy";
import { Occ } from "@/components/dash/kit";
import { db, schema } from "@/server/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { L } from "@/lib/l";

export default async function Calendar({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ start?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, ["schedule.view", "bookings.view_occupancy"]);
  const sp = await searchParams;
  const c = await getClinic();
  const ids = c.branches.map((b) => b.id);
  const brOf = (id: string) => c.branches.find((b) => b.id === id);
  const today = cairoDate();
  const base = sp.start && /^\d{4}-\d{2}-\d{2}$/.test(sp.start) ? sp.start : today;
  const start = addDays(base, -((weekdayOf(base) + 1) % 7)); // week starts Saturday
  const end = addDays(start, 6);
  // never generate periods for past days (that would mix today's schedule into old days)
  if (ids.length && end >= today) await ensureSessions(start > today ? start : today, end, ids);
  // every branch together, in time order; past days: only the periods that actually had bookings
  const sessions = (await sessionsWithCounts({ from: start, to: end }))
    .filter((x) => ids.includes(x.branchId) && (x.date >= today || Number(x.takenRegular) + Number(x.takenUrgent) > 0))
    .sort((p, q) => p.startTime.localeCompare(q.startTime) || (brOf(p.branchId)?.sort ?? 0) - (brOf(q.branchId)?.sort ?? 0));
  const occ = v.perms.has("bookings.view_occupancy");
  // days already worked: how many of the confirmed patients the doctor marked as seen
  const past = sessions.filter((x) => x.date <= today).map((x) => x.id);
  const seenRows = past.length ? await db.select({ session_id: schema.bookings.sessionId, booked: sql<number>`count(*)::int`, seen: sql<number>`count(${schema.bookings.seenAt})::int` })
    .from(schema.bookings).where(and(eq(schema.bookings.status, "confirmed"), inArray(schema.bookings.sessionId, past))).groupBy(schema.bookings.sessionId) : [];
  const seenBy = new Map(seenRows.map((r) => [r.session_id, r]));
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const rest = await (await import("@/server/services/schedule-changes")).restLabels(start, end);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{L(locale, "حجوزات الأسبوع", "This week's bookings")}</h1>
        <span className="text-sm text-muted">{L(locale, "كل الفروع", "All branches")}</span>
      </div>
      <div className="flex items-center justify-between">
        <Link className="btn btn-secondary btn-sm" href={`/dashboard/calendar?start=${addDays(start, -7)}`}>{L(locale, "الأسبوع السابق", "Previous week")}</Link>
        <span className="text-sm font-semibold">{fmtShortDate(start, locale)} – {fmtShortDate(end, locale)}</span>
        <Link className="btn btn-secondary btn-sm" href={`/dashboard/calendar?start=${addDays(start, 7)}`}>{L(locale, "الأسبوع التالي", "Next week")}</Link>
      </div>
      <div className="grid gap-2 md:grid-cols-7">
        {days.map((d) => {
          const list = sessions.filter((s) => s.date === d);
          return (
            <div key={d} className={`card min-h-24 p-2 ${d === today ? "border-crimson" : ""}`}>
              <p className="mb-2 text-xs font-bold">{fmtShortDate(d, locale)}</p>
              {rest[d] && <p className="mb-2 rounded-lg bg-blush px-2 py-1 text-xs font-bold text-crimson">{rest[d] === "rest_week" ? L(locale, "أسبوع راحة", "Rest week") : L(locale, "يوم مغلق", "Closed day")}</p>}
              <div className="space-y-2">
                {list.map((s) => { const branch = brOf(s.branchId); return (
                  <Link key={s.id} href={`/dashboard/period/${s.id}`} className="block rounded-lg border border-crimson/40 bg-white p-2 text-xs shadow-sm hover:border-crimson hover:bg-blush">
                    <p className="font-bold text-crimson">{locale === "en" ? branch?.nameEn : branch?.nameAr}</p>
                    <p className="font-semibold">{branch?.isOnline ? L(locale, "أونلاين — مواعيد مرنة", "Online — flexible") : `${fmtTime12(s.startTime, locale)} – ${fmtTime12(s.endTime, locale)}`}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {occParts(s, { isOnline: !!branch?.isOnline, releaseHours: c.policy.urgentReleaseHours }).map((x) => <Occ key={x.key} taken={occ ? x.taken : null} cap={x.cap} label={L(locale, ...occLabel(x.key) as [string, string])} />)}
                    </div>
                    {seenBy.get(s.id) && <p className="mt-1 text-ok">{L(locale, `تم الكشف على ${seenBy.get(s.id)!.seen} من ${seenBy.get(s.id)!.booked}`, `${seenBy.get(s.id)!.seen} of ${seenBy.get(s.id)!.booked} completed`)}</p>}
                    <p className="mt-1 font-semibold text-crimson">{L(locale, "عرض المرضى ‹", "View patients ›")}</p>
                  </Link>
                ); })}
                {!list.length && <p className="text-xs text-muted">—</p>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
