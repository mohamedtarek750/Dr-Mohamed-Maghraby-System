import { setRequestLocale } from "next-intl/server";
import { MessageCircle, Phone } from "lucide-react";
import { getClinic } from "@/server/services/clinic";
import { pageMeta } from "@/lib/seo";
import { L } from "@/lib/l";
import { SocialLinks } from "@/components/social-links";
import { EmergencyNote } from "@/components/emergency-note";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return pageMeta(locale, "/contact", L(locale, "تواصل مع عيادات د. محمد مغربي – أرقام الحجز والواتساب", "Contact Dr. Mohamed Maghraby clinics – booking and WhatsApp numbers"),
    L(locale, "أرقام الحجز والاستفسار (واتساب) ومواعيد التواصل.", "Booking and enquiry numbers (WhatsApp) and contact hours."));
}

export const wa = (n: string) => `https://wa.me/2${n.replace(/^\+?2?/, "")}`;

export default async function Contact({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const c = await getClinic();
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold">{L(locale, "تواصل معنا", "Contact us")}</h1>
      <p className="mt-2 text-ink-soft">{L(locale, "للحجز والاستفسار، يوميًا من", "Bookings and enquiries, every day from")} <span dir="ltr">{c.contact.open}</span> {L(locale, "إلى", "to")} <span dir="ltr">{c.contact.close}</span>.</p>
      <ul className="mt-6 grid gap-3 sm:grid-cols-2">
        {c.contact.numbers.map((n) => (
          <li key={n} className="card flex items-center justify-between gap-2 p-4">
            <span dir="ltr" className="font-semibold">{n}</span>
            <span className="flex gap-2">
              <a href={`tel:${n}`} className="btn btn-secondary btn-sm" aria-label={`${L(locale, "اتصال", "Call")} ${n}`}><Phone size={16} /></a>
              <a href={wa(n)} target="_blank" rel="noopener" className="btn btn-secondary btn-sm" aria-label={`WhatsApp ${n}`}><MessageCircle size={16} /></a>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-6"><EmergencyNote locale={locale} number={c.contact.emergency} /></div>
      <h2 className="mt-8 font-bold">{L(locale, "تابع الدكتور", "Follow the doctor")}</h2>
      <SocialLinks identity={c.identity} className="mt-3" />
    </div>
  );
}
