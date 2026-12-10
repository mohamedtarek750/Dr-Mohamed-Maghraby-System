import { whenLabel } from "@/lib/when";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { overview, attendanceFor } from "@/server/services/admin";
import { getClinic } from "@/server/services/clinic";
import { overdueReviews } from "@/server/services/bookings";
import { addDays, cairoDate, fmtShortDate, fmtTime12 } from "@/server/lib/time";
import { Occ, Section, ActionButton } from "@/components/dash/kit";
import { resolveAlertAction, setNoShowAction } from "@/app/actions/staff";
import { L } from "@/lib/l";
import { ALL_PERMISSIONS } from "@/server/lib/permissions";
import { Plus, Wallet, Phone, CalendarDays, ListChecks, TrendingUp, UserRoundSearch, Stethoscope } from "lucide-react";

function Tile({ href, icon, title, hint, count }: { href: string; icon: React.ReactNode; title: string; hint: string; count?: number }) {
  return (
    <Link href={href} className="card flex items-center gap-4 p-5 hover:border-crimson">
      <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-crimson text-white">{icon}</span>
      <span className="flex-1"><span className="block text-lg font-bold">{title}</span><span className="block text-sm text-muted">{hint}</span></span>
      {count != null && count > 0 && <span className="grid h-9 min-w-9 place-items-center rounded-full bg-warn px-2 font-bold text-white">{count}</span>}
    </Link>
  );
}
import { Alert } from "@/components/ui/form";

