"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { useRun, ActionButton } from "./kit";
import * as S from "@/app/actions/staff";
import { L, cn } from "@/lib/l";

const DAYS: [string, string][] = [["الأحد", "Sun"], ["الإثنين", "Mon"], ["الثلاثاء", "Tue"], ["الأربعاء", "Wed"], ["الخميس", "Thu"], ["الجمعة", "Fri"], ["السبت", "Sat"]];

export function TemplateRow({ t }: { t: { id: string; weekday: number; startTime: string; endTime: string; capacityRegular: number; capacityUrgent: number; defaultMeetingLink: string | null; active: boolean } }) {
  const locale = useLocale(); const [f, setF] = useState({ ...t, defaultMeetingLink: t.defaultMeetingLink ?? "" });
  const { run, pending, view, ok } = useRun();
  return (
    <div className="space-y-2 rounded-lg bg-paper p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        <span className="self-center font-semibold">{DAYS[t.weekday][locale === "en" ? 1 : 0]}</span>
        <input type="time" className="input" value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} aria-label="start" />
        <input type="time" className="input" value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} aria-label="end" />
        <label className="text-xs">{L(locale, "عادي", "Regular")}<input type="number" min={0} className="input" value={f.capacityRegular} onChange={(e) => setF({ ...f, capacityRegular: Number(e.target.value) })} /></label>
        <label className="text-xs">{L(locale, "مستعجل", "Urgent")}<input type="number" min={0} className="input" value={f.capacityUrgent} onChange={(e) => setF({ ...f, capacityUrgent: Number(e.target.value) })} /></label>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" className="accent-[#a32035]" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />{L(locale, "مفعّلة", "Active")}</label>
      </div>
      <input className="input" dir="ltr" placeholder={L(locale, "رابط زووم الافتراضي (للأونلاين، اختياري)", "Default Zoom link (online, optional)")} value={f.defaultMeetingLink} onChange={(e) => setF({ ...f, defaultMeetingLink: e.target.value })} />
      {view}{ok && <p className="text-xs text-ok">{L(locale, "تم الحفظ. السعة الأقل من عدد الحجوزات الحالية مسموحة وتبقى الحجوزات كما هي.", "Saved. A capacity below current bookings is allowed; existing bookings stay.")}</p>}
      <div className="flex gap-2">
        <button className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => S.updateTemplateAction(t.id, { ...f, defaultMeetingLink: f.defaultMeetingLink || null }))}>{L(locale, "حفظ", "Save")}</button>
        <ActionButton action={() => S.deleteTemplateAction(t.id)} confirmText={L(locale, "حذف هذه الفترة الأسبوعية؟", "Remove this weekly period?")}>{L(locale, "حذف", "Remove")}</ActionButton>
      </div>
    </div>
  );
}

export function AddTemplate({ branchId }: { branchId: string }) {
  const locale = useLocale(); const [f, setF] = useState({ weekday: 6, startTime: "13:00", endTime: "15:00", capacityRegular: 13, capacityUrgent: 2 });
  const { run, pending, view } = useRun();
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
      <select className="input" value={f.weekday} onChange={(e) => setF({ ...f, weekday: Number(e.target.value) })}>{DAYS.map((d, i) => <option key={i} value={i}>{d[locale === "en" ? 1 : 0]}</option>)}</select>
      <input type="time" className="input" value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} />
      <input type="time" className="input" value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} />
      <input type="number" className="input" value={f.capacityRegular} onChange={(e) => setF({ ...f, capacityRegular: Number(e.target.value) })} aria-label="regular" />
      <input type="number" className="input" value={f.capacityUrgent} onChange={(e) => setF({ ...f, capacityUrgent: Number(e.target.value) })} aria-label="urgent" />
      <button className="btn btn-secondary" disabled={pending} onClick={() => run(() => S.addTemplateAction({ branchId, ...f }))}>+ {L(locale, "إضافة", "Add")}</button>
      <div className="col-span-full">{view}</div>
    </div>
  );
}

