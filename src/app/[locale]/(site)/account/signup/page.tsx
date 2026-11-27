import { setRequestLocale } from "next-intl/server";
import { PatientSignupPage } from "@/components/auth-pages";
import { noindex } from "@/lib/seo";
export const metadata = noindex;
export default async function Page({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ next?: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const { next } = await searchParams;
  return <div className="px-4 py-12"><PatientSignupPage next={next} /></div>;
}
