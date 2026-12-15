import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requirePatient } from "@/server/web/current";
import { formFor } from "@/server/services/visit-forms";
import { isServiceError } from "@/server/lib/errors";
import { fmtDate } from "@/server/lib/time";
import { VisitForm } from "@/components/visit-form";
import { VisitFormAnswers } from "@/components/visit-form-answers";
import { L } from "@/lib/l";
import type { FormKind } from "@/lib/visit-forms";

export default async function VisitFormPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  if (!(await (await import("@/server/services/settings")).getSetting("clinicRules")).visitForms) notFound(); // the doctor went back to paper forms
  const f = await formFor({ kind: "patient", userId: v.user.id }, id).catch((e) => { if (isServiceError(e)) notFound(); throw e; });
  const back = `/account/bookings/${id}`;
  const header = (
    <p className="mt-1 text-sm text-muted">{f.patient.name} · {fmtDate(f.booking.date, locale)}{f.lastVisit && <> · {L(locale, "آخر زيارة:", "Last visit:")} {fmtDate(f.lastVisit, locale)}</>}</p>
  );
  if (!f.editable) return (
    <div className="space-y-4">
      <Link href={back} className="text-sm text-crimson">← {L(locale, "الحجز", "Booking")}</Link>
      <div className="card p-5">
        <h1 className="text-xl font-bold">{L(locale, "استمارة الزيارة", "Visit form")}</h1>{header}
        {f.saved ? <div className="mt-4"><VisitFormAnswers kind={f.kind as FormKind} answers={f.answers} locale={locale} /></div>
          : <p className="mt-3 text-sm text-muted">{L(locale, "لم تعد الاستمارة متاحة لهذا الموعد.", "The form is no longer open for this appointment.")}</p>}
      </div>
    </div>
  );
  return (
    <div className="space-y-4">
      <Link href={back} className="text-sm text-crimson">← {L(locale, "الحجز", "Booking")}</Link>
      <VisitForm bookingId={id} kind={f.kind} initial={f.answers} submitted={f.saved?.status === "submitted"} mode="patient" backHref={back} header={header} />
    </div>
  );
}
