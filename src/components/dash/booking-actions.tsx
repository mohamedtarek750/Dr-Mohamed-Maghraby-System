"use client";
import { sendUpload } from "@/lib/upload-client";
import { DatePicker } from "./date-picker";
import { useEffect, useMemo, useState } from "react";
import { sortedCountries } from "@/lib/countries";
import { useLocale } from "next-intl";
import { Phone, MessageCircle, FileText, X } from "lucide-react";
import { useRun, ActionButton, Occ } from "./kit";
import {
  confirmTransferAction, rejectTransferAction, receiptReceivedAction, reviveAction, staffUploadAction, setCallStatusAction, editNotesAction, setMeetingLinkAction,
  staffCancelAction, staffRescheduleAction, markInformedAction, returnDifferenceAction, refundReturnedAction, setOnlineAppointmentAction, sessionsForDateAction, workingDaysAction, recordPaymentAction, openDocumentAction,
} from "@/app/actions/staff";
import { CALL_STATUS } from "@/lib/status";
import { L, cn } from "@/lib/l";

export function DocViewerButton({ documentId, label }: { documentId: string; label: string }) {
  const [url, setUrl] = useState<string | null>(null); const [mime, setMime] = useState<string>("");
  const { run, pending, view } = useRun();
  return (
    <>
      <button type="button" className="btn btn-secondary btn-sm" disabled={pending} onClick={() => run(() => openDocumentAction(documentId), (d) => {
        const u = (d as { url: string }).url; setUrl(u);
        fetch(u, { method: "GET" }).then((r) => setMime(r.headers.get("content-type") || "")).catch(() => setMime(""));
      })}><FileText size={15} />{label}</button>
      {view}
      {url && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/80 p-3" role="dialog" aria-modal>
          <div className="mb-2 flex justify-end"><button className="btn btn-secondary btn-sm" onClick={() => setUrl(null)}><X size={16} /></button></div>
          <div className="flex-1 overflow-auto rounded-lg bg-white">
            {mime.startsWith("image/") ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={url} alt="" className="mx-auto max-h-full" />
              : <iframe src={url} title="document" className="h-full w-full" />}
          </div>
        </div>
      )}
    </>
  );
}

