import { setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { ForgotPage } from "@/components/auth-pages";
import { noindex } from "@/lib/seo";
export const metadata = noindex;
export default async function Page({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ staff?: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const { staff } = await searchParams;
  // the team resets its password inside the staff pages (older links still land here)
  if (staff) redirect(`${locale === "en" ? "/en" : ""}/dashboard/forgot`);
  return <div className="px-4 py-12"><ForgotPage /></div>;
}
