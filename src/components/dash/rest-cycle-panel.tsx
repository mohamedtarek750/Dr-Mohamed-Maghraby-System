"use client";
import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { Coffee, MoveRight, Ban, CalendarX } from "lucide-react";
import { DatePicker } from "./date-picker";
import { Stepper, Toggle, useSave, Sheet, SaveBar } from "./ui";
import * as S from "@/app/actions/staff";
import { L, cn } from "@/lib/l";

type Cycle = { enabled: boolean; workingWeeks: number; restWeeks: number; anchor: string; moved: { from: string; to: string }[]; skipped: string[]; closedDates: string[] };
type Week = { start: string; end: string; moved?: boolean };

const dl = (d: string, locale: string, o: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" }) =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { timeZone: "UTC", ...o }).format(new Date(d + "T12:00:00Z"));
const isSat = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + "T12:00:00Z").getUTCDay() === 6;
const span = (w: Week, locale: string) => `${dl(w.start, locale, { day: "numeric", month: "long" })} – ${dl(w.end, locale, { day: "numeric", month: "long", year: "numeric" })}`;

/** The doctor's rest weeks: the cycle, a preview of the next six, and one-off moves, skips and closed dates. */
export function RestCyclePanel({ cycle, upcoming, today, canManage, canExceptions }: { cycle: Cycle; upcoming: Week[]; today: string; canManage: boolean; canExceptions: boolean }) {
  const locale = useLocale();
  const [spec, setSpec] = useState({ enabled: cycle.enabled, workingWeeks: cycle.workingWeeks, restWeeks: cycle.restWeeks, anchor: cycle.anchor });
  const [preview, setPreview] = useState<{ upcoming: Week[]; affected: { id: string }[] } | null>(null);
  const changed = spec.enabled !== cycle.enabled || spec.workingWeeks !== cycle.workingWeeks || spec.restWeeks !== cycle.restWeeks || spec.anchor !== cycle.anchor;
  const anchorBad = spec.enabled && !isSat(spec.anchor);
  useEffect(() => {
    if (!changed || anchorBad) { setPreview(null); return; }
    let live = true;
    S.previewRestCycleAction(spec).then((r) => live && r.ok && setPreview(r.data as typeof preview));
    return () => { live = false; };
  }, [spec, changed, anchorBad]);
  const save = useSave();
  const one = useSave();
  const [moving, setMoving] = useState<Week | null>(null);
  const [closing, setClosing] = useState(false);
  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blush text-crimson"><Coffee size={20} /></span>
        <div>
          <h2 className="text-lg font-bold">{L(locale, "أسابيع الراحة", "Rest weeks")}</h2>
          <p className="text-sm text-muted">{L(locale, "الدكتور يعمل عددًا من الأسابيع ثم يرتاح أسبوعًا، ويتكرر ذلك. الأسبوع من السبت إلى الجمعة. في أسبوع الراحة تُغلق كل الفروع والأونلاين، ولا يستطيع المرضى ولا الموظفون الحجز فيه. يرى المرضى أيامه «غير متاح» مثل الأيام المكتملة تمامًا. الطريقة الوحيدة للعمل فيه هي إضافة «فترة إضافية ليوم واحد».", "The doctor works a number of weeks, then rests a week, repeating. Weeks run Saturday to Friday. A rest week closes every branch and online; neither patients nor staff can book it. Patients see its days as “Unavailable”, exactly like fully booked days. The only way in is an “Extra period, one day”.")}</p>
        </div>
      </div>

      {canManage && (
        <div className="space-y-3 rounded-2xl border border-line p-3">
          <Toggle label={L(locale, "تفعيل دورة أسابيع الراحة", "Use the rest-week cycle")} checked={spec.enabled} onChange={(x) => setSpec({ ...spec, enabled: x })} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Stepper label={L(locale, "أسابيع العمل", "Working weeks")} value={spec.workingWeeks} min={1} max={12} onChange={(x) => setSpec({ ...spec, workingWeeks: x })} />
            <Stepper label={L(locale, "أسابيع الراحة", "Rest weeks")} value={spec.restWeeks} min={1} max={4} onChange={(x) => setSpec({ ...spec, restWeeks: x })} />
          </div>
          <div>
            <span className="label">{L(locale, "أول يوم في أسبوع راحة (يجب أن يكون سبتًا)", "First day of a rest week (must be a Saturday)")}</span>
            <div className="mt-1"><DatePicker value={spec.anchor || today} min="2024-01-06" onChange={(d) => setSpec({ ...spec, anchor: d })} label={L(locale, "سبت بداية أسبوع الراحة", "Saturday starting a rest week")} /></div>
            {spec.anchor && <p className="mt-1 text-sm">{dl(spec.anchor, locale)}</p>}
            {anchorBad && <p className="mt-1 text-sm font-semibold text-err">{L(locale, "اختر يوم سبت يبدأ فيه أسبوع راحة.", "Pick the Saturday that starts a rest week.")}</p>}
            <p className="mt-1 text-xs text-muted">{L(locale, "تغيير هذه الإعدادات يؤثر على الأيام من اليوم فصاعدًا فقط.", "Changing these settings affects today and later only.")}</p>
          </div>
          {changed && !anchorBad && (
            <div className="rounded-xl bg-paper p-3 text-sm">
              <p className="font-semibold">{L(locale, "أسابيع الراحة الستة القادمة بعد الحفظ:", "The next six rest weeks after saving:")}</p>
              {!preview ? <p className="text-muted">…</p> : !preview.upcoming.length ? <p className="text-muted">{L(locale, "لا توجد (الدورة متوقفة).", "None (the cycle is off).")}</p> : (
                <ol className="mt-1 list-decimal space-y-0.5 ps-5">{preview.upcoming.map((w) => <li key={w.start}>{span(w, locale)}</li>)}</ol>
              )}
              {!!preview?.affected.length && <p className="mt-2 font-semibold text-warn">{L(locale, `${preview.affected.length} حجز سيقع داخل أسبوع راحة: عند الحفظ ستظهر لك القائمة لتنقلهم أو تلغيهم برد كامل أولًا.`, `${preview.affected.length} bookings would fall inside a rest week: saving lists them so you move or cancel them (full refund) first.`)}</p>}
            </div>
          )}
          {save.view}
          <button type="button" className="btn btn-primary btn-sm" disabled={!changed || anchorBad || save.pending} onClick={() => save.save(() => S.saveRestCycleAction(spec), undefined, L(locale, "تم حفظ دورة أسابيع الراحة", "Rest-week cycle saved"))}>{L(locale, "حفظ", "Save")}</button>
        </div>
      )}

      <div>
        <p className="mb-2 font-semibold">{L(locale, "أسابيع الراحة القادمة", "Coming rest weeks")}</p>
        {one.view}
        {!upcoming.length ? <p className="text-sm text-muted">{L(locale, "لا توجد أسابيع راحة قادمة.", "No coming rest weeks.")}</p> : (
          <ul className="space-y-2">
            {upcoming.map((w) => (
              <li key={w.start} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3">
                <span><span className="chip bg-blush text-crimson">{L(locale, "أسبوع راحة", "Rest week")}</span>{w.moved && <span className="chip ms-1 bg-line text-ink-soft">{L(locale, "منقول", "Moved")}</span>}
                  <span className="mt-1 block font-semibold">{span(w, locale)}</span></span>
                {canExceptions && (
                  <span className="flex gap-2">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMoving(w)}><MoveRight size={15} />{L(locale, "نقل", "Move")}</button>
                    <button type="button" className="btn btn-ghost btn-sm text-err" disabled={one.pending}
                      onClick={() => confirm(L(locale, `إلغاء أسبوع الراحة ${span(w, locale)}؟ سيعمل الدكتور فيه كالمعتاد.`, `Skip the rest week ${span(w, locale)}? The doctor works it as usual.`)) && one.save(() => S.skipRestWeekAction(w.start, true), undefined, L(locale, "أُلغي أسبوع الراحة", "Rest week skipped"))}><Ban size={15} />{L(locale, "إلغاء", "Skip")}</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {canExceptions && cycle.skipped.filter((d) => d >= today).length > 0 && (
          <div className="mt-3">
            <p className="text-sm font-semibold">{L(locale, "أسابيع راحة أُلغيت", "Skipped rest weeks")}</p>
            <ul className="mt-1 space-y-1 text-sm">{cycle.skipped.filter((d) => d >= today).map((d) => (
              <li key={d} className="flex items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2"><span>{dl(d, locale)}</span>
                <button type="button" className="btn btn-ghost btn-sm" disabled={one.pending} onClick={() => one.save(() => S.skipRestWeekAction(d, false), undefined, L(locale, "عاد أسبوع الراحة", "Rest week restored"))}>{L(locale, "إرجاعه", "Restore")}</button></li>
            ))}</ul>
          </div>
        )}
      </div>

      {canExceptions && (
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">{L(locale, "أيام مغلقة منفصلة (كل الفروع)", "Separate closed dates (all branches)")}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setClosing(true)}><CalendarX size={15} />{L(locale, "إضافة يوم", "Add a date")}</button>
          </div>
          <ul className="mt-2 space-y-1 text-sm">
            {cycle.closedDates.filter((d) => d >= today).map((d) => (
              <li key={d} className={cn("flex items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2")}><span><span className="chip bg-blush text-crimson">{L(locale, "مغلق", "Closed")}</span> {dl(d, locale)}</span>
                <button type="button" className="btn btn-ghost btn-sm" disabled={one.pending} onClick={() => one.save(() => S.restClosedDateAction(d, false), undefined, L(locale, "أُعيد فتح اليوم", "Date reopened"))}>{L(locale, "إعادة فتحه", "Reopen")}</button></li>
            ))}
            {!cycle.closedDates.some((d) => d >= today) && <li className="text-muted">{L(locale, "لا توجد.", "None.")}</li>}
          </ul>
        </div>
      )}

      {moving && <MoveSheet week={moving} today={today} onClose={() => setMoving(null)} />}
      {closing && <ClosedDateSheet today={today} onClose={() => setClosing(false)} />}
    </section>
  );
}

function MoveSheet({ week, today, onClose }: { week: Week; today: string; onClose: () => void }) {
  const locale = useLocale();
  const [to, setTo] = useState("");
  const { save, pending, view } = useSave();
  const bad = !isSat(to) || to === week.start;
  return (
    <Sheet open title={L(locale, "نقل أسبوع راحة", "Move a rest week")} onClose={onClose} dirty={!!to}
      footer={<SaveBar pending={pending} disabled={bad} onCancel={onClose} onSave={() => save(() => S.moveRestWeekAction(week.start, to), onClose, L(locale, "تم نقل أسبوع الراحة", "Rest week moved"))} />}>
      <p className="text-sm">{L(locale, "الأسبوع الحالي:", "This rest week:")} <b>{span(week, locale)}</b></p>
      <div><span className="label">{L(locale, "انقله إلى الأسبوع الذي يبدأ يوم السبت", "Move it to the week starting on Saturday")}</span>
        <div className="mt-1"><DatePicker value={to || today} min={today} onChange={setTo} label={L(locale, "السبت الجديد", "New Saturday")} /></div></div>
      {to && !isSat(to) && <p className="text-sm font-semibold text-err">{L(locale, "اختر يوم سبت.", "Pick a Saturday.")}</p>}
      {to && isSat(to) && <p className="text-sm">{dl(to, locale)}</p>}
      <p className="text-xs text-muted">{L(locale, "لا تتغير الدورة: الأسابيع التالية تبقى في مواعيدها.", "The cycle does not change: later rest weeks stay where they are.")}</p>
      {view}
    </Sheet>
  );
}

function ClosedDateSheet({ today, onClose }: { today: string; onClose: () => void }) {
  const locale = useLocale();
  const [d, setD] = useState("");
  const { save, pending, view } = useSave();
  return (
    <Sheet open title={L(locale, "يوم مغلق لكل الفروع", "Closed date, all branches")} onClose={onClose} dirty={!!d}
      footer={<SaveBar pending={pending} disabled={!d} onCancel={onClose} onSave={() => save(() => S.restClosedDateAction(d, true), onClose, L(locale, "تم إغلاق اليوم", "Date closed"))} />}>
      <div className="mt-1"><DatePicker value={d || today} min={today} onChange={setD} label={L(locale, "اليوم", "Date")} /></div>
      {d && <p className="text-sm">{dl(d, locale)}</p>}
      <p className="text-xs text-muted">{L(locale, "يُغلق مثل يوم في أسبوع راحة: كل الفروع والأونلاين، ويراه المرضى «غير متاح». لو فيه حجوزات ستظهر لك القائمة لتنقلهم أو تلغيهم برد كامل أولًا.", "Closed like a rest-week day: every branch and online, shown to patients as “Unavailable”. If it has bookings you get the list to move or cancel them (full refund) first.")}</p>
      {view}
    </Sheet>
  );
}
