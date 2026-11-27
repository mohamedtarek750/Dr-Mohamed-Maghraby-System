import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { MapPin, Phone } from "lucide-react";
import { getClinic, WEEKDAYS } from "@/server/services/clinic";
import { JsonLd, pageMeta } from "@/lib/seo";
import { breadcrumbs, clinicJsonLd } from "@/lib/jsonld";
import { Link } from "@/i18n/navigation";
import { L, money } from "@/lib/l";
import { fmtTime12 } from "@/server/lib/time";
import { Reveal } from "@/components/motion";

type P = { params: Promise<{ locale: string; slug: string }> };

export async function generateMetadata({ params }: P) {
  const { locale, slug } = await params;
  const c = await getClinic();
  const b = c.branches.find((x) => x.slug === slug);
  if (!b) return {};
  const titles: Record<string, [string, string]> = {
    mohandessin: ["دكتور مخ وأعصاب المهندسين – د. محمد مغربي (جامعة الدول العربية)", "Neurologist in Mohandessin – Dr. Mohamed Maghraby (Gameat El Dowal)"],
    "fifth-settlement": ["دكتور نفسي التجمع الخامس – د. محمد مغربي (CMC)", "Psychiatrist in New Cairo – Dr. Mohamed Maghraby (CMC, Fifth Settlement)"],
    online: ["كشف نفسي أونلاين – استشارة د. محمد مغربي عبر زووم", "Online psychiatry consultation Egypt – Dr. Mohamed Maghraby on Zoom"],
  };
  const t = titles[slug] ?? [b.nameAr, b.nameEn];
  return pageMeta(locale, `/branches/${slug}`, L(locale, t[0], t[1]),
    L(locale, `${b.nameAr}: ${b.addressAr}. سعر الكشف ${b.prices.regular} جنيه. احجز أونلاين.`, `${b.nameEn}: ${b.addressEn}. Visit price ${b.prices.regular} EGP. Book online.`));
}

export default async function BranchPage({ params }: P) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const c = await getClinic();
  const b = c.branches.find((x) => x.slug === slug);
  if (!b) notFound();
  const en = locale === "en";
  const ld = clinicJsonLd({ ...c, branches: [b] }, locale);
  return (
    <div className="mx-auto max-w-4xl px-4 py-12">
      <JsonLd data={ld} />
      <JsonLd data={breadcrumbs([{ name: L(locale, "الرئيسية", "Home"), path: "/" }, { name: L(locale, "العيادات", "Clinics"), path: "/branches" }, { name: en ? b.nameEn : b.nameAr, path: `/branches/${b.slug}` }], locale)} />
      <Reveal>
        <p className="text-sm text-muted">{en ? c.identity.doctorEn : c.identity.doctorAr}</p>
        <h1 className="mt-1 text-3xl font-bold">{en ? b.nameEn : b.nameAr}</h1>
      </Reveal>
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <section className="card p-6">
          <h2 className="font-bold">{b.isOnline ? L(locale, "عن الاستشارة", "About the consultation") : L(locale, "العنوان", "Address")}</h2>
          <p className="mt-3 flex gap-2 text-ink-soft"><MapPin size={18} className="mt-1 shrink-0 text-crimson" aria-hidden />{en ? b.addressEn : b.addressAr}</p>
          {(en ? b.landmarksEn : b.landmarksAr) && <p className="mt-2 text-sm text-muted">{en ? b.landmarksEn : b.landmarksAr}</p>}
          {b.mapUrl && <a href={b.mapUrl} target="_blank" rel="noopener" className="btn btn-secondary btn-sm mt-4">{L(locale, "افتح الخريطة", "Open map")}</a>}
          <div className="mt-5 space-y-1 text-sm">
            {c.contact.numbers.map((n) => <p key={n} className="flex items-center gap-2"><Phone size={14} aria-hidden /><a dir="ltr" href={`tel:${n}`} className="hover:text-crimson">{n}</a></p>)}
          </div>
        </section>
        <section className="card p-6">
          <h2 className="font-bold">{L(locale, "المواعيد", "Schedule")}</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {b.periods.map((p, i) => (
              <li key={i} className="flex justify-between gap-4 border-b border-line pb-2 last:border-0">
                <span>{WEEKDAYS[p.weekday][en ? 1 : 0]}</span><span>{fmtTime12(p.startTime, locale)} – {fmtTime12(p.endTime, locale)}</span>
              </li>
            ))}
          </ul>
          <h2 className="mt-6 font-bold">{L(locale, "الأسعار", "Prices")}</h2>
          <p className="mt-2 text-sm">{L(locale, "كشف عادي", "Regular visit")}: <b>{money(b.prices.regular, locale)}</b></p>
          <p className="mt-1 text-sm">{L(locale, "كشف مستعجل", "Urgent visit")}: <b>{b.prices.urgentOffered ? money(b.prices.urgent, locale) : L(locale, "غير متاح", "Not offered")}</b></p>
          <p className="mt-3 text-xs text-muted">{L(locale, "سعر المتابعة مثل سعر الكشف الأول. الدخول بأسبقية الحضور داخل الفترة.", "A follow-up costs the same as a first visit. Entry is in order of arrival within the period.")}</p>
          <Link href={`/book?branch=${b.slug}`} className="btn btn-primary mt-5 w-full">{L(locale, "احجز في هذا الفرع", "Book at this clinic")}</Link>
        </section>
      </div>
    </div>
  );
}
