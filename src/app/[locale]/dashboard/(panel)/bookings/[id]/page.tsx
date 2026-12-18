import { shownAge } from "@/lib/age";
import { whenLabel } from "@/lib/when";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaff } from "@/server/web/current";
import { bookingDetail } from "@/server/services/views";
import { displayStatus, holdActive, noShowCount, bookingMoney, isFollowUpVisit } from "@/server/services/bookings";
import { getClinicFresh as getClinic } from "@/server/services/clinic";
import { fmtDate, fmtDateTime, fmtTime12 } from "@/server/lib/time";
import { STATUS, CALL_STATUS, methodName } from "@/lib/status";
import { Section, ActionButton } from "@/components/dash/kit";
import { setNoShowAction, setComplimentaryAction } from "@/app/actions/staff";
import { NotesEditor, MeetingLinkEditor, OnlineAppointmentEditor, StaffCancel, RefundReturned, StaffReschedule, RecordPayment, ReturnDifference, TransferActions, CallRow, DocViewerButton } from "@/components/dash/booking-actions";
import { L, money, fileNo } from "@/lib/l";
import { countryName } from "@/lib/countries";
import { audit } from "@/server/lib/audit";
import { db, schema } from "@/server/db";
import { eq } from "drizzle-orm";
import { VisitFormAnswers } from "@/components/visit-form-answers";
import type { FormKind } from "@/lib/visit-forms";