export function TransferActions({ bookingId, patientId, active, amount, receipts, online = false, underReview = false, transferRef }: { bookingId: string; patientId: string; active: boolean; amount: number; receipts: string[]; online?: boolean; underReview?: boolean; transferRef?: string | null }) {
  const locale = useLocale();
  const [method, setMethod] = useState("instapay"); const [ref, setRef] = useState(""); const [file, setFile] = useState<File | null>(null);
  const [got, setGot] = useState("");
  const { run, pending, view } = useRun();
  // patients' own transfers: the reference and the amount received are typed by staff from the banking app
  const need = online;
  // the amount typed differs from what is owed: shown before confirming, and confirmed once more on the button
  const differs = !!got && Number(got) !== amount;
  return (
    <div className="space-y-2">
      {!active && (
        <div className="space-y-1 rounded-xl bg-paper p-3 text-sm">
          <p className="text-ink-soft">{L(locale, "انتهت مهلة رفع الإيصال وتحرر المكان، والحجز محفوظ. أعِد تفعيله إن كان في الفترة مكان. وإن وصل التحويل والفترة ممتلئة فسجّله بالأسفل: يُفتح طلب استرداد كامل، ويمكنك بدلًا منه نقل الحجز إلى فترة أخرى دون رسوم.", "The receipt window ended and the place was released; the booking is kept. Revive it if the period has a free place. If the money arrived and the period is full, record it below: a full refund request opens, or move the booking to another period at no charge instead.")}</p>
          <ActionButton action={() => reviveAction(bookingId)}>{L(locale, "إعادة تفعيل الحجز (إن كان هناك مكان)", "Revive (if a seat is free)")}</ActionButton>
        </div>
      )}
      {underReview && transferRef && <p className="text-sm">{L(locale, "رقم العملية الذي كتبه المريض:", "Reference the patient typed:")} <b dir="ltr">{transferRef}</b></p>}
      <p className="rounded-xl border border-warn/30 bg-warn-soft p-2 text-xs font-semibold text-warn">{L(locale, "تحقق من رقم العملية والمبلغ في تطبيق البنك أو المحفظة نفسه، وليس من صورة الإيصال.", "Verify the reference and the amount in the banking or wallet app itself, not from the screenshot.")}</p>
      {receipts.length > 0 && <div className="flex flex-wrap gap-2">{receipts.map((r, i) => <DocViewerButton key={r} documentId={r} label={`${L(locale, "إيصال", "Receipt")} ${i + 1}`} />)}</div>}
      <div className="grid gap-2 sm:grid-cols-2">
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value)} aria-label={L(locale, "الطريقة", "Method")}>
          <option value="instapay">{L(locale, "إنستاباي", "InstaPay")}</option><option value="vodafone_cash">{L(locale, "فودافون كاش", "Vodafone Cash")}</option><option value="international_transfer">{L(locale, "تحويل دولي", "International transfer")}</option>
        </select>
        <input className="input" placeholder={need ? L(locale, "رقم العملية (مطلوب)", "Transaction reference (required)") : L(locale, "المرجع (اختياري)", "Reference (optional)")} value={ref} onChange={(e) => setRef(e.target.value)} dir="ltr" aria-label={L(locale, "رقم العملية", "Transaction reference")} />
        <input className="input" inputMode="numeric" placeholder={need ? L(locale, "المبلغ المستلم (مطلوب)", "Amount received (required)") : L(locale, `المبلغ المستلم (${amount})`, `Amount received (${amount})`)} value={got} onChange={(e) => setGot(e.target.value.replace(/[^0-9]/g, ""))} dir="ltr" aria-label={L(locale, "المبلغ المستلم", "Amount received")} />
        <input type="file" accept="image/*,application/pdf" className="input py-2 text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label={L(locale, "صورة الإيصال", "Receipt image")} />
      </div>
      {differs && (
        <p className="rounded-xl border border-err/30 bg-err-soft p-2 text-xs font-semibold text-err">
          {Number(got) > amount
            ? L(locale, `المبلغ المستلم ${got} جنيه أكبر من المطلوب ${amount} جنيه. عند التأكيد يُفتح طلب رد ${Number(got) - amount} جنيه للمريض، ويصل تنبيه للفريق.`, `Amount received ${got} EGP is more than the ${amount} EGP owed. Confirming opens a refund request for ${Number(got) - amount} EGP and alerts the team.`)
            : L(locale, `المبلغ المستلم ${got} جنيه أقل من المطلوب ${amount} جنيه. عند التأكيد يتأكد الحجز ويبقى على المريض ${amount - Number(got)} جنيه، ويصل تنبيه للفريق.`, `Amount received ${got} EGP is less than the ${amount} EGP owed. Confirming confirms the booking with ${amount - Number(got)} EGP still owed and alerts the team.`)}
        </p>
      )}
      {view}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary btn-sm" onClick={() => {
          if (differs && !confirm(L(locale, `المبلغ المستلم (${got}) يختلف عن المطلوب (${amount}). تأكيد التحويل بهذا المبلغ؟`, `The amount received (${got}) differs from the amount owed (${amount}). Confirm the transfer with this amount?`))) return;
          run(async () => {
            let receiptFileId: string | null = null;
            if (file) { const fd = new FormData(); fd.set("file", file); fd.set("patientId", patientId); fd.set("bookingId", bookingId); fd.set("docType", "receipt"); const up = await sendUpload(fd, staffUploadAction); if (!up.ok) return up; receiptFileId = (up.data as { fileId: string }).fileId; }
            return confirmTransferAction(bookingId, { method, reference: ref.trim() || undefined, receiptFileId, amount: got ? Number(got) : undefined, acceptDifferent: differs });
          });
        }} disabled={pending || (need && (ref.trim().length < 4 || !got))}>{L(locale, "تأكيد استلام التحويل", "Confirm transfer received")}</button>
        {active && !underReview && <ActionButton action={() => receiptReceivedAction(bookingId, ref.trim() || undefined)}>{L(locale, "وصلني الإيصال على واتساب (ثبّت المكان)", "Got the receipt on WhatsApp (keep the place)")}</ActionButton>}
        <ActionButton action={() => rejectTransferAction(bookingId)} confirmText={L(locale, "رفض التحويل وتحرير المكان؟", "Reject and release the seat?")}>{L(locale, "رفض", "Reject")}</ActionButton>
      </div>
    </div>
  );
}

