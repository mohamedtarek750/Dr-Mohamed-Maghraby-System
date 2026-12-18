import { whenLabel } from "@/lib/when";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { overview } from "@/server/services/admin";
import { getClinicFresh as getClinic } from "@/server/services/clinic";
import { overdueReviews } from "@/server/services/bookings";
import { addDays, cairoDate, fmtShortDate, fmtTime12 } from "@/server/lib/time";
import { occParts, occLabel } from "@/lib/occupancy";
import { Occ, Section, ActionButton } from "@/components/dash/kit";
import { resolveAlertAction } from "@/app/actions/staff";
import { L, lp, money } from "@/lib/l";
import { homeFigures } from "@/server/services/home-figures";
import { ALL_PERMISSIONS } from "@/server/lib/permissions";
import { Plus, Wallet, Phone, CalendarDays, CalendarRange, TrendingUp, UserRoundSearch, Stethoscope, Printer } from "lucide-react";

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
import { MonthTargetForm } from "@/components/dash/month-target";

type Fig = { visits: number; net: number };
/** How a figure moved, in words with an arrow (never colour alone). */
function change(locale: string, cur: number, prev: number, vs: [string, string], isMoney: boolean) {
  if (!cur && !prev) return null;
  if (cur === prev) return { arrow: "=", text: L(locale, `مثل ${vs[0]}`, `same as ${vs[1]}`) };
  const up = cur > prev;
  // "42 times" reads better than "4100%" when the period before had almost nothing
  if (isMoney && prev > 0 && cur >= prev * 3) return { arrow: "↑", text: L(locale, `${Math.round(cur / prev)} أضعاف ${vs[0]}`, `${Math.round(cur / prev)} times ${vs[1]}`) };
  const by = isMoney
    ? prev > 0 ? `${Math.max(1, Math.abs(Math.round(((cur - prev) / prev) * 100)))}%` : money(Math.abs(cur - prev), locale)
    : String(Math.abs(cur - prev));
  return { arrow: up ? "↑" : "↓", text: isMoney
    ? L(locale, `${up ? "أعلى" : "أقل"} ${prev > 0 ? "بنسبة" : "بـ"} ${by} عن ${vs[0]}`, `${by} ${up ? "higher" : "lower"} than ${vs[1]}`)
    : L(locale, `${up ? "أكثر" : "أقل"} بـ ${by} عن ${vs[0]}`, `${by} ${up ? "more" : "fewer"} than ${vs[1]}`) };
}
function FigBlock({ locale, title, cur, prev, vs }: { locale: string; title: string; cur: Fig; prev: Fig; vs: [string, string] }) {
  const rows: [string, string, ReturnType<typeof change>][] = [
    [L(locale, "الزيارات", "Visits"), String(cur.visits), change(locale, cur.visits, prev.visits, vs, false)],
    [L(locale, "صافي الدخل", "Net income"), money(cur.net, locale), change(locale, cur.net, prev.net, vs, true)],
  ];
  return (
    <div className="rounded-2xl bg-paper p-4">
      <p className="mb-2 text-sm font-semibold text-muted">{title}</p>
      <dl className="space-y-3">
        {rows.map(([k, val, c]) => (
          <div key={k}>
            <dt className="text-sm text-ink-soft">{k}</dt>
            <dd className="text-2xl font-bold">{val}</dd>
            <dd className="text-sm text-ink-soft">{c ? <><span aria-hidden className="font-bold">{c.arrow} </span>{c.text}</> : L(locale, "لا توجد أرقام للمقارنة", "Nothing to compare with")}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default async function Overview({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ denied?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale);
  const sp = await searchParams;
  const c = await getClinic();
  const o = await overview(cairoDate());
  const isOwner = ALL_PERMISSIONS.every((p) => v.perms.has(p));
  const occ = v.perms.has("bookings.view_occupancy");
  const lateReviews = isOwner ? await overdueReviews() : [];
  // how many of tomorrow's patients are still to be called: the number sits on the button so nobody has to open the page to find out
  const toCall = !isOwner && v.perms.has("bookings.set_call_status") ? (await (await import("@/server/services/staff-views")).callList(addDays(cairoDate(), 1))).filter((r) => r.b.callStatus === "not_called").length : 0;
  // patients the doctor wanted back by now (or within a week) and who have not booked: whoever calls them sees how many
  const dueBack = v.perms.has("patients.followup") ? (await (await import("@/server/services/business")).returnsDue()).length : 0;
  const figs = isOwner ? await homeFigures() : null;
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
          {dueBack > 0 && <Tile href="/dashboard/followup?tab=due" icon={<UserRoundSearch size={26} />} title={L(locale, "حان موعد عودتهم", "Due to come back")} hint={L(locale, "مرضى حدّد الطبيب موعد عودتهم ولم يحجزوا", "Patients the doctor asked back who have not booked")} count={dueBack} />}
          {v.perms.has("bookings.set_call_status") && <Tile href="/dashboard/calls" icon={<Phone size={26} />} title={L(locale, "مكالمات تأكيد الغد", "Tomorrow's calls")} hint={L(locale, "اتصل بالمرضى وسجّل النتيجة", "Call patients and record the result")} count={toCall} />}
        </div>
      )}
      {isOwner && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Tile href="/dashboard/clinic-day" icon={<Stethoscope size={26} />} title={L(locale, "عيادة اليوم", "Clinic today")} hint={L(locale, "مرضى الفترة: علّم على كل مريض بعد الكشف", "This period's patients: tap each one when seen")} />
          <Tile href="/dashboard/calendar" icon={<CalendarRange size={26} />} title={L(locale, "حجوزات الأسبوع", "This week's bookings")} hint={L(locale, "فترات الأسبوع في كل الفروع ومرضى كل فترة", "The week's periods in every branch and each period's patients")} />
          <Tile href="/dashboard/schedule" icon={<CalendarDays size={26} />} title={L(locale, "مواعيد العمل", "Working hours")} hint={L(locale, "أيام وساعات العمل والإجازات", "Working days, hours and days off")} />
          <Tile href="/dashboard/money" icon={<TrendingUp size={26} />} title={L(locale, "الفلوس", "Money")} hint={L(locale, "الأرباح والإيرادات والمصاريف في مكان واحد", "Profit, revenue and expenses in one place")} />
          <Tile href="/dashboard/followup" icon={<UserRoundSearch size={26} />} title={L(locale, "مرضى لم يعودوا", "Patients to follow up")} hint={L(locale, "حان موعد عودتهم، أو جاؤوا مرة واحدة، أو انقطعوا", "Due back, came once, or stopped coming")} count={dueBack} />
        </div>
      )}
      {figs && (
        <Section title={L(locale, "أرقام العيادة", "Clinic figures")} actions={<Link href="/dashboard/money" className="btn btn-ghost btn-sm">{L(locale, "التفاصيل في «الفلوس»", "Details in Money")}</Link>}>
          <div className="grid gap-3 sm:grid-cols-2">
            <FigBlock locale={locale} title={L(locale, `هذا الشهر حتى اليوم (${figs.month.days} يوم)`, `This month so far (${figs.month.days} days)`)} cur={figs.month.cur} prev={figs.month.prev} vs={["نفس الأيام من الشهر الماضي", "the same days last month"]} />
            <FigBlock locale={locale} title={L(locale, "آخر 7 أيام", "Last 7 days")} cur={figs.week.cur} prev={figs.week.prev} vs={["الأيام السبعة قبلها", "the 7 days before"]} />
          </div>
          <div className="mt-3 rounded-2xl border border-line p-4">
            {figs.target > 0 ? (() => {
              const pct = Math.round((figs.month.cur.net / figs.target) * 100), left = figs.target - figs.month.cur.net;
              return (
                <>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-bold">{L(locale, "هدف دخل الشهر", "Month income target")}</p>
                    <p className="text-sm">{L(locale, `${money(figs.month.cur.net, locale)} من ${money(figs.target, locale)} · ${pct}%`, `${money(figs.month.cur.net, locale)} of ${money(figs.target, locale)} · ${pct}%`)}</p>
                  </div>
                  <div className="mt-2 h-3 rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, pct))} aria-label={L(locale, "التقدم نحو الهدف", "Progress to target")}>
                    <div className="h-3 rounded-full bg-crimson" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
                  </div>
                  <p className="mt-2 text-sm text-ink-soft">{left > 0
                    ? L(locale, `باقي ${money(left, locale)} في ${figs.daysLeft} يوم`, `${money(left, locale)} to go in ${figs.daysLeft} days`)
                    : L(locale, `وصلت إلى الهدف${left < 0 ? ` وزدت عليه ${money(-left, locale)}` : ""}`, `Target reached${left < 0 ? `, ${money(-left, locale)} above it` : ""}`)}</p>
                  <div className="mt-1"><MonthTargetForm amount={figs.target} /></div>
                </>
              );
            })() : <MonthTargetForm amount={0} />}
          </div>
          <p className="mt-2 text-xs text-muted">{L(locale, "صافي الدخل = المدفوعات المستلمة ناقص المبالغ المرتجعة. لا تظهر لبقية الفريق.", "Net income = payments received minus money returned. The rest of the team does not see this.")}</p>
        </Section>
      )}
      {lateReviews.length > 0 && (
        <Link href="/dashboard/transfers" className="flex items-center justify-between rounded-2xl border border-err/30 bg-err-soft p-4 font-semibold text-err">
          <span>{L(locale, `${lateReviews.length} إيصال تحويل لم يُراجَع منذ أكثر من ${c.transfer.reviewAlertMin} دقيقة من مواعيد التواصل`, `${lateReviews.length} transfer receipt(s) unreviewed for more than ${c.transfer.reviewAlertMin} minutes of contact hours`)}</span><span>←</span>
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
        <Section key={d} actions={v.perms.has("bookings.view") && list.length > 0 ? <a href={lp(locale, `/dashboard/day-sheet?date=${d}`)} className="btn btn-ghost btn-sm"><Printer size={15} aria-hidden />{L(locale, "اطبع كشف اليوم", "Print day sheet")}</a> : undefined} title={`${d === cairoDate() ? L(locale, "مواعيد اليوم", "Today") : d === addDays(cairoDate(), 1) ? L(locale, "مواعيد الغد", "Tomorrow") : L(locale, "أقرب يوم عمل", "Next working day")} — ${fmtShortDate(d, locale)}`}>
          <ul className="divide-y divide-line">
            {list.map((s) => {
              const br = c.branches.find((b) => b.id === s.branchId);
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span><b>{locale === "en" ? br?.nameEn : br?.nameAr}</b> · {br?.isOnline ? L(locale, "أونلاين — مواعيد مرنة", "Online — flexible") : whenLabel(locale, { isOnline: false }, s)}</span>
                  <span className="flex gap-2">
                    {occParts(s, { isOnline: !!br?.isOnline, releaseHours: c.policy.urgentReleaseHours }).map((x) => <Occ key={x.key} taken={occ ? x.taken : null} cap={x.cap} label={L(locale, ...occLabel(x.key) as [string, string])} />)}
                    {v.perms.has("bookings.view") && <Link className="btn btn-secondary btn-sm border-crimson text-crimson" href={`/dashboard/period/${s.id}`}>{L(locale, "عرض المرضى", "View patients")}</Link>}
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
