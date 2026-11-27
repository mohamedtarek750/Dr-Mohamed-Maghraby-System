import Image from "next/image";
import fs from "node:fs";
import path from "node:path";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getClinic, getContent } from "@/server/services/clinic";
import { BranchCard, daysText } from "@/components/branch-card";
import { Reveal, Stagger } from "@/components/motion";
import { JsonLd, pageMeta } from "@/lib/seo";
import { clinicJsonLd } from "@/lib/jsonld";
import { L, money } from "@/lib/l";
import { fmtDate } from "@/server/lib/time";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return pageMeta(locale, "/",
    L(locale, "د. محمد مغربي | دكتور مخ وأعصاب وطب نفسي – المهندسين والتجمع الخامس وأونلاين", "Dr. Mohamed Maghraby | Neurologist & Psychiatrist – Mohandessin, New Cairo & Online"),
    L(locale, "احجز مع د. محمد مغربي، استشاري أمراض المخ والأعصاب والطب النفسي، في عيادة المهندسين (جامعة الدول) والتجمع الخامس (CMC) أو استشارة أونلاين.",
      "Book with Dr. Mohamed Maghraby, neurology and psychiatry, at the Mohandessin (Gameat El Dowal) and Fifth Settlement (CMC) clinics, or online."));
}

export const portrait = () => { try { return fs.existsSync(path.join(process.cwd(), "public/brand/doctor-portrait.jpg")); } catch { return false; } };

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const c = await getClinic();
  const content = await getContent(["home.hero"]);
  const en = locale === "en";
  const hero = content["home.hero"];
  const glance = c.branches.map((b) => {
    const name = en ? b.nameEn : b.nameAr;
    const prices = b.prices.urgentOffered
      ? L(locale, `${money(b.prices.regular, locale)} للكشف العادي و${money(b.prices.urgent, locale)} للمستعجل`, `${money(b.prices.regular, locale)} regular, ${money(b.prices.urgent, locale)} urgent`)
      : money(b.prices.regular, locale);
    return `${name}: ${daysText(b, locale)} — ${prices}.`;
  });
  return (
    <>
      <JsonLd data={clinicJsonLd(c, locale)} />
      <section className="bg-paper">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 md:grid-cols-[1.2fr_1fr] md:py-20">
          <Reveal>
            <p className="chip bg-blush text-crimson">{L(locale, "أمراض المخ والأعصاب والطب النفسي", "Neurology and Psychiatry")}</p>
            <h1 className="mt-4 text-3xl font-bold leading-tight sm:text-5xl">{en ? c.identity.doctorEn : c.identity.doctorAr}</h1>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-ink-soft">{hero ? (en ? hero.en : hero.ar) : ""}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/book" className="btn btn-primary">{L(locale, "احجز موعدك الآن", "Book your appointment")}</Link>
              <Link href="/online" className="btn btn-secondary">{L(locale, "استشارة أونلاين", "Online consultation")}</Link>
            </div>
          </Reveal>
          <Reveal delay={0.1} className="justify-self-center">
            {portrait() ? (
              <Image src="/brand/doctor-portrait.jpg" alt={en ? c.identity.doctorEn : c.identity.doctorAr} width={360} height={440} priority className="rounded-3xl object-cover shadow-sm" />
            ) : (
              <div aria-hidden className="grid h-[300px] w-[260px] place-items-center rounded-3xl border border-line bg-white text-center text-sm text-muted sm:h-[380px] sm:w-[320px]">
                <span><span className="mx-auto mb-3 block h-20 w-20 rounded-full bg-blush" />{L(locale, "صورة الدكتور", "Doctor's photo")}</span>
              </div>
            )}
          </Reveal>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-12" aria-labelledby="glance">
        <Reveal>
          <h2 id="glance" className="text-2xl font-bold">{L(locale, "نظرة سريعة", "At a glance")}</h2>
          <div className="card mt-4 space-y-2 p-6 leading-loose text-ink-soft">
            <p>{L(locale,
              `${c.identity.doctorAr} طبيب متخصص في أمراض المخ والأعصاب والطب النفسي، ويستقبل المرضى في عيادتين بالقاهرة والجيزة، ويقدم استشارات أونلاين عبر زووم داخل مصر وخارجها.`,
              `${c.identity.doctorEn} is a doctor specialising in neurology and psychiatry. He sees patients at two clinics in Cairo and Giza and offers online consultations on Zoom inside and outside Egypt.`)}</p>
            {glance.map((g) => <p key={g}>{g}</p>)}
            <p>{L(locale,
              `للحجز: اضغط «احجز الآن» واختر العيادة واليوم والفترة ثم ادفع أونلاين أو بتحويل إنستاباي أو فودافون كاش. للاستفسار: ${c.contact.numbers.join("، ")} (واتساب)، يوميًا من ${c.contact.open} إلى ${c.contact.close}.`,
              `To book: tap “Book now”, choose the clinic, day and period, then pay online or by InstaPay or Vodafone Cash transfer. Enquiries: ${c.contact.numbers.join(", ")} (WhatsApp), every day ${c.contact.open}–${c.contact.close}.`)}</p>
          </div>
          <p className="mt-2 text-xs text-muted">{L(locale, "آخر تحديث", "Last updated")}: {fmtDate(new Date(), locale)}</p>
        </Reveal>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-6" aria-labelledby="br">
        <h2 id="br" className="text-2xl font-bold">{L(locale, "العيادات والأسعار", "Clinics and prices")}</h2>
        <Stagger className="mt-5 grid gap-4 md:grid-cols-3">
          {c.branches.map((b) => <BranchCard key={b.id} b={b} locale={locale} />)}
        </Stagger>
        <p className="mt-4 text-sm text-muted">{L(locale, "الدخول بأسبقية الحضور داخل الفترة المحجوزة.", "Entry is in order of arrival within the booked period.")}</p>
      </section>
    </>
  );
}
