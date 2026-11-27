import { MapPin, Video, CalendarDays } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { WEEKDAYS, type BranchInfo } from "@/server/services/clinic";
import { L, money } from "@/lib/l";
import { fmtTime12 } from "@/server/lib/time";

export function daysText(b: BranchInfo, locale: string) {
  return b.days.map((d) => WEEKDAYS[d][locale === "en" ? 1 : 0]).join(locale === "en" ? ", " : "، ");
}
export function periodsText(b: BranchInfo, locale: string) {
  const uniq = [...new Set(b.periods.map((p) => `${p.startTime}-${p.endTime}`))];
  return uniq.map((u) => { const [s, e] = u.split("-"); return `${fmtTime12(s, locale)} – ${fmtTime12(e, locale)}`; }).join(L(locale, " و ", " and "));
}

export function BranchCard({ b, locale }: { b: BranchInfo; locale: string }) {
  return (
    <div className="card flex h-full flex-col p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blush text-crimson">{b.isOnline ? <Video size={20} /> : <MapPin size={20} />}</span>
        <div>
          <h3 className="text-lg font-bold">{locale === "en" ? b.nameEn : b.nameAr}</h3>
          <p className="mt-1 text-sm text-ink-soft">{locale === "en" ? b.addressEn : b.addressAr}</p>
        </div>
      </div>
      <p className="mt-4 flex items-center gap-2 text-sm text-ink-soft"><CalendarDays size={16} aria-hidden /> {daysText(b, locale)}</p>
      <p className="mt-1 text-sm text-muted">{periodsText(b, locale)}</p>
      <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-lg bg-paper p-3"><dt className="text-muted">{L(locale, "كشف عادي", "Regular")}</dt><dd className="mt-0.5 font-bold">{money(b.prices.regular, locale)}</dd></div>
        <div className="rounded-lg bg-paper p-3"><dt className="text-muted">{L(locale, "كشف مستعجل", "Urgent")}</dt><dd className="mt-0.5 font-bold">{b.prices.urgentOffered ? money(b.prices.urgent, locale) : L(locale, "غير متاح", "Not offered")}</dd></div>
      </dl>
      <div className="mt-auto flex gap-2 pt-5">
        <Link href={`/book?branch=${b.slug}`} className="btn btn-primary btn-sm flex-1">{L(locale, "احجز", "Book")}</Link>
        <Link href={`/branches/${b.slug}`} className="btn btn-secondary btn-sm">{L(locale, "التفاصيل", "Details")}</Link>
      </div>
    </div>
  );
}
