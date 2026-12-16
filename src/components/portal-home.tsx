import { Check, Circle, FileUp, IdCard, MapPin, TrendingDown, Video, Phone, ClipboardList, Wallet } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { fmtDate, fmtDayMonthYear } from "@/server/lib/time";
import { whenLabel } from "@/lib/when";
import type { PortalRow } from "@/server/services/portal";
import { L, cn, fileNo, money } from "@/lib/l";

/** The patient's card: name, file number and a code the desk scans to open the file. Carries no medical detail. */
export function PatientCard({ locale, name, no, qr, doctor }: { locale: string; name: string; no: number; qr: string; doctor: string }) {
  return (
    <div className="flex items-stretch justify-between gap-4 overflow-hidden rounded-2xl bg-crimson p-5 text-white shadow-sm">
      <div className="flex min-w-0 flex-col justify-between gap-4">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold opacity-90"><IdCard size={15} aria-hidden />{L(locale, "بطاقة المريض", "Patient card")}</p>
          <p className="mt-0.5 text-xs opacity-80">{doctor}</p>
        </div>
        <div>
          <p className="truncate text-lg font-bold">{name}</p>
          <p className="mt-1 text-xs opacity-80">{L(locale, "رقم الملف", "File number")}</p>
          <p className="font-mono text-2xl font-bold tracking-wider" dir="ltr">{fileNo(no)}</p>
        </div>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} alt={L(locale, "رمز الملف للمسح عند الاستقبال", "File code to scan at the desk")} width={112} height={112} className="h-28 w-28 shrink-0 self-center rounded-xl bg-white p-2" />
    </div>
  );
}

type Step = { done: boolean | null; icon: React.ReactNode; title: string; note?: string; href?: string; action?: string };

/**
 * "Get ready for your visit": everything to do or know before the next confirmed appointment, in one list.
 * A step with `done: null` is information only and is not counted.
 */
