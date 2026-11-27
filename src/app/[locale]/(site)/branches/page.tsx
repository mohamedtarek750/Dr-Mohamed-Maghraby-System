import { setRequestLocale } from "next-intl/server";
import { getClinic } from "@/server/services/clinic";
import { BranchCard } from "@/components/branch-card";
import { Stagger } from "@/components/motion";
import { pageMeta } from "@/lib/seo";
import { L } from "@/lib/l";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return pageMeta(locale, "/branches", L(locale, "عيادات د. محمد مغربي – المهندسين والتجمع الخامس", "Dr. Mohamed Maghraby clinics – Mohandessin and New Cairo"),
    L(locale, "عناوين ومواعيد وأسعار عيادات د. محمد مغربي في المهندسين والتجمع الخامس والاستشارة الأونلاين.", "Addresses, hours and prices of Dr. Mohamed Maghraby's clinics in Mohandessin, Fifth Settlement and online."));
}

export default async function Branches({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const c = await getClinic();
  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="text-3xl font-bold">{L(locale, "العيادات", "Clinics")}</h1>
      <Stagger className="mt-6 grid gap-4 md:grid-cols-3">{c.branches.map((b) => <BranchCard key={b.id} b={b} locale={locale} />)}</Stagger>
    </div>
  );
}
