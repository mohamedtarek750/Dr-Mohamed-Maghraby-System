"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { Toggle, useSave } from "./ui";
import * as S from "@/app/actions/staff";
import type { DailyDigest, DigestSection, MailAlerts, MonthlyReport, WeeklyDigest } from "@/server/services/settings";
import { L, cn } from "@/lib/l";

type Choice = { key: string; group: string; label: string; hint: string; on: boolean };

const WEEKDAYS: [string, string][] = [["الأحد", "Sunday"], ["الاثنين", "Monday"], ["الثلاثاء", "Tuesday"], ["الأربعاء", "Wednesday"], ["الخميس", "Thursday"], ["الجمعة", "Friday"], ["السبت", "Saturday"]];
const hourLabel = (h: number, locale: string) => `${((h + 11) % 12) + 1}:00 ${h < 12 ? L(locale, "ص", "AM") : L(locale, "م", "PM")}`;
const DIGEST_PARTS: [DigestSection, string, string, string, string][] = [
  ["visits", "الزيارات", "Visits", "من حضروا، والكشف الأول والمتابعة، والعادي والمستعجل، وعدد كل مكان.", "Who came, first visits and follow-ups, regular and urgent, and the count per place."],
  ["absent", "الغياب", "Absences", "من حجزوا ولم يحضروا.", "Booked but did not come."],
  ["money", "الدخل", "Income", "المدفوعات المستلمة والمبالغ المرتجعة وزيارات المجاملة.", "Payments received, money returned and courtesy visits."],
  ["compare", "المقارنة بالأسبوع السابق", "Comparison with the week before", "كم زاد أو نقص عدد المرضى، ونسبة تغيّر الدخل. لا تظهر في أول أسبوع لأنه لا يوجد ما يُقارَن به.", "How many more or fewer patients, and the change in income as a percentage. Not shown in the first week, as there is nothing to compare with."],
  ["progress", "تقييم التحسّن", "Progress answers", "كم مريضًا أجاب ومتوسط تحسّنهم، وأسماء من قالوا إنهم أسوأ.", "How many answered and their average, and the names of those who said they feel worse."],
  ["upcoming", "الأسبوع القادم", "Next week", "الحجوزات المؤكدة حتى الآن لكل يوم ومكان.", "Bookings confirmed so far, per day and place."],
];
const GROUPS: [string, string, string, string, string][] = [
  ["reports", "التقارير الدورية", "Regular reports", "تقارير مكتملة تُقرأ من البريد نفسه بلا حاجة إلى فتح النظام.", "Complete reports you read in the e-mail itself, with no need to open the system."],
  ["bookings", "الحجوزات", "Bookings", "رسالة عند كل حدث. إن كانت الحجوزات كثيرة فالملخص اليومي يغني عن معظمها.", "One e-mail per event. With many bookings, the daily summary covers most of them."],
  ["team", "ما يفعله الفريق", "What the team does", "ما يغيّره غيرك في المواعيد والفريق والأسعار، وما يُتنازل عنه من مال. ما تفعله أنت لا تصلك عنه رسالة.", "What others change in the schedule, the team and the prices, and money that is let go. Nothing is sent for what you do yourself."],
  ["watch", "تنبيهات المتابعة", "Watch alerts", "تصل فقط حين يتحقق الشرط الذي تحدده.", "Sent only when the condition you set is met."],
];

/** Choices for a small count, always including the number saved now. */
const few = (now: number) => [...new Set([1, 2, 3, 4, 5, 6, 8, 10, now])].sort((a, b) => a - b);

