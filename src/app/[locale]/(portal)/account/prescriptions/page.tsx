import { setRequestLocale } from "next-intl/server";
import { FileText, AlertCircle } from "lucide-react";
import { requirePatient } from "@/server/web/current";
import { portalData } from "@/server/services/portal";
import { fmtDate } from "@/server/lib/time";
import { L } from "@/lib/l";

/** Prescriptions by visit; a visit with none is marked so the patient can ask the clinic for it. */
export default async function Prescriptions({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const d = await portalData(v.user.id);
  const en = locale === "en";
  const many = d.profiles.length > 1;
  const linked = new Set(d.visits.map((r) => r.b.id));
  const loose = d.docs.filter(({ d: doc }) => doc.docType === "prescription" && (!doc.bookingId || !linked.has(doc.bookingId)));
  const missing = d.visits.filter((r) => !d.prescriptionsOf(r.b.id).length).length;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "الروشتات", "Prescriptions")}</h1>
        {missing > 0 && <p className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-warn"><AlertCircle size={16} aria-hidden />{L(locale, `${missing} من زياراتك بلا روشتة مرفوعة.`, `${missing} of your visits have no prescription uploaded.`)}</p>}
      </div>
      <ul className="space-y-2">
        {d.visits.map((r) => {
          const rx = d.prescriptionsOf(r.b.id);
          return (
            <li key={r.b.id} className="card flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
              <span><b>{fmtDate(r.s.date, locale)}</b> · {en ? r.br.nameEn : r.br.nameAr}{many && ` · ${r.p.fullName}`}</span>
              <span className="flex flex-wrap gap-2">
                {rx.length ? rx.map(({ d: doc }, i) => (
                  <a key={doc.id} href={`/api/v1/me/files/${doc.id}`} target="_blank" rel="noopener" className="btn btn-secondary btn-sm"><FileText size={16} aria-hidden />{rx.length > 1 ? `${L(locale, "روشتة", "Prescription")} ${i + 1}` : L(locale, "عرض الروشتة", "Open")}</a>
                )) : <span className="inline-flex items-center gap-1 text-xs font-semibold text-warn"><AlertCircle size={14} aria-hidden />{L(locale, "لا توجد روشتة", "No prescription")}</span>}
              </span>
            </li>
          );
        })}
        {!d.visits.length && <li className="card p-6 text-center text-muted">{L(locale, "لا توجد زيارات بعد.", "No visits yet.")}</li>}
      </ul>
      {loose.length > 0 && (
        <section>
          <h2 className="mb-2 font-bold">{L(locale, "روشتات رفعتها بنفسك", "Prescriptions you uploaded")}</h2>
          <ul className="space-y-2">{loose.map(({ d: doc }) => (
            <li key={doc.id}><a href={`/api/v1/me/files/${doc.id}`} target="_blank" rel="noopener" className="card flex items-center justify-between gap-2 p-4 text-sm hover:border-crimson">
              <span>{doc.title || L(locale, "روشتة", "Prescription")}<span className="block text-xs text-muted">{fmtDate(doc.createdAt.toISOString().slice(0, 10), locale)}</span></span><FileText size={18} aria-hidden />
            </a></li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}
