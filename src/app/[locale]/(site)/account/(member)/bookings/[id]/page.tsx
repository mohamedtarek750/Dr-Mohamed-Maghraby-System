import { whenLabel } from "@/lib/when";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { CalendarPlus, MapPin } from "lucide-react";
import { requirePatient } from "@/server/web/current";
import { patientBooking } from "@/server/services/views";
import { displayStatus, holdActive } from "@/server/services/bookings";
import { getClinic } from "@/server/services/clinic";
import { availableMethods } from "@/server/services/payments";
import { db, schema } from "@/server/db";
import { and, eq } from "drizzle-orm";
import { fmtDate, fmtTime12 } from "@/server/lib/time";
import { STATUS } from "@/lib/status";
import { L, money } from "@/lib/l";
import { DrawnCheck } from "@/components/motion";
import { Alert } from "@/components/ui/form";
import { Countdown, WhatsAppButtons, ReceiptUpload, CancelBooking, RescheduleFlow, PayDifference, PayAgain } from "@/components/account-client";

export default async function BookingPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ new?: string; paid?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const v = await requirePatient(locale);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const row = await patientBooking(v.user.id, id);
  if (!row) notFound();
  const { b, s, br, p } = row;
  const c = await getClinic();
  const en = locale === "en";
  const st = displayStatus(b, s.startsAt);
  const now = new Date();
  const policy = c.policy;
  const closedByClinic = s.status === "cancelled" && b.status === "confirmed";
  const canReschedule = closedByClinic || b.status === "confirmed" && s.startsAt.getTime() - policy.rescheduleCutoffHours * 3600_000 > now.getTime() && b.rescheduleCount < policy.maxReschedules;
  const canCancel = closedByClinic || (b.status === "confirmed" && s.startsAt.getTime() - policy.cancelCutoffHours * 3600_000 > now.getTime()) || ((b.status === "pending_payment" || b.status === "awaiting_transfer") && holdActive(b));
  const pendingDiff = b.pendingSessionId && b.pendingHoldExpiresAt && b.pendingHoldExpiresAt > now ? (b.pendingPrice ?? 0) - b.amountPaid : 0;
  const methods = (await availableMethods({ online: br.isOnline })).filter((m) => m.channel === "gateway").map((m) => ({ key: m.key, name: en ? m.nameEn : m.nameAr }));
  const receipts = await db.select().from(schema.documents).where(and(eq(schema.documents.bookingId, b.id), eq(schema.documents.docType, "receipt")));
  const visit = b.visitType === "emergency" ? L(locale, "طوارئ", "Emergency") : b.visitType === "urgent" ? L(locale, "كشف مستعجل", "Urgent visit") : L(locale, "كشف عادي", "Regular visit");
  const waMsg = [
    `السلام عليكم، أرغب في تأكيد حجز بالتحويل.`,
    `رقم الحجز: ${b.code}`, `اسم المريض: ${p.fullName}`, `السن: ${p.age ?? "-"}`, `الفرع: ${br.nameAr}`,
    `اليوم: ${fmtDate(s.date, "ar")}`, `الموعد: ${whenLabel("ar", br, s, b)}`,
    `نوع الكشف: ${b.visitType === "urgent" ? "كشف مستعجل" : "كشف عادي"}`, `المبلغ: ${b.price - b.amountPaid} جنيه`, `مرفق صورة التحويل.`,
  ].join("\n");
  const link = b.meetingLink || s.meetingLink;

  return (
    <div className="space-y-5">
      {b.status === "confirmed" && (sp.new || sp.paid) && (
        <div className="card flex items-center gap-4 border-ok/30 bg-ok-soft p-5">
          <DrawnCheck />
          <div><p className="text-lg font-bold text-ok">{L(locale, "تم تأكيد حجزك", "Your booking is confirmed")}</p><p className="text-sm text-ink-soft">{L(locale, "أرسلنا التفاصيل إلى بريدك.", "We emailed you the details.")}</p></div>
        </div>
      )}
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-muted">{L(locale, "رقم الحجز", "Booking code")}</p>
            <p className="font-mono text-2xl font-bold tracking-wider" dir="ltr">{b.code}</p>
          </div>
          <span className={`chip ${STATUS[st]?.[2]}`}>{STATUS[st]?.[en ? 1 : 0]}</span>
        </div>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">{L(locale, "المكان", "Place")}</dt><dd className="font-semibold">{en ? br.nameEn : br.nameAr}</dd><dd className="text-ink-soft">{en ? br.addressEn : br.addressAr}</dd></div>
          <div><dt className="text-muted">{L(locale, "الموعد", "When")}</dt><dd className="font-semibold">{fmtDate(s.date, locale)}</dd><dd className="text-ink-soft">{whenLabel(locale, br, s, b)}</dd></div>
          <div><dt className="text-muted">{L(locale, "المريض", "Patient")}</dt><dd className="font-semibold">{p.fullName}</dd></div>
          <div><dt className="text-muted">{L(locale, "نوع الكشف", "Visit type")}</dt><dd className="font-semibold">{visit} · {money(b.price, locale)}</dd></div>
        </dl>
        {!br.isOnline && <p className="mt-4 text-sm text-ink-soft">{L(locale, "الدخول بأسبقية الحضور داخل الفترة.", "Entry is in order of arrival within the period.")}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {br.mapUrl && <a href={br.mapUrl} target="_blank" rel="noopener" className="btn btn-secondary btn-sm"><MapPin size={16} />{L(locale, "الخريطة", "Map")}</a>}
          {b.status === "confirmed" && <a href={`/api/bookings/${b.id}/ics`} className="btn btn-secondary btn-sm"><CalendarPlus size={16} />{L(locale, "أضف إلى التقويم", "Add to calendar")}</a>}
        </div>
        {br.isOnline && b.status === "confirmed" && (
          <div className="mt-4 rounded-xl bg-paper p-4 text-sm">
            {link ? <p>{L(locale, "رابط الجلسة:", "Session link:")} <a href={link} target="_blank" rel="noopener" className="break-all font-semibold text-crimson underline">{link}</a></p>
              : <p className="text-muted">{L(locale, "سيظهر رابط زووم هنا ويُرسل بالبريد قبل الموعد.", "The Zoom link will appear here and be emailed before the appointment.")}</p>}
          </div>
        )}
      </div>

      {b.status === "awaiting_transfer" && holdActive(b) && (
        <div className="card space-y-4 p-5">
          <h2 className="text-lg font-bold">{L(locale, "أكمل التحويل لتأكيد الحجز", "Complete the transfer to confirm")}</h2>
          <Countdown until={b.holdExpiresAt!.toISOString()} />
          <dl className="grid gap-2 text-sm">
            <div className="flex justify-between rounded-lg bg-paper p-3"><dt>{L(locale, "المبلغ", "Amount")}</dt><dd className="font-bold">{money(b.price - b.amountPaid, locale)}</dd></div>
            <div className="flex justify-between rounded-lg bg-paper p-3"><dt>{L(locale, "رقم التحويل (إنستاباي / فودافون كاش)", "Transfer number (InstaPay / Vodafone Cash)")}</dt><dd className="font-bold" dir="ltr">{c.transfer.number}</dd></div>
            <div className="flex justify-between rounded-lg bg-paper p-3"><dt>{L(locale, "اسم الحساب", "Account name")}</dt><dd className="font-bold">{c.transfer.accountName}</dd></div>
          </dl>
          <p className="text-sm text-ink-soft">{L(locale, "بعد التحويل أرسل صورة التحويل على واتساب لهذا الرقم، أو ارفعها هنا:", "After transferring, send the screenshot on WhatsApp to this number, or upload it here:")}</p>
          <WhatsAppButtons numbers={[c.transfer.whatsapp]} message={waMsg} />
          <ReceiptUpload bookingId={b.id} patientId={p.id} uploaded={receipts.length} />
          {b.holdKind === "transfer" && <p className="text-xs text-muted">{L(locale, `المهلة تُحسب داخل مواعيد مراجعة التحويلات فقط (${c.transfer.windowOpen}–${c.transfer.windowClose}).`, `The hold only counts while transfers are reviewed (${c.transfer.windowOpen}–${c.transfer.windowClose}).`)}</p>}
        </div>
      )}

      {b.status === "pending_payment" && holdActive(b) && (
        <div className="card space-y-3 p-5">
          <h2 className="font-bold">{L(locale, "أكمل الدفع", "Complete payment")}</h2>
          <Countdown until={b.holdExpiresAt!.toISOString()} />
          <PayAgain bookingId={b.id} methods={methods} />
        </div>
      )}

      {pendingDiff > 0 && <PayDifference bookingId={b.id} amount={pendingDiff} methods={methods} until={b.pendingHoldExpiresAt!.toISOString()} />}

      {b.status === "confirmed" && (s.startsAt > now || closedByClinic) && (
        <div className="card space-y-3 p-5">
          <h2 className="font-bold">{L(locale, "تغيير أو إلغاء الموعد", "Change or cancel")}</h2>
          {closedByClinic && <Alert kind="warn">{L(locale, "نعتذر، أغلقت العيادة هذا اليوم. اختر موعدًا بديلًا مجانًا (حتى لو كان أعلى سعرًا)، أو ألغِ الحجز واسترد المبلغ كاملًا.", "Sorry, the clinic closed this day. Pick a new time for free (even if it costs more), or cancel for a full refund.")}</Alert>}
          {canReschedule ? <RescheduleFlow bookingId={b.id} currentBranchId={br.id} branches={c.branches.map((x) => ({ id: x.id, name: en ? x.nameEn : x.nameAr, urgentOffered: x.prices.urgentOffered, regular: x.prices.regular, urgent: x.prices.urgent }))} paid={b.amountPaid} />
            : <p className="text-sm text-muted">{L(locale, "لم يعد تغيير الموعد متاحًا لهذا الحجز. تواصل مع العيادة.", "Changing this appointment is no longer possible. Please contact the clinic.")}</p>}
          <p className="text-xs text-muted">{L(locale, `تم تغيير الموعد ${b.rescheduleCount} من ${policy.maxReschedules} مرات.`, `Changed ${b.rescheduleCount} of ${policy.maxReschedules} times.`)}</p>
          {canCancel ? <CancelBooking bookingId={b.id} refund={closedByClinic ? b.amountPaid : Math.floor((b.amountPaid * policy.refundPercent) / 100)} />
            : <p className="text-sm">{L(locale, "انتهى وقت الإلغاء. للإلغاء ", "The cancellation window has passed. To cancel, ")}<a href={`tel:${c.contact.numbers[0]}`} className="font-semibold text-crimson underline">{L(locale, "تواصل مع العيادة", "contact the clinic")}</a>.</p>}
        </div>
      )}
      {(b.status === "pending_payment" || b.status === "awaiting_transfer") && holdActive(b) && <CancelBooking bookingId={b.id} refund={0} />}
    </div>
  );
}