export function VisitChecklist({ locale, r, formSent, followUp, mapUrl, link }: { locale: string; r: PortalRow; formSent: boolean | null; followUp: boolean; mapUrl: string | null; link: string | null }) {
  const { b, s, br } = r;
  const en = locale === "en";
  const due = b.complimentary ? 0 : Math.max(0, b.price - b.amountPaid);
  const soon = +s.startsAt - Date.now() <= 7 * 86400_000;
  const book = `/account/bookings/${b.id}`;
  const steps: Step[] = [
    { done: due === 0, icon: <Wallet size={18} aria-hidden />, title: due === 0 ? L(locale, "الحجز مؤكد والمبلغ مدفوع", "Booking confirmed and paid") : L(locale, `الحجز مؤكد — باقي ${money(due, locale)}`, `Booking confirmed — ${money(due, locale)} still due`), href: due > 0 ? book : undefined, action: L(locale, "التفاصيل", "Details") },
  ];
  if (formSent != null) steps.push({ done: formSent, icon: <ClipboardList size={18} aria-hidden />, title: formSent ? L(locale, "وصلت استمارتك إلى الطبيب", "Your form reached the doctor") : L(locale, "املأ استمارة الزيارة", "Fill in the visit form"), note: formSent ? undefined : L(locale, "دقائق قليلة، ويقرؤها الطبيب قبل دخولك.", "A few minutes; the doctor reads it before you come in."), href: `${book}/form`, action: formSent ? L(locale, "عرض أو تعديل", "View or edit") : L(locale, "املأ الآن", "Fill in now") });
  if (followUp && soon) steps.push({ done: b.progressRating != null, icon: <Check size={18} aria-hidden />, title: b.progressRating != null ? L(locale, "سجّلت تقييم تحسّنك", "You rated your progress") : L(locale, "قيّم تحسّنك منذ الزيارة السابقة", "Rate your progress since the visit before"), href: book, action: b.progressRating != null ? L(locale, "تعديل", "Edit") : L(locale, "قيّم الآن", "Rate now") });
  steps.push({ done: null, icon: <FileUp size={18} aria-hidden />, title: L(locale, "لديك تحاليل أو أشعة جديدة؟", "New lab results or scans?"), note: L(locale, "ارفعها قبل موعدك ليراها الطبيب.", "Upload them before your visit so the doctor sees them."), href: "/account/documents", action: L(locale, "رفع", "Upload") });
  if (br.isOnline) {
    steps.push(b.callByPhone
      ? { done: null, icon: <Phone size={18} aria-hidden />, title: L(locale, "الاستشارة مكالمة هاتفية", "The consultation is a phone call"), note: L(locale, "سيتصل بك فريق العيادة في الموعد. كن متاحًا على رقمك المسجل.", "The clinic team will call you at the time. Please be available on your registered number.") }
      : { done: link ? true : null, icon: <Video size={18} aria-hidden />, title: link ? L(locale, "رابط زووم جاهز", "Your Zoom link is ready") : L(locale, "رابط زووم يصلك قبل الموعد", "Your Zoom link arrives before the appointment"), note: L(locale, "جرّب الكاميرا والميكروفون قبل الموعد، واجلس في مكان هادئ.", "Test your camera and microphone beforehand, and sit somewhere quiet."), href: link ? book : undefined, action: L(locale, "فتح", "Open") });
  } else {
    steps.push({ done: null, icon: <MapPin size={18} aria-hidden />, title: en ? br.nameEn : br.nameAr, note: `${en ? br.addressEn : br.addressAr} — ${L(locale, "الدخول بأسبقية الحضور داخل الفترة.", "Entry is in order of arrival within the period.")}`, href: mapUrl ?? undefined, action: L(locale, "الخريطة", "Map") });
    steps.push({ done: null, icon: <IdCard size={18} aria-hidden />, title: L(locale, "اعرض بطاقة المريض عند الاستقبال", "Show your patient card at the desk"), note: L(locale, "البطاقة أسفل هذه الصفحة.", "The card is further down this page.") });
  }
  const counted = steps.filter((x) => x.done != null);
  const ready = counted.filter((x) => x.done).length;
  return (
    <section className="card overflow-hidden" aria-labelledby="ready">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-blush/40 px-5 py-4">
        <div>
          <h2 id="ready" className="font-bold">{L(locale, "استعد لزيارتك", "Get ready for your visit")}</h2>
          <p className="text-sm text-ink-soft">{fmtDate(s.date, locale)} · {whenLabel(locale, br, s, b)}</p>
        </div>
        <span className={cn("chip", ready === counted.length ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn")}>{L(locale, `${ready} من ${counted.length} جاهز`, `${ready} of ${counted.length} ready`)}</span>
      </div>
      <ul className="divide-y divide-line">
        {steps.map((x, i) => (
          <li key={i} className="flex items-center gap-3 px-5 py-3 text-sm">
            <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full", x.done ? "bg-ok-soft text-ok" : x.done === false ? "bg-warn-soft text-warn" : "bg-paper text-ink-soft")}>
              {x.done ? <Check size={18} aria-hidden /> : x.done === false ? <Circle size={16} aria-hidden /> : x.icon}
            </span>
            <span className="min-w-0 flex-1"><span className="font-semibold">{x.title}</span>{x.note && <span className="block text-xs text-muted">{x.note}</span>}</span>
            {x.href && x.action && (x.href.startsWith("http")
              ? <a href={x.href} target="_blank" rel="noopener" className="btn btn-secondary btn-sm shrink-0">{x.action}</a>
              : <Link href={x.href} className={cn("btn btn-sm shrink-0", x.done === false ? "btn-primary" : "btn-secondary")}>{x.action}</Link>)}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The patient's own ratings across visits, one column per visit. Each rating answers "how much better do you feel than
 * at the visit before", so the columns are separate answers, not one running level: columns, never a line.
 * Plain HTML so the text stays readable on a phone and follows the page direction and theme.
 */
export function ProgressChart({ locale, points, name }: { locale: string; points: { id: string; date: string; rating: number }[]; name?: string }) {
  const shown = points.slice(-8);
  const pct = (r: number) => `${r * 10}%`;
  const say = (r: number) => (r < 0 ? L(locale, "أسوأ من الزيارة السابقة", "Worse than the visit before") : L(locale, `أفضل بنسبة ${pct(r)}`, `${pct(r)} better`));
  const dm = (d: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).formatToParts(new Date(d + "T12:00:00Z"));
  return (
    <figure className="card p-5">
      <figcaption>
        <h3 className="font-bold">{L(locale, "تحسّنك حسب تقييمك", "Your progress, as you rated it")}{name && <span className="font-normal text-muted"> · {name}</span>}</h3>
        <p className="mt-0.5 text-xs text-muted">{L(locale, "كل عمود هو إجابتك قبل زيارة: كم تحسّنت مقارنة بالزيارة التي قبلها.", "Each column is your answer before a visit: how much better you felt than at the visit before.")}</p>
      </figcaption>
      <div className="mt-4 flex gap-2" role="img" aria-label={shown.map((p) => `${fmtDayMonthYear(p.date, locale)}: ${say(p.rating)}`).join("، ")}>
        <div className="flex h-40 flex-col justify-between text-[10px] leading-none text-muted" dir="ltr" aria-hidden><span>100%</span><span>50%</span><span>0%</span></div>
        <div className="min-w-0 flex-1">
          <div className="relative h-40">
            {[0, 50, 100].map((g) => <span key={g} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${g}%` }} aria-hidden />)}
            <div className="absolute inset-0 flex items-end">
              {shown.map((p, i) => (
                <div key={p.id} className="group relative flex h-full flex-1 items-end justify-center" title={`${fmtDayMonthYear(p.date, locale)} — ${say(p.rating)}`}>
                  {p.rating < 0 ? (
                    <span className="mb-1 flex flex-col items-center text-[10px] font-semibold text-ink-soft"><TrendingDown size={14} aria-hidden />{L(locale, "أسوأ", "Worse")}</span>
                  ) : (
                    <span className="relative w-3/5 max-w-6 rounded-t-[4px] bg-crimson transition-opacity group-hover:opacity-80" style={{ height: `max(2px, ${p.rating * 10}%)` }}>
                      {i === shown.length - 1 && <span className="absolute inset-x-0 -top-4 text-center text-[11px] font-bold text-ink" dir="ltr">{pct(p.rating)}</span>}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="mt-1.5 flex" aria-hidden>
            {shown.map((p) => { const parts = dm(p.date); return (
              <span key={p.id} className="flex-1 text-center text-[10px] leading-tight text-muted">{parts.find((x) => x.type === "day")?.value}<span className="block">{parts.find((x) => x.type === "month")?.value}</span></span>
            ); })}
          </div>
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-xs font-semibold text-crimson">{L(locale, "عرض الأرقام", "Show the numbers")}</summary>
        <table className="mt-2 w-full text-sm">
          <thead><tr className="text-xs text-muted"><th className="py-1 text-start font-medium">{L(locale, "الزيارة", "Visit")}</th><th className="py-1 text-start font-medium">{L(locale, "تقييمك", "Your rating")}</th></tr></thead>
          <tbody>{points.map((p) => <tr key={p.id} className="border-t border-line"><td className="py-1.5">{fmtDayMonthYear(p.date, locale)}</td><td className="py-1.5">{say(p.rating)}</td></tr>)}</tbody>
        </table>
      </details>
      {points.length > shown.length && <p className="mt-2 text-xs text-muted">{L(locale, `المخطط يعرض آخر ${shown.length} زيارات.`, `The chart shows the last ${shown.length} visits.`)}</p>}
    </figure>
  );
}
