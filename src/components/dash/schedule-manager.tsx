"use client";
import { DatePicker } from "./date-picker";
import { useState, useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { useErr, Alert } from "../ui/form";
import { useLocale } from "next-intl";
import { CalendarX, CalendarPlus, Users, Pencil, Trash2, Plus } from "lucide-react";
import { Sheet, SaveBar, Stepper, TimeSelect, Toggle, useSave, useDirty, useToast, fmt12 } from "./ui";
import * as S from "@/app/actions/staff";
import { L, cn } from "@/lib/l";

type Tpl = { id: string; weekday: number; startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number; active: boolean };
type Exc = { id: string; date: string; kind: string; startTime: string | null; endTime: string | null; capacityRegular: number | null; capacityUrgent: number | null; reason: string | null };
const DAYS: [string, string][] = [["الأحد", "Sunday"], ["الإثنين", "Monday"], ["الثلاثاء", "Tuesday"], ["الأربعاء", "Wednesday"], ["الخميس", "Thursday"], ["الجمعة", "Friday"], ["السبت", "Saturday"]];
const ORDER = [6, 0, 1, 2, 3, 4, 5];
const ONLINE_START = "23:00", ONLINE_END = "23:59";
const dayName = (d: number, locale: string) => DAYS[d][locale === "en" ? 1 : 0];
const dateLabel = (d: string, locale: string) => new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(d + "T12:00:00Z"));