/** Small labelled option under a switch. */
function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="block text-sm font-semibold">{label}{children}{hint && <span className="mt-1 block text-xs font-normal text-muted">{hint}</span>}</label>;
}
function Check({ checked, onChange, disabled, title, hint }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; title: string; hint?: string }) {
  return (
    <label className={cn("flex items-start gap-2 rounded-xl px-1 py-1.5 text-sm", disabled && "opacity-60")}>
      <input type="checkbox" className="mt-1 h-4 w-4 accent-crimson" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span><span className="font-semibold">{title}</span>{hint && <span className="block text-xs text-muted">{hint}</span>}</span>
    </label>
  );
}
/** A whole number typed by hand and saved when the field is left (or Enter is pressed). */
function NumberBox({ value, onSave, min, max, disabled, unit }: { value: number; onSave: (n: number) => void; min: number; max: number; disabled?: boolean; unit: string }) {
  const [text, setText] = useState(String(value));
  const commit = () => {
    const n = Math.min(max, Math.max(min, Math.round(Number(text.replace(/[^\d.]/g, "")) || 0)));
    setText(String(n));
    if (n !== value) onSave(n);
  };
  return (
    <span className="mt-1 flex items-center gap-2">
      <input className="input w-36" dir="ltr" inputMode="numeric" value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
      <span className="text-sm font-normal text-muted">{unit}</span>
    </span>
  );
}

