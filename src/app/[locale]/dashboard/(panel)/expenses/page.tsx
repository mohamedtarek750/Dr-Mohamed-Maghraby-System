import { redirect } from "@/i18n/navigation";

/** Kept so old links and e-mails still work: this page is now a tab of «الفلوس». */
export default async function Old({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string>> }) {
  const { locale } = await params;
  const q = new URLSearchParams({ ...(await searchParams), tab: "expenses" });
  redirect({ href: `/dashboard/money?${q}`, locale });
}