export function ScheduleManager({ branchId, isOnline, urgentOffered, templates, exceptions, canManage, canExceptions }: {
  branchId: string; isOnline: boolean; urgentOffered: boolean; templates: Tpl[]; exceptions: Exc[]; canManage: boolean; canExceptions: boolean;
}) {
  const locale = useLocale();
  const active = templates.filter((t) => t.active);
  return (
    <div className="space-y-4">
      {canManage && (isOnline ? <OnlineDays branchId={branchId} templates={active} /> : <WeeklyClinic branchId={branchId} templates={active} urgentOffered={urgentOffered} />)}
      {canExceptions && <SpecialDays branchId={branchId} isOnline={isOnline} urgentOffered={urgentOffered} exceptions={exceptions} canManage={canManage} />}
      {!canManage && !canExceptions && <p className="text-muted">{L(locale, "ليست لديك صلاحية تعديل المواعيد.", "You cannot change the schedule.")}</p>}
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
      <p className="mb-3 text-sm text-muted">{L(locale, "هذه المواعيد تتكرر كل أسبوع. اضغط «تعديل» لتغيير فترة، أو «إضافة فترة» لإضافة فترة جديدة في اليوم.", "These repeat every week. Tap “Edit” to change a period or “Add period” to add one.")}</p>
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

function PeriodSheet({ branchId, weekday, tpl, urgentOffered, onClose }: { branchId: string; weekday: number; tpl?: Tpl; urgentOffered: boolean; onClose: () => void }) {
  const locale = useLocale();
  const init = { startTime: tpl?.startTime ?? "13:00", endTime: tpl?.endTime ?? "15:00", capacityRegular: tpl?.capacityRegular ?? 13, capacityUrgent: tpl?.capacityUrgent ?? (urgentOffered ? 2 : 0) };
  const { v, setV, dirty } = useDirty(init);
  const router = useRouter(); const toast = useToast();
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState<{ count: number; bookings: { id: string; code: string; name: string; date: string }[] } | null>(null);
  const [short, setShort] = useState<{ date: string; regular: number; urgent: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const err = useErr();
  const bad = v.endTime <= v.startTime;
  const submit = (move: boolean) => start(async () => {
    setError(null); setShort(null);
    const r = tpl ? await S.updateTemplateAction(tpl.id, { ...v, active: true }, move) : await S.addTemplateAction({ branchId, weekday, ...v });
    if (r.ok) {
      const moved = (r.data as { moved?: number } | undefined)?.moved;
      toast(moved ? L(locale, `تم تغيير الموعد ونقل ${moved} مريض، ووصلهم بريد بالموعد الجديد`, `Changed; ${moved} patients moved and emailed`) : L(locale, "تم الحفظ", "Saved"));
      router.refresh(); onClose(); return;
    }
    const d = (r as { details?: Record<string, unknown> }).details;
    if (r.error === "affected_bookings" && d?.canMove) { setAsk({ count: Number(d.count), bookings: (d.bookings as { id: string; code: string; name: string; date: string }[]) }); return; }
    if (r.error === "move_capacity_short") { setShort(d?.short as { date: string; regular: number; urgent: number }[]); return; }
    setError(r.error);
  });
  return (
    <Sheet open title={`${tpl ? L(locale, "تعديل فترة", "Edit period") : L(locale, "إضافة فترة", "Add period")} — ${dayName(weekday, locale)}`} onClose={onClose} dirty={dirty}
      footer={ask ? (
        <div className="space-y-2">
          <button type="button" className="btn btn-primary w-full" disabled={pending} onClick={() => submit(true)}>
            {pending && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
            {L(locale, `نعم، انقل الـ ${ask.count} مريض للموعد الجديد`, `Yes, move all ${ask.count} patients`)}
          </button>
          <button type="button" className="btn btn-secondary w-full" onClick={() => { setAsk(null); setShort(null); }}>{L(locale, "رجوع لتعديل الموعد", "Back to editing")}</button>
        </div>
      ) : <SaveBar pending={pending} disabled={bad} onCancel={onClose} onSave={() => submit(false)} />}>
      {!ask && <>
        <div className="grid grid-cols-2 gap-3">
          <TimeSelect label={L(locale, "تبدأ الساعة", "Starts at")} value={v.startTime} onChange={(x) => setV({ ...v, startTime: x })} />
          <TimeSelect label={L(locale, "تنتهي الساعة", "Ends at")} value={v.endTime} onChange={(x) => setV({ ...v, endTime: x })} />
        </div>
        {bad && <p className="text-sm font-semibold text-err">{L(locale, "وقت النهاية يجب أن يكون بعد وقت البداية.", "The end time must be after the start time.")}</p>}
        <Stepper label={L(locale, "عدد الكشف العادي", "Regular places")} value={v.capacityRegular} onChange={(x) => setV({ ...v, capacityRegular: x })} />
        {urgentOffered && <Stepper label={L(locale, "عدد الكشف المستعجل", "Urgent places")} value={v.capacityUrgent} onChange={(x) => setV({ ...v, capacityUrgent: x })} />}
        {tpl && <p className="text-xs text-muted">{L(locale, "يطبق التغيير على كل الأسابيع القادمة.", "Applies to all coming weeks.")}</p>}
      </>}
      {ask && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-warn/30 bg-warn-soft p-4 text-warn">
            <p className="font-bold">{L(locale, `يوجد ${ask.count} مريض محجوز في هذه الفترة`, `${ask.count} patients are booked in this period`)}</p>
            <p className="mt-1 text-sm">{L(locale, `هل تريد نقلهم كلهم إلى الموعد الجديد (${fmt12(v.startTime, locale)} – ${fmt12(v.endTime, locale)}) في نفس أيامهم؟ سيصل لكل مريض بريد بالموعد الجديد، وتنبيه ليارا وجنى في النظام وعلى البريد.`, `Move all of them to the new time (${fmt12(v.startTime, locale)} – ${fmt12(v.endTime, locale)}) on the same days? Each patient gets an email, and Yara and Jana get an alert.`)}</p>
          </div>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
            {ask.bookings.map((b) => <li key={b.id} className="flex justify-between gap-2 rounded-lg bg-paper px-3 py-2"><span>{b.name}</span><span className="text-muted">{dateLabel(b.date, locale)}</span></li>)}
          </ul>
        </div>
      )}
      {short && (
        <div className="rounded-2xl border border-err/30 bg-err-soft p-4 text-sm text-err">
          <p className="font-bold">{L(locale, "الموعد الجديد لا يتسع لكل المرضى المحجوزين:", "The new time is too small for everyone booked:")}</p>
          <ul className="mt-2 list-disc space-y-1 ps-5">
            {short.map((x) => <li key={x.date}>{dateLabel(x.date, locale)}: {L(locale, `${x.regular + x.urgent} مريض زيادة`, `${x.regular + x.urgent} extra`)}{x.urgent > 0 && L(locale, ` (منهم ${x.urgent} مستعجل)`, ` (${x.urgent} urgent)`)}</li>)}
          </ul>
          <p className="mt-2">{L(locale, "انقل المرضى الزيادة لموعد آخر من صفحة الحجوزات أولًا، أو ارجع وزوّد عدد الأماكن.", "Move the extra patients to another time first, or go back and add places.")}</p>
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
  const [open, setOpen] = useState<"close" | "extra" | "capacity" | null>(null);
  const rm = useSave();
  const Big = ({ icon, title, hint, onClick }: { icon: React.ReactNode; title: string; hint: string; onClick: () => void }) => (
    <button type="button" onClick={onClick} className="flex items-start gap-3 rounded-2xl border border-line bg-white p-4 text-start hover:border-crimson">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blush text-crimson">{icon}</span>
      <span><span className="block font-bold">{title}</span><span className="block text-sm text-muted">{hint}</span></span>
    </button>
  );
  const describe = (e: Exc) => e.kind === "closed" ? L(locale, `مغلق${e.reason ? ` — ${e.reason}` : ""}`, `Closed${e.reason ? ` — ${e.reason}` : ""}`)
    : e.kind === "extra" ? L(locale, `فترة إضافية ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)}`, `Extra period ${fmt12(e.startTime!, locale)} – ${fmt12(e.endTime!, locale)}`)
    : L(locale, `عدد أماكن مختلف لفترة ${fmt12(e.startTime!, locale)}: ${e.capacityRegular} عادي${urgentOffered ? ` + ${e.capacityUrgent} مستعجل` : ""}`, `Different places for ${fmt12(e.startTime!, locale)}: ${e.capacityRegular} regular${urgentOffered ? ` + ${e.capacityUrgent} urgent` : ""}`);
  return (
    <section className="card space-y-3 p-4 sm:p-5">
      <div>
        <h2 className="text-lg font-bold">{L(locale, "أيام مختلفة عن المعتاد", "Days that differ from usual")}</h2>
        <p className="text-sm text-muted">{L(locale, "لإجازة أو يوم إضافي أو تغيير عدد الأماكن في يوم واحد فقط، بدون تغيير باقي الأسابيع.", "For a day off, an extra day, or different places on one day only.")}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Big icon={<CalendarX size={20} />} title={L(locale, "إغلاق يوم (إجازة)", "Close a day (day off)")} hint={L(locale, "لن يستطيع أحد الحجز فيه", "Nobody can book it")} onClick={() => setOpen("close")} />
        {!isOnline && <Big icon={<CalendarPlus size={20} />} title={L(locale, "فترة إضافية ليوم واحد", "Extra period, one day")} hint={L(locale, "مثلًا عيادة يوم الخميس فقط هذا الأسبوع", "e.g. one Thursday only")} onClick={() => setOpen("extra")} />}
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
      {open === "capacity" && <CapacitySheet branchId={branchId} isOnline={isOnline} urgentOffered={urgentOffered} onClose={() => setOpen(null)} />}
    </section>
  );
}

const tomorrow = () => new Date(Date.now() + 86400_000).toISOString().slice(0, 10);

function CloseDaySheet({ branchId, onClose }: { branchId: string; onClose: () => void }) {
  const locale = useLocale(); const router = useRouter(); const toast = useToast(); const { v, setV, dirty } = useDirty({ date: "", reason: "" });
  const [pending, start] = useTransition(); const [error, setError] = useState<string | null>(null); const err = useErr();
  const [ask, setAsk] = useState<{ count: number; bookings: { id: string; code: string; name: string }[] } | null>(null);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const submit = (withBookings: boolean) => start(async () => {
    setError(null);
    const r = await S.closeDateAction({ branchId, ...v, withBookings });
    if (r.ok) {
      const n = (r.data as { affected?: number } | undefined)?.affected ?? 0;
      toast(n ? L(locale, `تم إغلاق اليوم، ووصل ${n} مريض بريد لاختيار موعد بديل مجانًا`, `Day closed; ${n} patients were emailed to pick a new time`) : L(locale, "تم إغلاق اليوم", "Day closed"));
      router.refresh(); onClose(); return;
    }
    const d = (r as { details?: Record<string, unknown> }).details;
    if (r.error === "affected_bookings" && d?.canClose) { setAsk({ count: Number(d.count), bookings: d.bookings as { id: string; code: string; name: string }[] }); return; }
    setError(r.error);
  });
  return (
    <Sheet open title={L(locale, "إغلاق يوم", "Close a day")} onClose={onClose} dirty={dirty}
      footer={ask ? (
        <div className="space-y-2">
          <button type="button" className="btn btn-primary w-full" disabled={pending} onClick={() => submit(true)}>{L(locale, `نعم، أغلق اليوم وأرسل للـ ${ask.count} مريض رابط اختيار موعد بديل`, `Yes, close and email the ${ask.count} patients`)}</button>
          <button type="button" className="btn btn-secondary w-full" onClick={() => setAsk(null)}>{L(locale, "رجوع", "Back")}</button>
        </div>
      ) : <SaveBar pending={pending} disabled={!v.date} saveLabel={L(locale, "إغلاق اليوم", "Close the day")} onCancel={onClose} onSave={() => submit(false)} />}>
      {ask ? (
        <div className="space-y-2">
          <p className="font-semibold">{L(locale, `في هذا اليوم ${ask.count} حجز:`, `${ask.count} bookings on this day:`)}</p>
          <ul className="space-y-1 text-sm">{ask.bookings.map((b) => <li key={b.id} className="rounded-lg bg-paper p-2">{b.name} · <span dir="ltr">{b.code}</span></li>)}</ul>
          <p className="text-sm text-muted">{L(locale, "سيصل كل مريض بريد فيه رابط يختار منه موعدًا بديلًا مجانًا أو يسترد المبلغ كاملًا، وسيظهر تنبيه ليارا وجنى. الحجوزات غير المدفوعة تُلغى.", "Each patient gets an email to pick a new time for free or get a full refund, and Yara and Jana get an alert. Unpaid holds are cancelled.")}</p>
        </div>
      ) : <>
        <div><span className="label">{L(locale, "اليوم", "Day")}</span><div className="mt-1"><DatePicker value={v.date || today} min={today} onChange={(d) => setV({ ...v, date: d })} label={L(locale, "اليوم", "Day")} /></div></div>
        <label className="block"><span className="label">{L(locale, "السبب (اختياري)", "Reason (optional)")}</span><input className="input mt-1" placeholder={L(locale, "مثلًا: سفر الدكتور", "e.g. doctor travelling")} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></label>
        {v.date && <p className="text-sm">{L(locale, "اليوم المختار:", "Selected:")} <b dir="ltr">{v.date}</b></p>}
      </>}
      {error && <Alert>{err(error)}</Alert>}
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
