"use client";
import { useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Alert, DevCode, Field, Submit, useErr } from "./ui/form";
import {
  signInAction, signUpAction, twoFactorAction, verifyEmailAction, resendVerifyAction, startTotpAction, confirmTotpAction,
  enableEmailOtpAction, skip2faPromptAction, forgotAction, resetAction, discardUnverifiedAction,
} from "@/app/actions/auth";
import { L } from "@/lib/l";

type Done = () => void;

export function TwoFactorStep({ method, devCode, onDone }: { method?: string; devCode?: string | null; onDone: Done }) {
  const locale = useLocale(); const err = useErr();
  const [code, setCode] = useState(""); const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  return (
    <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await twoFactorAction({ code }); if (r.ok) onDone(); else setE(r.error); }); }}>
      <p className="text-ink-soft">{method === "email" ? L(locale, "أرسلنا رمزًا من 6 أرقام إلى بريدك.", "We emailed you a 6-digit code.") : L(locale, "اكتب الرمز من تطبيق المصادقة، أو أحد الرموز الاحتياطية.", "Enter the code from your authenticator app, or a backup code.")}</p>
      <DevCode code={devCode} />
      <Field label={L(locale, "رمز التحقق", "Verification code")} error={err(e) ?? undefined}>
        {(id) => <input id={id} className="input text-center font-mono text-lg tracking-widest" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(x) => setCode(x.target.value)} required dir="ltr" />}
      </Field>
      <Submit pending={pending} className="w-full">{L(locale, "تأكيد", "Confirm")}</Submit>
    </form>
  );
}

export function LoginForm({ staff = false, onDone, compact = false }: { staff?: boolean; onDone: (r: { mustChangePassword?: boolean; needs2faSetup?: boolean }) => void; compact?: boolean }) {
  const locale = useLocale(); const err = useErr();
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  const [twofa, setTwofa] = useState<{ method?: string; devCode?: string | null; must?: boolean; setup?: boolean } | null>(null);
  if (twofa) return <TwoFactorStep method={twofa.method} devCode={twofa.devCode} onDone={() => onDone({ mustChangePassword: twofa.must, needs2faSetup: twofa.setup })} />;
  return (
    <form className="space-y-4" onSubmit={(ev) => {
      ev.preventDefault();
      start(async () => {
        const r = await signInAction({ email, password, staff });
        if (!r.ok) return setE(r.error);
        if (r.data!.stage === "2fa") setTwofa({ method: r.data!.method, devCode: r.data!.devCode, must: r.data!.mustChangePassword, setup: r.data!.needs2faSetup });
        else onDone({ mustChangePassword: r.data!.mustChangePassword, needs2faSetup: r.data!.needs2faSetup });
      });
    }}>
      {e && <Alert>{err(e)}</Alert>}
      <Field label={L(locale, "البريد الإلكتروني", "Email")}>{(id) => <input id={id} type="email" className="input" autoComplete="email" value={email} onChange={(x) => setEmail(x.target.value)} required dir="ltr" />}</Field>
      <Field label={L(locale, "كلمة المرور", "Password")}>{(id) => <input id={id} type="password" className="input" autoComplete="current-password" value={password} onChange={(x) => setPassword(x.target.value)} required dir="ltr" />}</Field>
      <Submit pending={pending} className="w-full">{L(locale, "تسجيل الدخول", "Sign in")}</Submit>
      {!compact && <p className="text-center text-sm"><Link href={staff ? "/account/forgot?staff=1" : "/account/forgot"} className="text-crimson underline">{L(locale, "نسيت كلمة المرور؟", "Forgot your password?")}</Link></p>}
    </form>
  );
}

