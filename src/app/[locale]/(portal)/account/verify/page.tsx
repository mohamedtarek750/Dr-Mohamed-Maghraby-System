import { setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { requirePatient } from "@/server/web/current";
import { VerifyPage } from "@/components/auth-pages";
import { sendVerifyEmail } from "@/server/auth/core";

export default async function Verify({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  if (v.user.emailVerifiedAt) redirect(locale === "en" ? "/en/account" : "/account");
  let code: string | null = null;
  try { code = await sendVerifyEmail(v.user.id, v.user.email); } catch { code = null; }
  return <VerifyPage devCode={code} />;
}
