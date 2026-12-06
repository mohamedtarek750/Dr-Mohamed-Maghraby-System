"use client";
import { sendUpload } from "@/lib/upload-client";
import { useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { Alert, DevCode, Field, Submit, useErr } from "./ui/form";
import { TwoFactorChoice } from "./auth-forms";
import { createProfileAction, updateProfileAction, uploadPatientDocumentAction } from "@/app/actions/booking";
import { changePasswordAction, disable2faAction, signOutOthersAction } from "@/app/actions/auth";
import { updateBasicsAction, requestEmailChangeAction, confirmEmailChangeAction, deleteAccountAction } from "@/app/actions/account";
import { L } from "@/lib/l";

type P = { id: string; fullName: string; age: number | null; phone: string; gender: string | null };

function ProfileForm({ p, onDone }: { p?: P; onDone: () => void }) {
  const locale = useLocale(); const err = useErr();
  const [f, setF] = useState({ fullName: p?.fullName ?? "", age: p?.age?.toString() ?? "", phone: p?.phone ?? "", gender: p?.gender ?? "" });
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  return (
    <form className="card space-y-3 p-4" onSubmit={(ev) => {
      ev.preventDefault();
      start(async () => {
        const data = { fullName: f.fullName, age: f.age ? Number(f.age) : null, phone: f.phone, gender: (f.gender || null) as "male" | "female" | null };
        const r = p ? await updateProfileAction(p.id, data) : await createProfileAction(data);
        if (r.ok) onDone(); else setE(r.error);
      });
    }}>
      {e && <Alert>{err(e)}</Alert>}
      <Field label={L(locale, "الاسم الثلاثي", "Full name (three parts)")}>{(id) => <input id={id} className="input" value={f.fullName} onChange={(x) => setF({ ...f, fullName: x.target.value })} required />}</Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={L(locale, "السن", "Age")}>{(id) => <input id={id} type="number" className="input" value={f.age} onChange={(x) => setF({ ...f, age: x.target.value })} />}</Field>
        <Field label={L(locale, "النوع", "Gender")}>{(id) => <select id={id} className="input" value={f.gender} onChange={(x) => setF({ ...f, gender: x.target.value })}><option value="">—</option><option value="male">{L(locale, "ذكر", "Male")}</option><option value="female">{L(locale, "أنثى", "Female")}</option></select>}</Field>
      </div>
      <Field label={L(locale, "الموبايل", "Mobile")}>{(id) => <input id={id} dir="ltr" className="input" value={f.phone} onChange={(x) => setF({ ...f, phone: x.target.value })} required />}</Field>
      <Submit pending={pending}>{L(locale, "حفظ", "Save")}</Submit>
    </form>
  );
}

export function ProfilesEditor({ profiles }: { profiles: P[] }) {
  const locale = useLocale(); const router = useRouter();
  const [edit, setEdit] = useState<string | "new" | null>(null);
  const done = () => { setEdit(null); router.refresh(); };
  return (
    <div className="space-y-3">
      {profiles.map((p) => edit === p.id ? <ProfileForm key={p.id} p={p} onDone={done} /> : (
        <div key={p.id} className="card flex items-center justify-between p-4">
          <span><b>{p.fullName}</b><span className="block text-sm text-muted" dir="ltr">{p.phone}{p.age != null && ` · ${p.age}`}</span></span>
          <button className="btn btn-secondary btn-sm" onClick={() => setEdit(p.id)}>{L(locale, "تعديل", "Edit")}</button>
        </div>
      ))}
      {edit === "new" ? <ProfileForm onDone={done} /> : <button className="btn btn-secondary" onClick={() => setEdit("new")}>+ {L(locale, "إضافة مريض", "Add a patient")}</button>}
    </div>
  );
}

export function DocumentUpload({ profiles }: { profiles: { id: string; name: string }[] }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [e, setE] = useState<string | null>(null); const [ok, setOk] = useState(false); const [pending, start] = useTransition();
  return (
    <form className="card space-y-3 p-4" onSubmit={(ev) => {
      ev.preventDefault(); const form = ev.currentTarget; const fd = new FormData(form);
      start(async () => { const r = await sendUpload(fd, uploadPatientDocumentAction); if (r.ok) { setOk(true); form.reset(); router.refresh(); } else setE(r.error); });
    }}>
      {e && <Alert>{err(e)}</Alert>}
      {ok && <Alert kind="ok">{L(locale, "تم رفع الملف.", "File uploaded.")}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={L(locale, "المريض", "Patient")}>{(id) => <select id={id} name="patientId" className="input">{profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</Field>
        <Field label={L(locale, "النوع", "Type")}>{(id) => <select id={id} name="docType" className="input"><option value="prescription">{L(locale, "روشتة", "Prescription")}</option><option value="lab">{L(locale, "تحليل", "Lab result")}</option><option value="scan">{L(locale, "أشعة", "Scan")}</option><option value="other">{L(locale, "أخرى", "Other")}</option></select>}</Field>
      </div>
      <Field label={`${L(locale, "عنوان", "Title")} (${L(locale, "اختياري", "optional")})`}>{(id) => <input id={id} name="title" className="input" maxLength={120} />}</Field>
      <Field label={L(locale, "الملف (صورة أو PDF حتى 4 ميجا)", "File (image or PDF, up to 4 MB)")}>{(id) => <input id={id} name="file" type="file" accept="image/*,application/pdf" required className="input py-2" />}</Field>
      <Submit pending={pending}>{L(locale, "رفع", "Upload")}</Submit>
    </form>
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
      <Submit pending={pending}>{L(locale, "تغيير كلمة المرور", "Change password")}</Submit>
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

function Sec({ t, children }: { t: string; children: React.ReactNode }) {
  return <section className="card space-y-3 p-5"><h2 className="font-bold">{t}</h2>{children}</section>;
}

export function AccountSettings({ user }: { user: { email: string; phone: string; name: string; locale: string; totp: boolean; emailOtp: boolean; deletionRequested: boolean } }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [b, setB] = useState({ name: user.name, phone: user.phone, locale: user.locale });
  const [msg, setMsg] = useState<{ k: string; e?: string } | null>(null); const [pending, start] = useTransition();
  const [em, setEm] = useState({ email: "", password: "", code: "", sent: false, dev: null as string | null });
  const [del, setDel] = useState("");
  return (
    <div className="space-y-4">
      <Sec t={L(locale, "البيانات الأساسية", "Basics")}>
        {msg?.k === "basics" && (msg.e ? <Alert>{err(msg.e)}</Alert> : <Alert kind="ok">{L(locale, "تم الحفظ.", "Saved.")}</Alert>)}
        <form className="space-y-3" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await updateBasicsAction(b); setMsg({ k: "basics", e: r.ok ? undefined : r.error }); }); }}>
          <Field label={L(locale, "الاسم", "Name")}>{(id) => <input id={id} className="input" value={b.name} onChange={(x) => setB({ ...b, name: x.target.value })} />}</Field>
          <Field label={L(locale, "رقم الموبايل", "Mobile number")}>{(id) => <input id={id} dir="ltr" className="input" value={b.phone} onChange={(x) => setB({ ...b, phone: x.target.value })} />}</Field>
          <Field label={L(locale, "اللغة", "Language")}>{(id) => <select id={id} className="input" value={b.locale} onChange={(x) => setB({ ...b, locale: x.target.value })}><option value="ar">العربية</option><option value="en">English</option></select>}</Field>
          <Submit pending={pending}>{L(locale, "حفظ", "Save")}</Submit>
        </form>
      </Sec>
      <Sec t={L(locale, "البريد الإلكتروني", "Email")}>
        <p className="text-sm text-muted" dir="ltr">{user.email}</p>
        {msg?.k === "email" && (msg.e ? <Alert>{err(msg.e)}</Alert> : <Alert kind="ok">{L(locale, "تم تغيير البريد.", "Email changed.")}</Alert>)}
        {!em.sent ? (
          <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await requestEmailChangeAction(em); if (r.ok) setEm({ ...em, sent: true, dev: r.data!.devCode }); else setMsg({ k: "email", e: r.error }); }); }}>
            <input type="email" dir="ltr" className="input" placeholder={L(locale, "البريد الجديد", "New email")} value={em.email} onChange={(x) => setEm({ ...em, email: x.target.value })} required />
            <input type="password" dir="ltr" className="input" placeholder={L(locale, "كلمة المرور", "Password")} value={em.password} onChange={(x) => setEm({ ...em, password: x.target.value })} required />
            <Submit pending={pending} variant="secondary">{L(locale, "تغيير", "Change")}</Submit>
          </form>
        ) : (
          <form className="space-y-2" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await confirmEmailChangeAction({ code: em.code }); setMsg({ k: "email", e: r.ok ? undefined : r.error }); if (r.ok) router.refresh(); }); }}>
            <DevCode code={em.dev} />
            <input className="input font-mono tracking-widest" dir="ltr" placeholder="000000" value={em.code} onChange={(x) => setEm({ ...em, code: x.target.value })} required />
            <Submit pending={pending}>{L(locale, "تأكيد", "Confirm")}</Submit>
          </form>
        )}
      </Sec>
      <Sec t={L(locale, "كلمة المرور", "Password")}><PasswordChange /></Sec>
      <Sec t={L(locale, "التحقق بخطوتين", "Two-step verification")}><TwoFactorSettings totp={user.totp} emailOtp={user.emailOtp} /></Sec>
      <Sec t={L(locale, "الأجهزة", "Devices")}><SignOutOthers /></Sec>
      <Sec t={L(locale, "بياناتك", "Your data")}>
        <a href="/api/v1/me/export" className="btn btn-secondary btn-sm">{L(locale, "تنزيل نسخة من بياناتي", "Download a copy of my data")}</a>
        <form className="mt-3 space-y-2 border-t border-line pt-3" onSubmit={(ev) => { ev.preventDefault(); if (!confirm(L(locale, "سيتم حذف حسابك وبياناتك نهائيًا. هل أنت متأكد؟", "Your account and data will be permanently deleted. Are you sure?"))) return; start(async () => { const r = await deleteAccountAction({ password: del }); if (r.ok) { router.replace("/"); router.refresh(); } else setMsg({ k: "del", e: r.error }); }); }}>
          {msg?.k === "del" && msg.e && <Alert>{err(msg.e)}</Alert>}
          <p className="text-sm text-ink-soft">{L(locale, "حذف الحساب يحذف بياناتك الشخصية والطبية، ونحتفظ فقط بسجلات مالية مجهولة الهوية.", "Deleting your account removes your personal and medical data; only anonymised financial records are kept.")}</p>
          <div className="flex gap-2"><input type="password" dir="ltr" className="input" placeholder={L(locale, "كلمة المرور", "Password")} value={del} onChange={(x) => setDel(x.target.value)} required /><Submit pending={pending} variant="secondary">{L(locale, "حذف حسابي", "Delete my account")}</Submit></div>
        </form>
      </Sec>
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
