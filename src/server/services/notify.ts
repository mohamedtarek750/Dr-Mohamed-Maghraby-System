import { whenLabel } from "@/lib/when";
import { eq } from "drizzle-orm";
import { db, schema } from "../db";
import { sendEmail } from "../providers/email";
import { env } from "../lib/env";
import { fmtDate, fmtTime12 } from "../lib/time";

type Kind = "confirmed" | "awaiting_transfer" | "hold_expired" | "cancelled" | "refund_approved" | "refund_sent" | "rescheduled" | "schedule_changed" | "meeting_link" | "reminder" | "no_seat_refund" | "extra_payment_refund";

const SUBJECTS: Record<Kind, [string, string]> = {
  confirmed: ["تم تأكيد موعدك", "Your appointment is confirmed"],
  awaiting_transfer: ["حجزك في انتظار التحويل", "Your booking is waiting for your transfer"],
  hold_expired: ["انتهت مهلة حجزك", "Your booking hold has expired"],
  cancelled: ["تم إلغاء موعدك", "Your appointment was cancelled"],
  refund_approved: ["تمت الموافقة على الاسترداد", "Your refund was approved"],
  refund_sent: ["تم إرسال المبلغ المسترد", "Your refund was sent"],
  rescheduled: ["تم تغيير موعدك", "Your appointment was changed"],
  schedule_changed: ["تغيير في موعدك", "A change to your appointment"],
  meeting_link: ["رابط موعدك الأونلاين", "Your online appointment link"],
  reminder: ["تذكير بموعدك", "Appointment reminder"],
  no_seat_refund: ["لم يعد الموعد متاحًا عند إتمام دفعك — سنرد المبلغ كاملًا", "The appointment was no longer available when your payment completed — full refund"],
  extra_payment_refund: ["وصلنا منك مبلغ لا يحتاجه حجزك — سنرده لك", "We received a payment your booking does not need — we will return it"],
};

