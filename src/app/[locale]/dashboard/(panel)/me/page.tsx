import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { SecurityRows, SettingGroup } from "@/components/account-extra";
import { env } from "@/server/lib/env";
import { L } from "@/lib/l";

export default async function Me({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale);
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "حسابي", "My account")}</h1>
      <SettingGroup title={v.user.name || L(locale, "الدخول والأمان", "Sign-in and security")}>
        <SecurityRows email={v.user.email} totp={v.user.totpEnabled} emailOtp={v.user.emailOtp2fa} staff canDisable2fa={!env.staff2fa()} />
      </SettingGroup>
      {!env.staff2fa() && <p className="text-xs text-muted">{L(locale, "التحقق بخطوتين اختياري حاليًا (فترة التجربة)، وسيصبح إجباريًا عند التسليم.", "Two-step verification is optional for now (trial period) and becomes mandatory at handover.")}</p>}
    </div>
  );
}