export function ExceptionForms({ branchId }: { branchId: string }) {
  const locale = useLocale();
  const [c, setC] = useState({ date: "", reason: "" });
  const [x, setX] = useState({ date: "", startTime: "13:00", endTime: "15:00", capacityRegular: 13, capacityUrgent: 2 });
  const a = useRun(); const b = useRun();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-2">
        <p className="label">{L(locale, "إغلاق يوم", "Close a date")}</p>
        <div className="flex gap-2"><input type="date" className="input" value={c.date} onChange={(e) => setC({ ...c, date: e.target.value })} /><input className="input" placeholder={L(locale, "السبب", "Reason")} value={c.reason} onChange={(e) => setC({ ...c, reason: e.target.value })} /></div>
        {a.view}
        <button className="btn btn-secondary btn-sm" disabled={a.pending || !c.date} onClick={() => a.run(() => S.closeDateAction({ branchId, ...c }))}>{L(locale, "إغلاق اليوم", "Close date")}</button>
        <p className="text-xs text-muted">{L(locale, "إذا كان اليوم فيه حجوزات ستظهر قائمتها، ويجب نقل أو إلغاء كل حجز أولًا.", "If the date has bookings they are listed and each must be moved or cancelled first.")}</p>
      </div>
      <div className="space-y-2">
        <p className="label">{L(locale, "فترة استثنائية ليوم واحد", "One-off period")}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <input type="date" className="input col-span-2 sm:col-span-1" value={x.date} onChange={(e) => setX({ ...x, date: e.target.value })} />
          <input type="time" className="input" value={x.startTime} onChange={(e) => setX({ ...x, startTime: e.target.value })} />
          <input type="time" className="input" value={x.endTime} onChange={(e) => setX({ ...x, endTime: e.target.value })} />
          <input type="number" className="input" value={x.capacityRegular} onChange={(e) => setX({ ...x, capacityRegular: Number(e.target.value) })} aria-label="regular" />
          <input type="number" className="input" value={x.capacityUrgent} onChange={(e) => setX({ ...x, capacityUrgent: Number(e.target.value) })} aria-label="urgent" />
        </div>
        {b.view}
        <button className="btn btn-secondary btn-sm" disabled={b.pending || !x.date} onClick={() => b.run(() => S.extraPeriodAction({ branchId, ...x }))}>{L(locale, "إضافة الفترة", "Add period")}</button>
      </div>
    </div>
  );
}

export function CapacityOverride({ sessionId, r, u }: { sessionId: string; r: number; u: number }) {
  const [f, setF] = useState({ r, u }); const { run, pending, view, ok } = useRun(); const locale = useLocale();
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input type="number" className="input w-16 py-1" value={f.r} onChange={(e) => setF({ ...f, r: Number(e.target.value) })} aria-label="regular" />
      <input type="number" className="input w-16 py-1" value={f.u} onChange={(e) => setF({ ...f, u: Number(e.target.value) })} aria-label="urgent" />
      <button className="btn btn-ghost btn-sm" disabled={pending} onClick={() => run(() => S.capacityOverrideAction(sessionId, f.r, f.u))}>{ok ? "✓" : L(locale, "حفظ", "Save")}</button>{view}
    </span>
  );
}

export function BranchForm({ b }: { b: { id: string | null; slug: string; nameAr: string; nameEn: string; addressAr: string; addressEn: string; landmarksAr: string; landmarksEn: string; mapUrl: string | null; isOnline: boolean; active: boolean; sort: number } }) {
  const locale = useLocale(); const [f, setF] = useState({ ...b, mapUrl: b.mapUrl ?? "" }); const { run, pending, view, ok } = useRun();
  const inp = (k: keyof typeof f, label: string, dir?: string) => <label className="text-xs">{label}<input className="input" dir={dir} value={String(f[k] ?? "")} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {inp("nameAr", "الاسم بالعربية")}{inp("nameEn", "Name (English)", "ltr")}{inp("addressAr", "العنوان")}{inp("addressEn", "Address", "ltr")}
      {inp("landmarksAr", "علامات مميزة")}{inp("landmarksEn", "Landmarks", "ltr")}{inp("mapUrl", L(locale, "رابط الخريطة", "Map link"), "ltr")}{inp("slug", "slug", "ltr")}
      <div className="flex items-center gap-4 text-sm">
        <label className="flex items-center gap-1"><input type="checkbox" className="accent-[#a32035]" checked={f.isOnline} onChange={(e) => setF({ ...f, isOnline: e.target.checked })} />{L(locale, "أونلاين", "Online")}</label>
        <label className="flex items-center gap-1"><input type="checkbox" className="accent-[#a32035]" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />{L(locale, "مفعّل", "Active")}</label>
      </div>
      <div className="sm:col-span-2">{view}{ok && <p className="text-xs text-ok">✓</p>}</div>
      <button className="btn btn-primary btn-sm justify-self-start" disabled={pending} onClick={() => run(() => S.saveBranchAction(b.id, { ...f, sort: Number(f.sort) || 0, mapUrl: f.mapUrl || null }))}>{L(locale, "حفظ الفرع", "Save branch")}</button>
    </div>
  );
}

