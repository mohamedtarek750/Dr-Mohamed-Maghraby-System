import { setRequestLocale } from "next-intl/server";
import { Bell } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { requirePatient } from "@/server/web/current";
import { notices } from "@/server/services/portal";
import { fmtDateTime } from "@/server/lib/time";
import { L } from "@/lib/l";

/** Every message the clinic sent about the account's bookings, kept here as well as in the e-mail inbox. */
export default async function Notifications({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale);
  const list = await notices(v.user.id);
  const en = locale === "en";
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "الإشعارات", "Notifications")}</h1>
        <p className="mt-1 text-sm text-muted">{L(locale, "كل رسالة ترسلها العيادة عن حجوزاتك تُحفظ هنا أيضًا، حتى لو لم تصلك على البريد.", "Every message the clinic sends about your bookings is kept here too, even if the e-mail did not reach you.")}</p>
      </div>
      <ul className="space-y-2">
        {list.map((n) => (
          <li key={n.id} className={`card p-4 text-sm ${n.seenAt ? "" : "border-crimson/40 bg-blush/30"}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="font-bold">{en ? n.titleEn : n.titleAr}{!n.seenAt && <span className="chip ms-2 bg-crimson text-white">{L(locale, "جديد", "New")}</span>}</h2>
              <time className="shrink-0 text-xs text-muted" dateTime={n.createdAt.toISOString()}>{fmtDateTime(n.createdAt, locale)}</time>
            </div>
            <p className="mt-2 whitespace-pre-line text-ink-soft">{en ? n.textEn : n.textAr}</p>
            {n.bookingId && <Link href={`/account/bookings/${n.bookingId}`} className="btn btn-secondary btn-sm mt-3">{L(locale, "فتح الحجز", "Open the booking")}</Link>}
          </li>
        ))}
        {!list.length && (
          <li className="card flex flex-col items-center gap-2 p-8 text-center text-muted">
            <Bell size={28} aria-hidden />
            {L(locale, "لا توجد إشعارات بعد. ستظهر هنا رسائل تأكيد الحجز وتغيير المواعيد والاسترداد.", "No notifications yet. Booking confirmations, changes and refunds will appear here.")}
          </li>
        )}
      </ul>
    </div>
  );
}
