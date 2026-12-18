import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { MessageCircle, Phone } from "lucide-react";
import { requireStaff } from "@/server/web/current";
import { followUpLists, returnsDue } from "@/server/services/business";
import { fmtDate, fmtShortDate } from "@/server/lib/time";
import { L } from "@/lib/l";

export default async function FollowUp({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, "patients.followup");
  const [lists, due] = await Promise.all([followUpLists(), returnsDue()]);
  const asked = (await searchParams).tab;
  const tab = asked === "lapsed" || asked === "once" || asked === "due" ? asked : "due";
  const rows = tab === "once" ? lists.once : lists.lapsed;
  const m = lists.months, monthsAr = m === 1 ? "شهر" : m === 2 ? "شهرين" : m <= 10 ? `${m} أشهر` : `${m} شهرًا`;
  const contact = v.perms.has("patients.view_contact");
  const dueMsg = L(locale, "السلام عليكم، من عيادة د. محمد مغربي: حان موعد زيارة المتابعة التي حددها الدكتور. هل تحب نحجز لك موعدًا؟", "Hello from Dr. Mohamed Maghraby's clinic: your follow-up visit the doctor asked for is due. Shall we book it?");
  const msg = L(locale, "السلام عليكم، نطمئن عليك من عيادة د. محمد مغربي. هل تحب نحجز لك موعد متابعة؟", "Hello from Dr. Mohamed Maghraby's clinic. Would you like to book a follow-up?");
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">{L(locale, "مرضى لم يعودوا", "Patients who did not come back")}</h1>
        <p className="text-sm text-muted">{L(locale, "للتواصل معهم ودعوتهم لموعد متابعة. لا تظهر هنا أسماء من لهم حجز قادم.", "To contact them for a follow-up. Patients with an upcoming booking are not listed.")}</p>
      </div>
      <div className="grid gap-1 rounded-2xl bg-white p-1 ring-1 ring-line sm:grid-cols-3">
        <Link href="/dashboard/followup?tab=due" className={`btn btn-sm ${tab === "due" ? "bg-crimson text-white" : "btn-ghost"}`}>{L(locale, `حان موعد عودتهم (${due.length})`, `Due to come back (${due.length})`)}</Link>
        <Link href="/dashboard/followup?tab=once" className={`btn btn-sm ${tab === "once" ? "bg-crimson text-white" : "btn-ghost"}`}>{L(locale, `جاء مرة واحدة فقط (${lists.once.length})`, `Came once only (${lists.once.length})`)}</Link>
        <Link href="/dashboard/followup?tab=lapsed" className={`btn btn-sm ${tab === "lapsed" ? "bg-crimson text-white" : "btn-ghost"}`}>{L(locale, `آخر زيارة من أكثر من ${monthsAr} (${lists.lapsed.length})`, `Last visit ${lists.months}+ month${lists.months === 1 ? "" : "s"} ago (${lists.lapsed.length})`)}</Link>
      </div>
      {tab === "due" && (
        <>
          <p className="text-sm text-muted">{L(locale, "حدّد الطبيب في زيارتهم الأخيرة متى يعودون، وحلّ الموعد أو يحلّ خلال أسبوع، وليس لهم حجز قادم.", "The doctor set when they should come back at their last visit; that date has come or comes within a week, and they have no booking ahead.")}</p>
          <ul className="space-y-2">
            {due.map((r) => (
              <li key={r.id} className="card flex flex-wrap items-center justify-between gap-2 p-4">
                <div>
                  <Link href={`/dashboard/patients/${r.id}`} className="font-bold text-crimson">{r.name}</Link>
                  <p className="text-sm text-muted">{L(locale, "آخر زيارة", "Last visit")}: {fmtShortDate(r.visitDate, locale)}</p>
                  <p className={`text-sm font-semibold ${r.late ? "text-warn" : "text-ink-soft"}`}>{r.late ? L(locale, `تأخّر: كان موعد عودته ${fmtShortDate(r.returnBy, locale)}`, `Late: due back ${fmtShortDate(r.returnBy, locale)}`) : L(locale, `موعد عودته ${fmtShortDate(r.returnBy, locale)}`, `Due back ${fmtShortDate(r.returnBy, locale)}`)}</p>
                </div>
                {contact && (
                  <div className="flex gap-2">
                    <a href={`tel:${r.phone}`} className="btn btn-secondary btn-sm"><Phone size={15} /><span dir="ltr">{r.phone}</span></a>
                    <a href={`https://wa.me/2${String(r.phone).replace(/^\+?2?/, "")}?text=${encodeURIComponent(dueMsg)}`} target="_blank" rel="noopener" className="btn btn-secondary btn-sm"><MessageCircle size={15} className="text-ok" />{L(locale, "واتساب", "WhatsApp")}</a>
                  </div>
                )}
              </li>
            ))}
            {!due.length && <li className="text-muted">{L(locale, "لا أحد حلّ موعد عودته الآن.", "Nobody is due back right now.")}</li>}
          </ul>
        </>
      )}
      {tab !== "due" && <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id} className="card flex flex-wrap items-center justify-between gap-2 p-4">
            <div>
              <Link href={`/dashboard/patients/${r.id}`} className="font-bold text-crimson">{r.name}</Link>
              <p className="text-sm text-muted">{L(locale, "آخر زيارة", "Last visit")}: {fmtDate(String(r.last_visit), locale)} · {L(locale, `${r.visits} زيارة`, `${r.visits} visit(s)`)}</p>
            </div>
            {contact && (
              <div className="flex gap-2">
                <a href={`tel:${r.phone}`} className="btn btn-secondary btn-sm"><Phone size={15} /><span dir="ltr">{r.phone}</span></a>
                <a href={`https://wa.me/2${String(r.phone).replace(/^\+?2?/, "")}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener" className="btn btn-secondary btn-sm"><MessageCircle size={15} className="text-ok" />{L(locale, "واتساب", "WhatsApp")}</a>
              </div>
            )}
          </li>
        ))}
        {!rows.length && <li className="text-muted">{L(locale, "لا يوجد أحد في هذه القائمة الآن.", "Nobody in this list right now.")}</li>}
      </ul>}
    </div>
  );
}
