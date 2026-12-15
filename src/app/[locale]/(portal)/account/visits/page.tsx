import { setRequestLocale } from "next-intl/server";
import { FileText, AlertCircle } from "lucide-react";
import { whenLabel } from "@/lib/when";
import { Link } from "@/i18n/navigation";
import { requirePatient } from "@/server/web/current";
import { portalData, attended } from "@/server/services/portal";
import { displayStatus } from "@/server/services/bookings";
import { fmtDate } from "@/server/lib/time";
import { STATUS } from "@/lib/status";
import { L } from "@/lib/l";
import { ProgressRate } from "@/components/portal";
import { VisitRxUpload } from "@/components/account-extra";

/** Every visit that took place, newest first, with the patient's own progress rating and the prescription of each. */
export default async function Visits({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const d = await portalData(v.user.id);
  const en = locale === "en";
  const many = d.profiles.length > 1;
  const now = new Date();
  const other = d.rows.filter((r) => !attended(r, now) && !d.upcoming.includes(r));
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "زياراتي", "My visits")}</h1>
        <p className="mt-1 text-sm text-muted">{L(locale, `${d.visits.length} زيارة حتى الآن.`, `${d.visits.length} visits so far.`)}</p>
      </div>
      <ul className="space-y-3">
        {d.visits.map((r, i) => {
          const rx = d.prescriptionsOf(r.b.id);
          const n = d.visits.length - i;
          return (
            <li key={r.b.id} className="card space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <Link href={`/account/bookings/${r.b.id}`} className="min-w-0 hover:text-crimson">
                  <p className="font-bold">{L(locale, `الزيارة ${n}`, `Visit ${n}`)} · {fmtDate(r.s.date, locale)}</p>
                  <p className="text-sm text-ink-soft">{whenLabel(locale, r.br, r.s, r.b)} · {en ? r.br.nameEn : r.br.nameAr}{many && ` · ${r.p.fullName}`}</p>
                </Link>
                <span className="chip bg-paper text-ink-soft">{d.follow.has(r.b.id) ? L(locale, "متابعة", "Follow-up") : L(locale, "كشف أول", "First visit")}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {d.follow.has(r.b.id) && <ProgressRate bookingId={r.b.id} rating={r.b.progressRating} note={r.b.progressNote} />}
                {rx.length ? rx.map(({ d: doc }) => (
                  <a key={doc.id} href={`/api/v1/me/files/${doc.id}`} target="_blank" rel="noopener" className="btn btn-secondary btn-sm"><FileText size={16} aria-hidden />{L(locale, "الروشتة", "Prescription")}</a>
                )) : <span className="inline-flex items-center gap-1 text-xs font-semibold text-warn"><AlertCircle size={14} aria-hidden />{L(locale, "لا توجد روشتة لهذه الزيارة", "No prescription for this visit")}</span>}
                <VisitRxUpload bookingId={r.b.id} patientId={r.p.id} more={rx.length > 0} />
              </div>
            </li>
          );
        })}
        {!d.visits.length && <li className="card p-6 text-center text-muted">{L(locale, "لم تتم أي زيارة بعد.", "No visits yet.")}</li>}
      </ul>
      {other.length > 0 && (
        <details className="card p-4">
          <summary className="cursor-pointer font-semibold">{L(locale, `حجوزات أخرى سابقة (${other.length})`, `Other past bookings (${other.length})`)}</summary>
          <ul className="mt-3 space-y-2">
            {other.map((r) => {
              const st = displayStatus(r.b, r.s.startsAt);
              return (
                <li key={r.b.id}><Link href={`/account/bookings/${r.b.id}`} className="flex items-center justify-between gap-2 rounded-xl bg-paper p-3 text-sm">
                  <span>{fmtDate(r.s.date, locale)} · {en ? r.br.nameEn : r.br.nameAr}{many && ` · ${r.p.fullName}`}</span>
                  <span className={`chip ${STATUS[st]?.[2] ?? ""}`}>{r.b.noShowAt ? L(locale, "لم تحضر", "Missed") : STATUS[st]?.[en ? 1 : 0] ?? st}</span>
                </Link></li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
