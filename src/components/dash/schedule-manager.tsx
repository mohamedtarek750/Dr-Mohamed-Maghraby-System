"use client";
import { DatePicker } from "./date-picker";
import { useState, useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { useErr, Alert } from "../ui/form";
import { useLocale } from "next-intl";
import { CalendarX, CalendarPlus, Users, Pencil, Trash2, Plus, Combine, Clock } from "lucide-react";
import { Sheet, SaveBar, Stepper, TimeSelect, Toggle, useSave, useDirty, useToast, fmt12 } from "./ui";
import * as S from "@/app/actions/staff";
import { AffectedList, type AffectedBooking } from "./affected-list";
import { L, cn } from "@/lib/l";

type Tpl = { id: string; weekday: number; startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number; active: boolean; validFrom?: string | null; validTo?: string | null };
type Exc = { id: string; date: string; kind: string; startTime: string | null; endTime: string | null; capacityRegular: number | null; capacityUrgent: number | null; reason: string | null };
const DAYS: [string, string][] = [["الأحد", "Sunday"], ["الإثنين", "Monday"], ["الثلاثاء", "Tuesday"], ["الأربعاء", "Wednesday"], ["الخميس", "Thursday"], ["الجمعة", "Friday"], ["السبت", "Saturday"]];
const ORDER = [6, 0, 1, 2, 3, 4, 5];
const ONLINE_START = "20:30", ONLINE_END = "22:30";
const dayName = (d: number, locale: string) => DAYS[d][locale === "en" ? 1 : 0];
const dateLabel = (d: string, locale: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(d + "T12:00:00Z"));

export function ScheduleManager({ branchId, isOnline, urgentOffered, templates, exceptions, canManage, canExceptions, part }: {
  branchId: string; isOnline: boolean; urgentOffered: boolean; templates: Tpl[]; exceptions: Exc[]; canManage: boolean; canExceptions: boolean; part?: "fixed" | "exceptions";
}) {
  const locale = useLocale();
  const active = templates.filter((t) => t.active);
  return (
    <div className="space-y-4">
      {part !== "exceptions" && canManage && (isOnline ? <OnlineDays branchId={branchId} templates={active} /> : <WeeklyClinic branchId={branchId} templates={active} urgentOffered={urgentOffered} />)}
      {part !== "fixed" && canExceptions && <SpecialDays branchId={branchId} isOnline={isOnline} urgentOffered={urgentOffered} exceptions={exceptions} canManage={canManage} />}
      {part !== "fixed" && !canManage && !canExceptions && <p className="text-muted">{L(locale, "ليست لديك صلاحية تعديل المواعيد.", "You cannot change the schedule.")}</p>}
    </div>
  );
}

/* ---------- weekly periods for a physical clinic ---------- */
function WeeklyClinic({ branchId, templates, urgentOffered }: { branchId: string; templates: Tpl[]; urgentOffered: boolean }) {
  const locale = useLocale();
  const [edit, setEdit] = useState<{ tpl?: Tpl; weekday: number } | null>(null);
  const del = useSave();
  return (
    <section className="card p-4 sm:p-5">
      <h2 className="text-lg font-bold">{L(locale, "مواعيد كل أسبوع", "Every week")}</h2>
      <p className="mb-3 text-sm text-muted">{L(locale, "هذه المواعيد تتكرر كل أسبوع تلقائيًا. «تعديل» هنا يغيّر كل الأسابيع القادمة. لتغيير يوم واحد فقط استخدم «الاستثناءات» بالأسفل.", "These repeat every week automatically. “Edit” here changes every coming week. To change one day only, use “Exceptions” below.")}</p>
      {del.view}
      <div className="divide-y divide-line">
        {ORDER.map((d) => {
          const list = templates.filter((t) => t.weekday === d).sort((a, b) => a.startTime.localeCompare(b.startTime));
          return (
            <div key={d} className="py-3">
              <div className="flex items-center justify-between gap-2">
                <p className={cn("font-bold", !list.length && "text-muted")}>{dayName(d, locale)}</p>
                <button type="button" className="btn btn-secondary btn-sm border-crimson text-crimson" onClick={() => setEdit({ weekday: d })}><Plus size={16} />{L(locale, "إضافة فترة", "Add period")}</button>
              </div>
              {!list.length && <p className="text-sm text-muted">{L(locale, "لا توجد عيادة في هذا اليوم", "No clinic on this day")}</p>}
              <ul className="mt-1 space-y-2">
                {list.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3">
                    <div>
                      <p className="text-lg font-bold">{fmt12(t.startTime, locale)} – {fmt12(t.endTime, locale)}</p>
                      <p className="text-sm text-ink-soft">{L(locale, `${t.capacityRegular} كشف عادي`, `${t.capacityRegular} regular`)}{urgentOffered && L(locale, ` + ${t.capacityUrgent} مستعجل`, ` + ${t.capacityUrgent} urgent`)}</p>
                      {(t.validFrom || t.validTo) && <p className="text-xs text-warn">{t.validFrom && L(locale, `ابتداءً من ${dateLabel(t.validFrom, locale)}`, `From ${dateLabel(t.validFrom, locale)}`)}{t.validFrom && t.validTo && " · "}{t.validTo && L(locale, `حتى ${dateLabel(t.validTo, locale)}`, `Until ${dateLabel(t.validTo, locale)}`)}</p>}
                    </div>
                    <div className="flex gap-2">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEdit({ tpl: t, weekday: d })}><Pencil size={15} />{L(locale, "تعديل", "Edit")}</button>
                      <button type="button" className="btn btn-ghost btn-sm text-err" disabled={del.pending} aria-label={L(locale, "حذف", "Delete")}
                        onClick={() => confirm(L(locale, `حذف فترة ${dayName(d, locale)} ${fmt12(t.startTime, locale)} من كل أسبوع؟`, `Remove the ${dayName(d, locale)} ${fmt12(t.startTime, locale)} period from every week?`)) && del.save(() => S.deleteTemplateAction(t.id), undefined, L(locale, "تم حذف الفترة", "Period removed"))}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      {edit && <PeriodSheet branchId={branchId} weekday={edit.weekday} tpl={edit.tpl} urgentOffered={urgentOffered} onClose={() => setEdit(null)} />}
    </section>
  );
}

type Choice = { effectiveFrom: string; count: number; dates: { date: string; startTime: string; endTime: string; count: number }[] };
type Warn = { date: string; startTime: string; booked: number; capacity: number };
const cairoToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());

function PeriodSheet({ branchId, weekday, tpl, urgentOffered, onClose }: { branchId: string; weekday: number; tpl?: Tpl; urgentOffered: boolean; onClose: () => void }) {
  const locale = useLocale();
  const init = { startTime: tpl?.startTime ?? "13:00", endTime: tpl?.endTime ?? "15:00", capacityRegular: tpl?.capacityRegular ?? 13, capacityUrgent: tpl?.capacityUrgent ?? (urgentOffered ? 2 : 0) };
  const { v, setV, dirty } = useDirty(init);
  const router = useRouter(); const toast = useToast();
  const [pending, start] = useTransition();
  const today = cairoToday();
  const [from, setFrom] = useState(today);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [blocked, setBlocked] = useState<AffectedBooking[] | null>(null);
  const [warnings, setWarnings] = useState<Warn[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const err = useErr();
  const bad = v.endTime <= v.startTime;
  const submit = (bookedDates?: "apply" | "keep") => start(async () => {
    setError(null); setBlocked(null);
    const r = tpl ? await S.updateTemplateAction(tpl.id, { ...v, active: true }, { effectiveFrom: from, bookedDates }) : await S.addTemplateAction({ branchId, weekday, ...v });
    if (r.ok) {
      const d = (r.data ?? {}) as { moved?: number; kept?: number; warnings?: Warn[] };
      toast(d.moved ? L(locale, `تم الحفظ، ونُقل ${d.moved} مريض مع الفترة ووصلهم بريد بالموعد الجديد`, `Saved; ${d.moved} patients moved with the period and were emailed`)
        : d.kept ? L(locale, `تم الحفظ، وبقيت ${d.kept} فترة محجوزة كما كانت`, `Saved; ${d.kept} booked dates left unchanged`) : L(locale, "تم الحفظ", "Saved"));
      router.refresh();
      if (d.warnings?.length) { setChoice(null); setWarnings(d.warnings); return; }
      onClose(); return;
    }
    const d = (r as { details?: Record<string, unknown> }).details;
    if (r.error === "affected_bookings" && d?.needsChoice) { setChoice(d as unknown as Choice); return; }
    if (r.error === "affected_bookings" && d?.bookings) { setChoice(null); setBlocked(d.bookings as AffectedBooking[]); return; }
    setError(r.error);
  });
  const footer = warnings ? <button type="button" className="btn btn-primary w-full" onClick={onClose}>{L(locale, "تم", "Done")}</button>
    : blocked ? <button type="button" className="btn btn-secondary w-full" onClick={() => setBlocked(null)}>{L(locale, "رجوع لتعديل الفترة", "Back to editing")}</button>
    : choice ? (
      <div className="space-y-2">
        <button type="button" className="btn btn-primary w-full" disabled={pending} onClick={() => submit("apply")}>
          {pending && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
          {L(locale, "طبّق التغيير على هذه الأيام أيضًا", "Apply the change to these dates too")}
        </button>
        <button type="button" className="btn btn-secondary w-full" disabled={pending} onClick={() => submit("keep")}>{L(locale, "اترك هذه الأيام كما هي", "Leave these dates unchanged")}</button>
        <button type="button" className="btn btn-ghost w-full" onClick={() => setChoice(null)}>{L(locale, "رجوع لتعديل الفترة", "Back to editing")}</button>
      </div>
    ) : <SaveBar pending={pending} disabled={bad} onCancel={onClose} onSave={() => submit()} />;
  return (
    <Sheet open title={`${tpl ? L(locale, "تعديل فترة", "Edit period") : L(locale, "إضافة فترة", "Add period")} — ${dayName(weekday, locale)}`} onClose={onClose} dirty={dirty} footer={footer}>
      {!choice && !blocked && !warnings && <>
        <div className="grid grid-cols-2 gap-3">
          <TimeSelect label={L(locale, "تبدأ الساعة", "Starts at")} value={v.startTime} onChange={(x) => setV({ ...v, startTime: x })} />
          <TimeSelect label={L(locale, "تنتهي الساعة", "Ends at")} value={v.endTime} onChange={(x) => setV({ ...v, endTime: x })} />
        </div>
        {bad && <p className="text-sm font-semibold text-err">{L(locale, "وقت النهاية يجب أن يكون بعد وقت البداية.", "The end time must be after the start time.")}</p>}
        <Stepper label={L(locale, "عدد الكشف العادي", "Regular places")} value={v.capacityRegular} onChange={(x) => setV({ ...v, capacityRegular: x })} />
        {urgentOffered && <Stepper label={L(locale, "عدد الكشف المستعجل", "Urgent places")} value={v.capacityUrgent} onChange={(x) => setV({ ...v, capacityUrgent: x })} />}
        {tpl && <p className="rounded-xl bg-warn-soft p-3 text-sm font-semibold text-warn">{L(locale, `هذا التعديل يغيّر فترة كل ${dayName(weekday, locale)} من التاريخ الذي تختاره. لتغيير يوم واحد فقط أغلق هذه النافذة واختر «تغيير وقت فترة ليوم واحد» من الاستثناءات.`, `This changes the period on every ${dayName(weekday, locale)} from the date you pick. For one day only, close this and choose “Change a period's time for one day” under Exceptions.`)}</p>}
        {tpl && (
          <div>
            <span className="label">{L(locale, "يبدأ التغيير من أي تاريخ؟", "Effective from which date?")}</span>
            <div className="mt-1"><DatePicker value={from} min={today} onChange={setFrom} label={L(locale, "يبدأ من", "Effective from")} /></div>
            <p className="mt-1 text-xs text-muted">{L(locale, "الأيام قبل هذا التاريخ تبقى كما هي. لو فيه أيام بعده عليها حجوزات، سنعرضها عليك لتختار.", "Dates before this stay as they are. If later dates already have bookings, we list them so you can choose.")}</p>
          </div>
        )}
      </>}
      {choice && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-warn/30 bg-warn-soft p-4 text-warn">
            <p className="font-bold">{L(locale, `هذه الأيام عليها ${choice.count} حجز`, `These dates already have ${choice.count} bookings`)}</p>
            <p className="mt-1 text-sm">{L(locale, "لو طبّقت التغيير: إن تغيّر الوقت ينتقل المرضى مع الفترة في نفس اليوم ويصلهم بريد، ويحق لكل منهم نقل الموعد مرة مجانًا أو إلغاؤه برد كامل حتى بداية الموعد. إن قلّت الأماكن عن المحجوز يبقى الجميع ويتوقف الحجز الجديد. وإن أوقفت الفترة يجب نقل كل حجز أو إلغاؤه أولًا.", "If you apply it: a new time moves the patients with the period on the same day and emails them; each may move once for free or cancel with a full refund until it starts. Fewer places than bookings keeps everyone and stops new bookings. Switching the period off needs every booking moved or cancelled first.")}</p>
          </div>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
            {choice.dates.map((x) => <li key={x.date + x.startTime} className="flex justify-between gap-2 rounded-lg bg-paper px-3 py-2"><span>{dateLabel(x.date, locale)} · {fmt12(x.startTime, locale)}</span><span className="text-muted">{L(locale, `${x.count} حجز`, `${x.count} booked`)}</span></li>)}
          </ul>
        </div>
      )}
      {blocked && <AffectedList bookings={blocked} onRetry={() => submit("apply")} />}
      {warnings && (
        <div className="rounded-2xl border border-warn/30 bg-warn-soft p-4 text-sm text-warn">
          <p className="font-bold">{L(locale, "تنبيه: عدد الأماكن أقل من المحجوز في هذه الأيام", "Warning: fewer places than bookings on these dates")}</p>
          <ul className="mt-2 list-disc space-y-1 ps-5">{warnings.map((w) => <li key={w.date + w.startTime}>{dateLabel(w.date, locale)} · {fmt12(w.startTime, locale)}: {L(locale, `${w.booked} محجوز و${w.capacity} مكان`, `${w.booked} booked, ${w.capacity} places`)}</li>)}</ul>
          <p className="mt-2">{L(locale, "كل المحجوزين باقون في أماكنهم، ولن يُقبل حجز جديد في هذه الفترات حتى يقل العدد.", "Everyone booked keeps their place; no new bookings are taken in these periods until the number drops.")}</p>
        </div>
      )}
      {error && <p className="text-sm font-semibold text-err">{err(error)}</p>}
    </Sheet>
  );
}

/* ---------- online consultation: days on/off + places per day ---------- */
function OnlineDays({ branchId, templates }: { branchId: string; templates: Tpl[] }) {
  const locale = useLocale();
  const { save, pending, view } = useSave();
  const cap = { r: templates[0]?.capacityRegular ?? 1, u: templates[0]?.capacityUrgent ?? 1 };
  const [capOpen, setCapOpen] = useState(false);
  const capState = useDirty(cap);
  return (
    <section className="card space-y-3 p-4 sm:p-5">
      <div>
        <h2 className="text-lg font-bold">{L(locale, "أيام الاستشارة الأونلاين", "Online consultation days")}</h2>
        <p className="text-sm text-muted">{L(locale, "الاستشارة الأونلاين بدون ساعات ثابتة: المريض يختار اليوم، ثم تحدد موظفة الحجز الساعة بالتنسيق مع الدكتور. فعّل الأيام المتاحة فقط.", "No fixed hours: the patient picks a day, then booking staff set the time with the doctor. Turn on the available days.")}</p>
      </div>
      {view}
      <div className="grid gap-2 sm:grid-cols-2">
        {ORDER.map((d) => {
          const t = templates.find((x) => x.weekday === d);
          return (
            <Toggle key={d} label={dayName(d, locale)} checked={!!t} disabled={pending}
              onChange={(on) => save(() => on
                ? S.addTemplateAction({ branchId, weekday: d, startTime: ONLINE_START, endTime: ONLINE_END, capacityRegular: cap.r, capacityUrgent: cap.u })
                : S.deleteTemplateAction(t!.id), undefined, on ? L(locale, `تم تفعيل ${dayName(d, locale)}`, `${dayName(d, locale)} turned on`) : L(locale, `تم إيقاف ${dayName(d, locale)}`, `${dayName(d, locale)} turned off`))} />
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-paper p-3">
        <span><span className="block text-sm text-muted">{L(locale, "الاستشارات في اليوم", "Consultations per day")}</span><b className="text-lg">{L(locale, `${cap.r} عادي + ${cap.u} مستعجل`, `${cap.r} regular + ${cap.u} urgent`)}</b></span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => { capState.reset(cap); setCapOpen(true); }}>{L(locale, "تعديل", "Edit")}</button>
      </div>
      {capOpen && (
        <Sheet open title={L(locale, "عدد الاستشارات في اليوم", "Consultations per day")} onClose={() => setCapOpen(false)} dirty={capState.dirty}
          footer={<SaveBar pending={pending} onCancel={() => setCapOpen(false)} onSave={() => save(async () => {
            for (const t of templates) { const r = await S.updateTemplateAction(t.id, { startTime: t.startTime, endTime: t.endTime, capacityRegular: capState.v.r, capacityUrgent: capState.v.u, active: true }); if (!r.ok) return r; }
            return { ok: true as const };
          }, () => setCapOpen(false))} />}>
          <Stepper label={L(locale, "استشارة عادية في اليوم", "Regular per day")} value={capState.v.r} onChange={(x) => capState.setV({ ...capState.v, r: x })} min={0} />
          <Stepper label={L(locale, "استشارة مستعجلة في اليوم", "Urgent per day")} value={capState.v.u} onChange={(x) => capState.setV({ ...capState.v, u: x })} min={0} />
          <p className="text-sm text-muted">{L(locale, "أسعار المستعجل ومن يحق له كل مكان تجدها في «إعدادات العيادة» ← الأسعار.", "Urgent prices and who may take each place are in Clinic settings → Prices.")}</p>
        </Sheet>
      )}
    </section>
  );
}

/* ---------- days different from usual ---------- */
function SpecialDays({ branchId, isOnline, urgentOffered, exceptions, canManage }: { branchId: string; isOnline: boolean; urgentOffered: boolean; exceptions: Exc[]; canManage: boolean }) {
  const locale = useLocale();
  const [open, setOpen] = useState<"close" | "extra" | "capacity" | "merge" | "time" | null>(null);
  const rm = useSave();
  const Big = ({ icon, title, hint, onClick }: { icon: React.ReactNode; title: string; hint: string; onClick: () => void }) => (
    <button type="button" onClick={onClick} className="flex items-start gap-3 rounded-2xl border border-line bg-white p-4 text-start hover:border-crimson">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blush text-crimson">{icon}</span>
      <span><span className="block font-bold">{title}</span><span className="block text-sm text-muted">{hint}</span></span>
    </button>
  );
  const describe = (e: Exc) => e.kind === "keep" ? L(locale, `فترة ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)} تبقى كما كانت (عليها حجوزات وقت تعديل الفترة)`, `Period ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)} left as it was (it had bookings when the period was edited)`)
    : e.kind === "closed" ? L(locale, `مغلق${e.reason ? ` — ${e.reason}` : ""}`, `Closed${e.reason ? ` — ${e.reason}` : ""}`)
    : e.kind === "extra" && e.reason === "day_change" ? L(locale, `وقت مختلف لهذا اليوم فقط ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)}`, `Different time this day only ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)}`)
    : e.kind === "removed" && e.reason === "day_change" ? L(locale, `الفترة المعتادة ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)} نُقل وقتها هذا اليوم`, `Usual period ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)} runs at another time this day`)
    : e.kind === "extra" && e.reason === "merged" ? L(locale, `فترة واحدة بعد الدمج ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)}`, `Joined period ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)}`)
    : e.kind === "removed" ? L(locale, `فترة ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)} لا تُعقد هذا اليوم (دُمجت في فترة واحدة)`, `Period ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)} not held this day (joined into one period)`)
    : e.kind === "extra" ? L(locale, `فترة إضافية ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)}`, `Extra period ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)}`)
    : L(locale, `عدد أماكن مختلف لفترة ${fmt12(e.startTime!, locale)}: ${e.capacityRegular} عادي${urgentOffered ? ` + ${e.capacityUrgent} مستعجل` : ""}`, `Different places for ${fmt12(e.startTime!, locale)}: ${e.capacityRegular} regular${urgentOffered ? ` + ${e.capacityUrgent} urgent` : ""}`);
  return (
    <section className="card space-y-3 p-4 sm:p-5">
      <div>
        <h2 className="text-lg font-bold">{L(locale, "الاستثناءات", "Exceptions")}</h2>
        <p className="text-sm text-muted">{L(locale, "تغيير يخص يومًا واحدًا أو فترة واحدة فقط. النظام الثابت لا يتغير، وتعود الأيام التالية كالمعتاد.", "A change for one day or one period only. The fixed schedule stays as it is and later days go back to usual.")}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Big icon={<CalendarX size={20} />} title={L(locale, "إغلاق يوم (إجازة)", "Close a day (day off)")} hint={L(locale, "لن يستطيع أحد الحجز فيه", "Nobody can book it")} onClick={() => setOpen("close")} />
        {!isOnline && <Big icon={<CalendarPlus size={20} />} title={L(locale, "فترة إضافية ليوم واحد", "Extra period, one day")} hint={L(locale, "مثلًا عيادة يوم الخميس فقط هذا الأسبوع", "e.g. one Thursday only")} onClick={() => setOpen("extra")} />}
        {!isOnline && <Big icon={<Clock size={20} />} title={L(locale, "تغيير وقت فترة ليوم واحد", "Change a period's time for one day")} hint={L(locale, "مثلًا فترة الأربعاء القادم فقط من ٤ بدل ٢، وينتقل المحجوزون معها", "e.g. next Wednesday only at 4 instead of 2; everyone booked moves with it")} onClick={() => setOpen("time")} />}
        {!isOnline && <Big icon={<Combine size={20} />} title={L(locale, "دمج فترات يوم واحد", "Join a day's periods")} hint={L(locale, "مثلًا فترتان تصبحان فترة واحدة من ٣ إلى ٦، وينتقل كل المحجوزين إليها", "e.g. two periods become one from 3 to 6, and everyone booked moves to it")} onClick={() => setOpen("merge")} />}
        {canManage && <Big icon={<Users size={20} />} title={L(locale, "تغيير عدد الأماكن ليوم", "Change places for a day")} hint={L(locale, "زيادة أو تقليل العدد في يوم معيّن", "More or fewer on one day")} onClick={() => setOpen("capacity")} />}
      </div>
      {rm.view}
      {exceptions.length > 0 && (
        <div>
          <p className="mb-2 font-semibold">{L(locale, "التغييرات القادمة", "Upcoming changes")}</p>
          <ul className="space-y-2">
            {exceptions.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3">
                <span><b>{dateLabel(e.date, locale)}</b><span className="block text-sm text-ink-soft">{describe(e)}</span></span>
                <button type="button" className="btn btn-ghost btn-sm text-err" disabled={rm.pending} onClick={() => confirm(L(locale, "إلغاء هذا التغيير والرجوع للمواعيد المعتادة؟", "Undo this change and go back to the usual schedule?")) && rm.save(() => S.removeExceptionAction(e.id), undefined, L(locale, "تم الإلغاء", "Undone"))}>{L(locale, "إلغاء التغيير", "Undo")}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {open === "close" && <CloseDaySheet branchId={branchId} onClose={() => setOpen(null)} />}
      {open === "extra" && <ExtraSheet branchId={branchId} urgentOffered={urgentOffered} onClose={() => setOpen(null)} />}
      {open === "time" && <DayTimeSheet branchId={branchId} urgentOffered={urgentOffered} onClose={() => setOpen(null)} />}
      {open === "merge" && <MergeSheet branchId={branchId} urgentOffered={urgentOffered} onClose={() => setOpen(null)} />}
      {open === "capacity" && <CapacitySheet branchId={branchId} isOnline={isOnline} urgentOffered={urgentOffered} onClose={() => setOpen(null)} />}
    </section>
  );
}

const tomorrow = () => new Date(Date.now() + 86400_000).toISOString().slice(0, 10);

function CloseDaySheet({ branchId, onClose }: { branchId: string; onClose: () => void }) {
  const locale = useLocale(); const { v, setV, dirty } = useDirty({ date: "", reason: "" });
  const { save, pending, view } = useSave();
  const today = cairoToday();
  return (
    <Sheet open title={L(locale, "إغلاق يوم", "Close a day")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} disabled={!v.date} saveLabel={L(locale, "إغلاق اليوم", "Close the day")} onCancel={onClose} onSave={() => save(() => S.closeDateAction({ branchId, ...v }), onClose, L(locale, "تم إغلاق اليوم", "Day closed"))} />}>
      <div><span className="label">{L(locale, "اليوم", "Day")}</span><div className="mt-1"><DatePicker value={v.date || today} min={today} onChange={(d) => setV({ ...v, date: d })} label={L(locale, "اليوم", "Day")} /></div></div>
      <label className="block"><span className="label">{L(locale, "السبب (اختياري)", "Reason (optional)")}</span><input className="input mt-1" placeholder={L(locale, "مثلًا: سفر الدكتور", "e.g. doctor travelling")} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></label>
      {v.date && <p className="text-sm">{L(locale, "اليوم المختار:", "Selected:")} <b dir="ltr">{v.date}</b></p>}
      <p className="text-xs text-muted">{L(locale, "لو في هذا اليوم حجوزات لن يُغلق: ستظهر لك القائمة لتنقل كل حجز أو تلغيه برد كامل، ثم تغلق اليوم.", "If the day has bookings it is not closed: you get the list to move or cancel each with a full refund, then close the day.")}</p>
      {view}
    </Sheet>
  );
}

function ExtraSheet({ branchId, urgentOffered, onClose }: { branchId: string; urgentOffered: boolean; onClose: () => void }) {
  const locale = useLocale();
  const { v, setV, dirty } = useDirty({ date: "", startTime: "13:00", endTime: "15:00", capacityRegular: 13, capacityUrgent: urgentOffered ? 2 : 0 });
  const { save, pending, view } = useSave();
  const bad = !v.date || v.endTime <= v.startTime;
  return (
    <Sheet open title={L(locale, "فترة إضافية ليوم واحد", "Extra period for one day")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} disabled={bad} onCancel={onClose} onSave={() => save(() => S.extraPeriodAction({ branchId, ...v }), onClose, L(locale, "تمت إضافة الفترة", "Period added"))} />}>
      <label className="block"><span className="label">{L(locale, "اليوم", "Day")}</span><input type="date" min={tomorrow()} className="input mt-1 text-lg" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></label>
      <div className="grid grid-cols-2 gap-3">
        <TimeSelect label={L(locale, "تبدأ", "Starts")} value={v.startTime} onChange={(x) => setV({ ...v, startTime: x })} />
        <TimeSelect label={L(locale, "تنتهي", "Ends")} value={v.endTime} onChange={(x) => setV({ ...v, endTime: x })} />
      </div>
      <Stepper label={L(locale, "عدد الكشف العادي", "Regular places")} value={v.capacityRegular} onChange={(x) => setV({ ...v, capacityRegular: x })} />
      {urgentOffered && <Stepper label={L(locale, "عدد الكشف المستعجل", "Urgent places")} value={v.capacityUrgent} onChange={(x) => setV({ ...v, capacityUrgent: x })} />}
      {view}
    </Sheet>
  );
}

type Sess = { id: string; startTime: string; endTime: string; capR: number; capU: number; takenR: number | null; takenU: number | null };
function CapacitySheet({ branchId, isOnline, urgentOffered, onClose }: { branchId: string; isOnline: boolean; urgentOffered: boolean; onClose: () => void }) {
  const locale = useLocale();
  const [date, setDate] = useState(""); const [list, setList] = useState<Sess[] | null>(null);
  const [vals, setVals] = useState<Record<string, { r: number; u: number }>>({});
  const { save, pending, view } = useSave();
  const load = async (d: string) => {
    setDate(d); setList(null);
    const r = await S.sessionsForDateAction(branchId, d);
    if (r.ok) { const ss = (r.data as { sessions: Sess[] }).sessions; setList(ss); setVals(Object.fromEntries(ss.map((s) => [s.id, { r: s.capR, u: s.capU }]))); }
  };
  const dirty = !!list?.some((s) => vals[s.id] && (vals[s.id].r !== s.capR || vals[s.id].u !== s.capU));
  return (
    <Sheet open title={L(locale, "تغيير عدد الأماكن ليوم", "Change places for a day")} onClose={onClose} dirty={dirty}
      footer={<SaveBar pending={pending} disabled={!dirty} onCancel={onClose} onSave={() => save(async () => {
        for (const s of list ?? []) { const x = vals[s.id]; if (x.r !== s.capR || x.u !== s.capU) { const r = await S.capacityOverrideAction(s.id, x.r, x.u); if (!r.ok) return r; } }
        return { ok: true as const };
      }, onClose)} />}>
      <label className="block"><span className="label">{L(locale, "اليوم", "Day")}</span><input type="date" className="input mt-1 text-lg" value={date} onChange={(e) => e.target.value && load(e.target.value)} /></label>
      {date && !list && <p className="text-muted">…</p>}
      {list && !list.length && <p className="text-muted">{L(locale, "لا توجد فترات في هذا اليوم.", "No periods on this day.")}</p>}
      {list?.map((s) => (
        <div key={s.id} className="space-y-2 rounded-2xl border border-line p-3">
          <p className="font-bold">{isOnline ? L(locale, "استشارات هذا اليوم", "This day's consultations") : `${fmt12(s.startTime, locale)} – ${fmt12(s.endTime, locale)}`}
            {s.takenR != null && <span className="ms-2 text-sm font-normal text-muted">{L(locale, `(محجوز ${s.takenR}${urgentOffered ? ` + ${s.takenU}` : ""})`, `(booked ${s.takenR}${urgentOffered ? ` + ${s.takenU}` : ""})`)}</span>}</p>
          <Stepper label={isOnline ? L(locale, "العدد", "Places") : L(locale, "عادي", "Regular")} value={vals[s.id]?.r ?? s.capR} onChange={(x) => setVals({ ...vals, [s.id]: { ...vals[s.id], r: x } })} />
          {urgentOffered && <Stepper label={L(locale, "مستعجل", "Urgent")} value={vals[s.id]?.u ?? s.capU} onChange={(x) => setVals({ ...vals, [s.id]: { ...vals[s.id], u: x } })} />}
        </div>
      ))}
      {view}
    </Sheet>
  );
}

/** One date only: one period runs at another time that day; the weekly schedule is untouched. */
function DayTimeSheet({ branchId, urgentOffered, onClose }: { branchId: string; urgentOffered: boolean; onClose: () => void }) {
  const locale = useLocale();
  const today = cairoToday();
  const [date, setDate] = useState(""); const [list, setList] = useState<Sess[] | null>(null);
  const [sel, setSel] = useState<Sess | null>(null);
  const [v, setV] = useState({ startTime: "", endTime: "", capacityRegular: 0, capacityUrgent: 0 });
  const { save, pending, view } = useSave();
  const load = async (d: string) => {
    setDate(d); setList(null); setSel(null);
    const r = await S.sessionsForDateAction(branchId, d);
    if (r.ok) setList((r.data as { sessions: Sess[] }).sessions);
  };
  const pick = (s: Sess) => { setSel(s); setV({ startTime: s.startTime, endTime: s.endTime, capacityRegular: s.capR, capacityUrgent: s.capU }); };
  const bad = !sel || v.endTime <= v.startTime || (v.startTime === sel.startTime && v.endTime === sel.endTime);
  return (
    <Sheet open title={L(locale, "تغيير وقت فترة ليوم واحد", "Change a period's time for one day")} onClose={onClose} dirty={!!sel}
      footer={<SaveBar pending={pending} disabled={bad} onCancel={onClose} onSave={() => save(() => S.changePeriodForDayAction({ branchId, date, sessionId: sel!.id, ...v }), onClose, L(locale, "تم التغيير لهذا اليوم فقط", "Changed for this day only"))} />}>
      <div><span className="label">{L(locale, "اليوم", "Day")}</span><div className="mt-1"><DatePicker value={date || today} min={today} onChange={load} label={L(locale, "اليوم", "Day")} /></div></div>
      {date && !list && <p className="text-muted">…</p>}
      {list && !list.length && <p className="text-muted">{L(locale, "لا توجد فترات في هذا اليوم.", "No periods on this day.")}</p>}
      {list && list.length > 0 && (
        <div className="space-y-2">
          <span className="label">{L(locale, "أي فترة؟", "Which period?")}</span>
          {list.map((s) => (
            <button key={s.id} type="button" onClick={() => pick(s)} className={cn("block w-full rounded-2xl border p-3 text-start", sel?.id === s.id ? "border-crimson bg-blush" : "border-line")}>
              <b>{fmt12(s.startTime, locale)} – {fmt12(s.endTime, locale)}</b>
              {s.takenR != null && <span className="ms-2 text-sm text-muted">{L(locale, `(محجوز ${s.takenR + (s.takenU ?? 0)})`, `(${s.takenR + (s.takenU ?? 0)} booked)`)}</span>}
            </button>
          ))}
        </div>
      )}
      {sel && <>
        <div className="grid grid-cols-2 gap-3">
          <TimeSelect label={L(locale, "تبدأ", "Starts")} value={v.startTime} onChange={(x) => setV({ ...v, startTime: x })} />
          <TimeSelect label={L(locale, "تنتهي", "Ends")} value={v.endTime} onChange={(x) => setV({ ...v, endTime: x })} />
        </div>
        <Stepper label={L(locale, "عدد الكشف العادي", "Regular places")} value={v.capacityRegular} onChange={(x) => setV({ ...v, capacityRegular: x })} />
        {urgentOffered && <Stepper label={L(locale, "عدد الكشف المستعجل", "Urgent places")} value={v.capacityUrgent} onChange={(x) => setV({ ...v, capacityUrgent: x })} />}
        <p className="text-xs text-muted">{L(locale, "ينتقل كل المحجوزين مع الفترة ويصلهم بريد بالوقت الجديد، ويحق لكل منهم نقل الموعد مرة مجانًا. باقي الأسابيع لا تتغير.", "Everyone booked moves with the period and is e-mailed the new time; each may move once for free. Other weeks do not change.")}</p>
      </>}
      {view}
    </Sheet>
  );
}

/** One date only: two or more periods become one; everybody booked moves to it and is told. */
function MergeSheet({ branchId, urgentOffered, onClose }: { branchId: string; urgentOffered: boolean; onClose: () => void }) {
  const locale = useLocale();
  const today = cairoToday();
  const [date, setDate] = useState(""); const [list, setList] = useState<Sess[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [v, setV] = useState({ startTime: "", endTime: "", r: 0, u: 0 });
  const { save, pending, view } = useSave();
  const chosen = (list ?? []).filter((s) => picked.includes(s.id));
  const sum = (f: (s: Sess) => number) => chosen.reduce((n, s) => n + f(s), 0);
  const bookedR = sum((s) => s.takenR ?? 0), bookedU = sum((s) => s.takenU ?? 0);
  const known = chosen.every((s) => s.takenR != null);
  const fit = (ids: string[], ss: Sess[]) => {
    const c = ss.filter((s) => ids.includes(s.id));
    if (!c.length) return;
    setV({ startTime: c[0].startTime, endTime: c[c.length - 1].endTime, r: c.reduce((n, s) => n + Math.max(s.capR, s.takenR ?? 0), 0), u: c.reduce((n, s) => n + Math.max(s.capU, s.takenU ?? 0), 0) });
  };
  const load = async (d: string) => {
    setDate(d); setList(null); setPicked([]);
    const r = await S.sessionsForDateAction(branchId, d);
    if (r.ok) {
      const ss = [...(r.data as { sessions: Sess[] }).sessions].sort((p, q) => p.startTime.localeCompare(q.startTime));
      setList(ss);
      const all = ss.map((s) => s.id); setPicked(all); fit(all, ss);
    } else setList([]);
  };
  const toggle = (id: string) => { const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]; setPicked(next); fit(next, list ?? []); };
  const short = known && (v.r < bookedR || v.u < bookedU);
  const bad = picked.length < 2 || !v.startTime || v.endTime <= v.startTime || short;
  return (
    <Sheet open title={L(locale, "دمج فترات يوم واحد", "Join a day's periods")} onClose={onClose} dirty={!!date}
      footer={<SaveBar pending={pending} disabled={bad} saveLabel={L(locale, "دمج ونقل المحجوزين", "Join and move bookings")} onCancel={onClose}
        onSave={() => save(() => S.mergePeriodsAction({ branchId, date, sessionIds: picked, startTime: v.startTime, endTime: v.endTime, capacityRegular: v.r, capacityUrgent: urgentOffered ? v.u : Math.max(v.u, bookedU) }), onClose, L(locale, "تم الدمج ونقل المحجوزين", "Joined and bookings moved"))} />}>
      <p className="text-sm text-muted">{L(locale, "لهذا اليوم فقط: تختار الفترات والوقت الجديد، فينقل النظام كل المحجوزين إلى الفترة الجديدة ويرسل لكل منهم بريدًا، ويضيفهم إلى قائمة «يجب الإبلاغ» برسالة واتساب جاهزة، ويحق لكل منهم حتى بدء الفترة نقل موعده مرة واحدة مجانًا من الموقع، أو إلغاؤه مع استرداد كامل بالتواصل معكم على واتساب. باقي الأسابيع لا تتغير.", "This day only: choose the periods and the new time. Everyone booked moves to the new period and gets an e-mail, is put on the “Must inform” list with a ready WhatsApp message, and may move once for free or cancel for a full refund until the period starts. Other weeks do not change.")}</p>
      <div><span className="label">{L(locale, "اليوم", "Day")}</span><div className="mt-1"><DatePicker value={date || today} min={today} onChange={(d) => load(d)} label={L(locale, "اليوم", "Day")} /></div></div>
      {date && !list && <p className="text-muted">…</p>}
      {list && list.length < 2 && <p className="text-muted">{L(locale, "لا توجد في هذا اليوم فترتان قادمتان يمكن دمجهما.", "This day does not have two upcoming periods to join.")}</p>}
      {list && list.length >= 2 && (
        <>
          <div className="space-y-2">
            <span className="label">{L(locale, "الفترات التي تُدمج", "Periods to join")}</span>
            {list.map((s) => (
              <label key={s.id} className={cn("flex cursor-pointer items-center justify-between gap-2 rounded-2xl border p-3", picked.includes(s.id) ? "border-crimson bg-blush/40" : "border-line")}>
                <span className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-crimson" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} /><b>{fmt12(s.startTime, locale)} – {fmt12(s.endTime, locale)}</b></span>
                {s.takenR != null && <span className="text-sm text-muted">{L(locale, `محجوز ${s.takenR}${urgentOffered ? ` + ${s.takenU} مستعجل` : ""}`, `booked ${s.takenR}${urgentOffered ? ` + ${s.takenU} urgent` : ""}`)}</span>}
              </label>
            ))}
          </div>
          {picked.length >= 2 && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <TimeSelect label={L(locale, "الفترة الجديدة تبدأ", "New period starts")} value={v.startTime} onChange={(x) => setV({ ...v, startTime: x })} />
                <TimeSelect label={L(locale, "وتنتهي", "Ends")} value={v.endTime} onChange={(x) => setV({ ...v, endTime: x })} />
              </div>
              <Stepper label={L(locale, "عدد الكشف العادي", "Regular places")} value={v.r} onChange={(x) => setV({ ...v, r: x })} min={0} />
              {urgentOffered && <Stepper label={L(locale, "عدد الكشف المستعجل", "Urgent places")} value={v.u} onChange={(x) => setV({ ...v, u: x })} min={0} />}
              {known && <p className={cn("rounded-2xl p-3 text-sm", short ? "bg-red-50 text-err" : "bg-paper")}>{short
                ? L(locale, `الأماكن أقل من المحجوزين (${bookedR} عادي${urgentOffered ? ` + ${bookedU} مستعجل` : ""}). زِد العدد ليتسع للجميع.`, `Fewer places than bookings (${bookedR} regular${urgentOffered ? ` + ${bookedU} urgent` : ""}). Add places so everyone fits.`)
                : L(locale, `سينتقل ${bookedR + bookedU} محجوز إلى الفترة الجديدة ويصل لكل منهم بريد.`, `${bookedR + bookedU} booking(s) will move to the new period and each gets an e-mail.`)}</p>}
            </>
          )}
        </>
      )}
      {view}
    </Sheet>
  );
}

/** Online: from this time on the day itself, regular booking closes and that day's free places are offered as urgent only. */
export function OnlineCutoff({ value }: { value: string }) {
  const locale = useLocale(); const [on, setOn] = useState(!!value); const [t, setT] = useState(value || "15:00");
  const { save, pending, view } = useSave();
  return (
    <section className="card space-y-3 p-4 sm:p-5">
      <div>
        <h2 className="text-lg font-bold">{L(locale, "آخر موعد لحجز الأونلاين العادي في نفس اليوم", "Last time for same-day regular online booking")}</h2>
        <p className="text-sm text-muted">{L(locale, "بعد هذه الساعة يُقفل الحجز العادي لأونلاين اليوم، وأي مكان متبقٍ اليوم يظهر للمرضى «متاح اليوم كمستعجل فقط» بسعر المستعجل. الأيام القادمة لا تتأثر.", "After this time, regular booking for today's online consultations closes and any place left today is shown as “available today as urgent only” at the urgent price. Later days are not affected.")}</p>
      </div>
      <Toggle label={L(locale, "تفعيل", "Turn on")} checked={on} onChange={setOn} />
      {on && <TimeSelect label={L(locale, "الساعة (بتوقيت القاهرة)", "Time (Cairo)")} value={t} onChange={setT} />}
      {view}
      <button type="button" className="btn btn-primary btn-sm" disabled={pending || (on === !!value && (!on || t === value))} onClick={() => save(() => S.saveOnlineCutoffAction(on ? t : ""), undefined, L(locale, "تم الحفظ", "Saved"))}>{L(locale, "حفظ", "Save")}</button>
    </section>
  );
}
