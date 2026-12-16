import { setRequestLocale } from "next-intl/server";
import { requirePatient } from "@/server/web/current";
import { portalData } from "@/server/services/portal";
import { DocumentUpload } from "@/components/account-extra";
import { fmtDateTime } from "@/server/lib/time";
import { L } from "@/lib/l";
import { FileText } from "lucide-react";

// prescriptions live with their visit (the Prescriptions page) and a transfer receipt with its booking: neither is listed here
const TYPES: Record<string, [string, string]> = { lab: ["تحليل", "Lab result"], scan: ["أشعة", "Scan"], other: ["ملف آخر", "Other file"] };

export default async function Documents({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const data = await portalData(v.user.id);
  const { profiles } = data;
  const docs = data.docs.filter(({ d }) => d.docType in TYPES);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "التحاليل والأشعة", "Lab results and scans")}</h1>
        <p className="mt-1 text-sm text-muted">{L(locale, "ارفع تحاليلك وأشعتك في أي وقت ليراها الطبيب قبل زيارتك. يراها الطبيب وفريقه المصرّح له فقط. الروشتات مكانها صفحة «الروشتات».", "Upload your lab results and scans at any time so the doctor sees them before your visit. Only the doctor and his authorised team see them. Prescriptions belong on the Prescriptions page.")}</p>
      </div>
      {profiles.length ? <DocumentUpload profiles={profiles.map((p) => ({ id: p.id, name: p.fullName }))} /> : <p className="text-muted">{L(locale, "أضف مريضًا أولًا من صفحة الإعدادات.", "Add a patient first from Settings.")}</p>}
      <ul className="space-y-2">
        {docs.map(({ d, f }) => (
          <li key={d.id}><a href={`/api/v1/me/files/${d.id}`} target="_blank" rel="noopener" className="card flex items-center justify-between gap-3 p-4 text-sm hover:border-crimson">
            <span><b>{TYPES[d.docType]?.[locale === "en" ? 1 : 0]}</b>{d.title && ` — ${d.title}`}<span className="block text-xs text-muted">{profiles.find((p) => p.id === d.patientId)?.fullName} · {fmtDateTime(d.createdAt, locale)} · {(f.size / 1024).toFixed(0)} KB</span></span>
            <FileText size={18} className="shrink-0 text-muted" aria-hidden />
          </a></li>
        ))}
        {!docs.length && <li className="text-muted">{L(locale, "لا توجد ملفات بعد.", "No documents yet.")}</li>}
      </ul>
    </div>
  );
}
