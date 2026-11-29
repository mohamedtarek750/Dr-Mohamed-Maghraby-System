import { setRequestLocale } from "next-intl/server";
import { getClinic } from "@/server/services/clinic";
import { availableMethods } from "@/server/services/payments";
import { pageMeta } from "@/lib/seo";
import { L, money } from "@/lib/l";
import { fmtDate } from "@/server/lib/time";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return pageMeta(locale, "/prices", L(locale, "طرق الدفع – د. محمد مغربي", "Payment methods – Dr. Mohamed Maghraby"),
    L(locale, "طرق الدفع المتاحة وخطوات التحويل بإنستاباي وفودافون كاش.", "Accepted payment methods and InstaPay / Vodafone Cash transfer steps."));
}

export default async function Prices({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const c = await getClinic();
  const methods = await availableMethods({ online: true });
  const en = locale === "en";
  return (
    <div className="mx-auto max-w-4xl px-4 py-12">
      <h1 className="text-3xl font-bold">{L(locale, "طرق الدفع", "Payment methods")}</h1>
            <p className="mt-4 text-ink-soft">{L(locale, "يظهر سعر الكشف أثناء خطوات الحجز بعد اختيار العيادة ونوع الكشف، قبل الدفع.", "The visit price is shown during booking, after you choose the clinic and visit type, before you pay.")}</p>
      <h2 className="mt-10 text-xl font-bold">{L(locale, "طرق الدفع المتاحة", "Accepted payment methods")}</h2>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {methods.map((m) => <li key={m.key} className="card px-4 py-3 text-sm">{en ? m.nameEn : m.nameAr}{m.onlineOnly && <span className="text-muted"> — {L(locale, "للاستشارات الأونلاين فقط", "online consultations only")}</span>}</li>)}
      </ul>

      <h2 className="mt-10 text-xl font-bold">{L(locale, "خطوات الدفع بتحويل إنستاباي أو فودافون كاش", "Paying by InstaPay or Vodafone Cash transfer")}</h2>
      <ol className="mt-3 list-decimal space-y-2 ps-6 text-ink-soft">
        <li>{L(locale, "اختر «تحويل إنستاباي أو فودافون كاش» في خطوة الدفع.", "Choose “InstaPay or Vodafone Cash transfer” at the payment step.")}</li>
        <li>{L(locale, `حوّل المبلغ الظاهر إلى الرقم ${c.transfer.number} باسم «${c.transfer.accountName}».`, `Transfer the amount shown to ${c.transfer.number}, account name «${c.transfer.accountName}».`)}</li>
        <li>{L(locale, "أرسل صورة التحويل على واتساب من الزر الظاهر، أو ارفعها في الموقع.", "Send the transfer screenshot on WhatsApp using the button shown, or upload it on the site.")}</li>
        <li>{L(locale, "يتأكد حجزك بعد مراجعة التحويل، ويصلك بريد بالتأكيد.", "Your booking is confirmed once the transfer is checked, and you receive a confirmation email.")}</li>
      </ol>
    </div>
  );
}
