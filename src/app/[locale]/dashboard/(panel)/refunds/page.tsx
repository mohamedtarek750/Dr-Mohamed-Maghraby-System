import { setRequestLocale } from "next-intl/server";
import { desc, eq, inArray } from "drizzle-orm";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { fmtDateTime } from "@/server/lib/time";
import { RefundControls } from "@/components/dash/booking-actions";
import { methodName } from "@/lib/status";
import { L, money } from "@/lib/l";

export default async function Refunds({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale, "payments.refund");
  const rows = await db.select({ r: schema.refunds, b: schema.bookings, p: schema.patientProfiles, pay: schema.payments })
    .from(schema.refunds)
    .innerJoin(schema.bookings, eq(schema.bookings.id, schema.refunds.bookingId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .leftJoin(schema.payments, eq(schema.payments.id, schema.refunds.paymentId))
    .where(inArray(schema.refunds.status, ["requested", "approved", "sent", "rejected"]))
    .orderBy(desc(schema.refunds.createdAt)).limit(200);
  const open = rows.filter((x) => x.r.status === "requested" || x.r.status === "approved");
  const done = rows.filter((x) => !open.includes(x));
  const Row = ({ x }: { x: (typeof rows)[number] }) => (
    <div className="card space-y-2 p-4">
      <div className="flex flex-wrap justify-between gap-2">
        <span><Link href={`/dashboard/bookings/${x.b.id}`} className="font-mono text-crimson" dir="ltr">{x.b.code}</Link> · {x.p.fullName}</span>
        <span><b>{money(x.r.amount, locale)}</b> · {x.r.status}</span>
      </div>
      <p className="text-xs text-muted">{fmtDateTime(x.r.createdAt, locale)} · {x.r.reason}{x.pay && ` · ${methodName(x.pay.method, locale)} (${x.pay.channel})`}{x.r.reference && ` · ${x.r.reference}`}</p>
      <RefundControls id={x.r.id} status={x.r.status} amount={x.r.amount} gateway={x.pay?.channel === "gateway"} />
    </div>
  );
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "الاسترداد", "Refunds")}</h1>
      <h2 className="font-bold">{L(locale, "تحتاج إجراء", "Needs action")}</h2>
      {open.length ? open.map((x) => <Row key={x.r.id} x={x} />) : <p className="text-muted">{L(locale, "لا يوجد.", "None.")}</p>}
      <h2 className="font-bold">{L(locale, "السابق", "History")}</h2>
      {done.map((x) => <Row key={x.r.id} x={x} />)}
    </div>
  );
}