export function CallRow({ bookingId, status, note, phone }: { bookingId: string; status: string; note: string | null; phone: string | null }) {
  const locale = useLocale();
  const [n, setN] = useState(note ?? ""); const { run, pending, view } = useRun();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {phone && <a href={`tel:${phone}`} className="btn btn-secondary btn-sm"><Phone size={15} />{L(locale, "اتصال", "Call")}</a>}
        {phone && <a href={`https://wa.me/2${phone.replace(/^\+?2?/, "")}`} target="_blank" rel="noopener" className="btn btn-secondary btn-sm"><MessageCircle size={15} className="text-ok" />{L(locale, "واتساب", "WhatsApp")}</a>}
      </div>
      <div className="flex flex-wrap gap-1">
        {Object.entries(CALL_STATUS).map(([k, [ar, en]]) => (
          <button key={k} type="button" disabled={pending} aria-pressed={status === k} onClick={() => run(() => setCallStatusAction(bookingId, k, n))}
            className={cn("btn btn-sm", status === k ? (k === "confirmed" ? "bg-ok text-white" : k === "not_called" ? "btn-secondary" : "bg-warn text-white") : "btn-secondary")}>{locale === "en" ? en : ar}</button>
        ))}
      </div>
      <input className="input" placeholder={L(locale, "ملاحظة (اختياري)", "Note (optional)")} value={n} onChange={(e) => setN(e.target.value)} onBlur={() => n !== (note ?? "") && run(() => setCallStatusAction(bookingId, status, n))} />
      {view}
    </div>
  );
}

/** "Must inform": call or WhatsApp the patient (message pre-filled in Arabic with the old and new details), then mark informed. */
export function MustInformRow({ noticeId, phone, message }: { noticeId: string; phone: string | null; message: string }) {
  const locale = useLocale();
  const { run, pending, view } = useRun();
  const wa = phone ? `https://wa.me/2${phone.replace(/^\+?2?/, "")}?text=${encodeURIComponent(message)}` : null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {phone && <a href={`tel:${phone}`} className="btn btn-secondary btn-sm"><Phone size={16} />{L(locale, "اتصال", "Call")}</a>}
        {wa && <a href={wa} target="_blank" rel="noopener" className="btn btn-secondary btn-sm"><MessageCircle size={16} />{L(locale, "واتساب برسالة جاهزة", "WhatsApp (message ready)")}</a>}
        <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => markInformedAction(noticeId))}>{L(locale, "تم الإبلاغ", "Informed")}</button>
      </div>
      {view}
    </div>
  );
}

export function NotesEditor({ bookingId, notes }: { bookingId: string; notes: string }) {
  const locale = useLocale(); const [v, setV] = useState(notes); const { run, pending, view, ok } = useRun();
  return (
    <div className="space-y-2">
      <textarea className="input" value={v} onChange={(e) => setV(e.target.value)} aria-label={L(locale, "ملاحظات داخلية", "Internal notes")} />
      <p className="text-xs text-muted">🔒 {L(locale, "هذه الملاحظات لا يراها المريض أبدًا، وتظهر لفريق العيادة فقط.", "Patients never see these notes; only the clinic team does.")}</p>
      {view}{ok && <p className="text-xs text-ok">{L(locale, "تم الحفظ", "Saved")}</p>}
      <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => run(() => editNotesAction(bookingId, v))}>{L(locale, "حفظ الملاحظات", "Save notes")}</button>
    </div>
  );
}

export function MeetingLinkEditor({ bookingId, link }: { bookingId: string; link: string }) {
  const locale = useLocale(); const [v, setV] = useState(link); const { run, pending, view, ok } = useRun();
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <input className="input" dir="ltr" placeholder="https://zoom.us/j/…" value={v} onChange={(e) => setV(e.target.value)} />
      <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => run(() => setMeetingLinkAction(bookingId, v))}>{L(locale, "حفظ وإرسال للمريض", "Save and send")}</button>
      {view}{ok && <p className="text-xs text-ok">✓</p>}
    </div>
  );
}

