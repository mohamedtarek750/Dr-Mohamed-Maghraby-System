import { setRequestLocale } from "next-intl/server";
import { Header, Footer } from "@/components/site-chrome";
import { Intro } from "@/components/motion";
import { getClinic } from "@/server/services/clinic";
import { L } from "@/lib/l";
import { WhatsAppFab } from "@/components/whatsapp-fab";

export default async function SiteLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const c = await getClinic();
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">{L(locale, "تخطَّ إلى المحتوى", "Skip to content")}</a>
      <Intro title={locale === "en" ? c.identity.doctorEn : c.identity.doctorAr}
        subtitle={L(locale, "أمراض المخ والأعصاب والطب النفسي", "Neurology and Psychiatry")} skip={L(locale, "تخطي", "Skip")} />
      <Header locale={locale} />
      <main id="main">{children}</main>
      <Footer locale={locale} />
      <WhatsAppFab locale={locale} />
    </>
  );
}