export function SignupForm({ onDone }: { onDone: (devCode: string | null) => void }) {
  const locale = useLocale(); const err = useErr();
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "", consent: false });
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (x: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: x.target.type === "checkbox" ? x.target.checked : x.target.value });
  return (
    <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await signUpAction({ ...f, locale }); if (r.ok) onDone(r.data!.devCode ?? null); else setE(r.error); }); }}>
      {e && <Alert>{err(e)}</Alert>}
      <Field label={L(locale, "اسمك", "Your name")}>{(id) => <input id={id} className="input" autoComplete="name" value={f.name} onChange={set("name")} required minLength={2} />}</Field>
      <Field label={L(locale, "البريد الإلكتروني", "Email")}>{(id) => <input id={id} type="email" className="input" autoComplete="email" value={f.email} onChange={set("email")} required dir="ltr" />}</Field>
      <Field label={L(locale, "رقم الموبايل", "Mobile number")} hint={L(locale, "مثال: 01012345678، أو رقم دولي يبدأ بـ +", "e.g. 01012345678, or an international number starting with +")}>
        {(id) => <input id={id} type="tel" className="input" autoComplete="tel" value={f.phone} onChange={set("phone")} required dir="ltr" />}
      </Field>
      <Field label={L(locale, "كلمة المرور", "Password")} hint={L(locale, "8 أحرف على الأقل", "At least 8 characters")}>{(id) => <input id={id} type="password" className="input" autoComplete="new-password" value={f.password} onChange={set("password")} required minLength={8} dir="ltr" />}</Field>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-1 h-5 w-5 accent-[#a32035]" checked={f.consent} onChange={set("consent")} required />
        <span>{L(locale, "أوافق على ", "I accept the ")}<Link href="/legal/terms" target="_blank" className="text-crimson underline">{L(locale, "شروط الاستخدام", "terms of use")}</Link>{L(locale, " و", " and the ")}<Link href="/legal/privacy" target="_blank" className="text-crimson underline">{L(locale, "سياسة الخصوصية", "privacy policy")}</Link>{L(locale, "، وأوافق صراحة على معالجة بياناتي الصحية لغرض الحجز والعلاج، وعلى حفظها على خوادم آمنة خارج مصر (في ألمانيا).", ", and I explicitly consent to the processing of my health data for booking and treatment, and to it being kept on secure servers outside Egypt (in Germany).")}</span>
      </label>
      <Submit pending={pending} className="w-full">{L(locale, "إنشاء الحساب", "Create account")}</Submit>
    </form>
  );
}

export function VerifyEmailStep({ devCode, onDone, onRestart }: { devCode: string | null; onDone: Done; onRestart?: () => void }) {
  const locale = useLocale(); const err = useErr();
  const [code, setCode] = useState(""); const [e, setE] = useState<string | null>(null); const [dc, setDc] = useState(devCode); const [pending, start] = useTransition();
  return (
    <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await verifyEmailAction({ code }); if (r.ok) onDone(); else setE(r.error); }); }}>
      <p className="text-ink-soft">{L(locale, "أرسلنا رمزًا من 6 أرقام إلى بريدك لتأكيده. يلزم التأكيد قبل إتمام أول حجز.", "We sent a 6-digit code to your email. Verification is needed before your first booking is confirmed.")}</p>
      <DevCode code={dc} />
      <Field label={L(locale, "رمز التأكيد", "Verification code")} error={err(e) ?? undefined}>
        {(id) => <input id={id} className="input text-center font-mono text-lg tracking-widest" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={code} onChange={(x) => setCode(x.target.value)} required dir="ltr" />}
      </Field>
      <div className="flex gap-2">
        <Submit pending={pending} className="flex-1">{L(locale, "تأكيد", "Verify")}</Submit>
        <button type="button" className="btn btn-secondary" onClick={() => start(async () => { const r = await resendVerifyAction(); if (r.ok) setDc(r.data!.devCode ?? null); else setE(r.error); })}>{L(locale, "إعادة الإرسال", "Resend")}</button>
      </div>
      <p className="text-sm text-muted">{L(locale, "لم يصلك الرمز؟ تأكد من مجلد الرسائل غير المرغوب فيها (Spam)، أو", "No code? Check your Spam folder, or")}{" "}
        <button type="button" className="font-semibold text-crimson underline" disabled={pending} onClick={() => start(async () => {
          await discardUnverifiedAction();
          if (onRestart) onRestart(); else window.location.href = (locale === "en" ? "/en" : "") + "/account/signup";
        })}>{L(locale, "سجّل ببريد إلكتروني آخر", "sign up with a different email")}</button>
      </p>
    </form>
  );
}

