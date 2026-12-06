import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { StaffTotpSetup, SetupSignOut } from "@/components/dash/auth";
import { L } from "@/lib/l";
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  await requireStaff(locale, undefined, { allowSetup: true });
  return (<><h1 className="text-2xl font-bold">{L(locale, "إعداد التحقق بخطوتين", "Set up two-step verification")}</h1>
    <p className="mb-6 mt-2 text-sm text-ink-soft">{L(locale, "مطلوب لكل الموظفين. ثبّت تطبيق مصادقة مثل Google Authenticator.", "Required for all staff. Install an authenticator app such as Google Authenticator.")}</p><StaffTotpSetup /><SetupSignOut /></>);
}
