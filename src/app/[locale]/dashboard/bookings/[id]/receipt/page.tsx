import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { receiptOf } from "@/server/services/receipts";
import { getClinicFresh as getClinic } from "@/server/services/clinic";
import { ReceiptSheet } from "@/components/receipt";
import { lp } from "@/lib/l";

/** The same receipt for the team to print at the desk (a patient who paid cash may have no account). */
export default async function StaffReceipt({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  await requireStaff(locale, "payments.view");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const r = await receiptOf(id);
  if (!r) notFound();
  return <ReceiptSheet r={r} c={await getClinic()} locale={locale} back={lp(locale, `/dashboard/bookings/${id}`)} />;
}
