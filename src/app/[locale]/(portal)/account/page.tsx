import { setRequestLocale } from "next-intl/server";
import { CalendarPlus, ClipboardList, Pill } from "lucide-react";
import { whenLabel } from "@/lib/when";
import { Link } from "@/i18n/navigation";
import { requirePatient } from "@/server/web/current";
import { portalData, type PortalRow } from "@/server/services/portal";
import { displayStatus } from "@/server/services/bookings";
import { fmtDate, fmtDayMonthYear } from "@/server/lib/time";
import { STATUS } from "@/lib/status";
import { L, money } from "@/lib/l";

/** The patient's home: what needs doing, the next visit, and a short history. */
export default async function AccountHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const d = await portalData(v.user.id);
  const en = locale === "en";
  const many = d.profiles.length > 1;
  const Booking = ({ r }: { r: PortalRow }) => {
    const st = displayStatus(r.b, r.s.startsAt);
    return (
      <Link href={`/account/bookings/${r.b.id}`} className="card flex items-center justify-between gap-3 p-4 hover:border-crimson">
        <div className="min-w-0">
          <p className="font-bold">{fmtDate(r.s.date, locale)}</p>
          <p className="text-sm text-ink-soft">{whenLabel(locale, r.br, r.s, r.b)} · {en ? r.br.nameEn : r.br.nameAr}</p>
          <p className="mt-1 text-xs text-muted">{many && `${r.p.fullName} · `}{r.b.code} · {money(r.b.price, locale)}</p>
        </div>
        <span className={`chip shrink-0 ${STATUS[st]?.[2] ?? ""}`}>{STATUS[st]?.[en ? 1 : 0] ?? st}</span>
      </Link>
    );
  };
  const stat = (label: string, value: string) => (
    <div className="card p-4"><p className="text-xs text-muted">{label}</p><p className="mt-1 text-lg font-bold">{value}</p></div>
  );
  const meds = d.profiles.filter((p) => p.medications);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{L(locale, "مرحبًا، ", "Hello, ")}{v.user.name || v.user.email}</h1>

      {d.pendingForms.length > 0 && (
        <section className="card space-y-3 border-crimson/30 bg-blush/40 p-5" aria-labelledby="todo">
          <h2 id="todo" className="flex items-center gap-2 font-bold"><ClipboardList size={20} className="text-crimson" aria-hidden />{L(locale, "استمارات تنتظرك", "Forms waiting for you")}</h2>
          <p className="text-sm text-ink-soft">{L(locale, "املأ الاستمارة قبل موعدك ليطّلع عليها الطبيب.", "Fill in the form before your visit so the doctor can read it.")}</p>
          <ul className="space-y-2">
            {d.pendingForms.map((r) => (
              <li key={r.b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 text-sm">
                <span>{fmtDate(r.s.date, locale)} · {en ? r.br.nameEn : r.br.nameAr}{many && ` · ${r.p.fullName}`}</span>
                <Link href={`/account/bookings/${r.b.id}/form`} className="btn btn-primary btn-sm">{L(locale, "املأ الاستمارة", "Fill in the form")}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="next">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="next" className="text-lg font-bold">{L(locale, "موعدك القادم", "Your next visit")}</h2>
          {d.next && <Link href="/book" className="btn btn-secondary btn-sm">{L(locale, "حجز جديد", "New booking")}</Link>}
        </div>
        {d.next ? (
          <div className="space-y-2">{d.upcoming.map((r) => <Booking key={r.b.id} r={r} />)}</div>
        ) : (
          <div className="card flex flex-col items-center gap-3 p-6 text-center">
            <p className="text-ink-soft">{L(locale, "لا يوجد لديك موعد قادم.", "You have no upcoming visit.")}</p>
            <Link href="/book" className="btn btn-primary"><CalendarPlus size={18} aria-hidden />{L(locale, "احجز موعدك القادم", "Book your next visit")}</Link>
          </div>
        )}
      </section>

      <section aria-labelledby="summary">
        <h2 id="summary" className="mb-3 text-lg font-bold">{L(locale, "ملخص زياراتك", "Your visits")}</h2>
        <div className="grid grid-cols-3 gap-2">
          {stat(L(locale, "عدد الزيارات", "Visits"), String(d.visits.length))}
          {stat(L(locale, "أول زيارة", "First visit"), d.first ? fmtDayMonthYear(d.first.s.date, locale) : "—")}
          {stat(L(locale, "آخر زيارة", "Last visit"), d.last ? fmtDayMonthYear(d.last.s.date, locale) : "—")}
        </div>
        {d.visits.length > 0 && <Link href="/account/visits" className="mt-2 inline-block text-sm font-semibold text-crimson">{L(locale, "كل الزيارات ←", "All visits →")}</Link>}
      </section>

      <section className="card space-y-2 p-5" aria-labelledby="meds">
        <div className="flex items-center justify-between gap-2">
          <h2 id="meds" className="flex items-center gap-2 font-bold"><Pill size={18} className="text-crimson" aria-hidden />{L(locale, "أدويتك الحالية", "Your current medicines")}</h2>
          <Link href="/account/settings#patients" className="btn btn-secondary btn-sm">{meds.length ? L(locale, "تعديل", "Edit") : L(locale, "إضافة", "Add")}</Link>
        </div>
        {meds.length ? meds.map((p) => (
          <div key={p.id} className="text-sm">{many && <p className="font-semibold">{p.fullName}</p>}<p className="whitespace-pre-wrap text-ink-soft">{p.medications}</p></div>
        )) : <p className="text-sm text-muted">{L(locale, "اكتب الأدوية التي تتناولها الآن ليطّلع عليها الطبيب.", "List the medicines you take now so the doctor can see them.")}</p>}
      </section>
    </div>
  );
}
