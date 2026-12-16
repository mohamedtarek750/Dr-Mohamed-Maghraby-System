import { setRequestLocale } from "next-intl/server";
import { CalendarPlus, ClipboardList } from "lucide-react";
import { whenLabel } from "@/lib/when";
import { Link } from "@/i18n/navigation";
import { requirePatient } from "@/server/web/current";
import { portalData, type PortalRow } from "@/server/services/portal";
import { displayStatus } from "@/server/services/bookings";
import { fmtDate, fmtDayMonthYear } from "@/server/lib/time";
import { STATUS } from "@/lib/status";
import { L, money } from "@/lib/l";
import { env } from "@/server/lib/env";
import { getClinic } from "@/server/services/clinic";
import { PatientCard, ProgressChart, VisitChecklist } from "@/components/portal-home";

/** The patient's home: what needs doing, the next visit, and a short history. */
export default async function AccountHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const d = await portalData(v.user.id);
  const en = locale === "en";
  const many = d.profiles.length > 1;
  const c = await getClinic();
  // the next confirmed visit gets a "get ready" list; its form then leaves the "forms waiting" box
  const ready = d.upcoming.find((r) => r.b.status === "confirmed" && r.s.startsAt > new Date()) ?? null;
  const forms = d.pendingForms.filter((r) => r.b.id !== ready?.b.id);
  // the code on the card opens the patient's file in the staff dashboard (staff sign-in needed); it holds the file number only
  const staffBase = process.env.STAFF_HOST?.trim() ? `https://${process.env.STAFF_HOST.trim()}` : env.appUrl();
  const QR = (await import("qrcode")).default;
  const cards = await Promise.all(d.cardHolders.map(async (p) => ({ p, qr: await QR.toDataURL(`${staffBase}/dashboard/patients?q=P-${String(p.fileNo).padStart(5, "0")}`, { margin: 0, width: 224, errorCorrectionLevel: "M" }) })));
  const charts = d.profiles.map((p) => ({ p, points: d.progressOf(p.id) })).filter((x) => x.points.length >= 2);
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
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{L(locale, "مرحبًا، ", "Hello, ")}{v.user.name || v.user.email}</h1>

      {ready && <VisitChecklist locale={locale} r={ready} formSent={d.formSent?.get(ready.b.id) ?? null} followUp={d.follow.has(ready.b.id)} mapUrl={ready.br.mapUrl} link={ready.b.meetingLink || ready.s.meetingLink} />}

      {forms.length > 0 && (
        <section className="card space-y-3 border-crimson/30 bg-blush/40 p-5" aria-labelledby="todo">
          <h2 id="todo" className="flex items-center gap-2 font-bold"><ClipboardList size={20} className="text-crimson" aria-hidden />{L(locale, "استمارات تنتظرك", "Forms waiting for you")}</h2>
          <p className="text-sm text-ink-soft">{L(locale, "املأ الاستمارة قبل موعدك ليطّلع عليها الطبيب.", "Fill in the form before your visit so the doctor can read it.")}</p>
          <ul className="space-y-2">
            {forms.map((r) => (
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
          {d.next && <Link href="/account/book" className="btn btn-secondary btn-sm">{L(locale, "حجز جديد", "New booking")}</Link>}
        </div>
        {d.next ? (
          <div className="space-y-2">{d.upcoming.map((r) => <Booking key={r.b.id} r={r} />)}</div>
        ) : (
          <div className="card flex flex-col items-center gap-3 p-6 text-center">
            <p className="text-ink-soft">{L(locale, "لا يوجد لديك موعد قادم.", "You have no upcoming visit.")}</p>
            <Link href="/account/book" className="btn btn-primary"><CalendarPlus size={18} aria-hidden />{L(locale, "احجز موعدك القادم", "Book your next visit")}</Link>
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
        {charts.length > 0 && <div className="mt-4 space-y-3">{charts.map(({ p, points }) => <ProgressChart key={p.id} locale={locale} points={points} name={many ? p.fullName : undefined} />)}</div>}
      </section>

      {cards.length > 0 && (
        <section aria-labelledby="card">
          <h2 id="card" className="mb-3 text-lg font-bold">{L(locale, cards.length > 1 ? "بطاقات المرضى" : "بطاقتك", cards.length > 1 ? "Patient cards" : "Your card")}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {cards.map(({ p, qr }) => <PatientCard key={p.id} locale={locale} name={p.fullName} no={p.fileNo} qr={qr} doctor={en ? c.identity.doctorEn : c.identity.doctorAr} />)}
          </div>
          <p className="mt-2 text-xs text-muted">{L(locale, "البطاقة تحمل اسمك ورقم ملفك لتجدهما عند الحاجة. استخدامها اختياري، وزيارتك تتم بدونها.", "The card carries your name and file number for when you need them. Using it is optional; your visit goes ahead without it.")}</p>
        </section>
      )}

    </div>
  );
}
