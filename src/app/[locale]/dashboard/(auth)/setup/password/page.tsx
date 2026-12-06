import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { FirstPassword, SetupSignOut } from "@/components/dash/auth";
import { L } from "@/lib/l";
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  await requireStaff(locale, undefined, { allowSetup: true });
  return (<><h1 className="text-2xl font-bold">{L(locale, "اختر كلمة مرور جديدة", "Choose a new password")}</h1>
    <p className="mb-6 mt-2 text-sm text-ink-soft">{L(locale, "هذه أول مرة تدخل فيها. اختر كلمة مرور خاصة بك قبل استخدام لوحة التحكم.", "This is your first sign-in. Choose your own password before using the dashboard.")}</p><FirstPassword /><SetupSignOut /></>);
}
