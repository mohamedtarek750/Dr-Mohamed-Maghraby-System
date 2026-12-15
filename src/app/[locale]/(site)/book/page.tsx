import { setRequestLocale } from "next-intl/server";
import { getClinic } from "@/server/services/clinic";
import { BookingWizard } from "@/components/booking-wizard";
import { daysText } from "@/components/branch-card";
import { pageMeta } from "@/lib/seo";
import { EmergencyNote } from "@/components/emergency-note";
import { L } from "@/lib/l";
import { Link } from "@/i18n/navigation";
import { Home } from "lucide-react";
import { redirect } from "next/navigation";
import { currentViewer } from "@/server/web/current";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return pageMeta(locale, "/book", L(locale, "حجز دكتور محمد مغربي – احجز موعدك أونلاين", "Book Dr. Mohamed Maghraby – book your appointment online"),
    L(locale, "احجز كشفك مع د. محمد مغربي في المهندسين أو التجمع الخامس أو أونلاين.", "Book your visit with Dr. Mohamed Maghraby in Mohandessin, Fifth Settlement or online."), { noindex: true });
}

export default async function BookPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ branch?: string; date?: string; period?: string; after?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { branch, date, period, after } = await searchParams;
  // a signed-in patient books inside their account, away from the public pages
  const viewer = await currentViewer();
  if (viewer?.user.kind === "patient") {
    const q = new URLSearchParams(Object.entries({ branch, date, period, after }).filter((x): x is [string, string] => typeof x[1] === "string")).toString();
    redirect(`${locale === "en" ? "/en" : ""}/account/book${q ? `?${q}` : ""}`);
  }
  const uuid = /^[0-9a-f-]{36}$/;
  const again = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && period && uuid.test(period) ? { date, period, after: after && uuid.test(after) ? after : null } : undefined;
  const c = await getClinic();
  return (
    <>
      <div className="mx-auto max-w-2xl px-4 pt-4">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-crimson"><Home size={16} aria-hidden />{L(locale, "الصفحة الرئيسية", "Home page")}</Link>
      </div>
      <BookingWizard initialBranch={branch} again={again} policy={{ ...c.policy, receiptWindowMin: c.transfer.receiptWindowMin, whatsapp: c.transfer.whatsapp }}
        branches={c.branches.map((b) => ({ id: b.id, slug: b.slug, nameAr: b.nameAr, nameEn: b.nameEn, addressAr: b.addressAr, addressEn: b.addressEn, isOnline: b.isOnline, prices: b.prices, daysText: daysText(b, locale) }))} />
      <div className="mx-auto max-w-2xl px-4 pb-4"><EmergencyNote locale={locale} number={c.contact.emergency} /></div>
      <p className="mx-auto max-w-2xl px-4 pb-6 text-xs text-muted">{L(locale, "هذا الموقع للحجز فقط ولا يقدم نصيحة طبية. في الطوارئ توجه لأقرب مستشفى أو اتصل بالإسعاف 123.", "This site is for booking only and gives no medical advice. In an emergency go to the nearest hospital or call the ambulance on 123.")}</p>
    </>
  );
}
