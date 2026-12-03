import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { Section } from "@/components/dash/kit";
import { PasswordChange, EmailChange, TwoFactorSettings, SignOutOthers } from "@/components/account-extra";
import { env } from "@/server/lib/env";
import { L } from "@/lib/l";

export default async function Me({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale);
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "حسابي", "My account")}</h1>
      <Section title={L(locale, "البريد الإلكتروني", "Email")}><EmailChange current={v.user.email} /></Section>
      <Section title={L(locale, "تغيير كلمة المرور", "Change password")}><PasswordChange staff /></Section>
      <Section title={L(locale, "التحقق بخطوتين", "Two-step verification")}>
        {!env.staff2fa() && <p className="mb-2 text-xs text-muted">{L(locale, "اختياري حاليًا (فترة التجربة). سيصبح إجباريًا عند التسليم.", "Optional for now (trial period). It becomes mandatory at handover.")}</p>}
        <TwoFactorSettings totp={v.user.totpEnabled} emailOtp={v.user.emailOtp2fa} canDisable={!env.staff2fa()} />
      </Section>
      <Section title={L(locale, "الأجهزة", "Devices")}><SignOutOthers /></Section>
    </div>
  );
}
