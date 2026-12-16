import { shownAge } from "@/lib/age";
import { whenLabel } from "@/lib/when";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { patientFile } from "@/server/services/staff-views";
import { displayStatus, transferStrikes } from "@/server/services/bookings";
import { getSetting } from "@/server/services/settings";
import { db } from "@/server/db";
import { audit } from "@/server/lib/audit";
import { fmtDate, fmtDateTime, fmtTime12 } from "@/server/lib/time";
import { STATUS, methodName } from "@/lib/status";
import { Section, ActionButton } from "@/components/dash/kit";
import { DocViewerButton } from "@/components/dash/booking-actions";
import { PatientEdit, StaffDocUpload, FixEmail } from "@/components/dash/patient-tools";
import { blockPatientAction, deleteDocumentAction, deletePatientAction, resetTransferStrikesAction } from "@/app/actions/staff";
import { L, money, fileNo } from "@/lib/l";
import { countryName } from "@/lib/countries";
import { formsOfPatient } from "@/server/services/visit-forms";
import { VisitFormAnswers } from "@/components/visit-form-answers";
import type { FormKind } from "@/lib/visit-forms";
import { myNotesForPatient } from "@/server/services/visit-notes";
import { Lock } from "lucide-react";

/** The newest few items, and the rest behind «عرض الباقي». */
function Clip({ items, show, locale, className = "space-y-2 text-sm" }: { items: React.ReactNode[]; show: number; locale: string; className?: string }) {
  if (!items.length) return <p className="text-sm text-muted">—</p>;
  return (
    <>
      <ul className={className}>{items.slice(0, show)}</ul>
      {items.length > show && (
        <details className="group mt-2">
          <summary className="cursor-pointer list-none text-sm font-semibold text-crimson">
            <span className="group-open:hidden">{L(locale, `عرض الباقي (${items.length - show})`, `Show the rest (${items.length - show})`)}</span>
            <span className="hidden group-open:inline">{L(locale, "إخفاء", "Hide")}</span>
          </summary>
          <ul className={`${className} mt-2`}>{items.slice(show)}</ul>
        </details>
      )}
    </>
  );
}

const TYPES: Record<string, [string, string]> = { prescription: ["روشتة", "Prescription"], lab: ["تحليل", "Lab result"], scan: ["أشعة", "Scan"], other: ["أخرى", "Other"], passport: ["جواز السفر", "Passport"], receipt: ["إيصال", "Receipt"] };

