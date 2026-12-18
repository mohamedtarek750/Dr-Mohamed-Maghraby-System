import { setRequestLocale } from "next-intl/server";
import { inArray, eq } from "drizzle-orm";
import { requireStaff } from "@/server/web/current";
import { db, schema } from "@/server/db";
import { clinicDay } from "@/server/services/staff-views";
import { getClinicFresh as getClinic } from "@/server/services/clinic";
import { addDays, cairoDate, fmtDate, fmtTime12 } from "@/server/lib/time";
import { PrintButton } from "@/components/receipt-print";
import { L, fileNo, lp, money } from "@/lib/l";

export const metadata = { robots: { index: false, follow: false }, title: "Day sheet" };

/**
 * The day on one sheet of paper, for a desk used to pen and paper: every confirmed patient of every period, with
 * empty boxes to tick who came and room to write. Phone numbers and amounts appear only for those allowed to see them.
 */
export default async function DaySheet({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ date?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requireStaff(locale, ["bookings.view", "visits.mark_seen"]);
  const sp = await searchParams;
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : cairoDate();
  const [periods, c] = await Promise.all([clinicDay(date), getClinic()]);
  const contact = v.perms.has("patients.view_contact"), paid = v.perms.has("payments.view");
  const ids = periods.flatMap((p) => p.patients.map((x) => x.id));
  const extra = new Map((ids.length ? await db.select({ id: schema.bookings.id, phone: schema.patientProfiles.phone, amount: schema.bookings.amountPaid, free: schema.bookings.complimentary })
    .from(schema.bookings).innerJoin(schema.patientProfiles, eq(schema.patientProfiles.id, schema.bookings.patientId)).where(inArray(schema.bookings.id, ids)) : []).map((r) => [r.id, r]));
  const total = ids.length;
  const sum = ids.reduce((s, id) => s + (extra.get(id)?.amount ?? 0), 0);
  const type = (t: string) => (t === "emergency" ? L(locale, "طوارئ", "Emergency") : t === "urgent" ? L(locale, "مستعجل", "Urgent") : L(locale, "عادي", "Regular"));
  const nav = (d: string) => lp(locale, `/dashboard/day-sheet?date=${d}`);
  return (
    <div className="min-h-dvh bg-neutral-100 px-3 py-5 text-neutral-900 print:bg-white print:p-0">
      <div className="mx-auto mb-4 flex max-w-4xl flex-wrap items-center justify-between gap-2 print:hidden">
        <a href={lp(locale, "/dashboard")} className="btn btn-secondary btn-sm">{L(locale, "رجوع", "Back")}</a>
        <span className="flex flex-wrap gap-1">
          <a href={nav(addDays(date, -1))} className="btn btn-secondary btn-sm">{L(locale, "اليوم السابق", "Previous day")}</a>
          {date !== cairoDate() && <a href={nav(cairoDate())} className="btn btn-secondary btn-sm">{L(locale, "اليوم", "Today")}</a>}
          <a href={nav(addDays(date, 1))} className="btn btn-secondary btn-sm">{L(locale, "اليوم التالي", "Next day")}</a>
          <PrintButton label={L(locale, "طباعة", "Print")} />
        </span>
      </div>
      <article className="mx-auto max-w-4xl rounded-2xl border border-neutral-300 bg-white p-5 sm:p-7 print:max-w-none print:rounded-none print:border-0 print:p-0">
        <header className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-neutral-800 pb-3">
          <div>
            <p className="text-sm text-neutral-600">{L(locale, c.identity.nameAr, c.identity.nameEn)}</p>
            <h1 className="text-2xl font-bold">{L(locale, "كشف اليوم", "Day sheet")} · {fmtDate(date, locale)}</h1>
          </div>
          <p className="text-sm">{L(locale, `عدد المرضى: ${total}`, `Patients: ${total}`)}{paid && total > 0 ? ` · ${L(locale, "المدفوع", "Paid")}: ${money(sum, locale)}` : ""}</p>
        </header>
        {!periods.length && <p className="py-8 text-center text-neutral-600">{L(locale, "لا توجد حجوزات مؤكدة في هذا اليوم.", "No confirmed bookings on this day.")}</p>}
        {periods.map((p) => (
          <section key={p.key} className="mt-5 break-inside-avoid-page">
            <h2 className="mb-2 text-lg font-bold">
              {locale === "en" ? p.branchEn : p.branchAr}
              <span className="font-normal"> · {p.startTime ? (p.isOnline ? L(locale, "أونلاين", "Online") : `${fmtTime12(p.startTime, locale)} – ${fmtTime12(p.endTime!, locale)}`) : L(locale, "طوارئ", "Emergency")} · {L(locale, `${p.patients.length} مريض`, `${p.patients.length} patient(s)`)}</span>
            </h2>
            <table className="w-full border-collapse text-sm [&_td]:pe-3 [&_th]:pe-3">
              <thead>
                <tr className="border-y border-neutral-800 text-start">
                  <th className="w-8 py-1.5 text-start">#</th>
                  <th className="py-1.5 text-start">{L(locale, "الاسم", "Name")}</th>
                  <th className="py-1.5 text-start">{L(locale, "رقم الملف", "File no.")}</th>
                  {contact && <th className="py-1.5 text-start">{L(locale, "الهاتف", "Phone")}</th>}
                  <th className="py-1.5 text-start">{L(locale, "الكشف", "Visit")}</th>
                  {paid && <th className="py-1.5 text-start">{L(locale, "المدفوع", "Paid")}</th>}
                  <th className="w-14 py-1.5 text-center">{L(locale, "حضر", "Came")}</th>
                  <th className="w-[22%] py-1.5 text-start">{L(locale, "ملاحظات", "Notes")}</th>
                </tr>
              </thead>
              <tbody>
                {p.patients.map((x, i) => {
                  const e = extra.get(x.id);
                  return (
                    <tr key={x.id} className="border-b border-neutral-300 align-top">
                      <td className="py-2">{i + 1}</td>
                      <td className="py-2 font-semibold">{x.name}{x.with.length > 0 && <span className="block text-xs font-normal text-neutral-600">{L(locale, `مع: ${x.with.join("، ")}`, `With: ${x.with.join(", ")}`)}</span>}</td>
                      <td className="py-2 font-mono" dir="ltr">{fileNo(x.fileNo)}</td>
                      {contact && <td className="py-2" dir="ltr">{e?.phone}</td>}
                      <td className="py-2">{type(x.visitType)}{x.time ? ` ${fmtTime12(x.time, locale)}` : ""}<span className="block text-xs text-neutral-600">{x.isFollowUp ? L(locale, "متابعة", "Follow-up") : L(locale, "أول زيارة", "First visit")}</span></td>
                      {paid && <td className="py-2">{e?.free ? L(locale, "مجاملة", "Courtesy") : money(e?.amount ?? 0, locale)}</td>}
                      <td className="py-2 text-center"><span className="inline-block h-5 w-5 rounded border border-neutral-700 text-center leading-5">{x.seenAt ? "✓" : x.noShowAt ? "✗" : ""}</span></td>
                      <td className="py-2" />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ))}
        <p className="mt-6 text-xs text-neutral-500">{L(locale, "✓ تم الكشف · ✗ لم يحضر، كما كانا مسجّلين في النظام عند الطباعة.", "✓ seen · ✗ did not come, as recorded when printed.")}</p>
      </article>
    </div>
  );
}
