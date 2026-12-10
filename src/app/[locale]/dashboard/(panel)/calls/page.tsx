import { whenLabel } from "@/lib/when";
import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { callList } from "@/server/services/staff-views";
import { addDays, cairoDate, fmtDate, fmtTime12 } from "@/server/lib/time";
import { AutoForm } from "@/components/dash/auto-form";
import { CallRow, MustInformRow } from "@/components/dash/booking-actions";
import { mustInformList } from "@/server/services/schedule-changes";
import { L, money } from "@/lib/l";

export default async function Calls({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ date?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, "bookings.set_call_status");
  const sp = await searchParams;
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : addDays(cairoDate(), 1);
  const rows = await callList(date);
  const called = rows.filter((r) => r.b.callStatus !== "not_called").length;
  const groups = new Map<string, typeof rows>();
  for (const r of rows) { const k = `${r.br.id}|${r.s.id}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  const contact = v.perms.has("patients.view_contact");
  const inform = await mustInformList();
  const slot = (x: { date: string; startTime: string; endTime: string; branchAr: string; branchEn: string }) => `${fmtDate(x.date, locale)} · ${fmtTime12(x.startTime, locale)}–${fmtTime12(x.endTime, locale)} · ${locale === "en" ? x.branchEn : x.branchAr}`;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{L(locale, "مكالمات التأكيد", "Confirmation calls")}</h1>
          <p className="text-ink-soft">{fmtDate(date, locale)}</p>
        </div>
        <AutoForm className="flex gap-2"><input type="date" name="date" defaultValue={date} className="input" aria-label={L(locale, "التاريخ", "Date")} /></AutoForm>
      </div>
      {inform.length > 0 && (
        <section className="card space-y-3 border-warn/40 p-4">
          <div>
            <h2 className="text-lg font-bold text-warn">{L(locale, `يجب الإبلاغ (${inform.length})`, `Must inform (${inform.length})`)}</h2>
            <p className="text-sm text-muted">{L(locale, "حجوزات غيّرها تعديل في المواعيد. أبلغ كل مريض بالموعد الجديد، ثم اضغط «تم الإبلاغ». يبقى الحجز في القائمة حتى ذلك.", "Bookings a schedule change touched. Tell each patient, then tap “Informed”. A booking stays here until then.")}</p>
          </div>
          {inform.map((n) => (
            <div key={n.id} className="space-y-2 rounded-2xl bg-paper p-3">
              <div className="flex flex-wrap justify-between gap-2">
                <p className="font-semibold">{n.name} <a className="text-sm font-normal underline" dir="ltr" href={`${locale === "en" ? "/en" : ""}/dashboard/bookings/${n.bookingId}`}>{n.code}</a>{contact && <span className="font-normal text-ink-soft" dir="ltr"> · {n.phone}</span>}</p>
                <span className="chip bg-warn-soft text-warn">{n.kind === "cancelled" ? L(locale, "أُلغي برد كامل", "Cancelled, full refund") : n.kind === "time_changed" ? L(locale, "تغيّر وقت الفترة", "Period time changed") : L(locale, "نُقل لفترة أخرى", "Moved to another period")}</span>
              </div>
              <p className="text-sm"><span className="text-muted">{L(locale, "كان:", "Was:")}</span> {slot(n.before)}</p>
              {n.after && <p className="text-sm"><span className="text-muted">{L(locale, "أصبح:", "Now:")}</span> <b>{slot(n.after)}</b></p>}
              <MustInformRow noticeId={n.id} phone={contact ? n.phone : null} message={n.message} />
            </div>
          ))}
        </section>
      )}
      <div className="card p-4">
        <p className="font-semibold">{L(locale, `تم الاتصال بـ ${called} من ${rows.length}`, `${called} of ${rows.length} called`)}</p>
        <div className="mt-2 h-2 rounded-full bg-line"><div className="h-2 rounded-full bg-ok transition-all" style={{ width: rows.length ? `${(called / rows.length) * 100}%` : "0%" }} /></div>
      </div>
      {[...groups.values()].map((list) => (
        <section key={list[0].s.id} className="space-y-2">
          <h2 className="font-bold">{locale === "en" ? list[0].br.nameEn : list[0].br.nameAr} — {list[0].br.isOnline ? L(locale, "مواعيد مرنة — حدّد الساعة لكل مريض", "Flexible — set each patient's time") : whenLabel(locale, list[0].br, list[0].s)}</h2>
          {list.map(({ b, p, br }) => (
            <div key={b.id} className="card space-y-2 p-4">
              <div className="flex flex-wrap justify-between gap-2">
                <p className="font-semibold">{p.fullName}{br.isOnline && <span className="ms-2 text-xs font-normal text-muted">{whenLabel(locale, br, list[0].s, b)}</span>} {contact && <span className="font-normal text-ink-soft" dir="ltr">· {p.phone}</span>}</p>
                <p className="text-sm text-muted">{b.visitType === "emergency" ? L(locale, "طوارئ", "Emergency") : b.visitType === "urgent" ? L(locale, "مستعجل", "Urgent") : L(locale, "عادي", "Regular")}{v.perms.has("payments.view") && ` · ${money(b.amountPaid, locale)}`}</p>
              </div>
              <CallRow bookingId={b.id} status={b.callStatus} note={b.callNote} phone={contact ? p.phone : null} />
            </div>
          ))}
        </section>
      ))}
      {!rows.length && <p className="text-muted">{L(locale, "لا توجد حجوزات مؤكدة في هذا اليوم.", "No confirmed bookings on this day.")}</p>}
    </div>
  );
}