export function PriceForm({ branchId, visitType, price, offered }: { branchId: string; visitType: string; price: number; offered: boolean }) {
  const locale = useLocale(); const [p, setP] = useState(price); const [o, setO] = useState(offered); const { run, pending, view, ok } = useRun();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-20 text-sm">{visitType === "urgent" ? L(locale, "مستعجل", "Urgent") : L(locale, "عادي", "Regular")}</span>
      <input type="number" min={0} className="input w-32" value={p} onChange={(e) => setP(Number(e.target.value))} aria-label="price" />
      <label className="flex items-center gap-1 text-sm"><input type="checkbox" className="accent-[#a32035]" checked={o} onChange={(e) => setO(e.target.checked)} />{L(locale, "متاح", "Offered")}</label>
      <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => run(() => S.savePriceAction(branchId, visitType, p, o))}>{ok ? "✓" : L(locale, "حفظ", "Save")}</button>{view}
    </div>
  );
}

export function MethodToggle({ m, configured }: { m: { key: string; nameAr: string; nameEn: string; enabled: boolean; instant: boolean; channel: string; instructionsAr: string | null; instructionsEn: string | null }; configured: boolean }) {
  const locale = useLocale(); const [on, setOn] = useState(m.enabled); const [ia, setIa] = useState(m.instructionsAr ?? ""); const [ie, setIe] = useState(m.instructionsEn ?? "");
  const { run, pending, view } = useRun();
  return (
    <div className="rounded-lg bg-paper p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span><b>{locale === "en" ? m.nameEn : m.nameAr}</b> <span className="text-xs text-muted">({m.channel}{m.channel === "gateway" && !configured ? `, ${L(locale, "لا يوجد Integration ID", "no integration ID")}` : ""})</span></span>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-[#a32035]" checked={on} disabled={pending} onChange={(e) => {
          const v = e.target.checked;
          if (v && !m.instant && !confirm(L(locale, "هذه الطريقة غير فورية: سيبقى مكان المريض محجوزًا حتى انتهاء مرجع الدفع (بحد أقصى وقت إغلاق الحجز). متابعة؟", "This method is not instant: the seat stays held until the payment reference expires (capped at booking close). Continue?"))) return;
          setOn(v); run(() => S.saveMethodAction(m.key, { enabled: v, instructionsAr: ia || null, instructionsEn: ie || null }));
        }} />{on ? L(locale, "مفعّل", "On") : L(locale, "متوقف", "Off")}</label>
      </div>
      {m.key === "international_transfer" && (
        <div className="mt-2 grid gap-2">
          <textarea className="input" value={ia} onChange={(e) => setIa(e.target.value)} placeholder="تعليمات التحويل" />
          <textarea className="input" dir="ltr" value={ie} onChange={(e) => setIe(e.target.value)} placeholder="Transfer instructions" />
          <button className="btn btn-secondary btn-sm justify-self-start" onClick={() => run(() => S.saveMethodAction(m.key, { enabled: on, instructionsAr: ia || null, instructionsEn: ie || null }))}>{L(locale, "حفظ التعليمات", "Save instructions")}</button>
        </div>
      )}
      {view}
    </div>
  );
}

