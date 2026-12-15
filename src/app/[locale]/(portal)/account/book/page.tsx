import { setRequestLocale } from "next-intl/server";
import { getClinic } from "@/server/services/clinic";
import { BookingWizard } from "@/components/booking-wizard";
import { daysText } from "@/components/branch-card";
import { EmergencyNote } from "@/components/emergency-note";
import { L } from "@/lib/l";

/** Booking for a signed-in patient: the same steps as on the public site, inside their account. */
export default async function AccountBook({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ branch?: string; date?: string; period?: string; after?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { branch, date, period, after } = await searchParams;
  const uuid = /^[0-9a-f-]{36}$/;
  const again = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && period && uuid.test(period) ? { date, period, after: after && uuid.test(after) ? after : null } : undefined;
  const c = await getClinic();
  return (
    <div className="-mx-4">
      <BookingWizard initialBranch={branch} again={again} policy={{ ...c.policy, receiptWindowMin: c.transfer.receiptWindowMin, whatsapp: c.transfer.whatsapp }}
        branches={c.branches.map((b) => ({ id: b.id, slug: b.slug, nameAr: b.nameAr, nameEn: b.nameEn, addressAr: b.addressAr, addressEn: b.addressEn, isOnline: b.isOnline, prices: b.prices, daysText: daysText(b, locale) }))} />
      <div className="mx-auto max-w-2xl px-4 pb-4"><EmergencyNote locale={locale} number={c.contact.emergency} /></div>
      <p className="mx-auto max-w-2xl px-4 text-xs text-muted">{L(locale, "هذا الموقع للحجز فقط ولا يقدم نصيحة طبية. في الطوارئ توجه لأقرب مستشفى أو اتصل بالإسعاف 123.", "This site is for booking only and gives no medical advice. In an emergency go to the nearest hospital or call the ambulance on 123.")}</p>
    </div>
  );
}
