"use client";
import { sendUpload } from "@/lib/upload-client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { SlotPicker } from "./booking-actions";
import { DatePicker } from "./date-picker";
import { useRun } from "./kit";
import { findPatientsAction, manualBookingAction, staffUploadAction } from "@/app/actions/staff";
import { onlineQuoteAction } from "@/app/actions/booking";
import { sortedCountries } from "@/lib/countries";
import { Field, Alert } from "../ui/form";
import { L, cn, fileNo } from "@/lib/l";

/** Designed to take under a minute on a phone: slot → type → patient by phone → payment → save. */
export function ManualBooking({ branches, canOverride, canRecord, canCreatePatient, canCourtesy = false }: { branches: { id: string; name: string }[]; canOverride: boolean; canRecord: boolean; canCreatePatient: boolean; canCourtesy?: boolean }) {
  const locale = useLocale(); const router = useRouter();
  const countries = useMemo(() => sortedCountries(locale), [locale]);
  const [slot, setSlot] = useState<{ sessionId: string; visitType: "regular" | "urgent" | "emergency"; price: number; isOnline?: boolean } | null>(null);
  const [res, setRes] = useState<{ country: string; nationality: string }>({ country: "EG", nationality: "EG" });
  const [quote, setQuote] = useState<{ available: boolean; visitType?: "regular" | "urgent"; urgentOnly?: boolean; price?: number; soon?: boolean; soonDays?: number } | null>(null);
  const [q, setQ] = useState(""); const [found, setFound] = useState<{ id: string; fullName: string; age: number | null; phone: string; hasAccount: boolean; cameBefore: boolean; noShows: number; fileNo: number; upcoming: { id: string; code: string; date: string; start_time: string; name_ar: string; name_en: string; status: string }[] }[]>([]);
  const [followUp, setFollowUp] = useState(false);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [np, setNp] = useState({ fullName: "", age: "", phone: "" });
  const [method, setMethod] = useState(canRecord ? "instapay" : ""); const [courtesyFor, setCourtesyFor] = useState(""); const [amount, setAmount] = useState<number | null>(null); const [ref, setRef] = useState(""); const [file, setFile] = useState<File | null>(null);
  const { run, pending, view } = useRun();
  // emergency agreed by phone: any branch (or online), any day and time, no place limit, amount as agreed
  const todayC = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date());
  const [em, setEm] = useState<{ on: boolean; branchId: string; date: string; time: string }>({ on: false, branchId: branches[0]?.id ?? "", date: todayC, time: "" });
  useEffect(() => { if (em.on) setSlot(em.time ? { sessionId: "", visitType: "emergency", price: 0 } : null); else setSlot(null); }, [em.on, em.time]);
  const onPick = useCallback((s: { sessionId: string; visitType: "regular" | "urgent" | "emergency"; price: number; isOnline?: boolean }) => setSlot(s), []);
  const onlineSid = slot?.isOnline && slot.visitType !== "emergency" ? slot.sessionId : null;
  // online: the place and price follow the patient's residence, exactly like booking on the site
  useEffect(() => {
    setQuote(null);
    if (!onlineSid || !res.country || !res.nationality) return;
    onlineQuoteAction(onlineSid, res.country, res.nationality).then((r) => {
      if (!r.ok) return; const q = r.data as NonNullable<typeof quote>; setQuote(q);
      if (q.available) { setSlot((x) => (x ? { ...x, visitType: q.visitType!, price: q.price! } : x)); setAmount(q.price!); }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlineSid, res.country, res.nationality, slot?.visitType === "emergency" ? "" : slot?.sessionId]);
  useEffect(() => {
    if (q.replace(/\D/g, "").length < 4 && q.length < 3) { setFound([]); return; }
    const t = setTimeout(() => findPatientsAction(q).then((r) => r.ok && setFound(r.data as typeof found)), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => { if (slot && !slot.isOnline) setAmount(slot.price); }, [slot]);
  useEffect(() => { if (/^01\d{9}$/.test(q.trim()) && !np.phone) setNp((x) => ({ ...x, phone: q.trim() })); }, [q, np.phone]);

  const [sameDay, setSameDay] = useState<{ saveAs: "confirmed" | "awaiting_transfer"; code: string } | null>(null);
  // a courtesy visit: confirmed at no charge, nothing recorded as paid
  const courtesy = canCourtesy && method === "courtesy";
  const save = (saveAs: "confirmed" | "awaiting_transfer", allowSameDay = false) => run(async () => {
    let receiptFileId: string | null = null;
    if (file && saveAs === "confirmed" && !courtesy) { const fd = new FormData(); fd.set("file", file); fd.set("docType", "receipt"); const up = await sendUpload(fd, staffUploadAction); if (!up.ok) return up; receiptFileId = (up.data as { fileId: string }).fileId; }
    return manualBookingAction({
      ...(em.on ? { emergency: { branchId: em.branchId, date: em.date, time: em.time } } : { sessionId: slot!.sessionId }), visitType: slot!.visitType, isFollowUp: followUp, ...(onlineSid ? { residenceCountry: res.country, nationality: res.nationality } : {}),
      patient: patientId ? { id: patientId } : { fullName: np.fullName, age: np.age ? Number(np.age) : null, phone: np.phone },
      payment: saveAs === "confirmed" && !courtesy ? { method: method as "cash", amount: amount ?? undefined, reference: ref || undefined, receiptFileId } : null,
      ...(courtesy ? { complimentary: true, notes: `مجاملة${courtesyFor.trim() ? `: ${courtesyFor.trim()}` : ""}` } : {}),
      saveAs, allowSameDay,
    }).then((r) => { if (!r.ok && r.error === "already_booked_that_day") { setSameDay({ saveAs, code: String((r as { details?: { code?: string } }).details?.code ?? "") }); return { ok: true as const, data: null }; } return r; });
  }, (d) => { if (d) router.push(`/dashboard/bookings/${(d as { id: string }).id}`); });

  const [dup, setDup] = useState<typeof found>([]);
  const [same, setSame] = useState<typeof found>([]);
  useEffect(() => {
    const ph = np.phone.replace(/\D/g, "");
    if (ph.length < 11) { setDup([]); return; }
    const t = setTimeout(() => findPatientsAction(ph).then((r) => r.ok && setDup((r.data as typeof found).filter((p) => p.phone.replace(/\D/g, "") === ph || p.phone === "•••"))), 250);
    return () => clearTimeout(t);
  }, [np.phone]);
  useEffect(() => {
    const n = np.fullName.trim();
    if (n.length < 3) { setSame([]); return; }
    const t = setTimeout(() => findPatientsAction(n).then((r) => r.ok && setSame((r.data as typeof found).filter((p) => !np.age || p.age == null || Math.abs(p.age - Number(np.age)) <= 1))), 300);
    return () => clearTimeout(t);
  }, [np.fullName, np.age]);
  const patientReady = !!patientId || (np.fullName.trim().length >= 3 && np.phone.length >= 8);
  return (
    <div className="space-y-4">
      <section className="card space-y-3 p-4"><h2 className="font-bold">1. {L(locale, "الفرع واليوم والفترة", "Branch, day and period")}</h2>
        <label className="flex items-start gap-2 rounded-xl border border-line bg-white p-3 text-sm">
          <input type="checkbox" className="mt-1 accent-[#a32035]" checked={em.on} onChange={(e) => setEm({ ...em, on: e.target.checked })} />
          <span><b>{L(locale, "حالة طوارئ", "Emergency case")}</b><span className="block text-muted">{L(locale, "اتُّفق عليها بالهاتف. بلا فترات ولا عدد: أي يوم وأي ساعة، حتى لو كان اليوم مكتملًا.", "Agreed by phone. No periods or limits: any day and time, even if the day is full.")}</span></span>
        </label>
        {em.on ? (
          <div className="grid gap-2">
            <select className="input" value={em.branchId} onChange={(e) => setEm({ ...em, branchId: e.target.value })} aria-label={L(locale, "المكان", "Where")}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            <DatePicker value={em.date} min="2000-01-01" onChange={(d) => setEm({ ...em, date: d })} label={L(locale, "اليوم", "Day")} />
            <label className="block text-sm">{L(locale, "الساعة", "Time")}<input type="time" className="input mt-1" value={em.time} onChange={(e) => setEm({ ...em, time: e.target.value })} /></label>
          </div>
        ) : <SlotPicker branches={branches} onPick={onPick} />}
        {onlineSid && (
          <div className="space-y-2 rounded-xl border border-line bg-white p-3">
            <label className="block text-sm">{L(locale, "المريض يقيم في", "Patient lives in")}<select className="input mt-1" value={res.country} onChange={(e) => setRes({ ...res, country: e.target.value })}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
            <label className="block text-sm">{L(locale, "جنسية المريض", "Patient's nationality")}<select className="input mt-1" value={res.nationality} onChange={(e) => setRes({ ...res, nationality: e.target.value })}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
            {quote?.available && <p className={cn("rounded-lg p-2 text-sm", quote.urgentOnly ? "bg-blush text-crimson" : "bg-paper")}>{quote.urgentOnly ? L(locale, `المكان العادي محجوز في هذا اليوم؛ متاح كمستعجل فقط · ${quote.price}`, `Regular place taken this day; urgent only · ${quote.price}`) : L(locale, `السعر: ${quote.price}${quote.soon ? ` (موعد خلال ${quote.soonDays} أيام)` : ""}`, `Price: ${quote.price}${quote.soon ? ` (within ${quote.soonDays} days)` : ""}`)}</p>}
            {quote && !quote.available && <p className="rounded-lg bg-blush p-2 text-sm text-crimson">{L(locale, "لا يوجد مكان متاح لهذا المريض في هذا اليوم. اختاري يومًا آخر.", "No place for this patient on this day. Pick another day.")}</p>}
          </div>
        )}
      </section>
      {slot && (!onlineSid || quote?.available) && (
        <section className="card space-y-3 p-4">
          <h2 className="font-bold">2. {L(locale, "المريض", "Patient")}</h2>
          <input className="input" dir="ltr" inputMode="tel" placeholder={L(locale, "ابحث برقم الموبايل أو الاسم", "Search by mobile or name")} value={q} onChange={(e) => { setQ(e.target.value); setPatientId(null); }} />
          {found.length > 0 && <div className="grid gap-1">{found.map((p) => (
            <button key={p.id} type="button" onClick={() => { setPatientId(p.id); setFollowUp(p.cameBefore); }} className={cn("rounded-lg border p-2 text-start text-sm", patientId === p.id ? "border-crimson bg-blush" : "border-line")}>{p.fullName} <span className="font-mono text-xs text-muted" dir="ltr">{fileNo(p.fileNo)}</span> · <span dir="ltr">{p.phone}</span>{p.age != null && ` · ${p.age}`} <span className={cn("chip ms-1", p.hasAccount ? "bg-ok-soft" : "")}>{p.hasAccount ? L(locale, "له حساب على الموقع", "Has a site account") : L(locale, "بدون حساب", "No account")}</span>{p.noShows > 0 && <span className="chip ms-1 bg-err-soft text-err">{L(locale, `غاب ${p.noShows} ${p.noShows === 1 ? "مرة" : "مرات"} — يُفضَّل الدفع مقدمًا`, `Missed ${p.noShows}× — ask for payment first`)}</span>}</button>
          ))}</div>}
          {(() => { const p = found.find((x) => x.id === patientId) ?? dup.find((x) => x.id === patientId) ?? same.find((x) => x.id === patientId); if (!p?.upcoming?.length) return null; return (
            <Alert kind="warn">
              <p className="font-semibold">{L(locale, "هذا المريض عنده حجز قادم بالفعل — ربما حجز من الموقع ولم ينتبه:", "This patient already has an upcoming booking — maybe booked on the site without realising:")}</p>
              <div className="mt-2 grid gap-1">{p.upcoming.map((u) => (
                <a key={u.id} href={`/${locale}/dashboard/bookings/${u.id}`} className="btn btn-secondary btn-sm justify-between">
                  <span>{u.date} · {u.start_time} · {locale === "en" ? u.name_en : u.name_ar}</span><span className="font-mono text-xs" dir="ltr">{u.code}</span></a>))}</div>
              <p className="mt-2 text-sm">{L(locale, "لو يريد موعدًا آخر، افتح الحجز واضغط «نقل الموعد» بدل إنشاء حجز جديد.", "If they want another time, open the booking and use Move booking instead of creating a new one.")}</p>
            </Alert>); })()}
          {!patientId && canCreatePatient && (
            <div className="grid gap-2 rounded-lg bg-paper p-3">
              <p className="text-sm font-semibold">{L(locale, "أو مريض جديد", "Or a new patient")}</p>
              {dup.length > 0 && (
                <Alert kind="warn">{L(locale, "هذا الرقم مسجَّل بالفعل. اختر المريض الموجود بدل إنشاء ملف مكرر:", "This number is already registered. Pick the existing patient instead of creating a duplicate:")}
                  <div className="mt-2 grid gap-1">{dup.map((p) => <button key={p.id} type="button" className="btn btn-secondary btn-sm" onClick={() => { setPatientId(p.id); setFollowUp(p.cameBefore); }}>{p.fullName}{p.hasAccount ? ` · ${L(locale, "له حساب", "has account")}` : ""}</button>)}</div>
                </Alert>
              )}
              {!dup.length && same.length > 0 && (
                <Alert kind="warn">{L(locale, "يُحتمل أنه نفس المريض (نفس الاسم والسن تقريبًا، لكن برقم آخر). تأكد منه قبل إنشاء ملف جديد:", "Possibly the same patient (same name and about the same age, different number). Check before creating a new record:")}
                  <div className="mt-2 grid gap-1">{same.slice(0, 5).map((p) => <button key={p.id} type="button" className="btn btn-secondary btn-sm" onClick={() => { setPatientId(p.id); setFollowUp(p.cameBefore); }}>{p.fullName}{p.age != null ? ` · ${p.age}` : ""} · <span dir="ltr">{p.phone}</span></button>)}</div>
                </Alert>
              )}
              <input className="input" placeholder={L(locale, "الاسم", "Name")} value={np.fullName} onChange={(e) => setNp({ ...np, fullName: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <input className="input" type="number" placeholder={L(locale, "السن", "Age")} value={np.age} onChange={(e) => setNp({ ...np, age: e.target.value })} />
                <input className="input" dir="ltr" placeholder="01xxxxxxxxx" value={np.phone} onChange={(e) => setNp({ ...np, phone: e.target.value })} />
              </div>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[#a32035]" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} />{L(locale, "متابعة", "Follow-up")}
            <span className="text-xs text-muted">{followUp && patientId && found.find((p) => p.id === patientId)?.cameBefore ? L(locale, "(حدّدها النظام لأن المريض حضر قبل ذلك)", "(set by the system: the patient came before)") : L(locale, "(ضع العلامة للمريض القديم الذي ليس له سجل)", "(tick for an old patient with no record)")}</span></label>
        </section>
      )}
      {slot && patientReady && (
        <section className="card space-y-3 p-4">
          <h2 className="font-bold">3. {L(locale, "الدفع", "Payment")}</h2>
          {canRecord || canCourtesy ? (
            <>
              <div className="grid grid-cols-3 gap-1">
                {[...(canRecord ? [["instapay", L(locale, "إنستاباي", "InstaPay")], ["vodafone_cash", L(locale, "فودافون", "Vodafone")], ["cash", L(locale, "نقدي", "Cash")], ["bank_transfer", L(locale, "تحويل بنكي", "Bank")], ["other", L(locale, "أخرى", "Other")]] : []),
                  ...(canCourtesy ? [["courtesy", L(locale, "مجاملة", "Courtesy")]] : [])].map(([k, l]) => (
                  <button key={k} type="button" aria-pressed={method === k} onClick={() => setMethod(k)} className={cn("btn btn-sm", method === k ? "btn-primary" : "btn-secondary")}>{l}</button>
                ))}
              </div>
              {courtesy && (
                <div className="space-y-2 rounded-xl bg-paper p-3 text-sm">
                  <p><b>{L(locale, "بدون مقابل.", "No charge.")}</b> {L(locale, "يُحفظ الحجز مؤكدًا ولا يُسجَّل أي مبلغ، فلا يدخل في الإيرادات. ويظهر للدكتور في ملخص اليوم باسم من سجّله.", "The booking is saved as confirmed and no money is recorded, so it never counts as income. The doctor sees it in the daily summary with the name of who recorded it.")}</p>
                  <input className="input" maxLength={120} placeholder={L(locale, "مجاملة لمن؟ (اختياري) — مثال: قريب الدكتور", "Courtesy for whom? (optional)")} value={courtesyFor} onChange={(e) => setCourtesyFor(e.target.value)} />
                </div>
              )}
              {canRecord && !courtesy && <>
              <Field label={L(locale, "المبلغ", "Amount")} hint={!canOverride ? L(locale, "تغيير المبلغ يحتاج صلاحية.", "Changing the amount needs a permission.") : undefined}>
                {(id) => <input id={id} type="number" className="input" value={amount ?? ""} disabled={!canOverride && !em.on} placeholder={em.on ? L(locale, "المبلغ المتفق عليه", "Agreed amount") : undefined} onChange={(e) => setAmount(Number(e.target.value))} />}
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <input className="input" placeholder={L(locale, "المرجع (اختياري)", "Reference (optional)")} value={ref} onChange={(e) => setRef(e.target.value)} />
                <input type="file" accept="image/*,application/pdf" className="input py-2 text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label={L(locale, "صورة الإيصال", "Receipt")} />
              </div>
              </>}
            </>
          ) : <Alert kind="info">{L(locale, "لا تملك صلاحية تسجيل الدفع؛ سيُحفظ الحجز في انتظار التحويل.", "You cannot record payments; the booking will be saved as awaiting transfer.")}</Alert>}
          {view}
          {sameDay && (
            <Alert kind="warn">
              <p>{L(locale, `هذا المريض محجوز بالفعل في نفس اليوم (رقم الحجز ${sameDay.code}). غالبًا الحجز مكرر بالخطأ.`, `This patient is already booked that day (${sameDay.code}). This is probably a duplicate.`)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSameDay(null)}>{L(locale, "إلغاء", "Cancel")}</button>
                <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => { const x = sameDay.saveAs; setSameDay(null); save(x, true); }}>{L(locale, "احجز رغم ذلك (مقصود)", "Book anyway (intended)")}</button>
              </div>
            </Alert>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {courtesy
              ? <button className="btn btn-primary sm:col-span-2" disabled={pending} onClick={() => save("confirmed")}>{L(locale, "حفظ كمجاملة (بدون مقابل)", "Save as a courtesy visit (no charge)")}</button>
              : <>
                {canRecord && <button className="btn btn-primary" disabled={pending} onClick={() => save("confirmed")}>{L(locale, "حفظ كحجز مؤكد", "Save as confirmed")}</button>}
                <button className="btn btn-secondary" disabled={pending} onClick={() => save("awaiting_transfer")}>{L(locale, "حفظ في انتظار التحويل", "Save as awaiting transfer")}</button>
              </>}
          </div>
        </section>
      )}
    </div>
  );
}