/** Asked once during sign-up: TOTP app, code by email, or skip. */
export function TwoFactorChoice({ onDone }: { onDone: Done }) {
  const locale = useLocale(); const err = useErr();
  const [stage, setStage] = useState<"ask" | "totp" | "codes">("ask");
  const [qr, setQr] = useState<{ qr: string; secret: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]); const [code, setCode] = useState("");
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  if (stage === "codes") return (
    <div className="space-y-4">
      <Alert kind="ok">{L(locale, "تم تفعيل التحقق بخطوتين. احفظ هذه الرموز الاحتياطية في مكان آمن؛ كل رمز يُستخدم مرة واحدة.", "Two-step verification is on. Keep these backup codes somewhere safe; each works once.")}</Alert>
      <ul className="grid grid-cols-2 gap-2 font-mono text-sm" dir="ltr">{codes.map((c) => <li key={c} className="rounded-lg bg-paper p-2 text-center">{c}</li>)}</ul>
      <button className="btn btn-primary w-full" onClick={onDone}>{L(locale, "متابعة", "Continue")}</button>
    </div>
  );
  if (stage === "totp" && qr) return (
    <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await confirmTotpAction({ code }); if (r.ok) { setCodes(r.data!.backupCodes); setStage("codes"); } else setE(r.error); }); }}>
      <p className="text-ink-soft">{L(locale, "امسح الرمز بتطبيق المصادقة (مثل Google Authenticator) ثم اكتب الرمز الظاهر.", "Scan with your authenticator app (such as Google Authenticator), then enter the code it shows.")}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr.qr} alt="QR" width={200} height={200} className="mx-auto rounded-lg border border-line" />
      <p className="break-all text-center font-mono text-xs text-muted" dir="ltr">{qr.secret}</p>
      <Field label={L(locale, "الرمز", "Code")} error={err(e) ?? undefined}>{(id) => <input id={id} className="input text-center font-mono tracking-widest" inputMode="numeric" value={code} onChange={(x) => setCode(x.target.value)} required dir="ltr" />}</Field>
      <Submit pending={pending} className="w-full">{L(locale, "تفعيل", "Turn on")}</Submit>
    </form>
  );
  return (
    <div className="space-y-3">
      <p className="font-semibold">{L(locale, "هل تريد تفعيل التحقق بخطوتين لحماية بياناتك الطبية؟", "Turn on two-step verification to protect your medical data?")}</p>
      {e && <Alert>{err(e)}</Alert>}
      <button className="btn btn-secondary w-full" disabled={pending} onClick={() => start(async () => { const r = await startTotpAction(); if (r.ok) { setQr(r.data!); setStage("totp"); } else setE(r.error); })}>{L(locale, "تطبيق المصادقة", "Authenticator app")}</button>
      <button className="btn btn-secondary w-full" disabled={pending} onClick={() => start(async () => { const r = await enableEmailOtpAction(); if (r.ok) { setCodes(r.data!.backupCodes); setStage("codes"); } else setE(r.error); })}>{L(locale, "رمز بالبريد الإلكتروني عند كل دخول", "A code by email at each sign-in")}</button>
      <button className="btn btn-ghost w-full" disabled={pending} onClick={() => start(async () => { await skip2faPromptAction(); onDone(); })}>{L(locale, "ليس الآن (يمكن تفعيله لاحقًا من الإعدادات)", "Not now (you can turn it on later in settings)")}</button>
    </div>
  );
}

export function ForgotForm({ staff }: { staff?: boolean }) {
  const locale = useLocale(); const err = useErr();
  const [email, setEmail] = useState(""); const [sent, setSent] = useState(false); const [dc, setDc] = useState<string | null>(null);
  const [code, setCode] = useState(""); const [pw, setPw] = useState(""); const [done, setDone] = useState(false);
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  if (done) return <div className="space-y-4"><Alert kind="ok">{L(locale, "تم تغيير كلمة المرور. سجّل الدخول الآن.", "Your password was changed. Please sign in.")}</Alert><Link href={staff ? "/dashboard/login" : "/account/login"} className="btn btn-primary w-full">{L(locale, "تسجيل الدخول", "Sign in")}</Link></div>;
  if (!sent) return (
    <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await forgotAction({ email, staff: !!staff }); if (r.ok) { setSent(true); setDc(r.data!.code); } else setE(r.error); }); }}>
      {e && <Alert>{err(e)}</Alert>}
      <Field label={L(locale, "البريد الإلكتروني", "Email")}>{(id) => <input id={id} type="email" className="input" value={email} onChange={(x) => setEmail(x.target.value)} required dir="ltr" />}</Field>
      <Submit pending={pending} className="w-full">{L(locale, "أرسل رمز الاستعادة", "Send reset code")}</Submit>
    </form>
  );
  return (
    <form className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await resetAction({ email, code, password: pw, staff: !!staff }); if (r.ok) setDone(true); else setE(r.error); }); }}>
      <Alert kind="info">{L(locale, "إذا كان البريد مسجلًا فستصلك رسالة برمز من 6 أرقام.", "If the email is registered you will receive a 6-digit code.")}</Alert>
      <DevCode code={dc} />
      {e && <Alert>{err(e)}</Alert>}
      <Field label={L(locale, "الرمز", "Code")}>{(id) => <input id={id} className="input text-center font-mono tracking-widest" value={code} onChange={(x) => setCode(x.target.value)} required dir="ltr" />}</Field>
      <Field label={L(locale, "كلمة المرور الجديدة", "New password")}>{(id) => <input id={id} type="password" className="input" autoComplete="new-password" value={pw} onChange={(x) => setPw(x.target.value)} required dir="ltr" />}</Field>
      <Submit pending={pending} className="w-full">{L(locale, "تغيير كلمة المرور", "Change password")}</Submit>
    </form>
  );
}
