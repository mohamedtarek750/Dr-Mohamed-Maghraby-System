import { setRequestLocale } from "next-intl/server";
import { getClinic, getContent } from "@/server/services/clinic";
import { pageMeta, Prose } from "@/lib/seo";
import { Link } from "@/i18n/navigation";
import { L } from "@/lib/l";
import { daysText, periodsText } from "@/components/branch-card";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return pageMeta(locale, "/online", L(locale, "كشف نفسي أونلاين واستشارة مخ وأعصاب عبر زووم – د. محمد مغربي", "Online psychiatry & neurology consultation – Dr. Mohamed Maghraby"),
    L(locale, "احجز استشارة أونلاين مع د. محمد مغربي عبر زووم من داخل مصر أو خارجها.", "Book an online consultation with Dr. Mohamed Maghraby on Zoom from inside or outside Egypt."));
}

export default async function Online({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const c = await getClinic();
  const b = c.branches.find((x) => x.isOnline);
  const { "legal.telemedicine": tm } = await getContent(["legal.telemedicine"]);
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">{L(locale, "الاستشارة الأونلاين", "Online consultation")}</h1>
      <p className="mt-3 text-lg text-ink-soft">{L(locale, "استشارة فيديو عبر زووم مع د. محمد مغربي، متاحة داخل مصر وخارجها. اختر اليوم المناسب، وبعد الحجز يتواصل معك فريق العيادة لتحديد الساعة بالتنسيق مع الدكتور.", "A video consultation on Zoom with Dr. Mohamed Maghraby, available inside and outside Egypt. Choose a day; after booking, the clinic team contacts you to set the time with the doctor.")}</p>
      {b && (
        <div className="card mt-6 p-6">
          <p><b>{L(locale, "الأيام", "Days")}:</b> {daysText(b, locale)}</p>
          <p className="mt-1"><b>{L(locale, "المواعيد", "Times")}:</b> {periodsText(b, locale)}</p>
          <p className="mt-3 text-sm text-muted">{L(locale, "يُرسل رابط زووم بعد تأكيد الحجز على صفحة الحجز وبالبريد الإلكتروني.", "The Zoom link is sent after the booking is confirmed, on the booking page and by email.")}</p>
          <Link href={`/book?branch=${b.slug}`} className="btn btn-primary mt-5">{L(locale, "احجز استشارة أونلاين", "Book an online consultation")}</Link>
        </div>
      )}
      {tm && <div className="mt-8"><Prose text={locale === "en" ? tm.en : tm.ar} /></div>}
    </div>
  );
}
