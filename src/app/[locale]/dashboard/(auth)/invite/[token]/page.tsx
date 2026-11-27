import { setRequestLocale } from "next-intl/server";
import { AcceptInvite } from "@/components/dash/auth";
import { L } from "@/lib/l";
export default async function Page({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale, token } = await params; setRequestLocale(locale);
  return (<><h1 className="mb-6 text-2xl font-bold">{L(locale, "تفعيل حساب الموظف", "Activate your staff account")}</h1><AcceptInvite token={token} /></>);
}
