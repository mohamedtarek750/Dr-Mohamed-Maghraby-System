"use client";
import { useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { LoginForm } from "../auth-forms";
import { Alert, Field, Submit, useErr } from "../ui/form";
import { setFirstPasswordAction } from "@/app/actions/staff";
import { acceptInviteAction, startTotpAction, confirmTotpAction, signOutAction } from "@/app/actions/auth";
import { L } from "@/lib/l";

export function StaffLogin() {
  const router = useRouter();
  return <LoginForm staff onDone={(r) => { router.replace(r.needs2faSetup ? "/dashboard/setup/2fa" : r.mustChangePassword ? "/dashboard/setup/password" : "/dashboard"); router.refresh(); }} />;
}

export function FirstPassword() {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  return (
    <form className="space-y-4" onSubmit={(ev) => {
      ev.preventDefault();
      if (pw !== pw2) return setE("mismatch");
      start(async () => { const r = await setFirstPasswordAction({ password: pw }); if (r.ok) { router.replace("/dashboard"); router.refresh(); } else setE(r.error); });
    }}>
      {e && <Alert>{e === "mismatch" ? L(locale, "كلمتا المرور غير متطابقتين.", "The passwords do not match.") : err(e)}</Alert>}
      <Field label={L(locale, "كلمة المرور الجديدة", "New password")} hint={L(locale, "10 أحرف على الأقل وتشمل حرفًا ورقمًا ورمزًا، ومختلفة عن كلمة المرور الأولى.", "At least 10 characters with a letter, a number and a symbol, different from the initial password.")}>
        {(id) => <input id={id} type="password" dir="ltr" autoComplete="new-password" className="input" value={pw} onChange={(x) => setPw(x.target.value)} required />}
      </Field>
      <Field label={L(locale, "تأكيد كلمة المرور", "Confirm password")}>{(id) => <input id={id} type="password" dir="ltr" autoComplete="new-password" className="input" value={pw2} onChange={(x) => setPw2(x.target.value)} required />}</Field>
      <Submit pending={pending} className="w-full">{L(locale, "حفظ والمتابعة", "Save and continue")}</Submit>
    </form>
  );
}

export function AcceptInvite({ token }: { token: string }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [pw, setPw] = useState(""); const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  return (
    <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await acceptInviteAction({ token, password: pw }); if (r.ok) { router.replace("/dashboard"); router.refresh(); } else setE(r.error); }); }}>
      {e && <Alert>{err(e)}</Alert>}
      <Field label={L(locale, "اختر كلمة المرور", "Choose a password")} hint={L(locale, "10 أحرف على الأقل وتشمل حرفًا ورقمًا ورمزًا.", "At least 10 characters with a letter, a number and a symbol.")}>
        {(id) => <input id={id} type="password" dir="ltr" autoComplete="new-password" className="input" value={pw} onChange={(x) => setPw(x.target.value)} required />}
      </Field>
      <Submit pending={pending} className="w-full">{L(locale, "حفظ", "Save")}</Submit>
    </form>
  );
}

/** Mandatory authenticator setup (only when STAFF_2FA_REQUIRED=true). */
export function StaffTotpSetup() {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [qr, setQr] = useState<{ qr: string; secret: string } | null>(null); const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null); const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  if (codes) return (
    <div className="space-y-4">
      <Alert kind="ok">{L(locale, "تم التفعيل. احفظ الرموز الاحتياطية.", "Enabled. Keep your backup codes.")}</Alert>
      <ul className="grid grid-cols-2 gap-2 font-mono text-sm" dir="ltr">{codes.map((c) => <li key={c} className="rounded bg-paper p-2 text-center">{c}</li>)}</ul>
      <button className="btn btn-primary w-full" onClick={() => { router.replace("/dashboard"); router.refresh(); }}>{L(locale, "متابعة", "Continue")}</button>
    </div>
  );
  if (!qr) return (
    <div className="space-y-3">
      {e && <Alert>{err(e)}</Alert>}
      <button className="btn btn-primary w-full" disabled={pending} onClick={() => start(async () => { setE(null); const r = await startTotpAction(); if (r.ok) setQr(r.data!); else setE(r.error); })}>{L(locale, "ابدأ الإعداد", "Start setup")}</button>
    </div>
  );
  return (
    <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await confirmTotpAction({ code }); if (r.ok) setCodes(r.data!.backupCodes); else setE(r.error); }); }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr.qr} alt="QR" width={200} height={200} className="mx-auto rounded border border-line" />
      <p className="break-all text-center font-mono text-xs text-muted" dir="ltr">{qr.secret}</p>
      {e && <Alert>{err(e)}</Alert>}
      <Field label={L(locale, "الرمز من التطبيق", "Code from the app")}>{(id) => <input id={id} className="input text-center font-mono tracking-widest" dir="ltr" value={code} onChange={(x) => setCode(x.target.value)} required />}</Field>
      <Submit pending={pending} className="w-full">{L(locale, "تفعيل", "Enable")}</Submit>
    </form>
  );
}

/** On the forced setup screens: a way out to sign in again (or as someone else). */
export function SetupSignOut() {
  const locale = useLocale(); const router = useRouter(); const [pending, start] = useTransition();
  return <button type="button" className="mt-4 w-full text-center text-sm text-muted underline" disabled={pending}
    onClick={() => start(async () => { await signOutAction(); router.replace("/dashboard/login"); router.refresh(); })}>{L(locale, "تسجيل الخروج", "Sign out")}</button>;
}