/** Warn when another online patient already has this time that day; go ahead only if staff confirm. */
async function withClashCheck<T extends { ok: boolean; error?: string; details?: Record<string, unknown> }>(locale: string, call: (force: boolean) => Promise<T>): Promise<T> {
  const r = await call(false);
  if (!r.ok && r.error === "time_clash") {
    const d = r.details as { name?: string; code?: string } | undefined;
    if (confirm(L(locale, `هذه الساعة محددة بالفعل لمريض آخر في نفس اليوم (${d?.name ?? ""} ${d?.code ?? ""}). هل تريدين الحفظ رغم ذلك؟`, `This time is already given to another patient that day (${d?.name ?? ""} ${d?.code ?? ""}). Save anyway?`))) return call(true);
  }
  return r;
}

export function OnlineAppointmentEditor({ bookingId, time, link, byPhone: phone0 = false }: { bookingId: string; time: string; link: string; byPhone?: boolean }) {
  const locale = useLocale(); const [t, setT] = useState(time); const [v, setV] = useState(link); const [phone, setPhone] = useState(phone0); const { run, pending, view, ok } = useRun();
  return (
    <div className="space-y-2">
      <label className="block text-sm">{L(locale, "ساعة الاستشارة (بتوقيت القاهرة)", "Consultation time (Cairo time)")}
        <input type="time" className="input mt-1" value={t} onChange={(e) => setT(e.target.value)} /></label>
      <div className="grid grid-cols-2 gap-1">
        <button type="button" className={cn("btn btn-sm", !phone ? "btn-primary" : "btn-secondary")} onClick={() => setPhone(false)}>{L(locale, "رابط فيديو", "Video link")}</button>
        <button type="button" className={cn("btn btn-sm", phone ? "btn-primary" : "btn-secondary")} onClick={() => setPhone(true)}>{L(locale, "مكالمة هاتفية", "Phone call")}</button>
      </div>
      {phone
        ? <p className="rounded-xl bg-paper p-3 text-sm">{L(locale, "سيصل المريض بريد: «سيتصل بك فريق العيادة الساعة … على رقمك». في الموعد اتصلي بالمريض ثم أدخلي الدكتور في المكالمة.", "The patient gets an email: “the clinic will call you at … on your number”. At that time call the patient and add the doctor to the call.")}</p>
        : <label className="block text-sm">{L(locale, "رابط زووم", "Zoom link")}
        <input className="input mt-1" dir="ltr" placeholder="https://zoom.us/j/…" value={v} onChange={(e) => setV(e.target.value)} /></label>}
      {view}{ok && <p className="text-xs text-ok">{L(locale, "تم الحفظ وإرسال الموعد للمريض بالبريد.", "Saved and emailed to the patient.")}</p>}
      <button className="btn btn-primary btn-sm" disabled={pending || !t} onClick={() => run(() => withClashCheck(locale, (force) => setOnlineAppointmentAction(bookingId, t, phone ? "" : v, phone, force)))}>{L(locale, "حفظ وإرسال للمريض", "Save and send to patient")}</button>
    </div>
  );
}

