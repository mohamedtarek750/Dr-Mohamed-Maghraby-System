import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { formFor } from "@/server/services/visit-forms";
import { isServiceError } from "@/server/lib/errors";
import { fmtDate } from "@/server/lib/time";
import { VisitForm } from "@/components/visit-form";
import { L, } from "@/lib/l";

export default async function StaffVisitFormPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, "forms.fill");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const f = await formFor({ kind: "staff", id: v.user.id, perms: v.perms as Set<string> }, id).catch((e) => { if (isServiceError(e)) notFound(); throw e; });
  const back = `/dashboard/bookings/${id}`;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={back} className="text-sm text-crimson">← {L(locale, "الحجز", "Booking")} {f.booking.code}</Link>
      <VisitForm bookingId={id} kind={f.kind} initial={f.answers} submitted={f.saved?.status === "submitted"} mode="staff" backHref={back}
        header={<p className="mt-1 text-sm text-muted">{f.patient.name} · {fmtDate(f.booking.date, locale)}{f.lastVisit && <> · {L(locale, "آخر زيارة:", "Last visit:")} {fmtDate(f.lastVisit, locale)}</>}</p>} />
    </div>
  );
}
