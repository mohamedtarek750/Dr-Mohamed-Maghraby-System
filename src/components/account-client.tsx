"use client";
import { sendUpload } from "@/lib/upload-client";
import { useEffect, useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { MessageCircle, Upload } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Alert, Field, Submit, useErr } from "./ui/form";
import { signOutAction } from "@/app/actions/auth";
import { availabilityAction, cancelBookingAction, rescheduleAction, payAgainAction, uploadPatientDocumentAction, cancelPendingRescheduleAction } from "@/app/actions/booking";
import { L, cn, money } from "@/lib/l";

export function SignOutButton({ label }: { label: string }) {
  const router = useRouter();
  return <button className="btn btn-ghost btn-sm" onClick={async () => { await signOutAction(); router.replace("/"); router.refresh(); }}>{label}</button>;
}

export function Countdown({ until }: { until: string }) {
  const locale = useLocale(); const router = useRouter();
  const [left, setLeft] = useState(() => new Date(until).getTime() - Date.now());
  useEffect(() => {
    const t = setInterval(() => { const l = new Date(until).getTime() - Date.now(); setLeft(l); if (l <= 0) { clearInterval(t); router.refresh(); } }, 1000);
    return () => clearInterval(t);
  }, [until, router]);
  const s = Math.max(0, Math.floor(left / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const ends = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { timeZone: "Africa/Cairo", weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(until));
  return (
    <div className="rounded-xl bg-warn-soft p-3 text-warn" role="timer" aria-live="off">
      <p className="text-sm">{L(locale, "مكانك محجوز مؤقتًا حتى", "Your place is held until")} <b>{ends}</b></p>
      {h < 24 && <p className="mt-1 font-mono text-2xl font-bold" dir="ltr">{h > 0 ? `${h}:` : ""}{String(m).padStart(2, "0")}:{String(sec).padStart(2, "0")}</p>}
    </div>
  );
}

export function WhatsAppButtons({ numbers, message }: { numbers: string[]; message: string }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {numbers.map((n) => (
        <a key={n} href={`https://wa.me/2${n}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener" className="btn btn-secondary">
          <MessageCircle size={18} className="text-ok" /> <span dir="ltr">{n}</span>
        </a>
      ))}
    </div>
  );
}

/** Manual transfer: the receipt image and the transaction reference are sent together, inside the receipt window. */
export function ReceiptUpload({ bookingId, patientId, uploaded }: { bookingId: string; patientId: string; uploaded: number }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [e, setE] = useState<string | null>(null); const [ok, setOk] = useState(false); const [pending, start] = useTransition();
  return (
    <form className="space-y-2" onSubmit={(ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.currentTarget); fd.set("bookingId", bookingId); fd.set("patientId", patientId); fd.set("docType", "receipt");
      start(async () => { const r = await sendUpload(fd, uploadPatientDocumentAction); if (r.ok) { setOk(true); router.refresh(); } else setE(r.error); });
    }}>
      {e && <Alert>{err(e)}</Alert>}
      {(ok || uploaded > 0) && <Alert kind="ok">{L(locale, "وصلتنا صورة التحويل ورقم العملية. سنراجعهما ونؤكد حجزك.", "We received the receipt and the transaction reference. We will check them and confirm your booking.")}</Alert>}
      <label className="label" htmlFor="rcpt">{L(locale, "صورة إيصال التحويل", "Transfer receipt image")}</label>
      <input id="rcpt" name="file" type="file" accept="image/*,application/pdf" required className="input py-2 text-sm" />
      <label className="label" htmlFor="tref">{L(locale, "رقم العملية (المرجع) من رسالة التحويل", "Transaction reference from the transfer message")}</label>
      <input id="tref" name="transferRef" required minLength={4} maxLength={60} dir="ltr" inputMode="text" autoComplete="off" className="input" placeholder="e.g. 123456789012" />
      <Submit pending={pending} className="w-full"><Upload size={16} />{L(locale, "إرسال الإيصال ورقم العملية", "Send receipt and reference")}</Submit>
    </form>
  );
}

/**
 * The clinic changed this period's time: the patient may move once for free (same clinic, same visit type)
 * or cancel with a full refund, until the appointment starts.
 */
export function FreeChange({ bookingId, branchId, visitType, who, paid }: { bookingId: string; branchId: string; visitType: "regular" | "urgent"; who?: { residence: string; nationality: string }; paid: number }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [mode, setMode] = useState<"move" | "cancel" | null>(null);
  const [days, setDays] = useState<Record<string, Day> | null>(null); const [date, setDate] = useState<string | null>(null);
  const [period, setPeriod] = useState<string | null>(null);
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  useEffect(() => { if (mode === "move") { setDays(null); availabilityAction(branchId, who).then((r) => r.ok && setDays((r.data as { days: Record<string, Day> }).days)); } }, [mode, branchId, who]);
  const fmt = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${locale === "ar" ? (h < 12 ? "ص" : "م") : h < 12 ? "AM" : "PM"}`; };
  const fits = (p: Period) => visitType === "urgent" ? p.state === "available" || p.state === "urgent_only" : p.state === "available";
  return (
    <div className="space-y-3">
      {e && <Alert>{err(e)}</Alert>}
      {!mode && (
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" className="btn btn-primary" onClick={() => setMode("move")}>{L(locale, "نقل الموعد مجانًا", "Move it for free")}</button>
          <button type="button" className="btn btn-secondary" onClick={() => setMode("cancel")}>{L(locale, "إلغاء واسترداد المبلغ كاملًا", "Cancel with a full refund")}</button>
        </div>
      )}
      {mode === "move" && (
        <div className="space-y-3 rounded-xl border border-line p-4">
          {!days ? <p className="text-sm text-muted">{L(locale, "جارٍ التحميل…", "Loading…")}</p> : (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {Object.entries(days).filter(([, d]) => d.periods.some(fits)).map(([d]) => (
                <button key={d} type="button" onClick={() => { setDate(d); setPeriod(null); }} className={cn("shrink-0 rounded-xl border px-3 py-2 text-sm", date === d ? "border-crimson bg-blush" : "border-line")}>
                  {new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(d + "T12:00:00Z"))}
                </button>
              ))}
            </div>
          )}
          {date && days?.[date] && (
            <div className="grid gap-2">
              {days[date].periods.filter(fits).map((p) => (
                <button key={p.id} type="button" onClick={() => setPeriod(p.id)} className={cn("rounded-xl border p-3 text-start text-sm", period === p.id ? "border-crimson bg-blush" : "border-line")}>{fmt(p.startTime)} – {fmt(p.endTime)}</button>
              ))}
            </div>
          )}
          <p className="text-sm text-muted">{L(locale, "النقل مجاني ومرة واحدة فقط، ولا يُحسب من عدد مرات التغيير.", "This move is free, once only, and does not count toward your changes.")}</p>
          <div className="flex gap-2">
            <button className="btn btn-primary flex-1" disabled={!period || pending} onClick={() => start(async () => { const r = await rescheduleAction(bookingId, period!, visitType); if (r.ok) { setMode(null); router.refresh(); } else setE(r.error); })}>{L(locale, "تأكيد النقل", "Confirm move")}</button>
            <button className="btn btn-secondary" onClick={() => setMode(null)}>{L(locale, "رجوع", "Back")}</button>
          </div>
        </div>
      )}
      {mode === "cancel" && (
        <div className="space-y-3 rounded-xl border border-line p-4">
          <p className="text-sm">{L(locale, `سيُلغى الحجز ويُرد إليك المبلغ المدفوع كاملًا (${money(paid, locale)}).`, `The booking will be cancelled and everything you paid (${money(paid, locale)}) returned.`)}</p>
          <div className="flex gap-2">
            <button className="btn btn-primary flex-1" disabled={pending} onClick={() => start(async () => { const r = await cancelBookingAction(bookingId); if (r.ok) router.refresh(); else setE(r.error); })}>{L(locale, "تأكيد الإلغاء", "Confirm cancellation")}</button>
            <button className="btn btn-secondary" onClick={() => setMode(null)}>{L(locale, "تراجع", "Keep it")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function CancelBooking({ bookingId, refund }: { bookingId: string; refund: number }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [confirm, setConfirm] = useState(false); const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  if (!confirm) return <button className="btn btn-secondary w-full" onClick={() => setConfirm(true)}>{L(locale, "إلغاء الحجز", "Cancel booking")}</button>;
  return (
    <div className="space-y-3 rounded-xl border border-line p-4">
      {e && <Alert>{err(e)}</Alert>}
      <p className="text-sm">{refund > 0 ? L(locale, `سيتم إلغاء الحجز وطلب استرداد ${money(refund, locale)} بعد مراجعة العيادة.`, `The booking will be cancelled and a refund of ${money(refund, locale)} requested, subject to the clinic's approval.`) : L(locale, "سيتم إلغاء الحجز وتحرير المكان.", "The booking will be cancelled and the place released.")}</p>
      <div className="flex gap-2">
        <button className="btn btn-primary flex-1" disabled={pending} onClick={() => start(async () => { const r = await cancelBookingAction(bookingId); if (r.ok) router.refresh(); else setE(r.error); })}>{L(locale, "تأكيد الإلغاء", "Confirm cancellation")}</button>
        <button className="btn btn-secondary" onClick={() => setConfirm(false)}>{L(locale, "تراجع", "Keep it")}</button>
      </div>
    </div>
  );
}

type Day = { state: string; periods: { id: string; startTime: string; endTime: string; state: string }[] };
type Period = Day["periods"][number];
export function RescheduleFlow({ bookingId, currentBranchId, branches, paid }: { bookingId: string; currentBranchId: string; branches: { id: string; name: string; urgentOffered: boolean; regular: number; urgent: number }[]; paid: number }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  const [open, setOpen] = useState(false); const [branchId, setBranchId] = useState(currentBranchId);
  const [days, setDays] = useState<Record<string, Day> | null>(null); const [date, setDate] = useState<string | null>(null);
  const [period, setPeriod] = useState<string | null>(null); const [vt, setVt] = useState<"regular" | "urgent">("regular");
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  useEffect(() => { if (open) { setDays(null); availabilityAction(branchId).then((r) => r.ok && setDays((r.data as { days: Record<string, Day> }).days)); } }, [open, branchId]);
  const br = branches.find((b) => b.id === branchId)!;
  const target = vt === "urgent" ? br.urgent : br.regular;
  const diff = target - paid;
  if (!open) return <button className="btn btn-secondary w-full" onClick={() => setOpen(true)}>{L(locale, "تغيير الموعد", "Change appointment")}</button>;
  const fmt = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${locale === "ar" ? (h < 12 ? "ص" : "م") : h < 12 ? "AM" : "PM"}`; };
  return (
    <div className="space-y-3 rounded-xl border border-line p-4">
      {e && <Alert>{err(e)}</Alert>}
      <Field label={L(locale, "الفرع", "Clinic")}>{(id) => <select id={id} className="input" value={branchId} onChange={(x) => { setBranchId(x.target.value); setDate(null); setPeriod(null); }}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}</Field>
      {!days ? <p className="text-sm text-muted">{L(locale, "جارٍ التحميل…", "Loading…")}</p> : (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {Object.entries(days).filter(([, d]) => d.state === "available").map(([d]) => (
            <button key={d} type="button" onClick={() => { setDate(d); setPeriod(null); }} className={cn("shrink-0 rounded-xl border px-3 py-2 text-sm", date === d ? "border-crimson bg-blush" : "border-line")}>
              {new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(d + "T12:00:00Z"))}
            </button>
          ))}
        </div>
      )}
      {date && days?.[date] && (
        <div className="grid gap-2">
          {days[date].periods.filter((p) => p.state === "available" || p.state === "urgent_only").map((p) => (
            <button key={p.id} type="button" onClick={() => { setPeriod(p.id); setVt(p.state === "urgent_only" ? "urgent" : "regular"); }} className={cn("rounded-xl border p-3 text-start text-sm", period === p.id ? "border-crimson bg-blush" : "border-line")}>
              {fmt(p.startTime)} – {fmt(p.endTime)} {p.state === "urgent_only" && <span className="text-warn">· {L(locale, "المستعجل فقط", "urgent only")}</span>}
            </button>
          ))}
        </div>
      )}
      {false && (
        <div className="flex gap-2 text-sm">
          {(["regular", "urgent"] as const).map((t) => <label key={t} className="flex items-center gap-1"><input type="radio" checked={vt === t} onChange={() => setVt(t)} className="accent-[#a32035]" />{t === "regular" ? L(locale, "عادي", "Regular") : L(locale, "مستعجل", "Urgent")}</label>)}
        </div>
      )}
      {period && <p className="text-sm">{diff > 0 ? L(locale, `ستدفع الفرق فقط: ${money(diff, locale)}`, `You will pay only the difference: ${money(diff, locale)}`) : L(locale, "النقل مجاني.", "Moving is free.")}</p>}
      <div className="flex gap-2">
        <button className="btn btn-primary flex-1" disabled={!period || pending} onClick={() => start(async () => { const r = await rescheduleAction(bookingId, period!, vt); if (r.ok) { setOpen(false); router.refresh(); } else setE(r.error); })}>{L(locale, "تأكيد النقل", "Confirm move")}</button>
        <button className="btn btn-secondary" onClick={() => setOpen(false)}>{L(locale, "إلغاء", "Cancel")}</button>
      </div>
    </div>
  );
}

function MethodPicker({ methods, onPay, pending }: { methods: { key: string; name: string }[]; onPay: (k: string) => void; pending: boolean }) {
  const locale = useLocale(); const [m, setM] = useState(methods[0]?.key ?? "");
  return (
    <div className="space-y-2">
      <select className="input" value={m} onChange={(e) => setM(e.target.value)} aria-label={L(locale, "طريقة الدفع", "Payment method")}>{methods.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select>
      <button className="btn btn-primary w-full" disabled={!m || pending} onClick={() => onPay(m)}>{L(locale, "ادفع الآن", "Pay now")}</button>
    </div>
  );
}

export function PayAgain({ bookingId, methods }: { bookingId: string; methods: { key: string; name: string }[] }) {
  const err = useErr(); const router = useRouter();
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  return (<>{e && <Alert>{err(e)}</Alert>}<MethodPicker methods={methods} pending={pending} onPay={(k) => start(async () => { const r = await payAgainAction(bookingId, k); if (!r.ok) return setE(r.error); const u = r.data!.redirectUrl; if (u.startsWith("http")) window.location.href = u; else router.push(u); })} /></>);
}

export function PayDifference({ bookingId, amount, methods, until }: { bookingId: string; amount: number; methods: { key: string; name: string }[]; until: string }) {
  const locale = useLocale(); const router = useRouter(); const err = useErr();
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  return (
    <div className="card space-y-3 border-crimson/30 p-5">
      <h2 className="font-bold">{L(locale, `ادفع فرق السعر (${money(amount, locale)}) لإتمام نقل الموعد`, `Pay the difference (${money(amount, locale)}) to complete the move`)}</h2>
      <p className="text-sm text-ink-soft">{L(locale, "الموعد الجديد محجوز لك مؤقتًا. موعدك الحالي يبقى كما هو إذا لم يكتمل الدفع.", "The new slot is held for you. Your current appointment stays as it is if the payment does not complete.")}</p>
      <Countdown until={until} />
      {e && <Alert>{err(e)}</Alert>}
      <MethodPicker methods={methods} pending={pending} onPay={(k) => start(async () => { const r = await payAgainAction(bookingId, k); if (!r.ok) return setE(r.error); const u = r.data!.redirectUrl; if (u.startsWith("http")) window.location.href = u; else router.push(u); })} />
      <button className="btn btn-ghost btn-sm" onClick={() => start(async () => { await cancelPendingRescheduleAction(bookingId); router.refresh(); })}>{L(locale, "تراجع عن النقل", "Keep my current appointment")}</button>
    </div>
  );
}