export default async function PatientPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, "patients.view");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const f = await patientFile(id);
  if (!f) notFound();
  await audit(v.user.id, "patient.file_opened", "patient", id);
  const strikes = f.account ? await transferStrikes(db, f.account.id) : 0;
  const strikeLimit = (await getSetting("transfer")).strikeLimit;
  const has = (x: string) => v.perms.has(x as never);
  const forms = has("forms.view") ? await formsOfPatient(f.p.id) : [];
  const docs = f.docs.filter(({ d }) => d.docType !== "receipt" || has("payments.view_receipts"));
  const myNotes = await myNotesForPatient({ id: v.user.id, perms: v.perms }, f.p.id); // the viewer's own private notes only
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{f.p.fullName} <span className="font-mono text-base font-semibold text-muted" dir="ltr">{fileNo(f.p.fileNo)}</span></h1>
        <p className="text-ink-soft">{shownAge(f.p) != null && `${shownAge(f.p)} ${L(locale, "سنة", "yrs")}`}{has("patients.view_contact") && <> · <span dir="ltr">{f.p.phone}</span>{f.account && ` · ${f.account.email}`}</>}</p>
        {f.account?.blocked && <p className="chip mt-2 bg-err-soft text-err">{L(locale, "محظور من الحجز الأونلاين", "Blocked from online booking")}</p>}
      </div>

      {(() => {
        const now = new Date();
        const done = f.bookings.filter(({ b, s }) => b.status === "confirmed" && s.startsAt <= now && !b.noShowAt);
        const n = (t: string) => done.filter(({ b }) => b.visitType === t).length;
        const online = done.filter(({ br }) => br.isOnline);
        const nat = f.bookings.find(({ b }) => b.nationality)?.b.nationality;
        const passport = f.docs.find(({ d }) => d.docType === "passport")?.d ?? (f.bookings.find(({ b }) => b.passportDocId)?.b.passportDocId ? { id: f.bookings.find(({ b }) => b.passportDocId)!.b.passportDocId! } : null);
        const canSeePassport = has("documents.view") || has("payments.view_receipts");
        return (
          <Section title={L(locale, "ملخص الملف", "File summary")}>
            <ul className="space-y-1 text-sm">
              <li>{L(locale, "الجنسية:", "Nationality:")} <b>{nat ? countryName(nat, locale) : "—"}</b>{passport && (canSeePassport ? <span className="ms-2 inline-block"><DocViewerButton documentId={passport.id} label={L(locale, "عرض الجواز", "View passport")} /></span> : <span className="chip ms-2 bg-ok-soft text-ok">{L(locale, "الجواز مرفوع", "Passport on file")}</span>)}</li>
              <li>{L(locale, "الزيارات التي حضرها:", "Visits attended:")} <b>{done.length}</b> — {L(locale, `${n("regular")} عادي، ${n("urgent")} مستعجل، ${n("emergency")} طوارئ`, `${n("regular")} regular, ${n("urgent")} urgent, ${n("emergency")} emergency`)}{online.length > 0 && L(locale, `، منها ${online.length} أونلاين`, `, ${online.length} online`)}</li>
              {has("forms.view") && f.p.medications && <li>{L(locale, "أدويته الحالية:", "Current medicines:")} <span className="whitespace-pre-wrap text-ink-soft">{f.p.medications}</span></li>}
              {online.map(({ b, s }) => <li key={b.id} className="text-ink-soft">• {L(locale, "أونلاين", "Online")} {fmtDate(s.date, locale)} · {b.visitType === "urgent" ? L(locale, "مستعجل", "Urgent") : b.visitType === "emergency" ? L(locale, "طوارئ", "Emergency") : L(locale, "عادي", "Regular")} · {L(locale, "من", "from")} <b>{b.residenceCountry ? countryName(b.residenceCountry, locale) : "—"}</b></li>)}
            </ul>
          </Section>
        );
      })()}

      {myNotes.length > 0 && (
        <Section title={L(locale, "ملاحظاتي الخاصة", "My private notes")}>
          <p className="mb-2 flex items-start gap-1 text-xs text-muted"><Lock size={12} className="mt-0.5 shrink-0" aria-hidden />{L(locale, "لا يراها أحد غيرك: لا المريض ولا أي أحد من فريق العيادة. تُكتب من شاشة «عيادة اليوم».", "Only you see these: not the patient and nobody on the clinic team. They are written on the clinic-day screen.")}</p>
          <Clip locale={locale} show={3} items={myNotes.map((n) => (
            <li key={n.bookingId}>
              <span className="text-xs text-muted">{fmtDate(n.date, locale)}</span>
              <span className="block whitespace-pre-wrap">{n.text ?? L(locale, "تعذّر فتح هذه الملاحظة.", "This note could not be opened.")}</span>
            </li>
          ))} />
        </Section>
      )}

      <Section title={L(locale, "المواعيد", "Appointments")}>
        <Clip locale={locale} show={2} className="divide-y divide-line text-sm" items={f.bookings.map(({ b, s, br }) => {
          const st = displayStatus(b, s.startsAt);
          return (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><Link href={`/dashboard/bookings/${b.id}`} className="font-semibold text-crimson">{fmtDate(s.date, locale)}</Link> · {whenLabel(locale, br, s, b)} · {locale === "en" ? br.nameEn : br.nameAr} · {b.visitType === "emergency" ? L(locale, "طوارئ", "Emergency") : b.visitType === "urgent" ? L(locale, "مستعجل", "Urgent") : L(locale, "عادي", "Regular")}</span>
              <span className={`chip ${STATUS[st]?.[2]}`}>{STATUS[st]?.[locale === "en" ? 1 : 0]}</span>
            </li>
          );
        })} />
      </Section>

      {has("forms.view") && (
          <Section title={L(locale, "استمارات الزيارات", "Visit forms")}>
            <div className="space-y-2">
              {forms.map(({ f: x, date }, i) => (
                <details key={x.id} open={i === 0} className="rounded-xl border border-line p-3">
                  <summary className="cursor-pointer text-sm font-semibold">
                    {fmtDate(date, locale)} · {x.kind === "followup" ? L(locale, "متابعة", "Follow-up") : L(locale, "بيانات وتاريخ مرضي", "Medical history")}
                    {x.status !== "submitted" && <span className="chip ms-2 bg-warn-soft text-warn">{L(locale, "لم تُرسَل", "Not sent")}</span>}
                    {x.flagged && <span className="chip ms-2 bg-err-soft text-err">{L(locale, "تحتاج انتباه", "Needs attention")}</span>}
                  </summary>
                  <div className="mt-3"><VisitFormAnswers kind={x.kind as FormKind} answers={x.answers} locale={locale} /></div>
                </details>
              ))}
              {!forms.length && <p className="text-sm text-muted">{L(locale, "لا توجد استمارات بعد.", "No forms yet.")}</p>}
            </div>
          </Section>
      )}

      {has("documents.view") ? (() => {
        const row = ({ d, f: file }: (typeof docs)[number]) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-paper p-2">
            <span><b>{TYPES[d.docType]?.[locale === "en" ? 1 : 0]}</b>{d.title && ` — ${d.title}`} <span className="text-xs text-muted">· {fmtDateTime(d.createdAt, locale)} · {file.mime === "application/pdf" ? "PDF" : L(locale, "صورة", "image")}</span></span>
            <span className="flex gap-2">
              <DocViewerButton documentId={d.id} label={L(locale, "فتح", "Open")} />
              {has("documents.delete") && <ActionButton action={deleteDocumentAction.bind(null, d.id)} confirmText={L(locale, "حذف الملف نهائيًا؟", "Delete this file permanently?")}>{L(locale, "حذف", "Delete")}</ActionButton>}
            </span>
          </li>
        );
        const rx = docs.filter(({ d }) => d.docType === "prescription");
        const results = docs.filter(({ d }) => ["lab", "scan", "other"].includes(d.docType));
        const receipts = docs.filter(({ d }) => d.docType === "receipt");
        return (
          <>
            <Section title={L(locale, "الروشتات", "Prescriptions")}><Clip locale={locale} show={1} items={rx.map(row)} /></Section>
            <Section title={L(locale, "التحاليل والأشعة والنتائج", "Tests, scans and results")}><Clip locale={locale} show={3} items={results.map(row)} /></Section>
            {receipts.length > 0 && <Section title={L(locale, "إيصالات التحويل", "Transfer receipts")}><Clip locale={locale} show={1} items={receipts.map(row)} /></Section>}
          </>
        );
      })() : <Section title={L(locale, "الملفات", "Documents")}><p className="text-sm text-muted">{L(locale, `يوجد ${f.docs.length} ملف. فتح الملفات الطبية متاح للطبيب فقط.`, `${f.docs.length} file(s). Opening medical documents is for the doctor only.`)}</p></Section>}

      {has("documents.upload") && <Section title={L(locale, "رفع ملف", "Upload a file")}><StaffDocUpload patientId={f.p.id} /></Section>}

      {has("payments.view") && (
        <Section title={L(locale, "المدفوعات", "Payments")}>
          <Clip locale={locale} show={5} className="space-y-1 text-sm" items={f.payments.map((p) => <li key={p.id}>{fmtDateTime(p.processedAt ?? p.createdAt, locale)} · {methodName(p.method, locale)} · <b>{money(p.amount, locale)}</b></li>)} />
        </Section>
      )}

      {has("patients.edit") && <Section title={L(locale, "تعديل البيانات", "Edit details")}><PatientEdit p={{ id: f.p.id, fullName: f.p.fullName, age: f.p.age, phone: f.p.phone, gender: f.p.gender, notes: f.p.notes }} />
        {f.account && has("patients.view_contact") && <div className="mt-4 border-t border-line pt-3"><p className="mb-2 text-sm">{L(locale, "بريد حساب المريض:", "Patient account email:")} <span dir="ltr">{f.account.email}</span></p><FixEmail profileId={f.p.id} email={f.account.email} /></div>}</Section>}

      {f.account && strikes > 0 && (
        <div className={`rounded-2xl border p-3 text-sm ${strikeLimit > 0 && strikes >= strikeLimit ? "border-warn/30 bg-warn-soft text-warn" : "border-line bg-paper"}`}>
          <p className="font-semibold">{strikeLimit > 0 && strikes >= strikeLimit
            ? L(locale, `التحويل اليدوي موقوف لهذا الحساب: انتهت ${strikes} مهلة دون رفع الإيصال. الدفع الإلكتروني ما زال متاحًا.`, `Manual transfer is off for this account: ${strikes} receipt windows ended without a receipt. Online payment is still available.`)
            : L(locale, `انتهت ${strikes} مهلة تحويل دون رفع الإيصال لهذا الحساب.`, `${strikes} transfer window(s) ended without a receipt on this account.`)}</p>
          {has("patients.edit") && <div className="mt-2"><ActionButton action={resetTransferStrikesAction.bind(null, f.account.id)} confirmText={L(locale, "السماح بالتحويل اليدوي لهذا الحساب من جديد؟", "Allow manual transfer for this account again?")}>{L(locale, "السماح بالتحويل من جديد", "Allow transfer again")}</ActionButton></div>}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {f.account && has("patients.block") && <ActionButton action={blockPatientAction.bind(null, f.account.id, !f.account.blocked)}>{f.account.blocked ? L(locale, "إلغاء الحظر", "Unblock") : L(locale, "منع من الحجز الأونلاين", "Block online booking")}</ActionButton>}
        {has("patients.delete") && <ActionButton action={deletePatientAction.bind(null, f.p.id)} confirmText={L(locale, "حذف بيانات المريض وملفاته نهائيًا؟ تبقى السجلات المالية مجهولة الهوية.", "Delete this patient's data and files permanently? Financial records stay anonymised.")}>{L(locale, "حذف المريض", "Delete patient")}</ActionButton>}
      </div>
    </div>
  );
}
