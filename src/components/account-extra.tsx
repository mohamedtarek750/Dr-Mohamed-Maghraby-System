"use client";
import { sendUpload } from "@/lib/upload-client";
import { useRef, useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { Upload } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Alert, DevCode, Field, Submit, useErr } from "./ui/form";
import { TwoFactorChoice } from "./auth-forms";
import { createProfileAction, updateProfileAction, removeProfileAction, uploadPatientDocumentAction, linkPrescriptionAction } from "@/app/actions/booking";
import { changePasswordAction, disable2faAction, signOutOthersAction } from "@/app/actions/auth";
import { updateBasicsAction, requestEmailChangeAction, confirmEmailChangeAction, deleteAccountAction } from "@/app/actions/account";
import { Sheet } from "./dash/ui";
import { Link } from "@/i18n/navigation";
import { ageFrom } from "@/lib/age";
import { L } from "@/lib/l";

type P = { id: string; fullName: string; age: number | null; phone: string; gender: string | null; birthDate?: string | null };

function ProfileForm({ p, onDone }: { p?: P; onDone: () => void }) {
  const locale = useLocale(); const err = useErr();
  const [f, setF] = useState({ fullName: p?.fullName ?? "", age: p?.age?.toString() ?? "", phone: p?.phone ?? "", gender: p?.gender ?? "", birthDate: p?.birthDate ?? "" });
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  const auto = ageFrom(f.birthDate);
  return (
    <form className="space-y-3" onSubmit={(ev) => {
      ev.preventDefault();
      start(async () => {
        const data = { fullName: f.fullName, age: auto ?? (f.age ? Number(f.age) : null), phone: f.phone, gender: (f.gender || null) as "male" | "female" | null, birthDate: f.birthDate || null };
        const r = p ? await updateProfileAction(p.id, data) : await createProfileAction(data);
        if (r.ok) onDone(); else setE(r.error);
      });
    }}>
      {e && <Alert>{err(e)}</Alert>}
      <Field label={L(locale, "الاسم الثلاثي", "Full name (three parts)")}>{(id) => <input id={id} className="input" value={f.fullName} onChange={(x) => setF({ ...f, fullName: x.target.value })} required />}</Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={L(locale, "تاريخ الميلاد", "Date of birth")} hint={auto != null ? L(locale, `السن: ${auto} سنة`, `Age: ${auto}`) : undefined}>
          {(id) => <input id={id} type="date" className="input" max={new Date().toISOString().slice(0, 10)} value={f.birthDate} onChange={(x) => setF({ ...f, birthDate: x.target.value })} />}
        </Field>
        <Field label={L(locale, "النوع", "Gender")}>{(id) => <select id={id} className="input" value={f.gender} onChange={(x) => setF({ ...f, gender: x.target.value })}><option value="">—</option><option value="male">{L(locale, "ذكر", "Male")}</option><option value="female">{L(locale, "أنثى", "Female")}</option></select>}</Field>
      </div>
      {!f.birthDate && <Field label={L(locale, "السن (إن لم تكتب تاريخ الميلاد)", "Age (if no date of birth)")}>{(id) => <input id={id} type="number" min={0} max={120} className="input" value={f.age} onChange={(x) => setF({ ...f, age: x.target.value })} />}</Field>}
      <Field label={L(locale, "الموبايل", "Mobile")}>{(id) => <input id={id} dir="ltr" className="input" value={f.phone} onChange={(x) => setF({ ...f, phone: x.target.value })} required />}</Field>
      <Submit pending={pending} className="w-full">{L(locale, "حفظ", "Save")}</Submit>
    </form>
  );
}