const RETURN_METHODS: [string, string, string][] = [["instapay", "إنستاباي", "InstaPay"], ["vodafone_cash", "فودافون كاش", "Vodafone Cash"], ["cash", "نقدًا", "Cash"], ["bank_transfer", "تحويل بنكي", "Bank transfer"], ["other", "أخرى", "Other"]];
function ReturnFields({ max, v, set }: { max: number; v: { amount: number; method: string; reference: string }; set: (x: { amount: number; method: string; reference: string }) => void }) {
  const locale = useLocale();
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <label className="text-sm">{L(locale, "المبلغ الذي أرجعته", "Amount returned")}<input type="number" min={0} max={max} className="input mt-1" value={v.amount} onChange={(e) => set({ ...v, amount: Math.max(0, Math.min(max, Number(e.target.value) || 0)) })} /></label>
      <label className="text-sm">{L(locale, "طريقة الإرجاع", "Method")}<select className="input mt-1" value={v.method} onChange={(e) => set({ ...v, method: e.target.value })}>{RETURN_METHODS.map(([k, ar, en]) => <option key={k} value={k}>{L(locale, ar, en)}</option>)}</select></label>
      <label className="text-sm">{L(locale, "رقم العملية (اختياري)", "Reference (optional)")}<input className="input mt-1" value={v.reference} onChange={(e) => set({ ...v, reference: e.target.value })} /></label>
    </div>
  );
}
export function StaffCancel({ bookingId, paid = 0, canReturn = false }: { bookingId: string; paid?: number; canReturn?: boolean }) {
  const locale = useLocale(); const [open, setOpen] = useState(false); const [reason, setReason] = useState(""); const [clinic, setClinic] = useState(false);
  const [ret, setRet] = useState({ amount: paid, method: "instapay", reference: "" });
  const { run, pending, view } = useRun();
  if (!open) return <button className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>{L(locale, "إلغاء الحجز", "Cancel booking")}</button>;
  const withReturn = paid > 0 && canReturn;
  return (
    <div className="space-y-2 rounded-lg border border-line p-3">
      <input className="input" placeholder={L(locale, "السبب (مطلوب)", "Reason (required)")} value={reason} onChange={(e) => setReason(e.target.value)} />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={clinic} onChange={(e) => setClinic(e.target.checked)} className="accent-[#a32035]" />{L(locale, "العيادة هي التي ألغت (يستحق المريض نقلًا مجانيًا أو استردادًا كاملًا)", "Cancelled by the clinic (patient gets a free move or a full refund)")}</label>
      {withReturn && <>
        <p className="rounded-lg bg-paper p-2 text-sm">{L(locale, `مع العيادة ${paid} جنيه من هذا المريض. حوّلي له المبلغ المتفق عليه أولًا، ثم اكتبيه هنا. اكتبي 0 إذا لن يُرجَع شيء.`, `The clinic holds ${paid} EGP from this patient. Send the agreed amount first, then enter it here. Enter 0 if nothing is returned.`)}</p>
        <ReturnFields max={paid} v={ret} set={setRet} />
      </>}
      {view}
      <div className="flex gap-2"><button className="btn btn-primary btn-sm" disabled={pending || !reason.trim()} onClick={() => run(() => staffCancelAction(bookingId, reason, clinic, withReturn ? { amount: ret.amount, method: ret.method, reference: ret.reference || undefined } : undefined), () => setOpen(false))}>{withReturn ? L(locale, "تأكيد الإلغاء وتسجيل المبلغ المُرجَع", "Cancel and record the amount returned") : L(locale, "تأكيد الإلغاء", "Confirm")}</button><button className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>{L(locale, "رجوع", "Back")}</button></div>
    </div>
  );
}

/** A pending refund the staff member has sent by hand: record it in one step. */
export function RefundReturned({ refundId, amount }: { refundId: string; amount: number }) {
  const locale = useLocale(); const [ret, setRet] = useState({ amount, method: "instapay", reference: "" });
  const { run, pending, view } = useRun();
  return (
    <div className="mt-2 space-y-2">
      <ReturnFields max={1_000_000} v={ret} set={setRet} />
      {view}
      <button className="btn btn-primary btn-sm" disabled={pending} onClick={() => run(() => refundReturnedAction(refundId, { amount: ret.amount, method: ret.method, reference: ret.reference || undefined }))}>{L(locale, "تم تحويل المبلغ للمريض", "Money sent to the patient")}</button>
    </div>
  );
}

