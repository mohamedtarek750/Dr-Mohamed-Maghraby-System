import { setRequestLocale } from "next-intl/server";
import { requirePatient } from "@/server/web/current";
import { myProfiles } from "@/server/services/patients";
import { listDocuments } from "@/server/services/documents";
import { DocumentUpload } from "@/components/account-extra";
import { fmtDateTime } from "@/server/lib/time";
import { L } from "@/lib/l";

const TYPES: Record<string, [string, string]> = { prescription: ["روشتة", "Prescription"], lab: ["تحليل", "Lab result"], scan: ["أشعة", "Scan"], other: ["أخرى", "Other"], receipt: ["إيصال تحويل", "Transfer receipt"] };

export default async function Documents({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const profiles = await myProfiles(v.user.id);
  const docs = await listDocuments(profiles.map((p) => p.id));
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold">{L(locale, "ملفاتي الطبية", "My documents")}</h1>
        <p className="mt-1 text-sm text-muted">{L(locale, "ارفع الروشتات والتحاليل والأشعة في أي وقت. يراها الطبيب فقط.", "Upload prescriptions, lab results and scans at any time. Only the doctor can see them.")}</p>
      </div>
      {profiles.length ? <DocumentUpload profiles={profiles.map((p) => ({ id: p.id, name: p.fullName }))} /> : <p className="text-muted">{L(locale, "أضف مريضًا أولًا من صفحة المرضى.", "Add a patient first from the Patients page.")}</p>}
      <ul className="space-y-2">
        {docs.map(({ d, f }) => (
          <li key={d.id} className="card flex items-center justify-between gap-3 p-4 text-sm">
            <span><b>{TYPES[d.docType]?.[locale === "en" ? 1 : 0]}</b>{d.title && ` — ${d.title}`}<span className="block text-xs text-muted">{profiles.find((p) => p.id === d.patientId)?.fullName} · {fmtDateTime(d.createdAt, locale)} · {(f.size / 1024).toFixed(0)} KB</span></span>
          </li>
        ))}
        {!docs.length && <li className="text-muted">{L(locale, "لا توجد ملفات بعد.", "No documents yet.")}</li>}
      </ul>
    </div>
  );
}
