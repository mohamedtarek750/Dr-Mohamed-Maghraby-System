"use client";
import { sendUpload } from "@/lib/upload-client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { useRun } from "./kit";
import { editPatientAction, staffUploadAction, fixPatientEmailAction } from "@/app/actions/staff";
import { Field } from "../ui/form";
import { L } from "@/lib/l";

export function PatientEdit({ p }: { p: { id: string; fullName: string; age: number | null; phone: string; gender: string | null; notes: string | null } }) {
  const locale = useLocale(); const [f, setF] = useState({ ...p, age: p.age?.toString() ?? "", notes: p.notes ?? "", gender: p.gender ?? "" });
  const { run, pending, view, ok } = useRun();
  return (
    <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); run(() => editPatientAction(p.id, { fullName: f.fullName, age: f.age ? Number(f.age) : null, phone: f.phone, gender: f.gender || null, notes: f.notes })); }}>
      <Field label={L(locale, "الاسم", "Name")}>{(id) => <input id={id} className="input" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />}</Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={L(locale, "السن", "Age")}>{(id) => <input id={id} type="number" className="input" value={f.age} onChange={(e) => setF({ ...f, age: e.target.value })} />}</Field>
        <Field label={L(locale, "الموبايل", "Mobile")}>{(id) => <input id={id} dir="ltr" className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />}</Field>
      </div>
      <Field label={L(locale, "ملاحظات", "Notes")}>{(id) => <textarea id={id} className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />}</Field>
      <p className="-mt-2 text-xs text-muted">🔒 {L(locale, "هذه الملاحظات لا يراها المريض أبدًا، وتظهر لفريق العيادة فقط.", "Patients never see these notes; only the clinic team does.")}</p>
      {view}{ok && <p className="text-sm text-ok">✓</p>}
      <button className="btn btn-primary btn-sm justify-self-start" disabled={pending}>{L(locale, "حفظ", "Save")}</button>
    </form>
  );
}

export function StaffDocUpload({ patientId }: { patientId: string }) {
  const locale = useLocale(); const { run, pending, view, ok } = useRun();
  return (
    <form className="grid gap-2 sm:grid-cols-[auto_1fr_auto]" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); fd.set("patientId", patientId); const form = e.currentTarget; run(() => sendUpload(fd, staffUploadAction), () => form.reset()); }}>
      <select name="docType" className="input"><option value="prescription">{L(locale, "روشتة", "Prescription")}</option><option value="lab">{L(locale, "تحليل", "Lab")}</option><option value="scan">{L(locale, "أشعة", "Scan")}</option><option value="other">{L(locale, "أخرى", "Other")}</option></select>
      <input name="file" type="file" accept="image/*,application/pdf" required className="input py-2 text-sm" />
      <button className="btn btn-secondary" disabled={pending}>{L(locale, "رفع", "Upload")}</button>
      <div className="sm:col-span-3">{view}{ok && <p className="text-sm text-ok">✓</p>}</div>
    </form>
  );
}

export function FixEmail({ profileId, email }: { profileId: string; email: string }) {
  const locale = useLocale(); const [open, setOpen] = useState(false); const [v, setV] = useState(email);
  const { run, pending, view, ok } = useRun();
  if (!open) return <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>{L(locale, "تصحيح البريد", "Fix email")}</button>;
  return (
    <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); run(() => fixPatientEmailAction(profileId, v)); }}>
      <p className="text-sm text-muted">{L(locale, "استخدمها فقط إذا كتب المريض بريده خطأ، بعد التأكد منه بالهاتف. يصل المريض رمز تأكيد على البريد الجديد، ويصل البريد القديم إشعار بالتغيير، ويُسجَّل التغيير في سجل العمليات.", "Use only if the patient mistyped their email, after confirming it by phone. The patient gets a confirmation code at the new address, the old address is told about the change, and the change is logged.")}</p>
      <input className="input" dir="ltr" type="email" value={v} onChange={(e) => setV(e.target.value)} />
      {view}{ok && <p className="text-sm text-ok">✓</p>}
      <div className="flex gap-2"><button className="btn btn-primary btn-sm" disabled={pending || !v.includes("@")}>{L(locale, "حفظ البريد", "Save email")}</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(false)}>{L(locale, "إغلاق", "Close")}</button></div>
    </form>
  );
}