export function ProfilesEditor({ profiles }: { profiles: P[] }) {
  const locale = useLocale(); const router = useRouter();
  const [edit, setEdit] = useState<P | "new" | null>(null);
  const done = () => { setEdit(null); router.refresh(); };
  return (
    <div className="space-y-3">
      {profiles.map((p) => {
        const age = ageFrom(p.birthDate) ?? p.age;
        return (
          <div key={p.id} className="card flex items-start justify-between gap-3 p-4">
            <span className="min-w-0"><b>{p.fullName}</b>
              <span className="block text-sm text-muted"><span dir="ltr">{p.phone}</span>{age != null && ` · ${L(locale, `${age} سنة`, `${age} years`)}`}</span>
            </span>
            <button className="btn btn-secondary btn-sm shrink-0" onClick={() => setEdit(p)}>{L(locale, "تعديل", "Edit")}</button>
          </div>
        );
      })}
      <button className="btn btn-secondary" onClick={() => setEdit("new")}>+ {L(locale, "إضافة مريض", "Add a patient")}</button>
      {edit && (
        <Sheet open title={edit === "new" ? L(locale, "إضافة مريض", "Add a patient") : edit.fullName} onClose={() => setEdit(null)}>
          <ProfileForm p={edit === "new" ? undefined : edit} onDone={done} />
          {edit !== "new" && profiles.length > 1 && <RemoveProfile p={edit} onDone={done} />}
        </Sheet>
      )}
    </div>
  );
}

/** Take a person off the account: someone added by mistake, or no longer booked for. */
function RemoveProfile({ p, onDone }: { p: P; onDone: () => void }) {
  const locale = useLocale(); const err = useErr();
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  return (
    <div className="mt-4 space-y-2 border-t border-line pt-4">
      {e && <Alert>{err(e)}</Alert>}
      <button type="button" className="btn btn-ghost w-full text-err" disabled={pending} onClick={() => {
        if (!confirm(L(locale, `حذف «${p.fullName}» من حسابك؟ إن كانت له زيارات سابقة فستبقى في سجلات العيادة ولن تظهر في حسابك.`, `Remove "${p.fullName}" from your account? Any past visits stay in the clinic's records and will no longer show in your account.`))) return;
        start(async () => { const r = await removeProfileAction(p.id); if (r.ok) onDone(); else setE(r.error); });
      }}>{L(locale, "حذف هذا المريض من حسابي", "Remove this patient from my account")}</button>
    </div>
  );
}

type VisitOpt = { id: string; patientId: string; label: string };

