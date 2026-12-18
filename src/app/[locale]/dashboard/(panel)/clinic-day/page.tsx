import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { clinicDay } from "@/server/services/staff-views";
import { addDays, cairoDate, fmtShortDate } from "@/server/lib/time";
import { ClinicDay } from "@/components/dash/clinic-day";
import { getSetting } from "@/server/services/settings";
import { L, lp } from "@/lib/l";
import { Printer } from "lucide-react";
import { myNotesForVisits } from "@/server/services/visit-notes";

export default async function ClinicDayPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ date?: string; period?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, ["visits.mark_seen", "bookings.view"]);
  const sp = await searchParams;
  const today = cairoDate();
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const periods = await clinicDay(date);
  const rules = await getSetting("clinicRules");
  // the signed-in person's own private notes (this visit and the patient's visit before); null for anyone else
  const notes = await myNotesForVisits({ id: v.user.id, perms: v.perms }, periods.flatMap((p) => p.patients.map((x) => ({ id: x.id, patientId: x.patientId }))), date);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{date === today ? L(locale, "عيادة اليوم", "Clinic today") : L(locale, "العيادة", "Clinic day")} <span className="text-base font-normal text-muted">· {fmtShortDate(date, locale)}</span></h1>
        <div className="flex flex-wrap gap-1">
          <Link className="btn btn-secondary btn-sm" href={`/dashboard/clinic-day?date=${addDays(date, -1)}`}>{L(locale, "اليوم السابق", "Previous day")}</Link>
          {date !== today && <Link className="btn btn-secondary btn-sm" href="/dashboard/clinic-day">{L(locale, "اليوم", "Today")}</Link>}
          <Link className="btn btn-secondary btn-sm" href={`/dashboard/clinic-day?date=${addDays(date, 1)}`}>{L(locale, "اليوم التالي", "Next day")}</Link>
          <a className="btn btn-secondary btn-sm" href={lp(locale, `/dashboard/day-sheet?date=${date}`)}><Printer size={15} aria-hidden />{L(locale, "اطبع كشف اليوم", "Print day sheet")}</a>
        </div>
      </div>
      <ClinicDay key={date} periods={periods} isToday={date === today} canMark={rules.markAttendance && v.perms.has("visits.mark_seen") && date <= today}
        canOpenFile={v.perms.has("patients.view")} canReadForms={v.perms.has("forms.view")} initial={sp.period} forms={rules.visitForms} notes={notes} />
    </div>
  );
}
