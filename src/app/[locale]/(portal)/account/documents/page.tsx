import { setRequestLocale } from "next-intl/server";
import { requirePatient } from "@/server/web/current";
import { portalData } from "@/server/services/portal";
import { DocumentUpload } from "@/components/account-extra";
import { fmtDate, fmtDateTime } from "@/server/lib/time";
import { L } from "@/lib/l";
import { Download, FileText } from "lucide-react";

const TYPES: Record<string, [string, string]> = { prescription: ["روشتة", "Prescription"], lab: ["تحليل", "Lab result"], scan: ["أشعة", "Scan"], other: ["أخرى", "Other"], receipt: ["إيصال تحويل", "Transfer receipt"] };

export default async function Documents({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const data = await portalData(v.user.id);
  const { profiles, docs } = data;
  const en = locale === "en";
  const visits = data.visits.map((r) => ({ id: r.b.id, patientId: r.p.id, label: `${fmtDate(r.s.date, locale)} · ${en ? r.br.nameEn : r.br.nameAr}` }));
  const visitOf = (bookingId: string | null) => { const r = bookingId ? data.rows.find((x) => x.b.id === bookingId) : null; return r ? `${L(locale, "زيارة", "Visit of")} ${fmtDate(r.s.date, locale)}` : null; };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{L(locale, "ملفاتي الطبية", "My documents")}</h1>
          <p className="mt-1 text-sm text-muted">{L(locale, "ارفع الروشتات والتحاليل والأشعة في أي وقت. الروشتة تُحفظ مع زيارتها. يراها الطبيب وفريقه المصرّح له فقط.", "Upload prescriptions, lab results and scans at any time. A prescription is kept with its visit. Only the doctor and his authorised team see them.")}</p>
        </div>
        {docs.length > 0 && <a href="/api/v1/me/files" className="btn btn-secondary btn-sm"><Download size={16} aria-hidden />{L(locale, "تنزيل كل الملفات", "Download all files")}</a>}
      </div>
      {profiles.length ? <DocumentUpload profiles={profiles.map((p) => ({ id: p.id, name: p.fullName }))} visits={visits} /> : <p className="text-muted">{L(locale, "أضف مريضًا أولًا من صفحة المرضى.", "Add a patient first from the Patients page.")}</p>}
      <ul className="space-y-2">
        {docs.map(({ d, f }) => (
          <li key={d.id}><a href={`/api/v1/me/files/${d.id}`} target="_blank" rel="noopener" className="card flex items-center justify-between gap-3 p-4 text-sm hover:border-crimson">
            <span><b>{TYPES[d.docType]?.[locale === "en" ? 1 : 0]}</b>{d.title && ` — ${d.title}`}<span className="block text-xs text-muted">{profiles.find((p) => p.id === d.patientId)?.fullName} · {visitOf(d.bookingId) ? `${visitOf(d.bookingId)} · ` : ""}{fmtDateTime(d.createdAt, locale)} · {(f.size / 1024).toFixed(0)} KB</span></span>
            <FileText size={18} className="shrink-0 text-muted" aria-hidden />
          </a></li>
        ))}
        {!docs.length && <li className="text-muted">{L(locale, "لا توجد ملفات بعد.", "No documents yet.")}</li>}
      </ul>
    </div>
  );
}
