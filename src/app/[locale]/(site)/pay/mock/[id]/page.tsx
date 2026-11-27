import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { eq } from "drizzle-orm";
import { requirePatient } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { MockCheckout } from "@/components/mock-checkout";
import { L, money } from "@/lib/l";

export const metadata = { robots: { index: false, follow: false } };

export default async function MockPay({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [row] = await db.select({ p: schema.payments, b: schema.bookings }).from(schema.payments).innerJoin(schema.bookings, eq(schema.bookings.id, schema.payments.bookingId)).where(eq(schema.payments.id, id));
  if (!row || row.b.accountId !== v.user.id || row.p.provider !== "mock") notFound();
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="card p-6">
        <p className="chip bg-warn-soft text-warn">{L(locale, "وضع التجربة: لا يتم خصم أي أموال", "Test mode: no money is charged")}</p>
        <h1 className="mt-4 text-2xl font-bold">{L(locale, "صفحة دفع تجريبية", "Test checkout")}</h1>
        <p className="mt-2 text-ink-soft">{L(locale, "رقم الحجز", "Booking")} <b dir="ltr">{row.b.code}</b> — {money(row.p.amount, locale)}</p>
        {row.p.status !== "pending" ? <p className="mt-4 text-muted">{L(locale, "تمت معالجة هذه العملية بالفعل.", "This payment was already processed.")}</p>
          : <MockCheckout paymentId={row.p.id} bookingId={row.b.id} />}
      </div>
    </div>
  );
}