type Policy = { holdOnlineMin: number; holdTransferMin: number; bookingWindowDays: number; closeBeforeMin: number; rescheduleCutoffHours: number; maxReschedules: number; cancelCutoffHours: number; refundPercent: number; refundDifference: boolean; maxUnpaidHolds: number };
export function PolicyForm({ p }: { p: Policy }) {
  const locale = useLocale(); const [f, setF] = useState(p); const { run, pending, view, ok } = useRun();
  const rows: [keyof Policy, string, string][] = [
    ["holdOnlineMin", "مدة حجز المكان أثناء الدفع أونلاين (دقائق)", "Seat hold while paying online (minutes)"],
    ["holdTransferMin", "مدة حجز المكان أثناء انتظار التحويل (دقائق داخل مواعيد التواصل)", "Seat hold while waiting for a transfer (minutes inside contact hours)"],
    ["bookingWindowDays", "أقصى مدة للحجز مقدمًا (أيام)", "How far ahead patients can book (days)"],
    ["closeBeforeMin", "غلق الحجز الأونلاين قبل بداية الفترة (دقائق)", "Online booking closes before the period (minutes)"],
    ["rescheduleCutoffHours", "يمكن للمريض تغيير الموعد حتى (ساعات قبل الفترة)", "Patient can reschedule until (hours before)"],
    ["maxReschedules", "أقصى عدد مرات لتغيير الموعد", "Maximum reschedules per booking"],
    ["cancelCutoffHours", "يمكن للمريض الإلغاء حتى (ساعات قبل الفترة)", "Patient can cancel until (hours before)"],
    ["refundPercent", "نسبة الاسترداد عند الإلغاء في الوقت (%)", "Refund when cancelled in time (%)"],
    ["maxUnpaidHolds", "عدد الحجوزات غير المدفوعة المسموح بها لكل حساب", "Unpaid holds allowed per account"],
  ];
  return (
    <div className="space-y-2">
      {rows.map(([k, ar, en]) => (
        <label key={k} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{locale === "en" ? en : ar}</span>
          <input type="number" min={0} className="input w-28" value={f[k] as number} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} /></label>
      ))}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[#a32035]" checked={f.refundDifference} onChange={(e) => setF({ ...f, refundDifference: e.target.checked })} />{L(locale, "استرداد الفرق عند النقل لموعد أرخص", "Refund the difference when moving to a cheaper slot")}</label>
      {view}{ok && <p className="text-xs text-ok">✓</p>}
      <button className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => S.savePolicyAction(f))}>{L(locale, "حفظ السياسات", "Save policies")}</button>
    </div>
  );
}

