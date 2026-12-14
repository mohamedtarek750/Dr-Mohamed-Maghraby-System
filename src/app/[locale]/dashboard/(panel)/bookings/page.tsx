import { redirect } from "@/i18n/navigation";

/** The full bookings list was removed: a period's patients open from Home or the Calendar, a patient's bookings from Patients. */
export default async function Bookings({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  const sp = await searchParams;
  if (sp.session && /^[0-9a-f-]{36}$/.test(sp.session)) redirect({ href: `/dashboard/period/${sp.session}`, locale });
  redirect({ href: sp.q ? `/dashboard/patients?q=${encodeURIComponent(sp.q.slice(0, 80))}` : "/dashboard/patients", locale });
}
