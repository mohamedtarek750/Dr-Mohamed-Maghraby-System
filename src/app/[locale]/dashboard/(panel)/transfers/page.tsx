import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { transferQueue } from "@/server/services/staff-views";
import { holdActive, overdueReviews } from "@/server/services/bookings";
import { getSetting } from "@/server/services/settings";
import { db, schema } from "@/server/db";
import { inArray, and, eq } from "drizzle-orm";
import { fmtShortDate, fmtTime12 } from "@/server/lib/time";
import { Countdown } from "@/components/account-client";
import { TransferActions } from "@/components/dash/booking-actions";
import { L, money } from "@/lib/l";

export default async function Transfers({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, "bookings.confirm_transfer");
  const { q } = await searchParams;
  let rows = await transferQueue();
  if (q) rows = rows.filter((r) => r.b.code.includes(q.toUpperCase().trim()) || r.p.phone.includes(q.trim()));
  const overdue = new Set((await overdueReviews()).map((r) => r.id));
  const tr = await getSetting("transfer");
  const receipts = rows.length ? await db.select().from(schema.documents).where(and(inArray(schema.documents.bookingId, rows.map((r) => r.b.id)), eq(schema.documents.docType, "receipt"))) : [];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "تحويلات تنتظر التأكيد", "Transfers to confirm")}</h1>
      <form className="flex gap-2"><input name="q" defaultValue={q} className="input" placeholder={L(locale, "ابحث برقم الحجز أو الهاتف", "Search by booking code or phone")} dir="ltr" /><button className="btn btn-secondary">{L(locale, "بحث", "Search")}</button></form>
      {overdue.size > 0 && <p className="rounded-2xl border border-err/30 bg-err-soft p-3 text-sm font-semibold text-err">{L(locale, `${overdue.size} إيصال قيد المراجعة منذ أكثر من ${tr.reviewAlertMin} دقيقة من مواعيد التواصل. راجعها الآن.`, `${overdue.size} receipt(s) under review for more than ${tr.reviewAlertMin} minutes of contact hours. Review them now.`)}</p>}
      {!rows.length && <p className="text-muted">{L(locale, "لا توجد حجوزات تنتظر التحويل.", "No bookings are waiting for a transfer.")}</p>}
      <div className="grid gap-3">
        {rows.map(({ b, s, br, p }) => {
          const active = holdActive(b);
          return (
            <div key={b.id} className="card space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link href={`/dashboard/bookings/${b.id}`} className="font-mono font-bold text-crimson" dir="ltr">{b.code}</Link>
                  <p className="font-semibold">{p.fullName} {p.age != null && <span className="text-sm text-muted">· {p.age}</span>}</p>
                  <p className="text-sm text-ink-soft">{locale === "en" ? br.nameEn : br.nameAr} · {fmtShortDate(s.date, locale)} · {br.isOnline ? L(locale, "أونلاين", "online") + (b.appointmentTime ? ` ${fmtTime12(b.appointmentTime, locale)}` : "") : fmtTime12(s.startTime, locale)} · {b.visitType === "emergency" ? L(locale, "طوارئ", "Emergency") : b.visitType === "urgent" ? L(locale, "مستعجل", "Urgent") : L(locale, "عادي", "Regular")}</p>
                  {v.perms.has("patients.view_contact") && <p className="text-sm" dir="ltr">{p.phone}</p>}
                </div>
                <p className="text-xl font-bold">{money(b.price - b.amountPaid, locale)}</p>
              </div>
              {b.status === "awaiting_transfer" && b.receiptAt
                ? <p className={`chip ${overdue.has(b.id) ? "bg-err-soft text-err" : "bg-warn-soft text-warn"}`}>{L(locale, "الإيصال قيد المراجعة — المكان محجوز حتى تقرر", "Receipt under review — the place is held until you decide")}{overdue.has(b.id) && ` · ${L(locale, "متأخر", "overdue")}`}</p>
                : active ? <Countdown until={b.holdExpiresAt!.toISOString()} /> : <p className="chip bg-line text-ink-soft">{L(locale, "انتهت المهلة", "Hold expired")}</p>}
              <TransferActions bookingId={b.id} patientId={p.id} active={active} amount={b.price - b.amountPaid} online={b.source === "online"} underReview={!!b.receiptAt} transferRef={b.transferRef}
                receipts={v.perms.has("payments.view_receipts") ? receipts.filter((r) => r.bookingId === b.id).map((r) => r.id) : []} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