/** Neutral emails: never mention the specialty, a diagnosis or documents. */
export async function notifyBooking(bookingId: string, kind: Kind, extra?: { amount?: number; note?: string }) {
  const [row] = await db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles, u: schema.users })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .leftJoin(schema.users, eq(schema.users.id, schema.bookings.accountId))
    .where(eq(schema.bookings.id, bookingId));
  if (!row) return;
  let u = row.u;
  // booked by staff before the patient linked an account: fall back to the profile's account
  if (!u?.email && row.p.accountId) [u] = await db.select().from(schema.users).where(eq(schema.users.id, row.p.accountId));
  if (!u?.email) return;
  const { b, s, br } = row;
  // the doctor's questionnaire: in the confirmation, and again in the reminder while it is not sent
  let formLine: string | null = null;
  const formsOn = (await (await import("./settings")).getSetting("clinicRules")).visitForms;
  if (formsOn && (kind === "confirmed" || kind === "reminder" || kind === "rescheduled") && b.status === "confirmed" && s.startsAt > new Date()) {
    const [vf] = await db.select({ status: schema.visitForms.status }).from(schema.visitForms).where(eq(schema.visitForms.bookingId, b.id));
    if (vf?.status !== "submitted") formLine = `/account/bookings/${b.id}/form`;
  }
  const [sa, se] = kind === "meeting_link" && row.b.callByPhone ? ["موعد مكالمتك مع الطبيب", "Your call with the doctor"] : SUBJECTS[kind];
  // `inAccount`: the copy kept in the patient's account, without web addresses (the page links to the booking itself)
  const lines = (l: "ar" | "en", inAccount = false) => {
    const name = l === "ar" ? br.nameAr : br.nameEn;
    const when = `${fmtDate(s.date, l)} — ${whenLabel(l, br, s, b)}`;
    const out = [
      l === "ar" ? `رقم الحجز: ${b.code}` : `Booking code: ${b.code}`,
      l === "ar" ? `المكان: ${name}` : `Place: ${name}`,
      l === "ar" ? `الموعد: ${when}` : `Time: ${when}`,
    ];
    if (extra?.amount != null) out.push(l === "ar" ? `المبلغ: ${extra.amount} جنيه` : `Amount: ${extra.amount} EGP`);
    if (kind === "confirmed" || kind === "rescheduled" || kind === "reminder") {
      if (!br.isOnline) out.push(l === "ar" ? "الدخول بأسبقية الحضور داخل الفترة." : "Entry is in order of arrival within the period.");
      if (br.mapUrl && !inAccount) out.push((l === "ar" ? "الخريطة: " : "Map: ") + br.mapUrl);
    }
    if ((kind === "confirmed" || kind === "meeting_link" || kind === "reminder") && br.isOnline && b.status === "confirmed") {
      if (b.callByPhone) {
        const t = b.appointmentTime ? fmtTime12(b.appointmentTime, l) : "";
        out.push(l === "ar" ? `الاستشارة مكالمة هاتفية: سيتصل بك فريق العيادة الساعة ${t} بتوقيت القاهرة على رقمك ${row.p.phone}، ثم ينضم الطبيب إلى المكالمة. من فضلك كن متاحًا على هذا الرقم في الموعد.`
          : `The consultation is a phone call: the clinic team will call you at ${t} Cairo time on ${row.p.phone}, then the doctor joins the call. Please be available on that number.`);
      } else {
        const link = b.meetingLink || s.meetingLink;
        if (link) out.push(inAccount ? (l === "ar" ? "رابط الجلسة موجود في صفحة الحجز." : "The session link is on the booking page.") : (l === "ar" ? "رابط الجلسة: " : "Session link: ") + link);
      }
    }
    if (kind === "no_seat_refund") {
      out.unshift(l === "ar"
        ? "لم يعد هذا الموعد متاحًا عند اكتمال دفعك (اكتمل أو انتهى وقت الحجز فيه)، لذلك لم يُؤكَّد حجزك. نعتذر عن ذلك.\nسيتواصل معك فريق العيادة لنقل موعدك أو لإرجاع المبلغ كاملًا لك."
        : "This appointment was no longer available when your payment completed (it filled up or its booking time had ended), so your booking was not confirmed. We apologise.\nThe clinic team will contact you to move your appointment or return the full amount.");
      if (!inAccount) out.push((l === "ar" ? "احجز موعدًا آخر: " : "Book another time: ") + `${env.appUrl()}${l === "en" ? "/en" : ""}/book`);
    }
    if (kind === "extra_payment_refund") {
      out.unshift(l === "ar"
        ? "وصلنا منك دفع لهذا الحجز لم يكن مطلوبًا (دفع مكرر، أو حجز ملغى، أو حجز قديم ولك حجز آخر في نفس اليوم). لم يتغير شيء في مواعيدك.\nسيتواصل معك فريق العيادة لإرجاع المبلغ."
        : "We received a payment this booking did not need (a repeated payment, a cancelled booking, or an old booking while you already have another one that day). Your appointments did not change.\nThe clinic team will contact you to return the money.");
    }
    if (formLine && inAccount) out.push(l === "ar" ? "املأ استمارة الزيارة قبل موعدك ليطّلع عليها الطبيب." : "Please fill in the visit form before your appointment so the doctor can read it.");
    else if (formLine) out.push(l === "ar" ? `املأ استمارة الزيارة قبل موعدك ليطّلع عليها الطبيب: ${env.appUrl()}${formLine}` : `Please fill in the visit form before your appointment so the doctor can read it: ${env.appUrl()}/en${formLine}`);
    if (extra?.note) out.push(extra.note);
    if (!inAccount) out.push((l === "ar" ? "تفاصيل الحجز: " : "Booking details: ") + `${env.appUrl()}${l === "en" ? "/en" : ""}/account/bookings/${b.id}`);
    return out.join("\n");
  };
  // the same message stays in the patient's account, whatever happens to the e-mail
  if (u.kind === "patient") {
    await db.insert(schema.patientNotices).values({ accountId: u.id, bookingId: b.id, kind, titleAr: sa, titleEn: se, textAr: lines("ar", true), textEn: lines("en", true) })
      .catch((e) => console.error("[notice] not saved", e instanceof Error ? e.message : e));
  }
  await sendEmail({ to: u.email, subject: `${sa} / ${se}`, text: `${sa}\n\n${lines("ar")}\n\n— — —\n\n${se}\n\n${lines("en")}` });
}