/** Upload a medical paper. A prescription is filed under the visit it was written at. */
export function DocumentUpload({ profiles, visits = [] }: { profiles: { id: string; name: string }[]; visits?: VisitOpt[] }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [e, setE] = useState<string | null>(null); const [ok, setOk] = useState(false); const [pending, start] = useTransition();
  const [pid, setPid] = useState(profiles[0]?.id ?? ""); const [type, setType] = useState("prescription");
  // null = the newest visit of the chosen patient; "none" = a prescription from somewhere else
  const [bid, setBid] = useState<string | null>(null);
  const mine = visits.filter((v) => v.patientId === pid);
  const visit = type !== "prescription" || bid === "none" ? "" : mine.find((v) => v.id === bid)?.id ?? mine[0]?.id ?? "";
  return (
    <form className="card space-y-3 p-4" onSubmit={(ev) => {
      ev.preventDefault(); const form = ev.currentTarget; const fd = new FormData(form);
      if (visit) fd.set("bookingId", visit);
      setE(null); setOk(false);
      start(async () => { const r = await sendUpload(fd, uploadPatientDocumentAction); if (r.ok) { setOk(true); form.reset(); setType("prescription"); setPid(profiles[0]?.id ?? ""); setBid(null); router.refresh(); } else setE(r.error); });
    }}>
      {e && <Alert>{err(e)}</Alert>}
      {ok && <Alert kind="ok">{L(locale, "تم رفع الملف.", "File uploaded.")}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={L(locale, "المريض", "Patient")}>{(id) => <select id={id} name="patientId" className="input" value={pid} onChange={(x) => { setPid(x.target.value); setBid(null); }}>{profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</Field>
        <Field label={L(locale, "النوع", "Type")}>{(id) => <select id={id} name="docType" className="input" value={type} onChange={(x) => setType(x.target.value)}><option value="prescription">{L(locale, "روشتة", "Prescription")}</option><option value="lab">{L(locale, "تحليل", "Lab result")}</option><option value="scan">{L(locale, "أشعة", "Scan")}</option><option value="other">{L(locale, "أخرى", "Other")}</option></select>}</Field>
      </div>
      {type === "prescription" && (
        <Field label={L(locale, "روشتة أي زيارة؟", "Which visit is this prescription from?")} hint={mine.length ? L(locale, "تُحفظ الروشتة مع الزيارة التي كُتبت فيها.", "The prescription is kept with the visit it was written at.") : L(locale, "لا توجد زيارات تمت لهذا المريض بعد.", "This patient has no completed visits yet.")}>
          {(id) => <select id={id} className="input" value={visit || "none"} onChange={(x) => setBid(x.target.value)}>
            {mine.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            <option value="none">{L(locale, "روشتة قديمة لا تخص زيارة هنا", "An older prescription, not from a visit here")}</option>
          </select>}
        </Field>
      )}
      <Field label={`${L(locale, "عنوان", "Title")} (${L(locale, "اختياري", "optional")})`}>{(id) => <input id={id} name="title" className="input" maxLength={120} />}</Field>
      <Field label={L(locale, "الملف (صورة أو PDF حتى 4 ميجا)", "File (image or PDF, up to 4 MB)")}>{(id) => <input id={id} name="file" type="file" accept="image/*,application/pdf" required className="input py-2" />}</Field>
      <Submit pending={pending}>{L(locale, "رفع", "Upload")}</Submit>
    </form>
  );
}

/** One button on a visit: choose the photo or PDF and it is saved as that visit's prescription. */
export function VisitRxUpload({ bookingId, patientId, more }: { bookingId: string; patientId: string; more?: boolean }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  return (
    <>
      <input ref={input} type="file" accept="image/*,application/pdf" className="hidden" aria-hidden tabIndex={-1} onChange={(ev) => {
        const el = ev.currentTarget; const file = el.files?.[0];
        if (!file) return;
        const fd = new FormData(); fd.set("file", file); fd.set("patientId", patientId); fd.set("bookingId", bookingId); fd.set("docType", "prescription");
        setE(null);
        start(async () => { const r = await sendUpload(fd, uploadPatientDocumentAction); el.value = ""; if (r.ok) router.refresh(); else setE(r.error); });
      }} />
      <button type="button" className={`btn btn-sm ${more ? "btn-secondary" : "btn-primary"}`} disabled={pending} onClick={() => input.current?.click()}>
        <Upload size={16} aria-hidden />{pending ? L(locale, "جارٍ الرفع…", "Uploading…") : more ? L(locale, "إضافة روشتة أخرى", "Add another") : L(locale, "ارفع روشتة هذه الزيارة", "Upload this visit's prescription")}
      </button>
      {e && <span className="w-full text-xs font-semibold text-err" role="alert">{err(e)}</span>}
    </>
  );
}

/** A prescription the patient uploaded without a visit: file it under the visit it belongs to. */
export function LinkPrescription({ documentId, visits }: { documentId: string; visits: { id: string; label: string }[] }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [bid, setBid] = useState(visits[0]?.id ?? ""); const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  if (!visits.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
      <label className="text-xs text-muted" htmlFor={`v-${documentId}`}>{L(locale, "هذه روشتة زيارة:", "This is the prescription of the visit on:")}</label>
      <select id={`v-${documentId}`} className="input h-9 w-auto flex-1 py-1 text-sm" value={bid} onChange={(x) => setBid(x.target.value)}>{visits.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select>
      <button type="button" className="btn btn-secondary btn-sm" disabled={pending || !bid} onClick={() => start(async () => { const r = await linkPrescriptionAction(documentId, bid); if (r.ok) router.refresh(); else setE(r.error); })}>{L(locale, "ربطها بالزيارة", "File under this visit")}</button>
      {e && <span className="w-full text-xs font-semibold text-err" role="alert">{err(e)}</span>}
    </div>
  );
}

export function PasswordChange({ staff }: { staff?: boolean }) {
  const locale = useLocale(); const err = useErr();
  const [f, setF] = useState({ current: "", next: "" }); const [e, setE] = useState<string | null>(null); const [ok, setOk] = useState(false); const [pending, start] = useTransition();
  return (
    <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await changePasswordAction(f); if (r.ok) { setOk(true); setF({ current: "", next: "" }); } else setE(r.error); }); }}>
      {e && <Alert>{err(e)}</Alert>}{ok && <Alert kind="ok">{L(locale, "تم تغيير كلمة المرور وتسجيل الخروج من الأجهزة الأخرى.", "Password changed. Other devices were signed out.")}</Alert>}
      <Field label={L(locale, "كلمة المرور الحالية", "Current password")}>{(id) => <input id={id} type="password" dir="ltr" className="input" autoComplete="current-password" value={f.current} onChange={(x) => setF({ ...f, current: x.target.value })} required />}</Field>
      <Field label={L(locale, "كلمة المرور الجديدة", "New password")} hint={staff ? L(locale, "10 أحرف على الأقل وتشمل حرفًا ورقمًا ورمزًا.", "At least 10 characters with a letter, a number and a symbol.") : L(locale, "8 أحرف على الأقل.", "At least 8 characters.")}>
        {(id) => <input id={id} type="password" dir="ltr" className="input" autoComplete="new-password" value={f.next} onChange={(x) => setF({ ...f, next: x.target.value })} required />}
      </Field>
      <Submit pending={pending} className="w-full">{L(locale, "تغيير كلمة المرور", "Change password")}</Submit>
      <p className="text-center text-sm"><Link href={staff ? "/account/forgot?staff=1" : "/account/forgot"} className="font-semibold text-crimson">{L(locale, "نسيت كلمة المرور؟", "Forgot your password?")}</Link></p>
    </form>
  );
}

export function TwoFactorSettings({ totp, emailOtp, canDisable = true }: { totp: boolean; emailOtp: boolean; canDisable?: boolean }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [setup, setSetup] = useState(false); const [pw, setPw] = useState(""); const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  if (setup) return <TwoFactorChoice onDone={() => { setSetup(false); router.refresh(); }} />;
  const on = totp || emailOtp;
  return (
    <div className="space-y-3">
      <p className="text-sm">{on ? L(locale, `مفعّل (${totp ? "تطبيق المصادقة" : "رمز بالبريد"})`, `On (${totp ? "authenticator app" : "email code"})`) : L(locale, "غير مفعّل", "Off")}</p>
      {e && <Alert>{err(e)}</Alert>}
      <button className="btn btn-secondary btn-sm" onClick={() => setSetup(true)}>{on ? L(locale, "تغيير الطريقة", "Change method") : L(locale, "تفعيل", "Turn on")}</button>
      {on && canDisable && (
        <form className="flex gap-2" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await disable2faAction({ password: pw }); if (r.ok) router.refresh(); else setE(r.error); }); }}>
          <input type="password" dir="ltr" className="input" placeholder={L(locale, "كلمة المرور للتأكيد", "Password to confirm")} value={pw} onChange={(x) => setPw(x.target.value)} required />
          <Submit pending={pending} variant="secondary">{L(locale, "إيقاف", "Turn off")}</Submit>
        </form>
      )}
    </div>
  );
}

