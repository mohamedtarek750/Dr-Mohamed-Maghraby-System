"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { useRouter, Link } from "@/i18n/navigation";
import { LoginForm, SignupForm, TwoFactorChoice, VerifyEmailStep, ForgotForm } from "./auth-forms";
import { L } from "@/lib/l";

/** Only a path on this site: "/x" (never "//host", "/\\host" or anything a browser could read as another site). */
const safeNext = (n?: string | null) => (n && /^\/(?![\/\\])[^\\\s]*$/.test(n) ? n : null);

export function PatientLoginPage({ next }: { next?: string }) {
  const locale = useLocale(); const router = useRouter();
  return (
    <div className="card mx-auto max-w-md p-6 sm:p-8">
      <h1 className="text-2xl font-bold">{L(locale, "تسجيل الدخول", "Sign in")}</h1>
      <div className="mt-6"><LoginForm onDone={() => { router.replace(safeNext(next) ?? "/account"); router.refresh(); }} /></div>
      <p className="mt-6 text-center text-sm">{L(locale, "ليس لديك حساب؟", "No account yet?")} <Link href={`/account/signup${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-crimson underline">{L(locale, "أنشئ حسابًا", "Create one")}</Link></p>
    </div>
  );
}

export function PatientSignupPage({ next }: { next?: string }) {
  const locale = useLocale(); const router = useRouter();
  const [stage, setStage] = useState<"form" | "verify" | "2fa">("form");
  const [dc, setDc] = useState<string | null>(null);
  const finish = () => { router.replace(safeNext(next) ?? "/account"); router.refresh(); };
  return (
    <div className="card mx-auto max-w-md p-6 sm:p-8">
      <h1 className="text-2xl font-bold">{stage === "form" ? L(locale, "إنشاء حساب", "Create an account") : stage === "verify" ? L(locale, "تأكيد البريد الإلكتروني", "Verify your email") : L(locale, "حماية حسابك", "Protect your account")}</h1>
      <div className="mt-6">
        {stage === "form" && <SignupForm onDone={(c) => { setDc(c); setStage("verify"); }} />}
        {stage === "verify" && <VerifyEmailStep devCode={dc} onDone={() => setStage("2fa")} />}
        {stage === "2fa" && <TwoFactorChoice onDone={finish} />}
      </div>
      {stage === "form" && <p className="mt-6 text-center text-sm">{L(locale, "لديك حساب؟", "Have an account?")} <Link href={`/account/login${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-crimson underline">{L(locale, "سجّل الدخول", "Sign in")}</Link></p>}
    </div>
  );
}

export function ForgotPage({ staff }: { staff?: boolean }) {
  const locale = useLocale();
  return (
    <div className="card mx-auto max-w-md p-6 sm:p-8">
      <h1 className="text-2xl font-bold">{L(locale, "استعادة كلمة المرور", "Reset your password")}</h1>
      <div className="mt-6"><ForgotForm staff={staff} /></div>
    </div>
  );
}

export function VerifyPage({ devCode }: { devCode: string | null }) {
  const locale = useLocale(); const router = useRouter();
  return (
    <div className="card mx-auto max-w-md p-6 sm:p-8">
      <h1 className="text-2xl font-bold">{L(locale, "تأكيد البريد الإلكتروني", "Verify your email")}</h1>
      <div className="mt-6"><VerifyEmailStep devCode={devCode} onDone={() => { router.replace("/account"); router.refresh(); }} /></div>
    </div>
  );
}