type Sess = { id: string; startTime: string; endTime: string; capR: number; capU: number; takenR: number | null; takenU: number | null; freeR?: boolean; freeU?: boolean };
type PickVt = "regular" | "urgent" | "emergency";
export function SlotPicker({ branches, onPick, defaultBranch, allowEmergency, bookingId, onClear }: { branches: { id: string; name: string }[]; onPick: (s: { sessionId: string; visitType: PickVt; price: number; isOnline?: boolean; residence?: string; nationality?: string }) => void; defaultBranch?: string; allowEmergency?: boolean; bookingId?: string; onClear?: () => void }) {
  const auto = !!bookingId; // moving a booking: the type follows availability, staff do not choose it
  const locale = useLocale();
  const countries = useMemo(() => sortedCountries(locale), [locale]);
  const [branchId, setBranchId] = useState(defaultBranch ?? branches[0]?.id); const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date()); const [date, setDate] = useState(today);
  const [data, setData] = useState<{ prices: { regular: number; urgent: number | null; emergency: number | null }; paid?: number | null; isOnline?: boolean; needsResidence?: boolean; restDay?: boolean; sessions: Sess[] } | null>(null);
  const [sel, setSel] = useState<string | null>(null); const [vt, setVt] = useState<PickVt>("regular");
  // a clinic patient moving to an online consultation: where they live decides the place and the price
  const [who, setWho] = useState({ residence: "EG", nationality: "EG" });
  const em = vt === "emergency";
  // the branch's working days for the coming weeks: marked on the calendar, and the form opens on the nearest one
  const [workDays, setWorkDays] = useState<Set<string> | null>(null); const [picked, setPicked] = useState(false);
  useEffect(() => {
    let live = true; setWorkDays(null);
    workingDaysAction(branchId).then((r) => { if (!live || !r.ok) return; const days = r.data as string[]; setWorkDays(new Set(days)); if (!picked && days.length && !days.includes(date)) setDate(days[0]); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId]);
  useEffect(() => { setData(null); setSel(null); sessionsForDateAction(branchId, date, em, bookingId, auto ? who : undefined).then((r) => r.ok && setData(r.data as typeof data)); }, [branchId, date, em, bookingId, auto, who]);
  const cur = data?.sessions.find((x) => x.id === sel);
  const autoVt: PickVt | null = !auto || !cur ? null : cur.freeR ? "regular" : cur.freeU && data?.prices.urgent != null ? "urgent" : null;
  useEffect(() => { if (auto && autoVt && autoVt !== vt) setVt(autoVt); }, [auto, autoVt, vt]);
  useEffect(() => { if (auto && (!sel || !autoVt)) { onClear?.(); if (sel) return; } if (sel && data) onPick({ sessionId: sel, visitType: vt, price: vt === "urgent" ? data.prices.urgent ?? 0 : vt === "emergency" ? data.prices.emergency ?? 0 : data.prices.regular, isOnline: data.isOnline, ...(data.needsResidence ? who : {}) }); }, [sel, vt, data, onPick, auto, autoVt, who]);
  const fmt = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${locale === "ar" ? (h < 12 ? "ص" : "م") : h < 12 ? "AM" : "PM"}`; };
  return (
    <div className="space-y-3">
      <div className="grid gap-2">
        <select className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)} aria-label={L(locale, "الفرع", "Branch")}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        <DatePicker value={date} min={today} onChange={(d) => { setPicked(true); setDate(d); }} label={L(locale, "التاريخ", "Date")} marked={em ? null : workDays} />
        {!em && workDays && <p className="text-xs text-muted">{L(locale, "الأيام المميزة بنقطة فيها فترات عمل.", "Days marked with a dot have working periods.")}</p>}
        {allowEmergency && (
          <label className="flex items-center gap-2 rounded-xl border border-line bg-white p-3 text-sm">
            <input type="checkbox" checked={em} onChange={(e) => { setSel(null); setVt(e.target.checked ? "emergency" : "regular"); }} />
            <span><b>{L(locale, "حالة طوارئ", "Emergency case")}</b><span className="block text-muted">{L(locale, "اتُّفق عليها بالهاتف أو الواتساب. لا تأخذ مكانًا من الأماكن، ويمكن تسجيلها على فترة اليوم حتى لو انتهت.", "Agreed by phone or WhatsApp. Takes no place, and can be recorded on today's period even if it ended.")}</span></span>
          </label>
        )}
      </div>
      {auto && data?.needsResidence && (
        <div className="grid gap-2 rounded-xl border border-line bg-white p-3 sm:grid-cols-2">
          <p className="text-sm text-ink-soft sm:col-span-2">{L(locale, "المريض كان حجزه في العيادة. حدّدي مكان إقامته وجنسيته ليُحسب سعر ومكان الأونلاين الصحيح.", "This patient booked a clinic visit. Set where they live and their nationality to get the right online place and price.")}</p>
          <label className="block text-sm">{L(locale, "المريض يقيم في", "Patient lives in")}<select className="input mt-1" value={who.residence} onChange={(e) => setWho({ ...who, residence: e.target.value })}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
          <label className="block text-sm">{L(locale, "جنسية المريض", "Patient's nationality")}<select className="input mt-1" value={who.nationality} onChange={(e) => setWho({ ...who, nationality: e.target.value })}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
        </div>
      )}
      {!data ? <p className="text-sm text-muted">…</p> : !data.sessions.length ? <p className="text-sm text-muted">{data.restDay ? L(locale, "أسبوع راحة: لا توجد فترات في هذا اليوم. للعمل فيه أضف «فترة إضافية ليوم واحد» من صفحة «مواعيد العمل».", "Rest week: no periods on this day. To work it, add an “Extra period, one day” on the Schedule page.") : L(locale, "لا توجد فترات في هذا اليوم.", "No periods on this day.")}</p> : (
        <div className="grid gap-2">
          {data.sessions.map((s) => (
            <button key={s.id} type="button" onClick={() => setSel(s.id)} className={cn("flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-start text-sm", sel === s.id ? "border-crimson bg-blush" : "border-line bg-white")}>
              <b>{fmt(s.startTime)} – {fmt(s.endTime)}</b>
              <span className="flex gap-1"><Occ taken={s.takenR} cap={s.capR} label={L(locale, "عادي", "Regular")} />{s.capU > 0 && <Occ taken={s.takenU} cap={s.capU} label={L(locale, "مستعجل", "Urgent")} />}</span>
            </button>
          ))}
        </div>
      )}
      {sel && em && <p className="rounded-xl bg-paper p-3 text-sm">{data?.prices.emergency == null ? L(locale, "الطوارئ غير متاحة في هذا الفرع (يمكن تفعيلها من إعدادات العيادة).", "Emergencies are not offered at this branch.") : L(locale, `سعر الطوارئ: ${data.prices.emergency}`, `Emergency price: ${data.prices.emergency}`)}</p>}
      {sel && auto && (
        <p className={cn("rounded-xl p-3 text-sm", autoVt === "urgent" ? "bg-blush text-crimson" : autoVt ? "bg-paper" : "bg-blush text-crimson")}>{autoVt === "regular" ? L(locale, `سيُنقل ككشف عادي · ${data?.prices.regular}`, `Will move as regular · ${data?.prices.regular}`) : autoVt === "urgent" ? L(locale, `الأماكن العادية ممتلئة في هذه الفترة، فسيُنقل كمستعجل · ${data?.prices.urgent}. لإبقائه عاديًا اختاري يومًا آخر.`, `Regular places are full here, so it moves as urgent · ${data?.prices.urgent}. To keep it regular, pick another day.`) : L(locale, "هذه الفترة ممتلئة بالكامل، اختاري يومًا آخر.", "This period is completely full; pick another day.")}</p>
      )}
      {sel && !em && !auto && data?.isOnline && <p className="rounded-xl bg-paper p-3 text-sm">{L(locale, "الأونلاين: السعر والمكان يتحددان من إقامة المريض وجنسيته في الخطوة التالية.", "Online: price and place follow the patient's residence and nationality below.")}</p>}
      {sel && !em && !auto && !data?.isOnline && (
        <div className="grid grid-cols-2 gap-2">
          {(["regular", "urgent"] as const).filter((t) => t === "regular" || data?.prices.urgent != null).map((t) => (
            <button key={t} type="button" onClick={() => setVt(t)} className={cn("btn", vt === t ? "btn-primary" : "btn-secondary")}>
              {t === "regular" ? L(locale, "عادي", "Regular") : L(locale, "مستعجل", "Urgent")} · {t === "regular" ? data?.prices.regular : data?.prices.urgent}
            </button>
          ))}
        </div>
      )}
      {sel && !em && data?.paid != null && (!auto || autoVt) && (() => { const d = (vt === "urgent" ? data.prices.urgent ?? 0 : data.prices.regular) - data.paid; return (
        <p className="rounded-xl bg-paper p-3 text-sm">{L(locale, `المدفوع: ${data.paid}`, `Paid: ${data.paid}`)} · {d > 0 ? L(locale, `فرق مطلوب: ${d}`, `Difference due: ${d}`) : d < 0 ? L(locale, `أقل من المدفوع بـ ${-d}`, `${-d} less than paid`) : L(locale, "لا فرق في السعر", "No price difference")}</p>
      ); })()}
    </div>
  );
}

export function StaffReschedule({ bookingId, branches, past, defaultBranch }: { bookingId: string; branches: { id: string; name: string }[]; past: boolean; defaultBranch: string }) {
  const locale = useLocale(); const [open, setOpen] = useState(false); const [pick, setPick] = useState<{ sessionId: string; visitType: PickVt; isOnline?: boolean; residence?: string; nationality?: string } | null>(null); const [reason, setReason] = useState("");
  const [time, setTime] = useState(""); const [byPhone, setByPhone] = useState(false);
  const { run, pending, view } = useRun();
  if (!open) return <button className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>{L(locale, "نقل الموعد", "Move booking")}</button>;
  return (
    <div className="space-y-3 rounded-lg border border-line p-3">
      <SlotPicker branches={branches} defaultBranch={defaultBranch} bookingId={bookingId} onPick={(p) => setPick(p)} onClear={() => setPick(null)} />
      {pick?.isOnline && (
        <div className="space-y-2 rounded-xl border border-line bg-white p-3">
          <label className="block text-sm font-semibold">{L(locale, "الساعة الجديدة للاستشارة", "New consultation time")}<input type="time" className="input mt-1" value={time} onChange={(e) => setTime(e.target.value)} /></label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={cn("btn btn-sm", !byPhone ? "btn-primary" : "btn-secondary")} onClick={() => setByPhone(false)}>{L(locale, "رابط فيديو", "Video link")}</button>
            <button type="button" className={cn("btn btn-sm", byPhone ? "btn-primary" : "btn-secondary")} onClick={() => setByPhone(true)}>{L(locale, "مكالمة هاتفية", "Phone call")}</button>
          </div>
          {!byPhone && <p className="text-xs text-muted">{L(locale, "بعد النقل أضف رابط الفيديو الجديد من صفحة الحجز.", "After moving, add the new video link on the booking page.")}</p>}
        </div>
      )}
      {past && <input className="input" placeholder={L(locale, "سبب نقل حجز بدأت فترته (مطلوب)", "Reason for moving a started booking (required)")} value={reason} onChange={(e) => setReason(e.target.value)} />}
      {view}
      <div className="flex gap-2">
        <button className="btn btn-primary btn-sm" disabled={!pick || pending || (past && !reason.trim()) || (!!pick?.isOnline && !time)} onClick={() => run(() => withClashCheck(locale, (force) => staffRescheduleAction(bookingId, pick!.sessionId, pick!.visitType as "regular" | "urgent", reason || undefined, pick!.isOnline ? { time, byPhone, force, residence: pick!.residence, nationality: pick!.nationality } : undefined)), () => setOpen(false))}>{L(locale, "تأكيد النقل", "Confirm move")}</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>{L(locale, "رجوع", "Back")}</button>
      </div>
    </div>
  );
}

export function ReturnDifference({ bookingId, extra }: { bookingId: string; extra: number }) {
  const locale = useLocale(); const [m, setM] = useState("cash"); const [amt, setAmt] = useState(extra); const [ref, setRef] = useState("");
  const { run, pending, view } = useRun();
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <select className="input" value={m} onChange={(e) => setM(e.target.value)}>{["cash", "instapay", "vodafone_cash", "bank_transfer", "other"].map((k) => <option key={k} value={k}>{k}</option>)}</select>
        <input type="number" className="input" min={1} max={extra} value={amt} onChange={(e) => setAmt(Number(e.target.value))} />
        <input className="input" placeholder={L(locale, "المرجع", "Reference")} value={ref} onChange={(e) => setRef(e.target.value)} />
      </div>
      {view}
      <button className="btn btn-primary btn-sm" disabled={pending || amt <= 0 || amt > extra} onClick={() => run(() => returnDifferenceAction(bookingId, { amount: amt, method: m, reference: ref || undefined }))}>{L(locale, "تم إرجاع المبلغ للمريض", "Money returned to the patient")}</button>
    </div>
  );
}

export function RecordPayment({ bookingId, due, canOverride }: { bookingId: string; due: number; canOverride: boolean }) {
  const locale = useLocale(); const [m, setM] = useState("cash"); const [amt, setAmt] = useState(due); const [ref, setRef] = useState("");
  const { run, pending, view } = useRun();
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <select className="input" value={m} onChange={(e) => setM(e.target.value)}>{["cash", "instapay", "vodafone_cash", "bank_transfer", "other"].map((k) => <option key={k} value={k}>{k}</option>)}</select>
        <input type="number" className="input" value={amt} disabled={!canOverride} onChange={(e) => setAmt(Number(e.target.value))} />
        <input className="input" placeholder={L(locale, "المرجع", "Reference")} value={ref} onChange={(e) => setRef(e.target.value)} />
      </div>
      {view}
      <button className="btn btn-secondary btn-sm" disabled={pending} onClick={() => run(() => recordPaymentAction(bookingId, { method: m, amount: amt, reference: ref || undefined }))}>{L(locale, "تسجيل الدفعة", "Record payment")}</button>
    </div>
  );
}

