import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { listBookings } from "@/server/services/staff-views";
import { displayStatus } from "@/server/services/bookings";
import { sessionsWithCounts } from "@/server/services/schedule";
import { getSetting } from "@/server/services/settings";
import { fmtShortDate, fmtTime12 } from "@/server/lib/time";
import { whenLabel } from "@/lib/when";
import { occParts, occLabel } from "@/lib/occupancy";
import { Occ } from "@/components/dash/kit";
import { STATUS } from "@/lib/status";
import { L, money } from "@/lib/l";

/** One period: where and when, how full, and every patient booked in it (reached from Home and the Calendar). */
export default async function Period({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, "bookings.view");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [row] = await db.select({ s: schema.sessions, br: schema.branches }).from(schema.sessions)
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId)).where(eq(schema.sessions.id, id));
  if (!row) notFound();
  const { s, br } = row;
  const [counts] = (await sessionsWithCounts({ from: s.date, to: s.date, branchId: s.branchId })).filter((x) => x.id === s.id);
  const rows = await listBookings({ sessionId: s.id }, 500);
  const occ = v.perms.has("bookings.view_occupancy");
  const contact = v.perms.has("patients.view_contact");
  const paidCol = v.perms.has("payments.view");
  return (
    <div className="space-y-4">
      <div className="card space-y-2 p-4 sm:p-5">
        <h1 className="text-2xl font-bold">{locale === "en" ? br.nameEn : br.nameAr}</h1>
        <p className="text-lg">{fmtShortDate(s.date, locale)} · {br.isOnline ? L(locale, "أونلاين — مواعيد مرنة", "Online — flexible") : whenLabel(locale, { isOnline: false }, s)}</p>
        {s.status === "cancelled" && <p className="chip bg-err-soft text-err">{L(locale, "هذه الفترة لم تعد قائمة", "This period no longer runs")}</p>}
        {counts && <div className="flex flex-wrap gap-2">
          {occParts(counts, { isOnline: br.isOnline, releaseHours: (await getSetting("policy")).urgentReleaseHours }).map((x) => <Occ key={x.key} taken={occ ? x.taken : null} cap={x.cap} label={L(locale, ...occLabel(x.key) as [string, string])} />)}
        </div>}
      </div>
      <div className="card divide-y divide-line">
        {rows.map(({ b, p }) => {
          const st = displayStatus(b, s.startsAt);
          return (
            <Link key={b.id} href={`/dashboard/bookings/${b.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-paper">
              <span>
                <span className="block font-semibold text-crimson underline underline-offset-4">{p.fullName}</span>
                <span className="block text-xs text-muted"><span className="font-mono" dir="ltr">{b.code}</span>{contact && <> · <span dir="ltr">{p.phone}</span></>}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2 text-sm">
                <span>{b.visitType === "emergency" ? L(locale, "طوارئ", "Emergency") + (b.appointmentTime ? ` ${fmtTime12(b.appointmentTime, locale)}` : "") : b.visitType === "urgent" ? L(locale, "مستعجل", "Urgent") : L(locale, "عادي", "Regular")}
                  {br.isOnline && b.appointmentTime && b.visitType !== "emergency" && ` · ${fmtTime12(b.appointmentTime, locale)}`}</span>
                {b.noShowAt ? <span className="chip bg-warn-soft text-warn">{L(locale, "حاجز ولم يحضر", "Booked, did not come")}</span>
                  : b.seenAt ? <span className="chip bg-ok-soft text-ok">{L(locale, "تم الكشف", "Seen")}</span>
                  : <span className={`chip ${STATUS[st]?.[2]}`}>{STATUS[st]?.[locale === "en" ? 1 : 0]}</span>}
                {paidCol && <span className="text-muted">{money(b.amountPaid, locale)}</span>}
              </span>
            </Link>
          );
        })}
        {!rows.length && <p className="p-3 text-muted">{L(locale, "لا يوجد حجز في هذه الفترة.", "Nobody is booked in this period.")}</p>}
      </div>
    </div>
  );
}
