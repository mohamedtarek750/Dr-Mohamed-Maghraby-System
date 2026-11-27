import { setRequestLocale } from "next-intl/server";
import { requirePatient } from "@/server/web/current";
import { AccountSettings } from "@/components/account-extra";
import { L } from "@/lib/l";

export default async function Settings({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  return (
    <div>
      <h1 className="mb-4 text-xl font-bold">{L(locale, "الإعدادات", "Settings")}</h1>
      <AccountSettings user={{ email: v.user.email, phone: v.user.phone ?? "", name: v.user.name, locale: v.user.locale, totp: v.user.totpEnabled, emailOtp: v.user.emailOtp2fa, deletionRequested: !!v.user.deletionRequestedAt }} />
    </div>
  );
}