export default async function Overview({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ denied?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale);
  const sp = await searchParams;
  const c = await getClinic();
  const o = await overview(cairoDate());
  const isOwner = ALL_PERMISSIONS.every((p) => v.perms.has(p));
  const occ = v.perms.has("bookings.view_occupancy");
  const yesterday = addDays(cairoDate(), -1);
  const lateReviews = isOwner ? await overdueReviews() : [];
  const att = !isOwner && v.perms.has("bookings.reschedule") ? await attendanceFor(yesterday) : [];
  const byDay = new Map<string, typeof o.sessions>();
  for (const s of o.sessions) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);
  // attach each emergency to the period it falls in (or the branch's first period that day)
  const emBy = new Map<string, typeof o.emergencies>();
  for (const e of o.emergencies) {
    const same = o.sessions.filter((x) => x.branchId === e.branchId && x.date === e.date);
    const host = same.find((x) => x.id === e.sessionId) ?? same.find((x) => e.time && e.time >= x.startTime.slice(0, 5) && e.time < x.endTime.slice(0, 5)) ?? same[0];
    if (host) emBy.set(host.id, [...(emBy.get(host.id) ?? []), e]);
  }
  return (
    <div className="space-y-4">
      {sp.denied && <Alert>{L(locale, "ليست لديك صلاحية لفتح هذه الصفحة.", "You do not have permission to open that page.")}</Alert>}
      <h1 className="text-2xl font-bold">{L(locale, `أهلًا ${v.user.name || ""}`, `Hello ${v.user.name || ""}`)}</h1>
      {!isOwner && (
        <div className="grid gap-3 sm:grid-cols-3">
          {v.perms.has("bookings.create_manual") && <Tile href="/dashboard/new-booking" icon={<Plus size={26} />} title={L(locale, "حجز جديد", "New booking")} hint={L(locale, "لمريض كلّمك على واتساب أو تليفون", "For a WhatsApp or phone patient")} />}
          {v.perms.has("bookings.confirm_transfer") && <Tile href="/dashboard/transfers" icon={<Wallet size={26} />} title={L(locale, "تحويلات تنتظر التأكيد", "Transfers to confirm")} hint={L(locale, "راجع التحويل وأكّد الحجز", "Check and confirm")} count={o.awaiting} />}
          {v.perms.has("bookings.set_call_status") && <Tile href="/dashboard/calls" icon={<Phone size={26} />} title={L(locale, "مكالمات تأكيد الغد", "Tomorrow's calls")} hint={L(locale, "اتصل بالمرضى وسجّل النتيجة", "Call patients and record the result")} />}
        </div>
      )}
      {isOwner && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Tile href="/dashboard/clinic-day" icon={<Stethoscope size={26} />} title={L(locale, "عيادة اليوم", "Clinic today")} hint={L(locale, "مرضى الفترة: علّم على كل مريض بعد الكشف", "This period's patients: tap each one when seen")} />
          <Tile href="/dashboard/bookings" icon={<ListChecks size={26} />} title={L(locale, "الحجوزات", "Bookings")} hint={L(locale, "كل الحجوزات والمرضى في كل فترة", "All bookings and patients per period")} />
          <Tile href="/dashboard/schedule" icon={<CalendarDays size={26} />} title={L(locale, "المواعيد", "Schedule")} hint={L(locale, "أيام وساعات العمل والإجازات", "Working days, hours and days off")} />
          <Tile href="/dashboard/profit" icon={<TrendingUp size={26} />} title={L(locale, "الأرباح", "Profit")} hint={L(locale, "الإيراد والمصروفات والربح شهريًا", "Monthly revenue, expenses and profit")} />
          <Tile href="/dashboard/followup" icon={<UserRoundSearch size={26} />} title={L(locale, "مرضى لم يعودوا", "Patients to follow up")} hint={L(locale, "جاؤوا مرة واحدة أو غابوا أكثر من 3 شهور", "Came once or away more than 3 months")} />
        </div>
      )}
      {lateReviews.length > 0 && (
        <Link href="/dashboard/transfers" className="flex items-center justify-between rounded-2xl border border-err/30 bg-err-soft p-4 font-semibold text-err">
          <span>{L(locale, `${lateReviews.length} إيصال تحويل لم يُراجَع منذ أكثر من ${c.transfer.reviewAlertMin} دقيقة من مواعيد التواصل`, `${lateReviews.length} transfer receipt(s) unreviewed for more than ${c.transfer.reviewAlertMin} minutes of contact hours`)}</span><span>←</span>
        </Link>
      )}
      {isOwner && o.refundsPending > 0 && (
        <Link href="/dashboard/refunds" className="flex items-center justify-between rounded-2xl border border-warn/30 bg-warn-soft p-4 font-semibold text-warn">
          <span>{L(locale, `يوجد ${o.refundsPending} طلب استرداد ينتظر موافقتك`, `${o.refundsPending} refund request(s) waiting for your approval`)}</span><span>←</span>
        </Link>
      )}
      {!isOwner && v.perms.has("bookings.set_meeting_link") && o.onlineToSchedule.length > 0 && (
        <Section title={L(locale, `استشارات أونلاين تنتظر التأكيد وتحديد الموعد (${o.onlineToSchedule.length})`, `Online consultations to check and schedule (${o.onlineToSchedule.length})`)}>
          <ul className="space-y-1 text-sm">
            {o.onlineToSchedule.map((x) => (
              <li key={x.id}><Link href={`/dashboard/bookings/${x.id}`} className="flex justify-between gap-2 rounded-lg bg-warn-soft p-2 text-warn hover:underline"><span>{x.name} · <span dir="ltr">{x.code}</span></span><span>{fmtShortDate(x.date, locale)}</span></Link></li>
            ))}
          </ul>
        </Section>
      )}
      {att.length > 0 && (
        <Section title={L(locale, `حضور أمس — ${fmtShortDate(yesterday, locale)}`, `Yesterday's attendance — ${fmtShortDate(yesterday, locale)}`)}>
          <p className="mb-2 text-xs text-muted">{L(locale, "من علّم عليه الدكتور «تم الكشف» حضر. اضغطي «لم يحضر» فقط أمام من غاب.", "Patients the doctor marked as seen came. Tap “did not come” only for those who missed.")}</p>
          <ul className="divide-y divide-line">
            {att.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <Link href={`/dashboard/bookings/${x.id}`} className="hover:underline">{x.name} <span className="text-muted">· {locale === "en" ? x.branchEn : x.branchAr}</span></Link>
                {x.seenAt ? <span className="chip bg-ok-soft text-ok">{L(locale, "تم الكشف", "Seen")}</span> : x.noShowAt
                  ? <span className="flex items-center gap-2"><span className="chip bg-warn-soft text-warn">{L(locale, "لم يحضر", "Did not come")}</span><ActionButton variant="ghost" action={setNoShowAction.bind(null, x.id, false)}>{L(locale, "تراجع", "Undo")}</ActionButton></span>
                  : <ActionButton action={setNoShowAction.bind(null, x.id, true)}>{L(locale, "لم يحضر", "Did not come")}</ActionButton>}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {v.perms.has("bookings.view") && o.alerts.length > 0 && (
        <Section title={L(locale, "تنبيهات تحتاج متابعة", "Alerts needing attention")}>
          <ul className="space-y-2 text-sm">
            {o.alerts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-err-soft p-3 text-err">
                <span>{a.message} {a.bookingId && <Link href={`/dashboard/bookings/${a.bookingId}`} className="underline">{L(locale, "فتح", "Open")}</Link>}</span>
                <ActionButton action={resolveAlertAction.bind(null, a.id)}>{L(locale, "تمت المعالجة", "Resolved")}</ActionButton>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {(occ || v.perms.has("schedule.view")) && [...byDay.entries()].map(([d, list]) => (
        <Section key={d} title={`${d === cairoDate() ? L(locale, "مواعيد اليوم", "Today") : d === addDays(cairoDate(), 1) ? L(locale, "مواعيد الغد", "Tomorrow") : L(locale, "أقرب يوم عمل", "Next working day")} — ${fmtShortDate(d, locale)}`}>
          <ul className="divide-y divide-line">
            {list.map((s) => {
              const br = c.branches.find((b) => b.id === s.branchId);
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span><b>{locale === "en" ? br?.nameEn : br?.nameAr}</b> · {br?.isOnline ? L(locale, "أونلاين — مواعيد مرنة", "Online — flexible") : whenLabel(locale, { isOnline: false }, s)}</span>
                  <span className="flex gap-2">
                    <Occ taken={occ ? s.takenRegular : null} cap={s.capacityRegular} label={L(locale, "عادي", "Regular")} />
                    {s.capacityUrgent > 0 && <Occ taken={occ ? s.takenUrgent : null} cap={s.capacityUrgent} label={L(locale, "مستعجل", "Urgent")} />}
                    {v.perms.has("bookings.view") && <Link className="btn btn-secondary btn-sm border-crimson text-crimson" href={`/dashboard/bookings?session=${s.id}`}>{L(locale, "عرض المرضى", "View patients")}</Link>}
                  </span>
                  {(emBy.get(s.id) ?? []).length > 0 && (
                    <span className="w-full rounded-lg bg-err-soft p-2 text-err">
                      <b>{L(locale, `طوارئ (${emBy.get(s.id)!.length}): `, `Emergency (${emBy.get(s.id)!.length}): `)}</b>
                      {emBy.get(s.id)!.map((e, i) => <span key={e.id}>{i > 0 && "، "}{v.perms.has("bookings.view") ? <Link href={`/dashboard/bookings/${e.id}`} className="underline">{e.name}</Link> : e.name}{e.time && ` (${fmtTime12(e.time, locale)})`}</span>)}
                    </span>
                  )}
                </li>
              );
            })}
            {!list.length && <li className="py-2 text-muted">{L(locale, "لا توجد فترات.", "No periods.")}</li>}
          </ul>
        </Section>
      ))}
      {(occ || v.perms.has("schedule.view")) && byDay.size === 0 && <Section title={L(locale, "المواعيد القادمة", "Upcoming periods")}><p className="text-sm text-muted">{L(locale, "لا توجد فترات خلال الأسبوع القادم.", "No periods in the coming week.")}</p></Section>}
    </div>
  );
}
