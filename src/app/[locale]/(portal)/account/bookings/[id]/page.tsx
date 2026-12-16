import { whenLabel } from "@/lib/when";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { CalendarPlus, ClipboardList, MapPin, Receipt, UserPlus } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { requirePatient } from "@/server/web/current";
import { patientBooking } from "@/server/services/views";
import { displayStatus, holdActive, isFollowUpVisit } from "@/server/services/bookings";
import { getClinic } from "@/server/services/clinic";
import { availableMethods } from "@/server/services/payments";
import { hasReceipt } from "@/server/services/receipts";
import { db, schema } from "@/server/db";
import { and, eq } from "drizzle-orm";
import { fmtDate, fmtTime12 } from "@/server/lib/time";
import { STATUS } from "@/lib/status";
import { L, money } from "@/lib/l";
import { DrawnCheck } from "@/components/motion";
import { Alert } from "@/components/ui/form";
import { ProgressRate, QuestionsBox } from "@/components/portal";
import { Countdown, WhatsAppButtons, ReceiptUpload, CancelBooking, PayDifference, PayAgain, FreeChange } from "@/components/account-client";

export default async function BookingPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ new?: string; paid?: string; form?: string }> }) {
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
  const followUp = b.isFollowUp || (await isFollowUpVisit(b.id));
  const formsOn = (await (await import("@/server/services/settings")).getSetting("clinicRules")).visitForms;
  const now = new Date();
  const policy = c.policy;
  const closedByClinic = s.status === "cancelled" && b.status === "confirmed";
  const canReschedule = closedByClinic || b.status === "confirmed" && s.startsAt.getTime() - policy.rescheduleCutoffHours * 3600_000 > now.getTime() && b.rescheduleCount < policy.maxReschedules;
  const canCancel = closedByClinic || (b.status === "confirmed" && s.startsAt.getTime() - policy.cancelCutoffHours * 3600_000 > now.getTime()) || ((b.status === "pending_payment" || b.status === "awaiting_transfer") && holdActive(b));
  const pendingDiff = b.pendingSessionId && b.pendingHoldExpiresAt && b.pendingHoldExpiresAt > now ? (b.pendingPrice ?? 0) - b.amountPaid : 0;
  const methods = (await availableMethods({ online: br.isOnline })).filter((m) => m.channel === "gateway").map((m) => ({ key: m.key, name: en ? m.nameEn : m.nameAr }));
  // money still owed on a confirmed booking (e.g. the team moved it to a dearer period): payable online before the visit
  const balance = b.status === "confirmed" && !b.complimentary && pendingDiff <= 0 && s.startsAt > now && methods.length ? Math.max(0, b.price - b.amountPaid) : 0;
  const receipts = await db.select().from(schema.documents).where(and(eq(schema.documents.bookingId, b.id), eq(schema.documents.docType, "receipt")));
  const paidReceipt = await hasReceipt(b.id);
  const visit = b.visitType === "emergency" ? L(locale, "طوارئ", "Emergency") : b.visitType === "urgent" ? L(locale, "كشف مستعجل", "Urgent visit") : L(locale, "كشف عادي", "Regular visit");
  const waMsg = [
    `السلام عليكم، أرغب في تأكيد حجز بالتحويل.`,
    `رقم الحجز: ${b.code}`, `اسم المريض: ${p.fullName}`, `السن: ${p.age ?? "-"}`, `الفرع: ${br.nameAr}`,
    `اليوم: ${fmtDate(s.date, "ar")}`, `الموعد: ${whenLabel("ar", br, s, b)}`,
    `نوع الكشف: ${b.visitType === "urgent" ? "كشف مستعجل" : "كشف عادي"}`, `المبلغ: ${b.price - b.amountPaid} جنيه`,
  ].join("\n");
  const link = b.meetingLink || s.meetingLink;
  const [vf] = await db.select({ status: schema.visitForms.status }).from(schema.visitForms).where(eq(schema.visitForms.bookingId, b.id));
  // another family member into the same clinic period, while it is still open for booking
  const bookAgain = !br.isOnline && s.status === "open" && (b.status === "confirmed" || (b.status === "awaiting_transfer" && holdActive(b)))
    && s.startsAt.getTime() - policy.closeBeforeMin * 60_000 > now.getTime();
  const freeChange = b.status === "confirmed" && !!b.freeChangeUntil && b.freeChangeUntil > now && s.startsAt > now && b.visitType !== "emergency";
  const formOpen = ["confirmed", "awaiting_transfer", "pending_payment"].includes(b.status) && s.startsAt > now;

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
          {paidReceipt && <a href={`${en ? "/en" : ""}/account/bookings/${b.id}/receipt`} className="btn btn-secondary btn-sm"><Receipt size={16} />{L(locale, "إيصال الدفع", "Payment receipt")}</a>}
          {bookAgain && <Link href={`/account/book?branch=${br.slug}&date=${s.date}&period=${s.id}&after=${p.id}`} className="btn btn-secondary btn-sm"><UserPlus size={16} />{L(locale, "احجز لشخص آخر في الموعد نفسه", "Book another person for the same time")}</Link>}
        </div>
        {br.isOnline && b.status === "confirmed" && (
          <div className="mt-4 rounded-xl bg-paper p-4 text-sm">
            {link ? <p>{L(locale, "رابط الجلسة:", "Session link:")} <a href={link} target="_blank" rel="noopener" className="break-all font-semibold text-crimson underline">{link}</a></p>
              : <p className="text-muted">{L(locale, "سيظهر رابط زووم هنا ويُرسل بالبريد قبل الموعد.", "The Zoom link will appear here and be emailed before the appointment.")}</p>}
          </div>
        )}
      </div>

      {["confirmed", "pending_payment", "awaiting_transfer"].includes(b.status) && s.status !== "cancelled" && (
        <QuestionsBox bookingId={b.id} text={b.patientQuestions} editable={s.endsAt > now} />
      )}
      {followUp && b.status === "confirmed" && !b.noShowAt && s.status !== "cancelled" && s.startsAt.getTime() - now.getTime() <= 7 * 86400_000 && (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
          <div><h2 className="font-bold">{L(locale, "كيف حالك مقارنة بالزيارة السابقة؟", "How are you compared with the visit before?")}</h2>
            <p className="text-sm text-ink-soft">{L(locale, "تقييمك يساعد الطبيب على متابعة العلاج.", "Your rating helps the doctor follow your treatment.")}</p></div>
          <ProgressRate bookingId={b.id} rating={b.progressRating} note={b.progressNote} />
        </div>
      )}

      {sp.form === "sent" && <Alert kind="ok">{L(locale, "وصلت استمارتك إلى الطبيب. شكرًا لك.", "Your form reached the doctor. Thank you.")}</Alert>}
      {formsOn && (formOpen || vf) && b.status !== "cancelled" && (
        <div className={`card flex flex-wrap items-center justify-between gap-3 p-5 ${!vf || vf.status !== "submitted" ? "border-crimson/30 bg-blush/40" : ""}`}>
          <div className="flex items-start gap-3">
            <ClipboardList className="mt-0.5 shrink-0 text-crimson" size={22} />
            <div>
              <h2 className="font-bold">{followUp ? L(locale, "استمارة المتابعة", "Follow-up form") : L(locale, "استمارة البيانات والتاريخ المرضي", "Medical history form")}</h2>
              <p className="text-sm text-ink-soft">{vf?.status === "submitted"
                ? L(locale, "تم إرسالها للطبيب. يمكنك تعديلها حتى موعدك.", "Sent to the doctor. You can edit it until your visit.")
                : vf ? L(locale, "بدأت ملأها ولم تُرسَل بعد. أكملها وأرسلها قبل موعدك.", "Started but not sent yet. Finish and send it before your visit.")
                : L(locale, "املأها قبل موعدك (دقائق قليلة) ليطّلع عليها الطبيب ويوفّر وقت الكشف.", "Fill it in before your visit (a few minutes) so the doctor can read it and save time.")}</p>
            </div>
          </div>
          {formOpen ? <Link href={`/account/bookings/${b.id}/form`} className={`btn btn-sm ${vf?.status === "submitted" ? "btn-secondary" : "btn-primary"}`}>{vf?.status === "submitted" ? L(locale, "عرض أو تعديل", "View or edit") : vf ? L(locale, "إكمال الاستمارة", "Finish the form") : L(locale, "املأ الاستمارة", "Fill in the form")}</Link>
            : <Link href={`/account/bookings/${b.id}/form`} className="btn btn-secondary btn-sm">{L(locale, "عرض", "View")}</Link>}
        </div>
      )}

      {b.status === "awaiting_transfer" && b.receiptAt && (
        <div className="card space-y-2 p-5">
          <h2 className="text-lg font-bold">{L(locale, "وصل إيصالك وهو قيد المراجعة", "Your receipt arrived and is under review")}</h2>
          <p className="text-sm text-ink-soft">{L(locale, "مكانك محجوز لك حتى يراجع فريق العيادة التحويل ويؤكده. سنرسل لك رسالة عند التأكيد.", "Your place is kept for you until the clinic team checks and confirms the transfer. We will message you when it is confirmed.")}</p>
          {b.transferRef && <p className="text-sm">{L(locale, "رقم العملية:", "Transaction reference:")} <b dir="ltr">{b.transferRef}</b></p>}
          {receipts.length > 0 && <p className="flex flex-wrap gap-2">{receipts.map((d, i) => <a key={d.id} href={`/api/v1/me/files/${d.id}`} target="_blank" rel="noopener" className="btn btn-secondary btn-sm">{receipts.length > 1 ? L(locale, `الصورة المرفوعة ${i + 1}`, `Uploaded image ${i + 1}`) : L(locale, "عرض الصورة التي رفعتها", "Open the image you uploaded")}</a>)}</p>}
        </div>
      )}

      {b.status === "awaiting_transfer" && !b.receiptAt && holdActive(b) && (
        <div className="card space-y-4 p-5">
          <h2 className="text-lg font-bold">{L(locale, "أكمل التحويل لتأكيد الحجز", "Complete the transfer to confirm")}</h2>
          {b.source === "online" && <Alert kind="warn">{L(locale, `ارفع إيصال التحويل خلال ${c.transfer.receiptWindowMin} دقيقة للاحتفاظ بمكانك.`, `Upload your receipt within ${c.transfer.receiptWindowMin} minutes to keep your seat.`)}</Alert>}
          <Countdown until={b.holdExpiresAt!.toISOString()} />
          <dl className="grid gap-2 text-sm">
            <div className="flex justify-between rounded-lg bg-paper p-3"><dt>{L(locale, "المبلغ", "Amount")}</dt><dd className="font-bold">{money(b.price - b.amountPaid, locale)}</dd></div>
            <div className="flex justify-between rounded-lg bg-paper p-3"><dt>{L(locale, "رقم التحويل (إنستاباي / فودافون كاش)", "Transfer number (InstaPay / Vodafone Cash)")}</dt><dd className="font-bold" dir="ltr">{c.transfer.number}</dd></div>
            <div className="flex justify-between rounded-lg bg-paper p-3"><dt>{L(locale, "اسم الحساب", "Account name")}</dt><dd className="font-bold">{c.transfer.accountName}</dd></div>
          </dl>
          <p className="text-sm text-ink-soft">{L(locale, "بعد التحويل ارفع صورة الإيصال واكتب رقم العملية هنا:", "After transferring, upload the receipt image and type the transaction reference here:")}</p>
          <ReceiptUpload bookingId={b.id} patientId={p.id} uploaded={receipts.length} />
          <p className="text-xs text-muted">{L(locale, "لديك سؤال؟ راسلنا على واتساب:", "A question? Message us on WhatsApp:")}</p>
          <WhatsAppButtons numbers={[c.transfer.whatsapp]} message={waMsg} />
        </div>
      )}

      {b.status === "pending_payment" && holdActive(b) && (
        <div className="card space-y-3 p-5">
          <h2 className="font-bold">{L(locale, "أكمل الدفع", "Complete payment")}</h2>
          <Countdown until={b.holdExpiresAt!.toISOString()} />
          <PayAgain bookingId={b.id} methods={methods} />
        </div>
      )}

      {balance > 0 && (
        <div className="card space-y-3 p-5">
          <h2 className="font-bold">{L(locale, `باقي المبلغ: ${money(balance, locale)}`, `Amount still due: ${money(balance, locale)}`)}</h2>
          <p className="text-sm text-ink-soft">{L(locale, "حجزك مؤكد، ويمكنك دفع المبلغ المتبقي أونلاين قبل موعدك.", "Your booking is confirmed; you can pay the remaining amount online before your appointment.")}</p>
          <PayAgain bookingId={b.id} methods={methods} />
        </div>
      )}

      {pendingDiff > 0 && <PayDifference bookingId={b.id} amount={pendingDiff} methods={methods} until={b.pendingHoldExpiresAt!.toISOString()} />}

      {freeChange && (
        <div className="card space-y-3 border-crimson/30 bg-blush/40 p-5">
          <h2 className="font-bold">{L(locale, "تغيّر موعد فترتك", "Your period's time changed")}</h2>
          <p className="text-sm">{L(locale, "غيّرت العيادة موعد هذه الفترة. يمكنك حتى بدء الفترة نقل حجزك مرة واحدة مجانًا، ولا يُحتسب ذلك من مرات التغيير المسموح بها. وإن أردت الإلغاء واسترداد المبلغ كاملًا فتواصل معنا على واتساب من الزر بالأسفل.", "The clinic changed this period's time. Until the period starts you may move your booking once for free; this does not count toward your allowed changes. To cancel it for a full refund, contact us on WhatsApp with the button below.")}</p>
          <FreeChange bookingId={b.id} branchId={br.id} visitType={b.visitType === "urgent" ? "urgent" : "regular"} who={b.residenceCountry && b.nationality ? { residence: b.residenceCountry, nationality: b.nationality } : undefined} paid={b.amountPaid} />
        </div>
      )}

      {b.status === "confirmed" && (s.startsAt > now || closedByClinic) && (
        <div className="card space-y-3 p-5">
          <h2 className="font-bold">{L(locale, "تغيير أو إلغاء الموعد", "Change or cancel")}</h2>
          {closedByClinic && <Alert kind="warn">{L(locale, "نعتذر، أغلقت العيادة هذا اليوم. تواصل معنا لنقل موعدك مجانًا أو لإلغائه واسترداد المبلغ كاملًا.", "Sorry, the clinic closed this day. Contact us to move it for free or cancel it for a full refund.")}</Alert>}
          <p className="text-sm">{L(locale, "لتغيير موعدك أو إلغائه تواصل مع فريق العيادة، وسيتولى ذلك لك ويتفق معك على أي فرق أو مبلغ مسترد.", "To change or cancel your appointment, contact the clinic team; they will handle it and arrange any difference or refund with you.")}</p>
          <WhatsAppButtons numbers={[c.transfer.whatsapp]} message={L(locale, `أريد تغيير أو إلغاء الحجز رقم ${b.code}`, `I would like to change booking ${b.code}`)} />
        </div>
      )}
      {(b.status === "pending_payment" || b.status === "awaiting_transfer") && holdActive(b) && <CancelBooking bookingId={b.id} refund={0} />}
    </div>
  );
}