export function SignOutOthers() {
  const locale = useLocale(); const [ok, setOk] = useState(false); const [pending, start] = useTransition();
  return <div>{ok && <Alert kind="ok">{L(locale, "تم تسجيل الخروج من الأجهزة الأخرى.", "Signed out of other devices.")}</Alert>}
    <button className="btn btn-secondary btn-sm mt-2" disabled={pending} onClick={() => start(async () => { const r = await signOutOthersAction(); if (r.ok) setOk(true); })}>{L(locale, "تسجيل الخروج من الأجهزة الأخرى", "Sign out of other devices")}</button></div>;
}

/** One setting on one line: what it is, its value, and a small button that opens a focused box to change it. */
export function SettingRow({ label, value, action, title, children }: { label: string; value?: React.ReactNode; action: string; title?: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0"><p className="text-sm font-semibold">{label}</p>{value != null && <div className="truncate text-sm text-muted">{value}</div>}</div>
      <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={() => setOpen(true)}>{action}</button>
      {open && <Sheet open title={title ?? label} onClose={() => setOpen(false)}>{children(() => setOpen(false))}</Sheet>}
    </div>
  );
}
export function SettingGroup({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return <section id={id} className="card scroll-mt-20 px-5 py-2"><h2 className="pt-3 font-bold">{title}</h2><div className="divide-y divide-line">{children}</div></section>;
}

/** Security settings shared by patients and staff: e-mail, password, two-step verification, other devices. */
export function SecurityRows({ email, totp, emailOtp, staff, canDisable2fa = true }: { email: string; totp: boolean; emailOtp: boolean; staff?: boolean; canDisable2fa?: boolean }) {
  const locale = useLocale();
  const on = totp || emailOtp;
  return (
    <>
      <SettingRow label={L(locale, "البريد الإلكتروني", "Email")} value={<span dir="ltr">{email}</span>} action={L(locale, "تغيير", "Change")} title={L(locale, "تغيير البريد الإلكتروني", "Change email")}>
        {() => <EmailChange current={email} />}
      </SettingRow>
      <SettingRow label={L(locale, "كلمة المرور", "Password")} value="••••••••" action={L(locale, "تغيير", "Change")} title={L(locale, "تغيير كلمة المرور", "Change password")}>
        {() => <PasswordChange staff={staff} />}
      </SettingRow>
      <SettingRow label={L(locale, "التحقق بخطوتين", "Two-step verification")} value={on ? L(locale, `مفعّل (${totp ? "تطبيق المصادقة" : "رمز بالبريد"})`, `On (${totp ? "authenticator app" : "email code"})`) : L(locale, "غير مفعّل", "Off")}
        action={on ? L(locale, "إدارة", "Manage") : L(locale, "تفعيل", "Turn on")}>
        {() => <TwoFactorSettings totp={totp} emailOtp={emailOtp} canDisable={canDisable2fa} />}
      </SettingRow>
      <SettingRow label={L(locale, "الأجهزة الأخرى", "Other devices")} value={L(locale, "الخروج من كل جهاز غير هذا", "Sign out everywhere but here")} action={L(locale, "خروج", "Sign out")}>
        {() => <SignOutOthers />}
      </SettingRow>
    </>
  );
}

function BasicsForm({ user, onDone }: { user: { name: string; phone: string; locale: string }; onDone: () => void }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [b, setB] = useState(user); const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  return (
    <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await updateBasicsAction(b); if (r.ok) { onDone(); router.refresh(); } else setE(r.error); }); }}>
      {e && <Alert>{err(e)}</Alert>}
      <Field label={L(locale, "الاسم", "Name")}>{(id) => <input id={id} className="input" value={b.name} onChange={(x) => setB({ ...b, name: x.target.value })} />}</Field>
      <Field label={L(locale, "رقم الموبايل", "Mobile number")}>{(id) => <input id={id} dir="ltr" className="input" value={b.phone} onChange={(x) => setB({ ...b, phone: x.target.value })} />}</Field>
      <Field label={L(locale, "لغة الرسائل", "Language of messages")}>{(id) => <select id={id} className="input" value={b.locale} onChange={(x) => setB({ ...b, locale: x.target.value })}><option value="ar">العربية</option><option value="en">English</option></select>}</Field>
      <Submit pending={pending} className="w-full">{L(locale, "حفظ", "Save")}</Submit>
    </form>
  );
}

