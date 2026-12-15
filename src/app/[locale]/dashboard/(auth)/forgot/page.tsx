import { setRequestLocale } from "next-intl/server";
import { ForgotForm } from "@/components/auth-forms";
import { Link } from "@/i18n/navigation";
import { L } from "@/lib/l";

/** Password reset for the team, inside the staff pages (the patient one lives on the public site). */
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  return (
    <>
      <h1 className="mb-6 text-2xl font-bold">{L(locale, "استعادة كلمة مرور الموظف", "Reset your staff password")}</h1>
      <ForgotForm staff />
      <p className="mt-4 text-center text-sm"><Link href="/dashboard/login" className="font-semibold text-crimson">{L(locale, "العودة لتسجيل الدخول", "Back to sign-in")}</Link></p>
    </>
  );
}
