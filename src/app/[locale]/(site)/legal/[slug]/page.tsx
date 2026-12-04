import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { getClinic, getContent } from "@/server/services/clinic";
import { pageMeta, Prose } from "@/lib/seo";
import { L, money } from "@/lib/l";
import { fmtDate } from "@/server/lib/time";

const PAGES: Record<string, { key?: string; ar: string; en: string }> = {
  privacy: { key: "legal.privacy", ar: "سياسة الخصوصية", en: "Privacy policy" },
  terms: { key: "legal.terms", ar: "شروط الاستخدام", en: "Terms of use" },
  "booking-policy": { ar: "سياسة الحجز والإلغاء والاسترداد", en: "Booking, cancellation and refund policy" },
  disclaimer: { key: "legal.disclaimer", ar: "إخلاء المسؤولية الطبية وتنبيه الطوارئ", en: "Medical disclaimer and emergency notice" },
  telemedicine: { key: "legal.telemedicine", ar: "الموافقة على الاستشارة عن بُعد", en: "Telemedicine consent" },
  cookies: { key: "legal.cookies", ar: "ملفات تعريف الارتباط", en: "Cookie notice" },
};

type P = { params: Promise<{ locale: string; slug: string }> };
export async function generateMetadata({ params }: P) {
  const { locale, slug } = await params;
  const p = PAGES[slug];
  if (!p) return {};
  return pageMeta(locale, `/legal/${slug}`, `${L(locale, p.ar, p.en)} – ${L(locale, "د. محمد مغربي", "Dr. Mohamed Maghraby")}`, L(locale, p.ar, p.en));
}

/** Generated from live policy settings so the page never disagrees with the system. */
async function bookingPolicyText(locale: string) {
  const c = await getClinic();
  const p = c.policy;
  const ar = `## الحجز
- يمكن الحجز حتى ${p.bookingWindowDays} يومًا مقدمًا، ويُغلق الحجز الأونلاين قبل بداية الفترة بـ ${p.closeBeforeMin} دقيقة.
- عند الدفع بالبطاقة أو المحفظة لا يُحجز المكان إلا بعد نجاح الدفع؛ وإذا اكتملت الفترة قبل إتمام دفعك يُرد المبلغ كاملًا. رابط الدفع صالح ${p.holdOnlineMin} دقيقة.
- الدفع بتحويل إنستاباي أو فودافون كاش متاح من ${c.transfer.windowOpen} إلى ${c.transfer.windowClose}، ويُحجز مكانك ${p.holdTransferMin} دقيقة تُحسب داخل هذه الساعات فقط. خارجها يتاح الدفع الإلكتروني فقط.
- الكشف المستعجل متاح بعد اكتمال الكشف العادي، وحتى قبل الموعد بـ ${p.urgentReleaseHours} ساعة.
- حجوزات الطوارئ لا تتم من الموقع، بل بالاتصال أو واتساب على ${c.contact.emergency}.
- مسموح بحجز واحد غير مدفوع لكل حساب في نفس الوقت.
- في كشف العيادات: الدخول بأسبقية الحضور داخل الفترة. الاستشارة الأونلاين لها ساعة محددة يرسلها لك فريق العيادة.

## تغيير الموعد
- يمكن تغيير الموعد حتى ${p.rescheduleCutoffHours} ساعات قبل بداية الفترة، بحد أقصى ${p.maxReschedules} مرات لكل حجز.
- إذا كان الموعد الجديد بنفس السعر أو أقل يتم النقل مجانًا${p.refundDifference ? " ويُسترد الفرق" : " ولا يُسترد الفرق"}.
- إذا كان الموعد الجديد أعلى سعرًا تدفع الفرق فقط.
- بعد بداية الفترة لا يمكن تغيير الموعد.

## الإلغاء والاسترداد
- يمكن الإلغاء حتى ${p.cancelCutoffHours} ساعة قبل بداية الفترة، ويُسترد ${p.refundPercent}% من المبلغ المدفوع.
- بعد هذا الموعد يُرجى التواصل مع العيادة.
- المدفوعات الإلكترونية تُسترد عبر بوابة الدفع، والتحويلات اليدوية تُسترد يدويًا.
- إذا ألغت العيادة الموعد يمكنك النقل مجانًا أو استرداد المبلغ كاملًا.`;
  const en = `## Booking
- You can book up to ${p.bookingWindowDays} days ahead. Online booking closes ${p.closeBeforeMin} minutes before the period starts.
- With card or wallet payment the place is booked only once the payment succeeds; if the period fills up before your payment completes, the full amount is refunded. The payment link is valid for ${p.holdOnlineMin} minutes.
- InstaPay / Vodafone Cash transfers are available from ${c.transfer.windowOpen} to ${c.transfer.windowClose}; your place is held for ${p.holdTransferMin} minutes counted only within those hours. Outside them, online payment only.
- Urgent visits open once regular places are full, until ${p.urgentReleaseHours} hours before the appointment.
- Emergency appointments are not booked on the site: call or WhatsApp ${c.contact.emergency}.
- One unpaid booking per account at a time.
- Clinic visits: entry is in order of arrival within the period. Online consultations have a set time that the clinic team sends you.

## Changing your appointment
- You can change your appointment until ${p.rescheduleCutoffHours} hours before the period starts, at most ${p.maxReschedules} times per booking.
- Moving to a slot with the same or a lower price is free${p.refundDifference ? " and the difference is refunded" : "; the difference is not refunded"}.
- Moving to a slot with a higher price: you pay only the difference.
- Once the period has started the booking can no longer be moved.

## Cancellation and refunds
- You can cancel until ${p.cancelCutoffHours} hours before the period starts and get ${p.refundPercent}% of the amount paid back.
- After that, please contact the clinic.
- Online payments are refunded through the payment gateway; manual transfers are refunded by hand.
- If the clinic cancels, you can move for free or get a full refund.`;
  void money;
  return locale === "en" ? en : ar;
}

export default async function LegalPage({ params }: P) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const p = PAGES[slug];
  if (!p) notFound();
  let text = "", updated = new Date(), version = 1;
  if (p.key) {
    const blocks = await getContent([p.key]);
    const b = blocks[p.key];
    if (!b) notFound();
    text = locale === "en" ? b.en : b.ar; updated = b.updatedAt; version = b.version;
  } else text = await bookingPolicyText(locale);
  const c = await getClinic();
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">{L(locale, p.ar, p.en)}</h1>
      <p className="mt-2 text-xs text-muted">{L(locale, "الإصدار", "Version")} {version} — {L(locale, "آخر تحديث", "Last updated")}: {fmtDate(updated, locale)}</p>
      <div className="mt-6"><Prose text={text} /></div>
      {slug === "disclaimer" && c.contact.helpline && (
        <p className="card mt-6 p-4">{L(locale, "خط دعم الصحة النفسية:", "Mental-health helpline:")} <b dir="ltr">{c.contact.helpline}</b></p>
      )}
    </div>
  );
}