function DeleteAccount() {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [pw, setPw] = useState(""); const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  return (
    <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); if (!confirm(L(locale, "سيتم حذف حسابك وبياناتك نهائيًا. هل أنت متأكد؟", "Your account and data will be permanently deleted. Are you sure?"))) return; start(async () => { const r = await deleteAccountAction({ password: pw }); if (r.ok) { router.replace("/"); router.refresh(); } else setE(r.error); }); }}>
      {e && <Alert>{err(e)}</Alert>}
      <p className="text-sm text-ink-soft">{L(locale, "حذف الحساب يحذف بياناتك الشخصية والطبية، ونحتفظ فقط بسجلات مالية مجهولة الهوية.", "Deleting your account removes your personal and medical data; only anonymised financial records are kept.")}</p>
      <Field label={L(locale, "كلمة المرور للتأكيد", "Password to confirm")}>{(id) => <input id={id} type="password" dir="ltr" className="input" value={pw} onChange={(x) => setPw(x.target.value)} required />}</Field>
      <Submit pending={pending} className="w-full">{L(locale, "حذف حسابي نهائيًا", "Delete my account for good")}</Submit>
    </form>
  );
}

export function AccountSettings({ user }: { user: { email: string; phone: string; name: string; locale: string; totp: boolean; emailOtp: boolean; deletionRequested: boolean } }) {
  const locale = useLocale();
  return (
    <div className="space-y-4">
      <SettingGroup title={L(locale, "بياناتي", "My details")}>
        <SettingRow label={L(locale, "الاسم ورقم الموبايل", "Name and mobile")} value={<>{user.name} · <span dir="ltr">{user.phone || "—"}</span></>} action={L(locale, "تعديل", "Edit")}>
          {(close) => <BasicsForm user={{ name: user.name, phone: user.phone, locale: user.locale }} onDone={close} />}
        </SettingRow>
      </SettingGroup>
      <SettingGroup title={L(locale, "الدخول والأمان", "Sign-in and security")}>
        <SecurityRows email={user.email} totp={user.totp} emailOtp={user.emailOtp} />
      </SettingGroup>
      <SettingGroup title={L(locale, "بياناتك وملفاتك", "Your data and files")}>
        <div className="flex items-center justify-between gap-3 py-3"><p className="text-sm font-semibold">{L(locale, "كل ملفاتك في ملف مضغوط واحد", "All your files in one zip")}</p><a href="/api/v1/me/files" className="btn btn-secondary btn-sm">{L(locale, "تنزيل", "Download")}</a></div>
        <div className="flex items-center justify-between gap-3 py-3"><p className="text-sm font-semibold">{L(locale, "نسخة من بياناتي", "A copy of my data")}</p><a href="/api/v1/me/export" className="btn btn-secondary btn-sm">{L(locale, "تنزيل", "Download")}</a></div>
        <SettingRow label={L(locale, "حذف الحساب", "Delete account")} action={L(locale, "حذف", "Delete")}>{() => <DeleteAccount />}</SettingRow>
      </SettingGroup>
    </div>
  );
}

