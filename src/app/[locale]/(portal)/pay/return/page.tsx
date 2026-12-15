import { setRequestLocale } from "next-intl/server";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { requirePatient } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { Link } from "@/i18n/navigation";
import { L } from "@/lib/l";
import { Alert } from "@/components/ui/form";
import { AutoRefresh } from "@/components/auto-refresh";

export const metadata = { robots: { index: false, follow: false } };

/** The browser redirect is informational only — the booking is confirmed by the server-to-server webhook. */
export default async function PayReturn({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ ref?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const { ref } = await searchParams;
  if (!ref || !/^[0-9a-f-]{36}$/.test(ref)) redirect(locale === "en" ? "/en/account" : "/account");
  const load = async () => (await db.select({ p: schema.payments, b: schema.bookings }).from(schema.payments).innerJoin(schema.bookings, eq(schema.bookings.id, schema.payments.bookingId)).where(eq(schema.payments.id, ref!)))[0];
  let row = await load();
  if (!row || row.b.accountId !== v.user.id) redirect(locale === "en" ? "/en/account" : "/account");
  // the gateway's callback has not arrived yet: ask the gateway directly (throttled), then show the real state
  if (row!.p.status === "pending") {
    const { reconcileOnePayment } = await import("@/server/services/payments");
    if (await reconcileOnePayment(row!.p.id)) row = (await load()) ?? row;
  }
  const prefix = locale === "en" ? "/en" : "";
  if (row!.p.status === "succeeded" && row!.b.status === "confirmed") redirect(`${prefix}/account/bookings/${row!.b.id}?paid=1`);
  return (
    <div className="mx-auto max-w-md space-y-4 px-4 py-12">
      {row!.b.status === "refunded" || row!.b.status === "needs_resolution" ? (
        <Alert kind="warn">{L(locale, "لم يعد هذا الموعد متاحًا عند اكتمال دفعك، فلم يُؤكَّد حجزك. سيتواصل معك فريق العيادة لنقل موعدك أو لإرجاع المبلغ كاملًا. يمكنك اختيار موعد آخر الآن.", "This appointment was no longer available when your payment completed, so your booking was not confirmed. The clinic team will contact you to move it or return the full amount. You can pick another time now.")}</Alert>
      ) : row!.p.status === "failed" ? (
        <Alert>{L(locale, "لم يكتمل الدفع ولم يُخصم منك شيء. يمكنك المحاولة مرة أخرى.", "The payment did not go through and nothing was charged. You can try again.")}</Alert>
      ) : row!.p.status === "succeeded" ? (
        <Alert kind="warn">{L(locale, "تم استلام الدفع ونراجع حجزك الآن. سيتواصل معك فريق العيادة إذا لزم الأمر.", "Payment received; we are reviewing your booking. The clinic team will contact you if needed.")}</Alert>
      ) : (
        <><Alert kind="info">{L(locale, "ننتظر تأكيد الدفع من بوابة الدفع…", "Waiting for the payment gateway to confirm…")}</Alert><AutoRefresh seconds={4} /></>
      )}
      <Link href={`/account/bookings/${row!.b.id}`} className="btn btn-primary w-full">{L(locale, "عرض الحجز", "View booking")}</Link>
    </div>
  );
}