/** Every automatic e-mail the doctor may receive: one switch each, and the options of an e-mail right under its switch. */
export function EmailCenter({ choices, daily, weekly, monthly, alerts }: { choices: Choice[]; daily: DailyDigest; weekly: WeeklyDigest; monthly: MonthlyReport; alerts: MailAlerts }) {
  const locale = useLocale();
  const { save, pending, view } = useSave();
  const [on, setOn] = useState<Record<string, boolean>>(Object.fromEntries(choices.map((c) => [c.key, c.on])));
  const saved = L(locale, "تم الحفظ", "Saved");
  const flip = (key: string, x: boolean) => { setOn((o) => ({ ...o, [key]: x })); save(() => S.setEmailPrefAction(key, x), undefined, saved); };
  const setDaily = (patch: Partial<DailyDigest>) => save(() => S.saveDailyDigestAction({ ...daily, ...patch }), undefined, saved);
  const setWeekly = (patch: Partial<WeeklyDigest>) => save(() => S.saveWeeklyDigestAction({ ...weekly, ...patch }), undefined, saved);
  const setMonthly = (patch: Partial<MonthlyReport>) => save(() => S.saveMonthlyReportAction({ ...monthly, ...patch }), undefined, saved);
  const setAlerts = (patch: Partial<MailAlerts>) => save(() => S.saveMailAlertsAction({ ...alerts, ...patch }), undefined, saved);
  // the weekly summary and the monthly report also have a clinic-wide switch; here both read as one
  const isOn = (key: string) => !!on[key] && (key === "weekly_digest" ? weekly.enabled : key === "monthly_report" ? monthly.enabled : true);
  const weeklyOn = isOn("weekly_digest");
  const when = `${L(locale, WEEKDAYS[weekly.day][0], WEEKDAYS[weekly.day][1])} ${hourLabel(weekly.hour, locale)}`;

  const options = (key: string) => {
    if (key === "morning_digest") return (
      <>
        <Field label={L(locale, "ساعة الإرسال (بتوقيت القاهرة)", "Hour (Cairo time)")}>
          <select className="input mt-1" value={daily.hour} disabled={pending} onChange={(e) => setDaily({ hour: Number(e.target.value) })}>
            {Array.from({ length: 11 }, (_, i) => i + 4).map((h) => <option key={h} value={h}>{hourLabel(h, locale)}</option>)}
          </select>
        </Field>
        <fieldset>
          <legend className="text-sm font-semibold">{L(locale, "بأي شكل يصل؟", "In what form")}</legend>
          <div className="mt-1 space-y-1">
            <Check checked={daily.wholeDay} disabled={pending || (daily.wholeDay && !daily.perPeriod)} onChange={(x) => setDaily({ wholeDay: x })}
              title={L(locale, "رسالة واحدة عن اليوم كله", "One e-mail for the whole day")} hint={L(locale, "في الساعة المختارة: كل فترات اليوم ومرضاها، وما سُجّل أمس من خصومات ومجاملات ومبالغ مرتجعة.", "At the chosen hour: all of the day's periods and their patients, and yesterday's discounts, courtesy visits and money returned.")} />
            <Check checked={daily.perPeriod} disabled={pending || (daily.perPeriod && !daily.wholeDay)} onChange={(x) => setDaily({ perPeriod: x })}
              title={L(locale, "رسالة قبل كل فترة", "An e-mail before each period")} hint={L(locale, "مرضى تلك الفترة وحدها بآخر ما وصلت إليه الحجوزات. لا تُرسَل لفترة بلا مرضى.", "That period's patients alone, with the latest bookings. Not sent for a period with no patients.")} />
          </div>
          <p className="mt-1 text-xs text-muted">{L(locale, "يمكن اختيار الاثنين معًا. لإيقاف الاثنين أوقف «الملخص اليومي» نفسه.", "You may choose both. To stop both, switch the daily summary itself off.")}</p>
        </fieldset>
        {daily.perPeriod && (
          <Field label={L(locale, "تصل رسالة الفترة قبل بدايتها بـ", "The period's e-mail arrives before it starts by")} hint={L(locale, "تُرسَل الرسائل على رأس كل ساعة، فقد تصل قبل الموعد المختار بدقائق أو بعده بقليل.", "E-mails go out on the hour, so it may arrive a little before or after the time chosen.")}>
            <select className="input mt-1" value={daily.leadHours} disabled={pending} onChange={(e) => setDaily({ leadHours: Number(e.target.value) })}>
              {[1, 2, 3, 4].map((h) => <option key={h} value={h}>{L(locale, h === 1 ? "ساعة واحدة" : h === 2 ? "ساعتين" : `${h} ساعات`, h === 1 ? "1 hour" : `${h} hours`)}</option>)}
            </select>
          </Field>
        )}
      </>
    );
    if (key === "weekly_digest") return (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={L(locale, "يوم الإرسال", "Day")}>
            <select className="input mt-1" value={weekly.day} disabled={pending} onChange={(e) => setWeekly({ day: Number(e.target.value) })}>
              {WEEKDAYS.map(([ar, en], i) => <option key={i} value={i}>{L(locale, ar, en)}</option>)}
            </select>
          </Field>
          <Field label={L(locale, "الساعة (بتوقيت القاهرة)", "Hour (Cairo time)")}>
            <select className="input mt-1" value={weekly.hour} disabled={pending} onChange={(e) => setWeekly({ hour: Number(e.target.value) })}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h, locale)}</option>)}
            </select>
          </Field>
        </div>
        <fieldset>
          <legend className="text-sm font-semibold">{L(locale, "ماذا يحتوي؟", "What it holds")}</legend>
          <div className="mt-1 space-y-1">
            {DIGEST_PARTS.map(([part, ar, en, hintAr, hintEn]) => (
              <Check key={part} checked={weekly.sections[part] ?? true} disabled={pending} onChange={(x) => setWeekly({ sections: { ...weekly.sections, [part]: x } })} title={L(locale, ar, en)} hint={L(locale, hintAr, hintEn)} />
            ))}
          </div>
        </fieldset>
        <p className="text-xs text-muted">{L(locale, "يغطي الأيام السبعة السابقة ليوم الإرسال، ولا يُرسَل عن أسبوع خالٍ تمامًا.", "It covers the seven days before the day it is sent, and is not sent for a week with nothing in it.")}</p>
      </>
    );
    if (key === "monthly_report") return (
      <fieldset>
        <legend className="text-sm font-semibold">{L(locale, "متى يصل؟", "When it arrives")}</legend>
        <div className="mt-1 space-y-1">
          {([
            ["month_start", "أول كل شهر، في رسالة مستقلة", "On the 1st of each month, as its own e-mail", "الشهر الماضي كاملًا: عدد المرضى والعادي والمستعجل، والإيرادات والمرتبات والمصاريف وصافي الربح، وكم زاد كلٌّ منها أو نقص عن الشهر الذي قبله.", "The whole of last month: patients, regular and urgent, income, salaries, expenses and net profit, and how much each rose or fell against the month before."],
            ["with_weekly", "مع الملخص الأسبوعي", "With the weekly summary", "كل ملخص أسبوعي يحمل معه أرقام آخر أربعة أسابيع مجموعة ومقارنتها بالأربعة التي قبلها، ولا تصل رسالة أول الشهر. صافي الربح بعد المرتبات والمصاريف يبقى في صفحة «الأرباح» لأنه يُحسب بالشهر الميلادي.", "Each weekly summary also carries the last four weeks added up, compared with the four before, and no e-mail comes on the 1st. Net profit after salaries and expenses stays on the Profit page, as it is worked out by calendar month."],
          ] as const).map(([mode, ar, en, hintAr, hintEn]) => (
            <label key={mode} className={cn("flex items-start gap-2 rounded-xl px-1 py-1.5 text-sm", mode === "with_weekly" && !weeklyOn && "opacity-60")}>
              <input type="radio" name="monthly-mode" className="mt-1 h-4 w-4 accent-crimson" checked={monthly.mode === mode} disabled={pending || (mode === "with_weekly" && !weeklyOn)} onChange={() => setMonthly({ mode })} />
              <span><span className="font-semibold">{L(locale, ar, en)}</span><span className="block text-xs text-muted">{L(locale, hintAr, hintEn)}</span></span>
            </label>
          ))}
        </div>
        {monthly.mode === "with_weekly" && !weeklyOn && <p className="mt-1 text-xs text-warn">{L(locale, "الملخص الأسبوعي متوقف الآن، فسيصل التقرير أول كل شهر إلى أن تعيد تشغيله.", "The weekly summary is off, so the report arrives on the 1st until you turn it back on.")}</p>}
      </fieldset>
    );
    if (key === "income_low") return (
      <Field label={L(locale, "نبّهني إذا قلّ صافي دخل الأسبوع عن", "Tell me when the week's net income is below")}
        hint={alerts.incomeFloorWeekly > 0
          ? L(locale, `يُحسب كل ${when} عن الأيام السبعة السابقة: المدفوعات المستلمة ناقص المبالغ المرتجعة.`, `Worked out every ${when} for the seven days before: payments received minus money returned.`)
          : L(locale, "اكتب مبلغًا أكبر من صفر ليعمل التنبيه.", "Enter an amount above zero for the alert to work.")}>
        <NumberBox value={alerts.incomeFloorWeekly} min={0} max={10_000_000} disabled={pending} unit={L(locale, "جنيه", "EGP")} onSave={(n) => setAlerts({ incomeFloorWeekly: n })} />
      </Field>
    );
    if (key === "period_quiet") return (
      <Field label={L(locale, "نبّهني إذا كان عدد المرضى المؤكدين في الفترة أقل من", "Tell me when a period has fewer confirmed patients than")}
        hint={L(locale, "يُفحص كل ساعة للفترات التي تبدأ خلال يوم، ويصلك عن كل فترة مرة واحدة.", "Checked every hour for periods starting within a day; each period is reported once.")}>
        <select className="input mt-1" value={alerts.quietBelow} disabled={pending} onChange={(e) => setAlerts({ quietBelow: Number(e.target.value) })}>
          {few(alerts.quietBelow).map((n) => <option key={n} value={n}>{L(locale, n === 1 ? "مريض واحد (أي فارغة تمامًا)" : n === 2 ? "مريضين" : n <= 10 ? `${n} مرضى` : `${n} مريضًا`, n === 1 ? "1 patient (that is, empty)" : `${n} patients`)}</option>)}
        </select>
      </Field>
    );
    if (key === "waitlist_demand") return (
      <Field label={L(locale, "نبّهني حين يصل عدد المنتظرين في فترة واحدة إلى", "Tell me when the people waiting for one period reach")}>
        <select className="input mt-1" value={alerts.waitlistAtLeast} disabled={pending} onChange={(e) => setAlerts({ waitlistAtLeast: Number(e.target.value) })}>
          {few(alerts.waitlistAtLeast).map((n) => <option key={n} value={n}>{L(locale, n === 1 ? "شخص واحد" : n === 2 ? "شخصين" : n <= 10 ? `${n} أشخاص` : `${n} شخصًا`, n === 1 ? "1 person" : `${n} people`)}</option>)}
        </select>
      </Field>
    );
    return null;
  };

  return (
    <div className="space-y-4">
      {view}
      {GROUPS.map(([group, ar, en, noteAr, noteEn]) => {
        const mine = choices.filter((c) => c.group === group);
        if (!mine.length) return null;
        return (
          <section key={group} className="card space-y-3 p-4 sm:p-5">
            <div>
              <h2 className="text-lg font-bold">{L(locale, ar, en)}</h2>
              <p className="text-sm text-muted">{L(locale, noteAr, noteEn)}</p>
            </div>
            {mine.map((c) => {
              const active = isOn(c.key), extra = active ? options(c.key) : null;
              return (
                <div key={c.key} className="space-y-3">
                  <Toggle label={c.label} hint={c.hint} checked={active} disabled={pending} onChange={(x) => flip(c.key, x)} />
                  {c.key === "lapsed_patients" && (
                    <div className="ms-3 space-y-3 border-s-2 border-line ps-4">
                      <Field label={L(locale, "يُعدّ المريض منقطعًا إذا مرّ على آخر زيارة له", "A patient counts as having stopped coming once their last visit was")}
                        hint={L(locale, "هذه المدة نفسها تُستخدم في صفحة «مرضى لم يعودوا»، سواء كانت الرسالة تعمل أم لا.", "The same length is used on the page of patients who did not come back, whether this e-mail is on or off.")}>
                        <select className="input mt-1" value={alerts.lapsedMonths} disabled={pending} onChange={(e) => setAlerts({ lapsedMonths: Number(e.target.value) })}>
                          {[1, 2, 3, 4, 5, 6, 9, 12, 18, 24].concat([1, 2, 3, 4, 5, 6, 9, 12, 18, 24].includes(alerts.lapsedMonths) ? [] : [alerts.lapsedMonths]).sort((a, b) => a - b).map((m) => (
                            <option key={m} value={m}>{L(locale, m === 1 ? "شهر واحد" : m === 2 ? "شهران" : m <= 10 ? `${m} أشهر` : `${m} شهرًا`, m === 1 ? "1 month" : `${m} months`)}</option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  )}
                  {extra && <div className="ms-3 space-y-3 border-s-2 border-line ps-4">{extra}</div>}
                </div>
              );
            })}
          </section>
        );
      })}
      <p className="text-xs text-muted">{L(locale, "رموز الدخول ورسائل الأمان (تغيير كلمة المرور أو البريد) تصل دائمًا ولا يمكن إيقافها. بقية أفراد الفريق يختار كلٌّ منهم رسائله من صفحة «حسابي».", "Sign-in codes and security messages (password or e-mail changes) always arrive and cannot be switched off. Each other team member chooses their own e-mails on My account.")}</p>
    </div>
  );
}

type StaffRow = { id: string; name: string; email: string; role: string; kinds: { key: string; allowed: boolean; on: boolean }[] };
/** The doctor chooses, person by person, which of these e-mails each team member may switch on for themself. */
export function StaffEmailAccess({ staff, kinds }: { staff: StaffRow[]; kinds: { key: string; group: string; label: string }[] }) {
  const locale = useLocale();
  const { save, pending, view } = useSave();
  const [allowed, setAllowed] = useState<Record<string, boolean>>(Object.fromEntries(staff.flatMap((p) => p.kinds.map((k) => [`${p.id}:${k.key}`, k.allowed]))));
  const flip = (userId: string, key: string, x: boolean) => { setAllowed((a) => ({ ...a, [`${userId}:${key}`]: x })); save(() => S.setEmailAccessAction(userId, key, x), undefined, L(locale, "تم الحفظ", "Saved")); };
  return (
    <section className="card space-y-3 p-4 sm:p-5">
      <div>
        <h2 className="text-lg font-bold">{L(locale, "رسائل يمكن للفريق تشغيلها", "E-mails the team may switch on")}</h2>
        <p className="text-sm text-muted">{L(locale, "اختر لكل شخص الرسائل التي تسمح له باستقبالها. ما تسمح به يظهر له في صفحة «حسابي» مقفولًا، وهو يشغّله إن أراد. مواعيد التقارير وحدود التنبيهات تبقى كما اخترتها أنت في الأعلى.", "Choose for each person the e-mails you allow them to receive. What you allow appears on their My account page switched off, and they switch it on if they wish. Report times and alert limits stay as you set them above.")}</p>
      </div>
      {view}
      {staff.length === 0 && <p className="text-sm text-muted">{L(locale, "لا يوجد أحد غيرك في الفريق الآن.", "There is nobody else on the team right now.")}</p>}
      {staff.map((p) => {
        const count = p.kinds.filter((k) => allowed[`${p.id}:${k.key}`]).length;
        const using = p.kinds.filter((k) => allowed[`${p.id}:${k.key}`] && k.on).length;
        return (
          <details key={p.id} className="group rounded-2xl bg-paper p-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
              <span>
                <span className="block font-semibold">{p.name} <span className="text-sm font-normal text-muted">· {p.role}</span></span>
                <span className="block text-xs text-muted">{count === 0
                  ? L(locale, "لم تسمح له بأي رسالة إضافية", "No extra e-mails allowed")
                  : L(locale, `مسموح له بـ ${count} · شغّل منها ${using}`, `${count} allowed · ${using} switched on`)}</span>
              </span>
              <span className="text-sm font-semibold text-crimson"><span className="group-open:hidden">{L(locale, "اختيار الرسائل", "Choose e-mails")}</span><span className="hidden group-open:inline">{L(locale, "إغلاق", "Close")}</span></span>
            </summary>
            <div className="mt-3 space-y-3">
              {GROUPS.map(([group, ar, en]) => {
                const mine = p.kinds.filter((k) => kinds.find((x) => x.key === k.key)?.group === group);
                if (!mine.length) return null;
                return (
                  <fieldset key={group}>
                    <legend className="text-sm font-bold">{L(locale, ar, en)}</legend>
                    <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
                      {mine.map((k) => (
                        <Check key={k.key} checked={!!allowed[`${p.id}:${k.key}`]} disabled={pending} onChange={(x) => flip(p.id, k.key, x)}
                          title={kinds.find((x) => x.key === k.key)?.label ?? k.key} hint={allowed[`${p.id}:${k.key}`] && k.on ? L(locale, "شغّلها", "Switched on") : undefined} />
                      ))}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </details>
        );
      })}
      <p className="text-xs text-muted">{L(locale, "تنبيه: التقارير الدورية وتنبيه الدخل تحمل أرقام الدخل والربح، فاسمح بها لمن تريد أن يراها فقط. «النسخة الاحتياطية الأسبوعية» تبقى لك وحدك لأنها نسخة كاملة من بيانات العيادة. الرسائل التي تخص عمل الشخص اليومي تصله من الأصل ولا تظهر هنا.", "Note: the regular reports and the income alert carry income and profit figures, so allow them only to those who should see them. The weekly backup stays yours alone, as it is a full copy of the clinic's data. E-mails that belong to a person's daily work reach them anyway and are not listed here.")}</p>
    </section>
  );
}