/** Change the sign-in email: current password, then a code sent to the new address. */
export function EmailChange({ current }: { current: string }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [f, setF] = useState({ email: "", password: "" }); const [sent, setSent] = useState(false); const [dev, setDev] = useState<string | null>(null);
  const [code, setCode] = useState(""); const [e, setE] = useState<string | null>(null); const [ok, setOk] = useState(false); const [pending, start] = useTransition();
  if (ok) return <Alert kind="ok">{L(locale, "تم تغيير البريد. استخدم البريد الجديد في الدخول من الآن.", "Email changed. Use the new email to sign in from now on.")}</Alert>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">{L(locale, "البريد الحالي:", "Current email:")} <span dir="ltr">{current}</span></p>
      {e && <Alert>{err(e)}</Alert>}
      {!sent ? (
        <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); setE(null); start(async () => { const r = await requestEmailChangeAction(f); if (r.ok) { setSent(true); setDev(r.data!.devCode); } else setE(r.error); }); }}>
          <Field label={L(locale, "البريد الجديد", "New email")}>{(id) => <input id={id} type="email" dir="ltr" className="input" value={f.email} onChange={(x) => setF({ ...f, email: x.target.value })} required />}</Field>
          <Field label={L(locale, "كلمة المرور الحالية", "Current password")}>{(id) => <input id={id} type="password" dir="ltr" className="input" autoComplete="current-password" value={f.password} onChange={(x) => setF({ ...f, password: x.target.value })} required />}</Field>
          <Submit pending={pending}>{L(locale, "إرسال رمز للبريد الجديد", "Send a code to the new email")}</Submit>
        </form>
      ) : (
        <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); setE(null); start(async () => { const r = await confirmEmailChangeAction({ code }); if (r.ok) { setOk(true); router.refresh(); } else setE(r.error); }); }}>
          <p className="text-sm">{L(locale, "أرسلنا رمزًا إلى", "We sent a code to")} <b dir="ltr">{f.email}</b></p>
          {dev && <DevCode code={dev} />}
          <Field label={L(locale, "رمز التأكيد", "Confirmation code")}>{(id) => <input id={id} inputMode="numeric" dir="ltr" className="input" value={code} onChange={(x) => setCode(x.target.value)} required />}</Field>
          <div className="flex gap-2"><Submit pending={pending}>{L(locale, "تأكيد", "Confirm")}</Submit><button type="button" className="btn btn-ghost" onClick={() => { setSent(false); setCode(""); }}>{L(locale, "رجوع", "Back")}</button></div>
        </form>
      )}
    </div>
  );
}