/** Emails the booking staff (everyone allowed to confirm transfers) about new online bookings. */
export async function notifyStaff(bookingId: string, kind: "paid" | "balance_paid" | "awaiting_transfer" | "receipt_uploaded") {
  const { staffRecipients } = await import("../auth/core");
  const [row] = await db.select({ b: schema.bookings, s: schema.sessions, br: schema.branches, p: schema.patientProfiles })
    .from(schema.bookings)
    .innerJoin(schema.sessions, eq(schema.sessions.id, schema.bookings.sessionId))
    .innerJoin(schema.branches, eq(schema.branches.id, schema.sessions.branchId))
    .innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId))
    .where(eq(schema.bookings.id, bookingId));
  if (!row) return;
  const to = await staffRecipients("new_booking");
  if (!to.length) return;
  const { b, s, br, p } = row;
  const when = `${fmtDate(s.date, "ar")} — ${whenLabel("ar", br, s, b)}`;
  const settled = kind === "paid" || kind === "balance_paid";
  const subj = kind === "paid" ? `حجز جديد مدفوع — ${b.code}` : kind === "balance_paid" ? `وصل باقي مبلغ الحجز — ${b.code}` : kind === "awaiting_transfer" ? `حجز جديد ينتظر تأكيد التحويل — ${b.code}` : `تم رفع إيصال تحويل — ${b.code}`;
  const status = kind === "paid" ? `تم الدفع أونلاين (${b.amountPaid} جنيه).`
    : kind === "balance_paid" ? `حجز مؤكد من قبل، ودفع المريض باقي المبلغ أونلاين — إجمالي المدفوع ${b.amountPaid} جنيه.`
    : kind === "receipt_uploaded" ? `رفع المريض إيصال التحويل (إنستاباي / فودافون كاش) بمبلغ ${b.price - b.amountPaid} جنيه، وينتظر مراجعتكم.`
    : `لم يُدفع بعد — المريض اختار التحويل (إنستاباي / فودافون كاش) بمبلغ ${b.price - b.amountPaid} جنيه.`;
  const lines = [
    subj, "",
    `رقم الحجز: ${b.code}`, `المريض: ${p.fullName}${p.age != null ? ` (${p.age} سنة)` : ""}`, `الهاتف: ${p.phone}`,
    `الفرع: ${br.nameAr}`, `الموعد: ${when}`, `نوع الكشف: ${b.visitType === "urgent" ? "مستعجل" : "عادي"}`, `حالة الدفع: ${status}`,
  ];
  if (!settled && b.holdExpiresAt) lines.push("", `⚠️ يجب تأكيد التحويل أو رفضه قبل: ${new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeZone: "Africa/Cairo", weekday: "long", hour: "2-digit", minute: "2-digit" }).format(b.holdExpiresAt)} — بعدها يتحرر المكان تلقائيًا.`);
  if (br.isOnline && kind !== "balance_paid") lines.push("", "استشارة أونلاين: راجع صورة الجواز وصورة التحويل، ثم حدّد ساعة الاستشارة ورابط زووم من صفحة الحجز.");
  lines.push("", `فتح الحجز: ${env.appUrl()}/dashboard/bookings/${b.id}`, !settled ? `قائمة انتظار التحويل: ${env.appUrl()}/dashboard/transfers` : "");
  for (const email of to) await sendEmail({ to: email, subject: subj, text: lines.join("\n") });
}
