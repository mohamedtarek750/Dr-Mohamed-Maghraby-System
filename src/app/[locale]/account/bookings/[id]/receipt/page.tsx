import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { requirePatient } from "@/server/web/current";
import { patientBooking } from "@/server/services/views";
import { receiptOf } from "@/server/services/receipts";
import { getClinic } from "@/server/services/clinic";
import { ReceiptSheet } from "@/components/receipt";
import { lp } from "@/lib/l";

export const metadata = { robots: { index: false, follow: false } };

/** The patient's own receipt for a booking, on a page of its own so it prints clean. */
export default async function PatientReceipt({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale, `/account/bookings/${id}/receipt`);
  if (!/^[0-9a-f-]{36}$/.test(id) || !(await patientBooking(v.user.id, id))) notFound();
  const r = await receiptOf(id);
  if (!r) notFound();
  return <ReceiptSheet r={r} c={await getClinic()} locale={locale} back={lp(locale, `/account/bookings/${id}`)} />;
}
