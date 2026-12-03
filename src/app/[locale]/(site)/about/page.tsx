import Image from "next/image";
import { setRequestLocale } from "next-intl/server";
import { getClinic, getContent } from "@/server/services/clinic";
import { JsonLd, pageMeta, Prose } from "@/lib/seo";
import { breadcrumbs } from "@/lib/jsonld";
import { Reveal } from "@/components/motion";
import { Link } from "@/i18n/navigation";
import { L } from "@/lib/l";
import { SocialLinks } from "@/components/social-links";
import { fmtDate } from "@/server/lib/time";
import { portrait } from "../page";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return pageMeta(locale, "/about", L(locale, "عن د. محمد مغربي – مخ وأعصاب وطب نفسي", "About Dr. Mohamed Maghraby – Neurology & Psychiatry"),
    L(locale, "تعرّف على د. محمد مغربي، طبيب أمراض المخ والأعصاب والطب النفسي، ومواعيد عياداته.", "About Dr. Mohamed Maghraby, neurology and psychiatry doctor, and his clinic hours."));
}

export default async function About({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const c = await getClinic();
  const { "about.bio": bio } = await getContent(["about.bio"]);
  const name = locale === "en" ? c.identity.doctorEn : c.identity.doctorAr;
  return (
    <div className="mx-auto max-w-4xl px-4 py-12">
      <JsonLd data={breadcrumbs([{ name: L(locale, "الرئيسية", "Home"), path: "/" }, { name: L(locale, "عن الدكتور", "About"), path: "/about" }], locale)} />
      <Reveal>
        <h1 className="text-3xl font-bold">{name}</h1>
        <p className="mt-2 text-ink-soft">{L(locale, "أمراض المخ والأعصاب والطب النفسي", "Neurology and Psychiatry")}</p>
      </Reveal>
      <div className="mt-8 grid gap-8 md:grid-cols-[240px_1fr]">
        {portrait() ? <Image src="/brand/doctor-portrait-v2.jpg" alt={name} width={240} height={300} className="rounded-2xl object-cover" />
          : <div aria-hidden className="h-[280px] rounded-2xl border border-line bg-paper" />}
        <div>
          {bio && <Prose text={locale === "en" ? bio.en : bio.ar} />}
          <p className="mt-6 font-semibold">{L(locale, "تابع نصائح الدكتور ومحتواه التوعوي:", "Follow the doctor's tips and awareness content:")}</p>
          <SocialLinks identity={c.identity} className="mt-3" />
          <Link href="/book" className="btn btn-primary mt-6">{L(locale, "احجز موعدك", "Book an appointment")}</Link>
          {bio && <p className="mt-6 text-xs text-muted">{L(locale, "آخر تحديث", "Last updated")}: {fmtDate(bio.updatedAt, locale)}</p>}
        </div>
      </div>
    </div>
  );
}
