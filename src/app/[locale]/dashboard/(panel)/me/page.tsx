import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { SecurityRows, SettingGroup } from "@/components/account-extra";
import { env } from "@/server/lib/env";
import { L } from "@/lib/l";
import { eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { emailChoices } from "@/server/lib/staff-emails";
import { FOLLOWS } from "@/server/lib/permissions";
import { EmailChoices } from "@/components/dash/email-choices";

export default async function Me({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale);
  const [role] = v.user.roleId ? await db.select({ isOwner: schema.roles.isOwner, key: schema.roles.key }).from(schema.roles).where(eq(schema.roles.id, v.user.roleId)) : [];
  const choices = emailChoices(v.user.emailPrefs, !!role?.isOwner, (p) => (v.perms as Set<string>).has(p), !!(role && FOLLOWS[role.key]), v.user.emailAccess);
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "حسابي", "My account")}</h1>
      <SettingGroup title={v.user.name || L(locale, "الدخول والأمان", "Sign-in and security")}>
        <SecurityRows email={v.user.email} totp={v.user.totpEnabled} emailOtp={v.user.emailOtp2fa} staff canDisable2fa={!env.staff2fa()} />
      </SettingGroup>
      {role?.isOwner ? (
        <section className="card space-y-2 p-5">
          <h2 className="font-bold">{L(locale, "رسائل البريد التي تصلني", "E-mails I receive")}</h2>
          <p className="text-sm text-muted">{L(locale, "كل الرسائل وخياراتها في صفحة واحدة: التقارير والتنبيهات ومواعيدها.", "Every e-mail and its options on one page: reports, alerts and their times.")}</p>
          <Link href="/dashboard/emails" className="btn btn-secondary btn-sm">{L(locale, "فتح صفحة رسائل البريد", "Open the e-mails page")}</Link>
        </section>
      ) : choices.length > 0 && (
        <SettingGroup title={L(locale, "رسائل البريد التي تصلني", "E-mails I receive")}>
          <EmailChoices choices={choices.map((c) => ({ key: c.key, on: c.on, label: locale === "en" ? c.en : c.ar, hint: locale === "en" ? c.hintEn : c.hintAr }))} offered={choices.some((c) => c.allowedByOwner)} />
        </SettingGroup>
      )}
      {!env.staff2fa() && <p className="text-xs text-muted">{L(locale, "التحقق بخطوتين اختياري حاليًا (فترة التجربة)، وسيصبح إجباريًا عند التسليم.", "Two-step verification is optional for now (trial period) and becomes mandatory at handover.")}</p>}
    </div>
  );
}
