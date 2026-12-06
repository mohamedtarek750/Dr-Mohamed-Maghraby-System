import { setRequestLocale } from "next-intl/server";
import { whenLabel } from "@/lib/when";
import { Link } from "@/i18n/navigation";
import { requirePatient } from "@/server/web/current";
import { patientBookings } from "@/server/services/views";
import { displayStatus } from "@/server/services/bookings";
import { fmtDate, fmtTime12 } from "@/server/lib/time";
import { STATUS } from "@/lib/status";
import { L, money } from "@/lib/l";

export default async function MyBookings({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const rows = await patientBookings(v.user.id);
  const now = new Date();
  const upcoming = rows.filter((r) => r.s.endsAt > now && !["cancelled", "expired", "refunded"].includes(displayStatus(r.b, r.s.startsAt)));
  const past = rows.filter((r) => !upcoming.includes(r));
  const { formStates } = await import("@/server/services/visit-forms");
  const forms = await formStates(upcoming.map((r) => r.b.id));
  const Card = ({ r }: { r: (typeof rows)[number] }) => {
    const st = displayStatus(r.b, r.s.startsAt);
    return (
      <Link href={`/account/bookings/${r.b.id}`} className="card flex items-center justify-between gap-3 p-4 hover:border-crimson">
        <div>
          <p className="font-bold">{fmtDate(r.s.date, locale)}</p>
          <p className="text-sm text-ink-soft">{whenLabel(locale, r.br, r.s, r.b)} · {locale === "en" ? r.br.nameEn : r.br.nameAr}</p>
          <p className="mt-1 text-xs text-muted">{r.p.fullName} · {r.b.code} · {money(r.b.price, locale)}</p>
          {upcoming.includes(r) && r.s.startsAt > now && r.b.status === "confirmed" && forms.get(r.b.id)?.status !== "submitted" && (
            <p className="mt-1 text-xs font-semibold text-crimson">{L(locale, "• املأ استمارة الزيارة قبل موعدك", "• Fill in the visit form before your visit")}</p>
          )}
        </div>
        <span className={`chip ${STATUS[st]?.[2] ?? ""}`}>{STATUS[st]?.[locale === "en" ? 1 : 0] ?? st}</span>
      </Link>
    );
  };
  return (
    <div className="space-y-8">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h1 className="text-xl font-bold">{L(locale, "الحجوزات القادمة", "Upcoming")}</h1>
          <Link href="/book" className="btn btn-primary btn-sm">{L(locale, "حجز جديد", "New booking")}</Link>
        </div>
        <div className="space-y-2">{upcoming.length ? upcoming.map((r) => <Card key={r.b.id} r={r} />) : <p className="text-muted">{L(locale, "لا توجد حجوزات قادمة.", "No upcoming bookings.")}</p>}</div>
      </section>
      {past.length > 0 && (
        <section>
          <h2 className="mb-3 text-xl font-bold">{L(locale, "السابقة", "Past")}</h2>
          <div className="space-y-2">{past.map((r) => <Card key={r.b.id} r={r} />)}</div>
        </section>
      )}
    </div>
  );
}
