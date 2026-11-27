import { setRequestLocale } from "next-intl/server";
import { getContent } from "@/server/services/clinic";
import { JsonLd, pageMeta, parseFaq } from "@/lib/seo";
import { L } from "@/lib/l";
import { fmtDate } from "@/server/lib/time";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return pageMeta(locale, "/faq", L(locale, "الأسئلة الشائعة – حجز د. محمد مغربي", "FAQ – Booking Dr. Mohamed Maghraby"),
    L(locale, "كيف أحجز، أسعار الكشف، الكشف المستعجل، الاستشارة الأونلاين، التغيير والإلغاء، والدفع بإنستاباي.", "How to book, visit prices, urgent visits, online consultation, changes and cancellations, and paying by InstaPay."));
}

export default async function Faq({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { faq } = await getContent(["faq"]);
  const items = faq ? parseFaq(locale === "en" ? faq.en : faq.ar) : [];
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <JsonLd data={{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })) }} />
      <h1 className="text-3xl font-bold">{L(locale, "الأسئلة الشائعة", "Frequently asked questions")}</h1>
      <div className="mt-6 space-y-3">
        {items.map((i) => (
          <details key={i.q} className="card group p-5">
            <summary className="cursor-pointer list-none font-semibold marker:hidden">{i.q}</summary>
            <p className="mt-3 leading-relaxed text-ink-soft">{i.a}</p>
          </details>
        ))}
      </div>
      {faq && <p className="mt-6 text-xs text-muted">{L(locale, "آخر تحديث", "Last updated")}: {fmtDate(faq.updatedAt, locale)}</p>}
    </div>
  );
}