export function ContactForm({ c, t, ident }: { c: { numbers: string[]; open: string; close: string; helpline: string; email: string }; t: { number: string; accountName: string } | null; ident: { nameAr: string; nameEn: string; doctorAr: string; doctorEn: string; facebook: string; facebook2: string; instagram: string; youtube: string; tiktok: string } | null }) {
  const locale = useLocale(); const [f, setF] = useState({ ...c, numbersText: c.numbers.join("\n") }); const [tr, setTr] = useState(t); const [id, setId] = useState(ident);
  const a = useRun(); const b = useRun(); const d = useRun();
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <label className="text-sm">{L(locale, "أرقام الحجز (رقم في كل سطر، كلها واتساب)", "Booking numbers (one per line, all WhatsApp)")}<textarea dir="ltr" className="input" value={f.numbersText} onChange={(e) => setF({ ...f, numbersText: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-2"><label className="text-sm">{L(locale, "من", "From")}<input type="time" className="input" value={f.open} onChange={(e) => setF({ ...f, open: e.target.value })} /></label><label className="text-sm">{L(locale, "إلى", "To")}<input type="time" className="input" value={f.close} onChange={(e) => setF({ ...f, close: e.target.value })} /></label></div>
        <label className="text-sm">{L(locale, "خط دعم الصحة النفسية (يظهر في تنبيه الطوارئ)", "Mental-health helpline (shown in the emergency notice)")}<input className="input" dir="ltr" value={f.helpline} onChange={(e) => setF({ ...f, helpline: e.target.value })} /></label>
        {a.view}{a.ok && <p className="text-xs text-ok">✓</p>}
        <button className="btn btn-primary btn-sm" disabled={a.pending} onClick={() => a.run(() => S.saveContactAction({ numbers: f.numbersText.split(/\s+/).filter(Boolean), open: f.open, close: f.close, helpline: f.helpline, email: f.email }))}>{L(locale, "حفظ بيانات التواصل", "Save contact")}</button>
      </div>
      {tr && (
        <div className="space-y-2">
          <p className="label">{L(locale, "حساب التحويل اليدوي (إنستاباي / فودافون كاش)", "Manual transfer account (InstaPay / Vodafone Cash)")}</p>
          <div className="grid grid-cols-2 gap-2"><input className="input" dir="ltr" value={tr.number} onChange={(e) => setTr({ ...tr, number: e.target.value })} /><input className="input" value={tr.accountName} onChange={(e) => setTr({ ...tr, accountName: e.target.value })} /></div>
          {b.view}{b.ok && <p className="text-xs text-ok">✓</p>}
          <button className="btn btn-secondary btn-sm" disabled={b.pending} onClick={() => b.run(() => S.saveTransferAction(tr))}>{L(locale, "حفظ", "Save")}</button>
        </div>
      )}
      {id && (
        <div className="space-y-2">
          <p className="label">{L(locale, "الهوية", "Identity")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <input className="input" value={id.nameAr} onChange={(e) => setId({ ...id, nameAr: e.target.value })} /><input className="input" dir="ltr" value={id.nameEn} onChange={(e) => setId({ ...id, nameEn: e.target.value })} />
            <input className="input" value={id.doctorAr} onChange={(e) => setId({ ...id, doctorAr: e.target.value })} /><input className="input" dir="ltr" value={id.doctorEn} onChange={(e) => setId({ ...id, doctorEn: e.target.value })} />
            <input className="input sm:col-span-2" dir="ltr" placeholder="facebook" value={id.facebook} onChange={(e) => setId({ ...id, facebook: e.target.value })} /><input className="input sm:col-span-2" dir="ltr" placeholder="facebook2" value={id.facebook2} onChange={(e) => setId({ ...id, facebook2: e.target.value })} /><input className="input sm:col-span-2" dir="ltr" placeholder="instagram" value={id.instagram} onChange={(e) => setId({ ...id, instagram: e.target.value })} /><input className="input sm:col-span-2" dir="ltr" placeholder="youtube" value={id.youtube} onChange={(e) => setId({ ...id, youtube: e.target.value })} /><input className="input sm:col-span-2" dir="ltr" placeholder="tiktok" value={id.tiktok} onChange={(e) => setId({ ...id, tiktok: e.target.value })} />
          </div>
          {d.view}{d.ok && <p className="text-xs text-ok">✓</p>}
          <button className="btn btn-secondary btn-sm" disabled={d.pending} onClick={() => d.run(() => S.saveIdentityAction(id))}>{L(locale, "حفظ", "Save")}</button>
        </div>
      )}
    </div>
  );
}

export function ContentEditor({ k, label, ar, en }: { k: string; label: string; ar: string; en: string }) {
  const locale = useLocale(); const [a, setA] = useState(ar); const [e, setE] = useState(en); const { run, pending, view, ok } = useRun();
  return (
    <details className="card p-4">
      <summary className="cursor-pointer font-semibold">{label}</summary>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <label className="text-sm">العربية<textarea className="input min-h-64" value={a} onChange={(x) => setA(x.target.value)} /></label>
        <label className="text-sm">English<textarea dir="ltr" className="input min-h-64" value={e} onChange={(x) => setE(x.target.value)} /></label>
      </div>
      <p className="mt-2 text-xs text-muted">{L(locale, "التنسيق: سطر فارغ = فقرة جديدة، «## » = عنوان، «- » = نقطة.", "Format: blank line = new paragraph, “## ” = heading, “- ” = bullet.")}</p>
      {view}{ok && <p className="text-xs text-ok">✓</p>}
      <button className="btn btn-primary btn-sm mt-2" disabled={pending} onClick={() => run(() => S.saveContentAction(k, a, e))}>{L(locale, "حفظ ونشر", "Save and publish")}</button>
    </details>
  );
}

export function PermissionSwitch({ roleId, perm, on, disabled }: { roleId: string; perm: string; on: boolean; disabled?: boolean }) {
  const [v, setV] = useState(on); const { run, pending } = useRun();
  return <input type="checkbox" className="h-5 w-5 accent-[#a32035]" checked={v} disabled={disabled || pending} aria-label={perm} onChange={(e) => { setV(e.target.checked); run(() => S.setRolePermAction(roleId, perm, e.target.checked)); }} />;
}

export function OverrideSelect({ userId, perm, value }: { userId: string; perm: string; value: "grant" | "revoke" | "inherit" }) {
  const locale = useLocale(); const [v, setV] = useState(value); const { run, pending } = useRun();
  return (
    <select className={cn("input w-auto py-1 text-xs", v === "grant" && "border-ok text-ok", v === "revoke" && "border-err text-err")} value={v} disabled={pending} aria-label={perm}
      onChange={(e) => { const m = e.target.value as typeof v; setV(m); run(() => S.setOverrideAction(userId, perm, m)); }}>
      <option value="inherit">{L(locale, "حسب الدور", "From role")}</option><option value="grant">{L(locale, "مسموح", "Allowed")}</option><option value="revoke">{L(locale, "ممنوع", "Blocked")}</option>
    </select>
  );
}

export function StaffUserRow({ u, roles }: { u: { id: string; name: string; email: string; roleId: string | null; active: boolean; totp: boolean; mustChange: boolean }; roles: { id: string; name: string }[] }) {
  const locale = useLocale(); const [f, setF] = useState({ name: u.name, email: u.email, roleId: u.roleId ?? "" }); const { run, pending, view, ok } = useRun();
  const [temp, setTemp] = useState<string | null>(null);
  return (
    <div className="space-y-2 rounded-lg bg-paper p-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="name" />
        <input className="input" dir="ltr" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} aria-label="email" />
        <select className="input" value={f.roleId} onChange={(e) => setF({ ...f, roleId: e.target.value })}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
      </div>
      <p className="text-xs text-muted">{u.active ? L(locale, "نشط", "Active") : L(locale, "موقوف", "Deactivated")} · 2FA: {u.totp ? "✓" : "—"}{u.mustChange && ` · ${L(locale, "يجب تغيير كلمة المرور", "must change password")}`}</p>
      {view}{ok && !temp && <p className="text-xs text-ok">✓</p>}
      {temp && <p className="rounded bg-warn-soft p-2 text-sm text-warn">{L(locale, "كلمة مرور مؤقتة (أعطها للموظف، وسيُطلب منه تغييرها):", "Temporary password (give it to the staff member; they must change it):")} <b dir="ltr" className="font-mono">{temp}</b></p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => S.updateStaffAction(u.id, f))}>{L(locale, "حفظ", "Save")}</button>
        <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => run(() => S.updateStaffAction(u.id, { active: !u.active }))}>{u.active ? L(locale, "إيقاف", "Deactivate") : L(locale, "تفعيل", "Activate")}</button>
        <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => confirm(L(locale, "إعادة تعيين كلمة المرور؟", "Reset password?")) && run(() => S.resetStaffPasswordAction(u.id), (d) => setTemp((d as { temp: string }).temp))}>{L(locale, "إعادة تعيين كلمة المرور", "Reset password")}</button>
        {u.totp && <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => run(() => S.resetStaff2faAction(u.id))}>{L(locale, "إعادة ضبط 2FA", "Reset 2FA")}</button>}
      </div>
    </div>
  );
}

