import { setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { StaffLogin } from "@/components/dash/auth";
import { currentViewer } from "@/server/web/current";
import { L } from "@/lib/l";
export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const v = await currentViewer();
  if (v?.user.kind === "staff") redirect(locale === "en" ? "/en/dashboard" : "/dashboard");
  return (<><h1 className="mb-6 text-2xl font-bold">{L(locale, "دخول الموظفين", "Staff sign-in")}</h1><StaffLogin /></>);
}