export default async function BookingDetail({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, "bookings.view");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await bookingDetail(id);
  if (!d) notFound();
  const { b, s, br, p, u } = d;
  await audit(v.user.id, "booking.viewed", "booking", b.id);
  const c = await getClinic();
  const st = displayStatus(b, s.startsAt);
  const has = (x: string) => v.perms.has(x as never);
  const started = s.startsAt <= new Date();
  const misses = await noShowCount(db, p.id);
  const cash = await bookingMoney(b);
  const followUp = b.isFollowUp || (await isFollowUpVisit(b.id));
  const formsOn = (await (await import("@/server/services/settings")).getSetting("clinicRules")).visitForms;
  const dayClosed = s.status === "cancelled"; // the clinic closed that day: it can still be cancelled and refunded
  const [vf] = await db.select().from(schema.visitForms).where(eq(schema.visitForms.bookingId, b.id));
  if (vf && has("forms.view")) await audit(v.user.id, "visit_form.opened", "booking", b.id, { patientId: p.id });
  const branches = c.branches.map((x) => ({ id: x.id, name: locale === "en" ? x.nameEn : x.nameAr }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-2xl font-bold" dir="ltr">{b.code}</p>
          <p className="text-ink-soft">{locale === "en" ? br.nameEn : br.nameAr} · {fmtDate(s.date, locale)} · {whenLabel(locale, br, s, b)}</p>
        </div>
        <span className={`chip ${STATUS[st]?.[2]}`}>{STATUS[st]?.[locale === "en" ? 1 : 0]}</span>
      </div>

      {(formsOn || vf) && b.status !== "cancelled" && b.status !== "expired" && (vf || has("forms.fill")) && (
        <Section title={followUp ? L(locale, "استمارة المتابعة", "Follow-up form") : L(locale, "استمارة البيانات والتاريخ المرضي", "Medical history form")}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className={`chip ${vf?.status === "submitted" ? "bg-ok-soft text-ok" : vf ? "bg-warn-soft text-warn" : "bg-paper text-muted"}`}>
              {vf?.status === "submitted" ? (vf.byStaff ? L(locale, "مُلئت في العيادة", "Filled at the clinic") : L(locale, "أرسلها المريض", "Sent by the patient")) : vf ? L(locale, "بدأها المريض ولم يُرسلها", "Started, not sent") : L(locale, "لم تُملأ بعد", "Not filled yet")}
            </span>
            {has("forms.fill") && <Link href={`/dashboard/bookings/${b.id}/form`} className="btn btn-secondary btn-sm">{vf ? L(locale, "تعديل الاستمارة", "Edit the form") : L(locale, "املأ الاستمارة مع المريض", "Fill in with the patient")}</Link>}
          </div>
          {vf && has("forms.view") && <VisitFormAnswers kind={vf.kind as FormKind} answers={vf.answers} locale={locale} />}
        </Section>
      )}

      {has("forms.view") && (b.patientQuestions || b.progressRating != null || p.medications) && (
        <Section title={L(locale, "من المريض للطبيب", "From the patient to the doctor")}>
          <div className="space-y-3 text-sm">
            {b.progressRating != null && <p><span className="text-muted">{L(locale, "تحسّنه مقارنة بالزيارة السابقة:", "Better than at the visit before:")}</span> <b>{b.progressRating < 0 ? L(locale, "يشعر أنه أسوأ", "feels worse") : `${b.progressRating * 10}%`}</b>{b.progressNote && <span className="block whitespace-pre-wrap text-ink-soft">{b.progressNote}</span>}</p>}
            {b.patientQuestions && <div><p className="text-muted">{L(locale, "أسئلته:", "Questions:")}</p><p className="whitespace-pre-wrap rounded-xl bg-paper p-3">{b.patientQuestions}</p></div>}
            {p.medications && <div><p className="text-muted">{L(locale, "أدويته الحالية:", "Current medicines:")}</p><p className="whitespace-pre-wrap rounded-xl bg-paper p-3">{p.medications}</p></div>}
          </div>
        </Section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={L(locale, "المريض", "Patient")}>
          <p className="font-semibold">{has("patients.view") ? <Link href={`/dashboard/patients/${p.id}`} className="text-crimson underline">{p.fullName}</Link> : p.fullName} <span className="font-mono text-xs text-muted" dir="ltr">{fileNo(p.fileNo)}</span></p>
          {misses > 0 && <p className="chip my-1 bg-err-soft text-err">{L(locale, `غاب ${misses} ${misses === 1 ? "مرة" : "مرات"} عن مواعيده`, `Missed ${misses} appointment(s)`)}</p>}
          <p className="text-sm text-ink-soft">{shownAge(p) != null && `${shownAge(p)} ${L(locale, "سنة", "yrs")}`}</p>
          {has("patients.view_contact") && <p className="text-sm" dir="ltr">{p.phone}{u?.email && ` · ${u.email}`}</p>}
          <p className="mt-2 text-sm">{b.visitType === "emergency" ? L(locale, "طوارئ", "Emergency") : b.visitType === "urgent" ? L(locale, "كشف مستعجل", "Urgent visit") : L(locale, "كشف عادي", "Regular visit")} · {followUp ? L(locale, "متابعة", "Follow-up") : L(locale, "كشف أول", "First visit")} · {b.source === "staff" ? L(locale, "حجز عن طريق موظف", "booked by staff") : L(locale, "حجز أونلاين", "online booking")}{b.overbooked && ` · ${L(locale, "فوق السعة", "overbooked")}`}</p>
          {b.complimentary
            ? <p className="mt-1 text-sm"><span className="chip bg-ok-soft text-ok">{L(locale, "مجاملة — بدون مقابل", "Courtesy — no charge")}</span> <span className="text-muted">{L(locale, "لا تُحسب في الإيرادات", "not counted as income")}</span></p>
            : has("payments.view") && <p className="mt-1 text-sm">{L(locale, "السعر", "Price")}: <b>{money(b.price, locale)}</b> · {L(locale, "المدفوع", "Paid")}: <b>{money(b.amountPaid, locale)}</b></p>}
          {br.isOnline && (b.residenceCountry || b.passportDocId) && (
            <div className="mt-3 rounded-xl bg-paper p-3 text-sm">
              <p>{L(locale, "مقيم في", "Lives in")}: <b>{countryName(b.residenceCountry ?? "EG", locale)}</b> · {L(locale, "الجنسية", "Nationality")}: <b>{countryName(b.nationality ?? "EG", locale)}</b></p>
              {b.passportDocId && (has("payments.view_receipts") || has("documents.view")) && <div className="mt-2"><DocViewerButton documentId={b.passportDocId} label={L(locale, "عرض جواز السفر", "View passport")} /></div>}
            </div>
          )}
          {b.status === "awaiting_transfer" && b.receiptAt && <p className="mt-1 text-sm text-warn">{L(locale, "الإيصال قيد المراجعة منذ", "Receipt under review since")} {fmtDateTime(b.receiptAt, locale)}{b.transferRef && <> · {L(locale, "رقم العملية", "Reference")} <b dir="ltr">{b.transferRef}</b></>}</p>}
          {b.status === "awaiting_transfer" && !b.receiptAt && holdActive(b) && <p className="mt-1 text-sm text-warn">{L(locale, "المهلة حتى", "Hold until")} {fmtDateTime(b.holdExpiresAt!, locale)}</p>}
        </Section>

        <Section title={L(locale, "الإجراءات", "Actions")}>
          <div className="flex flex-wrap gap-2">
            {(b.status === "confirmed" || b.status === "needs_resolution") && has("bookings.reschedule") && (!started || has("bookings.reschedule_past")) && <StaffReschedule bookingId={b.id} branches={branches} past={started} defaultBranch={br.id} />}
            {b.status === "confirmed" && started && has("bookings.reschedule") && (b.noShowAt
              ? <ActionButton action={setNoShowAction.bind(null, b.id, false)}>{L(locale, "إلغاء علامة «لم يحضر»", "Undo “did not come”")}</ActionButton>
              : <ActionButton action={setNoShowAction.bind(null, b.id, true)} confirmText={L(locale, "تسجيل أن المريض لم يحضر؟", "Mark that the patient did not come?")}>{L(locale, "لم يحضر", "Did not come")}</ActionButton>)}
            {["confirmed", "pending_payment", "awaiting_transfer", "needs_resolution"].includes(b.status) && (!started || dayClosed) && has("bookings.cancel") && <StaffCancel bookingId={b.id} paid={cash.held} canReturn={has("payments.record_manual") || has("payments.refund")} />}
          </div>
          {started && !dayClosed && b.status === "confirmed" && <p className="mt-2 text-xs text-muted">{L(locale, "الموعد مرّ، لذلك لا يمكن إلغاؤه. لو المريض لم يحضر يمكنك تغيير موعده إلى يوم آخر وسيصله بريد بالموعد الجديد.", "This appointment has passed, so it cannot be cancelled. If the patient did not come, you can move it to another day and they will get an email with the new time.")}</p>}
          {(b.status === "awaiting_transfer" || (b.status === "expired" && b.holdKind === "transfer")) && has("bookings.confirm_transfer") && (
            <div className="mt-3"><TransferActions bookingId={b.id} patientId={p.id} active={holdActive(b)} amount={b.price - b.amountPaid} receipts={has("payments.view_receipts") ? d.receipts.map((r) => r.id) : []} online={b.source === "online"} underReview={!!b.receiptAt} transferRef={b.transferRef} /></div>
          )}
          {has("bookings.complimentary") && b.amountPaid === 0 && (b.complimentary
            ? b.status === "confirmed" && b.visitType !== "emergency" && <div className="mt-3"><ActionButton action={setComplimentaryAction.bind(null, b.id, false)} confirmText={L(locale, "إلغاء المجاملة؟ يعود الحجز إلى سعره العادي ويصبح المبلغ مطلوبًا من المريض.", "Remove the courtesy? The booking goes back to its listed price, which the patient then owes.")}>{L(locale, "إلغاء المجاملة (يعود للسعر العادي)", "Remove the courtesy (back to the listed price)")}</ActionButton></div>
            : ["confirmed", "awaiting_transfer", "pending_payment", "expired"].includes(b.status) && <div className="mt-3"><ActionButton action={setComplimentaryAction.bind(null, b.id, true)} confirmText={L(locale, "تحويل هذا الحجز إلى مجاملة؟ يصبح مؤكدًا بدون مقابل ولا يدخل في الإيرادات.", "Make this booking a courtesy visit? It becomes confirmed at no charge and is not counted as income.")}>{L(locale, "تحويله إلى مجاملة (بدون مقابل)", "Make it a courtesy visit (no charge)")}</ActionButton></div>)}
          {b.status === "confirmed" && cash.extra > 0 && has("payments.record_manual") && (
            <div className="mt-3"><p className="mb-1 text-sm font-semibold">{L(locale, `المريض دفع أكثر من سعر موعده الحالي بـ ${cash.extra} جنيه. سجّل إرجاع الباقي له إن أعطيته إياه.`, `The patient paid ${cash.extra} more than the current price. Record returning it once you hand it back.`)}</p><ReturnDifference bookingId={b.id} extra={cash.extra} /></div>
          )}
          {b.status === "confirmed" && b.amountPaid < b.price && has("payments.record_manual") && (
            <div className="mt-3"><p className="mb-1 text-sm font-semibold">{L(locale, "تسجيل دفعة متبقية", "Record a remaining payment")}</p><RecordPayment bookingId={b.id} due={b.price - b.amountPaid} canOverride={has("payments.override_amount")} /></div>
          )}
        </Section>

        {has("bookings.set_call_status") && b.status === "confirmed" && (
          <Section title={L(locale, "مكالمة التأكيد", "Confirmation call")}>
            <p className="mb-2 text-sm text-muted">{CALL_STATUS[b.callStatus]?.[locale === "en" ? 1 : 0]}</p>
            <CallRow bookingId={b.id} status={b.callStatus} note={b.callNote} phone={has("patients.view_contact") ? p.phone : null} />
          </Section>
        )}
        {br.isOnline && has("bookings.set_meeting_link") && (
          <Section title={L(locale, "موعد الاستشارة الأونلاين", "Online consultation time")}>
            {b.callByPhone && <p className="mb-2 rounded-xl bg-blush p-3 text-sm font-semibold text-crimson">{L(locale, "📞 هذا المريض ستتصل به العيادة هاتفيًا", "📞 The clinic will call this patient by phone")}{b.appointmentTime ? L(locale, ` الساعة ${fmtTime12(b.appointmentTime, locale)}`, ` at ${fmtTime12(b.appointmentTime, locale)}`) : ""}{has("patients.view_contact") && <span className="block" dir="ltr">{p.phone}</span>}</p>}
            <p className="mb-2 text-xs text-muted">{L(locale, "الاستشارة الأونلاين بدون مواعيد ثابتة: حدّد الساعة بالتنسيق مع الدكتور والمريض. يظهر الرابط للمريض فقط بعد تأكيد الحجز.", "Online consultations have no fixed hours: set the time with the doctor and the patient. The link is shown to the patient only once the booking is confirmed.")}</p>
            <OnlineAppointmentEditor bookingId={b.id} time={b.appointmentTime ?? ""} link={b.meetingLink ?? s.meetingLink ?? ""} byPhone={b.callByPhone} />
          </Section>
        )}
        {has("bookings.edit_notes") && <Section title={L(locale, "ملاحظات داخلية", "Internal notes")}><NotesEditor bookingId={b.id} notes={b.internalNotes ?? ""} /></Section>}

        {has("payments.view") && (
          <Section title={L(locale, "المدفوعات", "Payments")}>
            <ul className="space-y-2 text-sm">
              {d.payments.map(({ p: pay, by }) => (
                <li key={pay.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-paper p-2">
                  <span>{[methodName(pay.method, locale), pay.channel === "gateway" ? L(locale, "دفع إلكتروني", "online payment") : L(locale, "سجّله الفريق", "recorded by the team"), pay.purpose === "difference" ? L(locale, "فرق سعر", "difference") : pay.purpose === "balance" ? L(locale, "باقي المبلغ", "remaining amount") : "", by, pay.reference].filter(Boolean).join(" · ")}</span>
                  <span><b>{money(pay.amount, locale)}</b> · {pay.status === "succeeded" ? L(locale, "تم الدفع", "Paid") : pay.status === "pending" ? L(locale, "لم يكتمل بعد", "Not completed yet") : L(locale, "فشل الدفع", "Failed")}</span>
                </li>
              ))}
              {!d.payments.length && <li className="text-muted">—</li>}
            </ul>
            {d.payments.some(({ p: pay }) => pay.status === "succeeded" && pay.amount > 0) && (
              <a href={`${locale === "en" ? "/en" : ""}/dashboard/bookings/${b.id}/receipt`} target="_blank" rel="noopener" className="btn btn-secondary btn-sm mt-3">{L(locale, "إيصال الدفع (للطباعة)", "Payment receipt (to print)")}</a>
            )}
            {d.refunds.length > 0 && <div className="mt-3 space-y-2">{d.refunds.map((r) => (
              <div key={r.id} className="rounded-lg border border-line p-2 text-sm">
                <p>{["requested", "approved"].includes(r.status) ? L(locale, "مبلغ يُرد للمريض", "To return to the patient") : r.status === "sent" ? L(locale, "رُدّ للمريض", "Returned to the patient") : L(locale, "لم يعد مطلوبًا", "No longer needed")}: <b>{money(r.amount, locale)}</b></p>
                {["requested", "approved"].includes(r.status) && <p className="text-xs text-muted">{L(locale, "اتفقي مع المريض على واتساب، حوّلي له المبلغ، ثم سجّليه هنا.", "Agree with the patient on WhatsApp, send the money, then record it here.")}</p>}
                {(has("payments.refund") || has("payments.record_manual")) && ["requested", "approved"].includes(r.status) && <RefundReturned refundId={r.id} amount={r.amount} />}
              </div>
            ))}</div>}
          </Section>
        )}

        {has("payments.view_receipts") && d.receipts.length > 0 && (
          <Section title={L(locale, "إيصالات التحويل", "Transfer receipts")}><div className="flex flex-wrap gap-2">{d.receipts.map((r, i) => <DocViewerButton key={r.id} documentId={r.id} label={`${L(locale, "إيصال", "Receipt")} ${i + 1}`} />)}</div></Section>
        )}
      </div>

      <Section title={L(locale, "سجل التغييرات", "Timeline")}>
        <ol className="space-y-2 border-s-2 border-line ps-4 text-sm">
          {d.events.map(({ e, actor }) => (
            <li key={e.id}><span className="text-muted">{fmtDateTime(e.createdAt, locale)}</span> — <b>{e.type}</b>{e.toStatus && ` → ${e.toStatus}`}{actor && ` · ${actor}`}</li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