export function InviteForm({ roles }: { roles: { id: string; name: string }[] }) {
  const locale = useLocale(); const [f, setF] = useState({ name: "", email: "", roleId: roles[0]?.id ?? "" }); const [link, setLink] = useState<string | null>(null);
  const { run, pending, view, ok } = useRun();
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-4">
        <input className="input" placeholder={L(locale, "الاسم", "Name")} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input className="input" dir="ltr" placeholder="email@example.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <select className="input" value={f.roleId} onChange={(e) => setF({ ...f, roleId: e.target.value })}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        <button className="btn btn-primary" disabled={pending} onClick={() => run(() => S.inviteStaffAction(f), (d) => setLink((d as { link: string | null }).link))}>{L(locale, "إرسال دعوة", "Send invitation")}</button>
      </div>
      {view}{ok && <p className="text-sm text-ok">{L(locale, "تم إرسال الدعوة بالبريد.", "Invitation emailed.")}</p>}
      {link && <p className="break-all rounded bg-warn-soft p-2 text-xs text-warn" dir="ltr">{link}</p>}
    </div>
  );
}

export function NewRole() {
  const locale = useLocale(); const [a, setA] = useState(""); const [e, setE] = useState(""); const { run, pending, view } = useRun();
  return (
    <div className="flex flex-wrap gap-2">
      <input className="input w-48" placeholder="اسم الدور" value={a} onChange={(x) => setA(x.target.value)} />
      <input className="input w-48" dir="ltr" placeholder="Role name" value={e} onChange={(x) => setE(x.target.value)} />
      <button className="btn btn-secondary" disabled={pending || !a} onClick={() => run(() => S.createRoleAction(a, e))}>+ {L(locale, "دور جديد", "New role")}</button>{view}
    </div>
  );
}
