import { whenLabel } from "@/lib/when";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { overview } from "@/server/services/admin";
import { getClinic } from "@/server/services/clinic";
import { cairoDate, fmtShortDate, fmtTime12 } from "@/server/lib/time";
import { Occ, Section, ActionButton } from "@/components/dash/kit";
import { resolveAlertAction } from "@/app/actions/staff";
import { L } from "@/lib/l";
import { Alert } from "@/components/ui/form";

export default async function Overview({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ denied?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale);
  const sp = await searchParams;
  const c = await getClinic();
  const o = await overview(cairoDate());
  const occ = v.perms.has("bookings.view_occupancy");
  const byDay = new Map<string, typeof o.sessions>();
  for (const s of o.sessions) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);
  return (
    <div className="space-y-4">
      {sp.denied && <Alert>{L(locale, "ليست لديك صلاحية لفتح هذه الصفحة.", "You do not have permission to open that page.")}</Alert>}
      <h1 className="text-2xl font-bold">{L(locale, "نظرة عامة", "Overview")}</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        {v.perms.has("bookings.confirm_transfer") && <Link href="/dashboard/transfers" className="card p-4 hover:border-crimson"><p className="text-sm text-muted">{L(locale, "في انتظار التحويل", "Waiting for transfer")}</p><p className="text-3xl font-bold">{o.awaiting}</p></Link>}
        {v.perms.has("payments.refund") && <Link href="/dashboard/refunds" className="card p-4 hover:border-crimson"><p className="text-sm text-muted">{L(locale, "استرداد ينتظر الموافقة", "Refunds waiting")}</p><p className="text-3xl font-bold">{o.refundsPending}</p></Link>}
      </div>
      {v.perms.has("bookings.set_meeting_link") && o.onlineToSchedule.length > 0 && (
        <Section title={L(locale, `استشارات أونلاين تحتاج تحديد موعد (${o.onlineToSchedule.length})`, `Online consultations waiting for a time (${o.onlineToSchedule.length})`)}>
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
        <Section key={d} title={`${d === cairoDate() ? L(locale, "اليوم", "Today") : L(locale, "غدًا", "Tomorrow")} — ${fmtShortDate(d, locale)}`}>
          <ul className="divide-y divide-line">
            {list.map((s) => {
              const br = c.branches.find((b) => b.id === s.branchId);
              return (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span><b>{locale === "en" ? br?.nameEn : br?.nameAr}</b> · {br?.isOnline ? L(locale, "أونلاين — مواعيد مرنة", "Online — flexible") : whenLabel(locale, { isOnline: false }, s)}</span>
                  <span className="flex gap-2">
                    <Occ taken={occ ? s.takenRegular : null} cap={s.capacityRegular} label={L(locale, "عادي", "Regular")} />
                    {s.capacityUrgent > 0 && <Occ taken={occ ? s.takenUrgent : null} cap={s.capacityUrgent} label={L(locale, "مستعجل", "Urgent")} />}
                    {v.perms.has("bookings.view") && <Link className="btn btn-ghost btn-sm" href={`/dashboard/bookings?session=${s.id}`}>{L(locale, "المرضى", "Patients")}</Link>}
                  </span>
                </li>
              );
            })}
            {!list.length && <li className="py-2 text-muted">{L(locale, "لا توجد فترات.", "No periods.")}</li>}
          </ul>
        </Section>
      ))}
    </div>
  );
}
