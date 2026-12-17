import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { getClinic, getContent } from "@/server/services/clinic";
import { pageMeta, Prose } from "@/lib/seo";
import { L, money } from "@/lib/l";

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
  const { getSiteSettings } = await import("@/server/services/clinic");
  const { FAMILY_HOLDS } = await import("@/server/services/bookings");
  const { onlineSeats: seats } = await getSiteSettings(["onlineSeats"]);
  const fam = Math.max(p.maxUnpaidHolds, FAMILY_HOLDS);
  const m = (n: number) => money(n, locale);
  const pr = seats.prices;
  const opens = seats.places.some((x) => x.releaseHours > 0 && x.releaseTo.length);
  const onlineAr = `## الاستشارة الأونلاين
- السعر حسب مكان الإقامة والجنسية: المقيم في مصر ${money(pr.egypt, "ar")}، المصري المقيم خارج مصر ${money(pr.egyptianAbroad, "ar")}، غير المصري المقيم خارج مصر ${money(pr.foreignAbroad, "ar")}.
- أماكن كل يوم محددة لكل فئة. إذا امتلأت أماكن فئتك قد يُعرض عليك حجز مستعجل بسعر ${money(pr.urgent, "ar")} (أو بسعر فئتك إن كان أعلى)${opens ? "، وقبل الموعد قد تُتاح الأماكن غير المحجوزة لفئات أخرى بسعر فئة الحاجز" : ""}.
- قد يُطلب منك رفع صورة جواز السفر لإثبات الإقامة خارج مصر.`;
  const onlineEn = `## Online consultations
- The price depends on where you live and your nationality: living in Egypt ${money(pr.egypt, "en")}, Egyptian living abroad ${money(pr.egyptianAbroad, "en")}, non-Egyptian living abroad ${money(pr.foreignAbroad, "en")}.
- Each day's places are set for each group. When your group's places are full you may be offered an urgent booking at ${money(pr.urgent, "en")} (or your own group's price if that is higher)${opens ? "; before the appointment, places nobody took may open to other groups at the booker's own price" : ""}.
- You may be asked to upload your passport to show you live outside Egypt.`;
  const ar = `## الحجز
- يمكن الحجز حتى ${p.bookingWindowDays} يومًا مقدمًا، ويُغلق الحجز الأونلاين قبل بداية الفترة بـ ${p.closeBeforeMin} دقيقة.
- عند الدفع بالبطاقة أو المحفظة يُحجز لك المكان ${p.holdOnlineMin} دقيقة ورابط الدفع صالح طوال هذه المدة؛ وإذا اكتمل دفعك بعدها ولم يعد الموعد متاحًا يتواصل معك فريق العيادة لنقل موعدك أو لإرجاع المبلغ كاملًا.
- الدفع بتحويل إنستاباي أو فودافون كاش متاح من ${c.transfer.windowOpen} إلى ${c.transfer.windowClose}، وعليك رفع صورة الإيصال ورقم العملية خلال ${c.transfer.receiptWindowMin} دقيقة للاحتفاظ بمكانك. بعد رفعهما يبقى مكانك محجوزًا حتى يراجع الفريق التحويل، وإن لم يصلا في المهلة يتحرر المكان. خارج هذه الساعات يتاح الدفع الإلكتروني فقط.
- الكشف المستعجل متاح بعد اكتمال الكشف العادي، وحتى قبل الموعد بـ ${p.urgentReleaseHours} ساعة.
- حجوزات الطوارئ لا تتم من الموقع، بل بالاتصال أو واتساب على ${c.contact.emergency}.
- مسموح بـ ${p.maxUnpaidHolds === 1 ? "حجز واحد غير مدفوع" : `${p.maxUnpaidHolds} حجوزات غير مدفوعة`} لكل مريض في نفس الوقت، وبحد أقصى ${fam} حجوزات غير مدفوعة للحساب الواحد إذا كانت لأفراد مختلفين من الأسرة.
- في كشف العيادات: الدخول بأسبقية الحضور داخل الفترة. الاستشارة الأونلاين لها ساعة محددة يرسلها لك فريق العيادة.

${onlineAr}

## تغيير الموعد
- لتغيير موعدك تواصل مع فريق العيادة، وسيتولى نقله لك.
- إذا كان الموعد الجديد أعلى سعرًا تدفع الفرق، وإذا كان أقل سعرًا يتفق معك الفريق على الباقي.

## الإلغاء والاسترداد
- لإلغاء حجز مدفوع تواصل مع فريق العيادة على واتساب. يتفق معك الفريق على المبلغ المستحق ويحوّله لك، ثم يلغي الحجز.
- إذا ألغت العيادة الموعد أو غيّرت وقت فترتك يمكنك النقل مجانًا، أو التواصل معنا على واتساب لإلغائه واسترداد المبلغ كاملًا.`;
  const en = `## Booking
- You can book up to ${p.bookingWindowDays} days ahead. Online booking closes ${p.closeBeforeMin} minutes before the period starts.
- With card or wallet payment your place is kept for ${p.holdOnlineMin} minutes and the payment link is valid for that time; if your payment completes later and the appointment is no longer available, the clinic team contacts you to move it or return the full amount.
- InstaPay / Vodafone Cash transfers are available from ${c.transfer.windowOpen} to ${c.transfer.windowClose}; upload your receipt and the transaction reference within ${c.transfer.receiptWindowMin} minutes to keep your seat. Once uploaded, your place stays held until the team checks the transfer; if they do not arrive in time, the place is released. Outside those hours, online payment only.
- Urgent visits open once regular places are full, until ${p.urgentReleaseHours} hours before the appointment.
- Emergency appointments are not booked on the site: call or WhatsApp ${c.contact.emergency}.
- ${p.maxUnpaidHolds} unpaid booking(s) per patient at a time, and at most ${fam} unpaid bookings per account when they are for different family members.
- Clinic visits: entry is in order of arrival within the period. Online consultations have a set time that the clinic team sends you.

${onlineEn}

## Changing your appointment
- To change your appointment, contact the clinic team and they will move it for you.
- If the new time costs more you pay the difference; if it costs less the team arranges the remainder with you.

## Cancellation and refunds
- To cancel a paid booking, contact the clinic team on WhatsApp. The team agrees the amount due with you, sends it, and then cancels the booking.
- If the clinic cancels or changes your period's time, you can move for free, or contact us on WhatsApp to cancel it for a full refund.`;
  void m;
  return locale === "en" ? en : ar;
}

export default async function LegalPage({ params }: P) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const p = PAGES[slug];
  if (!p) notFound();
  let text = "";
  if (p.key) {
    const blocks = await getContent([p.key]);
    const b = blocks[p.key];
    if (!b) notFound();
    text = locale === "en" ? b.en : b.ar;
  } else text = await bookingPolicyText(locale);
  const c = await getClinic();
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">{L(locale, p.ar, p.en)}</h1>
      <div className="mt-6"><Prose text={text} /></div>
      {slug === "disclaimer" && c.contact.helpline && (
        <p className="card mt-6 p-4">{L(locale, "خط دعم الصحة النفسية:", "Mental-health helpline:")} <b dir="ltr">{c.contact.helpline}</b></p>
      )}
    </div>
  );
}
