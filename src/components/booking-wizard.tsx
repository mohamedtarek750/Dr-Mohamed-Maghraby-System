"use client";
import { sendUpload } from "@/lib/upload-client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { motion } from "motion/react";
import { MapPin, Video, Check, ChevronLeft, AlertTriangle } from "lucide-react";
import { useRouter, Link } from "@/i18n/navigation";
import { StepTransition } from "./motion";
import { Alert, Field, Submit, useErr } from "./ui/form";
import { LoginForm, SignupForm, VerifyEmailStep, TwoFactorChoice } from "./auth-forms";
import { availabilityAction, wizardStateAction, createProfileAction, paymentOptionsAction, createHoldAction, uploadPatientDocumentAction, onlinePriceAction, joinWaitlistAction, lastResidenceAction, onlineQuoteAction } from "@/app/actions/booking";
import { signOutAction } from "@/app/actions/auth";
import { sortedCountries } from "@/lib/countries";
import { L, cn, money } from "@/lib/l";

export type WizardBranch = {
  id: string; slug: string; nameAr: string; nameEn: string; addressAr: string; addressEn: string; isOnline: boolean;
  prices: { regular: number; urgent: number; urgentOffered: boolean }; daysText: string;
};
export type WizardPolicy = { rescheduleCutoffHours: number; maxReschedules: number; cancelCutoffHours: number; refundPercent: number; holdOnlineMin: number; holdTransferMin: number; receiptWindowMin?: number; whatsapp?: string };
/** One label for every day or period a patient cannot book, whatever the reason (fully booked or the clinic is closed). */
import { UNAVAILABLE, dayLook, periodLook } from "@/lib/availability-look";
type Period = { id: string; startTime: string; endTime: string; startsAt: string; state: "available" | "urgent_only" | "full" | "closed" };
type Days = Record<string, { state: "available" | "full" | "none"; periods: Period[] }>;
type Profile = { id: string; fullName: string; age: number | null; phone: string; visited?: boolean };
type Method = { key: string; nameAr: string; nameEn: string; channel: string; instant: boolean; group: string; instructionsAr: string | null; instructionsEn: string | null };

const STEPS = ["branch", "date", "period", "patient", "residence", "review", "payment"] as const;
type Step = (typeof STEPS)[number];
const KEY = "mm_wizard_v1";

function fmtT(t: string, locale: string) {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${locale === "ar" ? (h < 12 ? "ص" : "م") : h < 12 ? "AM" : "PM"}`;
}
function localTime(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { hour: "2-digit", minute: "2-digit", weekday: "short" }).format(new Date(iso));
}
const dayLabel = (d: string, locale: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { timeZone: "UTC", ...opts }).format(new Date(d + "T12:00:00Z"));

/** `again`: book another person into the same period (from a booking page): branch, day and period are chosen already. */
export function BookingWizard({ branches, policy, initialBranch, again }: { branches: WizardBranch[]; policy: WizardPolicy; initialBranch?: string; again?: { date: string; period: string; after: string | null } }) {
  const locale = useLocale(); const router = useRouter(); const err = useErr();
  const en = locale === "en";
  const [step, setStep] = useState<Step>("branch");
  const [branchId, setBranchId] = useState<string | null>(null);
  const [days, setDays] = useState<Days | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period | null>(null);
  const [visitType, setVisitType] = useState<"regular" | "urgent">("regular");
  const [account, setAccount] = useState<{ signedIn: boolean; verified?: boolean; profiles?: Profile[]; staff?: boolean } | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState<boolean | null>(null);
  const [consents, setConsents] = useState({ terms: false, privacy: false, telemedicine: false });
  const [methods, setMethods] = useState<Method[] | null>(null);
  const [method, setMethod] = useState<string | null>(null);
  const [residence, setResidence] = useState<{ country: string; nationality: string; passportDocId: string | null; price: number | null }>({ country: "", nationality: "", passportDocId: null, price: null });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [fullHint, setFullHint] = useState<Period | null>(null);
  const [againPeriod, setAgainPeriod] = useState<string | null>(null);

  const branch = branches.find((b) => b.id === branchId) || null;

  // restore selection (e.g. after signing in) — never patient data
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(KEY);
      const init = initialBranch ? branches.find((b) => b.slug === initialBranch) : null;
      if (init && again && !init.isOnline) { setBranchId(init.id); setDate(again.date); setPeriod(null); setVisitType("regular"); setAgainPeriod(again.period); setStep("period"); return; }
      if (raw) {
        const s = JSON.parse(raw);
        if (s.branchId && branches.some((b) => b.id === s.branchId)) { setBranchId(s.branchId); setDate(s.date ?? null); setVisitType(s.visitType ?? "regular"); setStep(s.step ?? "date"); if (s.period) setPeriod(s.period); return; }
      }
      if (init) { setBranchId(init.id); setStep("date"); }
    } catch { /* ignore */ }
  }, [branches, initialBranch, again]);
  // once the day's periods are loaded, pick the same period (its current state decides regular or urgent)
  useEffect(() => {
    if (!againPeriod || !days || !date) return;
    const p = days[date]?.periods.find((x) => x.id === againPeriod);
    setAgainPeriod(null);
    if (!p || p.state === "full" || p.state === "closed") return;
    setPeriod(p);
    if (p.state === "urgent_only") { setVisitType("urgent"); setFullHint(p); } else { setVisitType("regular"); setFullHint(null); }
  }, [againPeriod, days, date]);
  useEffect(() => {
    try { sessionStorage.setItem(KEY, JSON.stringify({ branchId, date, visitType, step: step === "payment" ? "review" : step, period })); } catch { /* ignore */ }
  }, [branchId, date, visitType, step, period]);

  const whoReady = !!residence.country && !!residence.nationality;
  const onlineBranch = !!branches.find((b) => b.id === branchId)?.isOnline;
  const loadDays = (id: string) => availabilityAction(id, onlineBranch && whoReady ? { residence: residence.country, nationality: residence.nationality } : undefined);
  useEffect(() => {
    if (!branchId) return;
    setDays(null);
    if (onlineBranch && !whoReady) return; // online: ask where the patient lives first, then show only days they can book
    loadDays(branchId).then((r) => { if (r.ok) setDays((r.data as { days: Days }).days); else setError(r.error); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId, onlineBranch, whoReady, residence.country, residence.nationality]);
  const refreshAccount = () => wizardStateAction().then((r) => { if (r.ok) setAccount(r.data as typeof account); });
  useEffect(() => { refreshAccount(); }, []);
  // per period: manual transfer is hidden when the period already has its share of transfers waiting
  const [methodsFor, setMethodsFor] = useState<string | null>(null);
  useEffect(() => {
    const key = `${branchId}:${period?.id ?? ""}`;
    if (branchId && step === "payment" && (!methods || methodsFor !== key)) paymentOptionsAction(branchId, period?.id).then((r) => { if (r.ok) { setMethods(r.data as Method[]); setMethodsFor(key); } });
  }, [branchId, step, methods, methodsFor, period?.id]);

  const idx = STEPS.indexOf(step);
  const go = (s: Step) => { setError(null); setStep(s); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const price = branch ? (branch.isOnline ? residence.price ?? 0 : visitType === "urgent" ? branch.prices.urgent : branch.prices.regular) : 0;
  const patient = account?.profiles?.find((p) => p.id === patientId);

  const stepTitle: Record<Step, string> = {
    branch: L(locale, "اختر العيادة", "Choose a clinic"), date: L(locale, "اختر اليوم", "Choose a day"),
    period: L(locale, "اختر الفترة ونوع الكشف", "Choose the period and visit type"), patient: L(locale, "بيانات المريض", "Patient details"), residence: L(locale, "مكان الإقامة والجنسية", "Residence and nationality"),
    review: L(locale, "مراجعة الحجز", "Review"), payment: L(locale, "الدفع", "Payment"),
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      {/* progress */}
      <ol className="mb-6 flex items-center gap-1.5" aria-label={L(locale, "خطوات الحجز", "Booking steps")}>
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1" aria-current={i === idx ? "step" : undefined}>
            <div className="h-1.5 overflow-hidden rounded-full bg-line">
              <motion.div className="h-full rounded-full bg-crimson" initial={false} animate={{ width: i < idx ? "100%" : i === idx ? "50%" : "0%" }} transition={{ duration: 0.3 }} />
            </div>
          </li>
        ))}
      </ol>
      <div className="mb-5 flex items-center gap-3">
        {idx > 0 && <button type="button" onClick={() => go(step === "patient" && branch?.isOnline ? "date" : step === "review" && !branch?.isOnline ? "patient" : STEPS[idx - 1])} className="btn btn-ghost btn-sm px-2" aria-label={L(locale, "رجوع", "Back")}><ChevronLeft size={20} className="rtl-flip" /></button>}
        <div>
          <p className="text-xs font-semibold text-muted">{L(locale, `الخطوة ${idx + 1} من ${STEPS.length}`, `Step ${idx + 1} of ${STEPS.length}`)}</p>
          <h1 className="text-2xl font-bold">{stepTitle[step]}</h1>
        </div>
      </div>
      {error && <div className="mb-4"><Alert>{err(error)}</Alert></div>}

      <StepTransition stepKey={step}>
        {step === "branch" && (
          <div className="grid gap-3">
            {branches.map((b) => (
              <button key={b.id} type="button" onClick={() => { setBranchId(b.id); setDate(null); setPeriod(null); go("date"); }}
                className={cn("card flex w-full items-start gap-4 p-5 text-start transition hover:border-crimson", branchId === b.id && "border-crimson ring-2 ring-crimson/20")}>
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-blush text-crimson">{b.isOnline ? <Video size={20} /> : <MapPin size={20} />}</span>
                <span className="flex-1">
                  <span className="block text-lg font-bold">{en ? b.nameEn : b.nameAr}</span>
                  <span className="mt-1 block text-sm text-ink-soft">{en ? b.addressEn : b.addressAr}</span>
                  <span className="mt-1 block text-sm text-muted">{b.daysText}</span>
                  <span className="mt-2 flex flex-wrap gap-2 text-sm">
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}

        {step === "date" && branch?.isOnline && !whoReady && (
          <WhereFrom value={residence} onChange={(c, n) => setResidence({ ...residence, country: c, nationality: n, price: null })} />
        )}
        {step === "date" && (!branch?.isOnline || whoReady) && (
          <div>
            {branch?.isOnline && <button type="button" className="btn btn-secondary btn-sm mb-3" onClick={() => setResidence({ ...residence, country: "", nationality: "", price: null })}>{L(locale, "تغيير مكان الإقامة أو الجنسية", "Change residence or nationality")}</button>}
            {!days ? <p className="py-10 text-center text-muted">{L(locale, "جارٍ تحميل المواعيد…", "Loading availability…")}</p> : (
              <>
                <div className="mb-3 flex flex-wrap gap-3 text-xs text-ink-soft">
                  <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-ok-soft ring-1 ring-ok/40" />{L(locale, "متاح", "Available")}</span>
                  <span className="flex items-center gap-1"><span className="h-3 w-3 rounded bg-line" />{L(locale, UNAVAILABLE[0], UNAVAILABLE[1])}</span>
                  <span className="flex items-center gap-1"><span className="h-3 w-3 rounded border border-dashed border-line" />{L(locale, "لا توجد عيادة", "No clinic")}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {Object.entries(days).filter(([, d]) => d.state !== "none").map(([d, info]) => {
                    // a full day (not yet closed) still opens, to join its waiting list
                    const { full, waitable } = dayLook(info);
                    return (
                      <motion.button key={d} type="button" whileTap={{ scale: 0.96 }} disabled={full && !waitable} aria-disabled={full && !waitable}
                        onClick={() => {
                          setDate(d); setPeriod(null);
                          const only = info.periods.filter((p) => p.state === "available");
                          const open = info.periods.filter((p) => p.state === "available" || p.state === "urgent_only");
                          if (branch?.isOnline && open.length) { setPeriod(only[0] ?? open[0]); setVisitType("regular"); setFullHint(null); go("patient"); } else go("period");
                        }}
                        className={cn("rounded-xl border p-3 text-center", full ? cn("border-line bg-line/60 text-muted line-through", waitable ? "hover:border-ink-soft" : "cursor-not-allowed") : "border-ok/30 bg-ok-soft text-ink hover:border-ok", date === d && "ring-2 ring-crimson")}>
                        <span className="block text-xs">{dayLabel(d, locale, { weekday: "long" })}</span>
                        <span className="block text-lg font-bold">{dayLabel(d, locale, { day: "numeric" })}</span>
                        <span className="block text-xs">{dayLabel(d, locale, { month: "short" })}</span>
                        <span className="sr-only">{full ? L(locale, UNAVAILABLE[0], UNAVAILABLE[1]) : L(locale, "متاح", "Available")}</span>
                      </motion.button>
                    );
                  })}
                </div>
                {Object.values(days).some((d) => d.state === "full") && <p className="mt-3 text-xs text-muted">{L(locale, "اضغط على يوم غير متاح لتنضم لقائمة الانتظار، ونراسلك لو فرغ مكان.", "Tap an unavailable day to join its waiting list; we will email you if a place opens up.")}</p>}
                {Object.values(days).every((d) => d.state === "none") && <Alert kind="info">{L(locale, "لا توجد مواعيد متاحة حاليًا لهذا الفرع.", "No periods are open for this clinic right now.")}</Alert>}
              </>
            )}
          </div>
        )}

        {step === "period" && days && date && (
          <div className="space-y-3">
            {again && <Alert kind="info">{L(locale, "تحجز لشخص آخر في الموعد نفسه. لكل شخص حجز وملف واستمارة خاصة به، ويُدفع كل حجز على حدة.", "You are booking another person into the same time. Each person has their own booking, file and form, and each booking is paid on its own.")}</Alert>}
            <p className="text-ink-soft">{dayLabel(date, locale, { weekday: "long", day: "numeric", month: "long" })}</p>
            {days[date]?.periods.map((p) => {
              const { disabled } = periodLook(p);
              const label = p.state === "available" ? L(locale, "متاح", "Available") : p.state === "urgent_only" ? (branch?.isOnline && date === new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date()) ? L(locale, "متاح اليوم كمستعجل فقط", "Available today as urgent only") : L(locale, "الكشف العادي مكتمل — المستعجل متاح", "Regular full — urgent available")) : p.state === "closed" ? L(locale, "الحجز مغلق", "Booking closed") : L(locale, UNAVAILABLE[0], UNAVAILABLE[1]);
              return (
                <button key={p.id} type="button" disabled={disabled}
                  onClick={() => { setPeriod(p); if (p.state === "urgent_only") { setVisitType("urgent"); setFullHint(p); } else { setVisitType("regular"); setFullHint(null); } }}
                  className={cn("card flex w-full items-center justify-between gap-3 p-4 text-start", disabled ? "cursor-not-allowed bg-paper text-muted" : "hover:border-crimson", period?.id === p.id && "border-crimson ring-2 ring-crimson/20")}>
                  <span>
                    <span className="block font-bold">{fmtT(p.startTime, locale)} – {fmtT(p.endTime, locale)} <span className="text-xs font-normal text-muted">{L(locale, "(بتوقيت القاهرة)", "(Cairo time)")}</span></span>
                    {branch?.isOnline && <span className="block text-xs text-muted">{L(locale, "بتوقيت جهازك:", "Your device time:")} {localTime(p.startsAt, locale)}</span>}
                  </span>
                  <span className={cn("chip", p.state === "available" ? "bg-ok-soft text-ok" : p.state === "urgent_only" ? "bg-warn-soft text-warn" : "bg-line text-muted")}>{label}</span>
                </button>
              );
            })}
            {days[date]?.periods.some((p) => p.state === "full") && <WaitlistBox periods={days[date].periods.filter((p) => p.state === "full")} signedIn={!!account?.signedIn} who={branch?.isOnline && whoReady ? { residence: residence.country, nationality: residence.nationality } : undefined} />}
            {period && (
              <div className="card mt-4 space-y-3 p-4">
                {fullHint && (
                  <Alert kind="warn">
                    <p className="font-semibold">{L(locale, "الكشف العادي في هذه الفترة مكتمل.", "Regular visits in this period are full.")}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => { setVisitType("urgent"); go("patient"); }}>{L(locale, `احجز كشفًا مستعجلًا (${money(branch!.prices.urgent, locale)})`, `Book an urgent visit (${money(branch!.prices.urgent, locale)})`)}</button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setPeriod(null); setVisitType("regular"); go("date"); }}>{L(locale, "اختر يومًا آخر لكشف عادي", "Pick another day for a regular visit")}</button>
                    </div>
                  </Alert>
                )}
                {!fullHint && <button type="button" className="btn btn-primary w-full" onClick={() => go("patient")}>{L(locale, "التالي", "Next")}</button>}
              </div>
            )}
          </div>
        )}

        {step === "patient" && (
          <PatientStep account={account} refresh={refreshAccount} patientId={patientId} setPatientId={setPatientId} skip={again?.after ?? null}
            followUp={followUp} setFollowUp={setFollowUp} onNext={() => go(branch?.isOnline ? "residence" : "review")} />
        )}

        {step === "residence" && branch && patientId && (
          <ResidenceStep branchId={branch.id} sessionId={period?.id ?? null} patientId={patientId} visitType={visitType} setVisitType={setVisitType} value={residence} onChange={setResidence} onNext={() => go("review")} onOtherDay={() => { setPeriod(null); setDate(null); go("date"); }} />
        )}

        {step === "review" && branch && period && patient && (
          <div className="space-y-4">
            <dl className="card divide-y divide-line">
              {[
                [L(locale, "العيادة", "Clinic"), en ? branch.nameEn : branch.nameAr],
                [L(locale, "اليوم", "Day"), dayLabel(date!, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" })],
                [L(locale, "الفترة", "Period"), branch.isOnline ? L(locale, "يحدد فريق العيادة الساعة بالتنسيق معك بعد الحجز", "The clinic team will arrange the time with you after booking") : `${fmtT(period.startTime, locale)} – ${fmtT(period.endTime, locale)}`],
                ...(branch.isOnline && !(visitType === "urgent" && residence.country === "EG") ? [] : [[L(locale, "نوع الكشف", "Visit type"), visitType === "urgent" ? L(locale, "كشف مستعجل", "Urgent visit") : L(locale, "كشف عادي", "Regular visit")]]),
                [L(locale, "المريض", "Patient"), patient.fullName],
                [L(locale, "السعر", "Price"), money(price, locale)],
              ].map(([k, v]) => <div key={k} className="flex justify-between gap-4 px-4 py-3"><dt className="text-muted">{k}</dt><dd className="text-end font-semibold">{v}</dd></div>)}
            </dl>
            <Alert kind="info">
              {!branch.isOnline && <p className="font-semibold">{L(locale, "الدخول بأسبقية الحضور داخل الفترة.", "Entry is in order of arrival within the period.")}</p>}
              <p className="mt-1">{L(locale,
                `بعد الدفع لا يمكن تغيير الموعد أو إلغاؤه من الموقع. للتغيير أو الإلغاء تواصل مع فريق العيادة على واتساب${policy.whatsapp ? ` ${policy.whatsapp}` : ""}، وسيتفق معك على أي فرق أو مبلغ يُرد.`,
                `Once paid, the appointment cannot be changed or cancelled on the website. To change or cancel it, contact the clinic team on WhatsApp${policy.whatsapp ? ` ${policy.whatsapp}` : ""}; they will arrange any difference or refund with you.`)}</p>
              <p className="mt-1 text-xs">{L(locale, "في الطوارئ توجّه لأقرب مستشفى أو اتصل بالإسعاف 123.", "In an emergency go to the nearest hospital or call the ambulance on 123.")}</p>
            </Alert>
            <div className="space-y-3">
              <Check2 checked={consents.terms} onChange={(v) => setConsents({ ...consents, terms: v })}>
                {L(locale, "أوافق على ", "I accept the ")}<Link href="/legal/terms" target="_blank" className="text-crimson underline">{L(locale, "شروط الاستخدام", "terms of use")}</Link>{L(locale, " و", " and the ")}<Link href="/legal/booking-policy" target="_blank" className="text-crimson underline">{L(locale, "سياسة الحجز والإلغاء", "booking and cancellation policy")}</Link>
              </Check2>
              <Check2 checked={consents.privacy} onChange={(v) => setConsents({ ...consents, privacy: v })}>
                {L(locale, "أوافق على ", "I accept the ")}<Link href="/legal/privacy" target="_blank" className="text-crimson underline">{L(locale, "سياسة الخصوصية", "privacy policy")}</Link>{L(locale, " ومعالجة البيانات الصحية لهذا الحجز", " and the processing of health data for this booking")}
              </Check2>
              {branch.isOnline && (
                <Check2 checked={consents.telemedicine} onChange={(v) => setConsents({ ...consents, telemedicine: v })}>
                  {L(locale, "أوافق على ", "I accept the ")}<Link href="/legal/telemedicine" target="_blank" className="text-crimson underline">{L(locale, "شروط الاستشارة عن بُعد", "telemedicine consent")}</Link>
                </Check2>
              )}
            </div>
            <button type="button" className="btn btn-primary w-full" disabled={!consents.terms || !consents.privacy || (branch.isOnline && !consents.telemedicine)} onClick={() => go("payment")}>
              {L(locale, "المتابعة للدفع", "Continue to payment")}
            </button>
          </div>
        )}

        {step === "payment" && branch && period && patientId && (
          <div className="space-y-4">
            <p className="text-ink-soft">{L(locale, "المبلغ المطلوب:", "Amount due:")} <b className="text-ink">{money(price, locale)}</b></p>
            {!methods ? <p className="text-muted">{L(locale, "جارٍ التحميل…", "Loading…")}</p> : (
              <fieldset className="space-y-2">
                <legend className="label mb-2">{L(locale, "اختر طريقة الدفع", "Choose how to pay")}</legend>
                {methods.filter((m) => m.channel === "gateway").map((m) => (
                  <label key={m.key} className={cn("card flex cursor-pointer items-center gap-3 p-4", method === m.key && "border-crimson ring-2 ring-crimson/20")}>
                    <input type="radio" name="pm" className="h-4 w-4 accent-[#a32035]" checked={method === m.key} onChange={() => setMethod(m.key)} />
                    <span>{en ? m.nameEn : m.nameAr}{!m.instant && <span className="block text-xs text-warn">{L(locale, "غير فوري: المكان لا يُحجز لك إلا عند الدفع فعلًا، فإذا امتلأت الفترة قبل أن تدفع لن يُؤكَّد الحجز (ولو دفعت بعد امتلائها نرد لك المبلغ كاملًا).", "Not instant: the place is only yours once you actually pay. If the period fills before you pay, the booking is not confirmed (if you pay after it fills, we return the full amount).")}</span>}</span>
                  </label>
                ))}
                {!methods.some((m) => m.channel === "manual") && (
                  <p className="rounded-xl bg-paper p-3 text-xs text-muted">{L(locale, "الدفع بتحويل إنستاباي أو فودافون كاش غير متاح لهذا الحجز الآن (يُتاح من 12 ظهرًا حتى 12 منتصف الليل ما دامت له أماكن في الفترة). ادفع بالبطاقة أو المحفظة ويتأكد حجزك فورًا.", "InstaPay / Vodafone Cash transfer is not available for this booking right now (it is offered from 12 PM to 12 AM while the period has room for it). Pay by card or wallet and your booking is confirmed instantly.")}</p>
                )}
                {methods.some((m) => m.key === "instapay" || m.key === "vodafone_cash") && (
                  <label className={cn("card flex cursor-pointer items-center gap-3 p-4", method === "instapay" && "border-crimson ring-2 ring-crimson/20")}>
                    <input type="radio" name="pm" className="h-4 w-4 accent-[#a32035]" checked={method === "instapay"} onChange={() => setMethod("instapay")} />
                    <span>{L(locale, "تحويل إنستاباي أو فودافون كاش", "InstaPay or Vodafone Cash transfer")}<span className="block text-xs font-semibold text-warn">{L(locale, `ارفع إيصال التحويل خلال ${policy.receiptWindowMin ?? 20} دقيقة للاحتفاظ بمكانك.`, `Upload your receipt within ${policy.receiptWindowMin ?? 20} minutes to keep your seat.`)}</span></span>
                  </label>
                )}
                {branch.isOnline && methods.filter((m) => m.key === "international_transfer").map((m) => (
                  <label key={m.key} className={cn("card flex cursor-pointer items-center gap-3 p-4", method === m.key && "border-crimson ring-2 ring-crimson/20")}>
                    <input type="radio" name="pm" className="h-4 w-4 accent-[#a32035]" checked={method === m.key} onChange={() => setMethod(m.key)} />
                    <span>{en ? m.nameEn : m.nameAr}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <button type="button" disabled={!method || pending} className="btn btn-primary w-full" onClick={() => {
              setError(null);
              start(async () => {
                const r = await createHoldAction({ sessionId: period.id, visitType, patientId, isFollowUp: !!followUp, consents, method: method!,
                  ...(branch.isOnline ? { residenceCountry: residence.country, nationality: residence.nationality, passportDocId: residence.country === "EG" ? null : residence.passportDocId } : {}) });
                if (!r.ok) {
                  setError(r.error);
                  if (r.error === "period_full" || r.error === "period_closed") { loadDays(branch.id).then((x) => x.ok && setDays((x.data as { days: Days }).days)); setTimeout(() => go("period"), 1200); }
                  return;
                }
                try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
                const pendingDoc = (window as unknown as { __mmDoc?: FormData }).__mmDoc;
                if (pendingDoc) { pendingDoc.set("bookingId", r.data!.bookingId); await sendUpload(pendingDoc, uploadPatientDocumentAction); }
                if (r.data!.redirectUrl) {
                  if (r.data!.redirectUrl.startsWith("http")) window.location.href = r.data!.redirectUrl;
                  else router.push(r.data!.redirectUrl);
                } else router.push(`/account/bookings/${r.data!.bookingId}?new=1`);
              });
            }}>
              {pending && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
              {L(locale, "تأكيد والدفع", "Confirm and pay")}
            </button>
            <p className="flex items-center gap-1 text-xs text-muted"><AlertTriangle size={14} aria-hidden />{L(locale, "نتأكد من توفر المكان قبل الدفع. في الدفع بالبطاقة أو المحفظة يُثبَّت المكان لحظة نجاح الدفع، وفي التحويل يُحجز مؤقتًا حتى نراجع التحويل.", "We check the place is still free before you pay. With a card or wallet the place is yours the moment the payment succeeds; with a transfer it is held while we check the transfer.")}</p>
          </div>
        )}
      </StepTransition>
    </div>
  );
}

function Check2({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[#a32035]" checked={checked} onChange={(e) => onChange(e.target.checked)} required />
      <span>{children}</span>
    </label>
  );
}

function PatientStep({ account, refresh, patientId, setPatientId, followUp, setFollowUp, onNext, skip }: {
  account: { signedIn: boolean; verified?: boolean; profiles?: Profile[]; staff?: boolean } | null; refresh: () => Promise<unknown>;
  patientId: string | null; setPatientId: (id: string) => void; followUp: boolean | null; setFollowUp: (v: boolean) => void; onNext: () => void;
  skip?: string | null; // the person already booked into this period
}) {
  const locale = useLocale(); const err = useErr();
  const [mode, setMode] = useState<"login" | "signup" | "verify" | "2fa">("signup");
  const [dc, setDc] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ fullName: "", age: "", phone: "", gender: "" });
  const [e, setE] = useState<string | null>(null); const [pending, start] = useTransition();
  const [doc, setDoc] = useState<File | null>(null);
  const profiles = useMemo(() => account?.profiles ?? [], [account]);
  useEffect(() => {
    const others = profiles.filter((p) => p.id !== skip);
    if (others.length && !patientId) setPatientId(others[0].id);
    if (account?.signedIn && !others.length) setAdding(true); // nobody else on the account yet: add the second person
  }, [profiles, patientId, setPatientId, account, skip]);
  useEffect(() => { if (profiles.find((p) => p.id === patientId)?.visited) setFollowUp(true); }, [profiles, patientId, setFollowUp]);

  if (!account) return <p className="text-muted">{L(locale, "جارٍ التحميل…", "Loading…")}</p>;
  if (account.staff) return (
    <Alert kind="info">
      <p>{L(locale, "أنت داخل بحساب موظف، وحساب الموظف لا يحجز من الموقع. للحجز لمريض استخدم «حجز جديد» من لوحة التحكم، ولتجربة الحجز كمريض سجّل الخروج أولًا.", "You are signed in with a staff account, which cannot book on the site. To book for a patient use “New booking” in the dashboard; to try booking as a patient, sign out first.")}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href="/dashboard/new-booking" className="btn btn-primary btn-sm">{L(locale, "حجز جديد من لوحة التحكم", "New booking in the dashboard")}</Link>
        <button type="button" className="btn btn-secondary btn-sm" onClick={async () => { await signOutAction(); refresh(); }}>{L(locale, "تسجيل الخروج والحجز كمريض", "Sign out and book as a patient")}</button>
      </div>
    </Alert>
  );
  if (!account.signedIn || mode === "verify" || mode === "2fa") {
    return (
      <div className="card p-5">
        {mode === "verify" ? <VerifyEmailStep devCode={dc} onDone={() => setMode("2fa")} onRestart={() => { setMode("signup"); refresh(); }} />
          : mode === "2fa" ? <TwoFactorChoice onDone={() => { setMode("login"); refresh(); }} />
          : (
            <>
              <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-paper p-1">
                {(["signup", "login"] as const).map((m) => (
                  <button key={m} type="button" onClick={() => setMode(m)} className={cn("btn btn-sm", mode === m ? "bg-white shadow-sm" : "btn-ghost")}>
                    {m === "signup" ? L(locale, "حساب جديد", "New account") : L(locale, "لدي حساب", "I have an account")}
                  </button>
                ))}
              </div>
              {mode === "signup" ? <SignupForm onDone={(c) => { setDc(c); setMode("verify"); }} /> : <LoginForm compact onDone={() => refresh()} />}
              <p className="mt-4 text-xs text-muted">{L(locale, "اختياراتك محفوظة ولن تضيع.", "Your selection is kept.")}</p>
            </>
          )}
      </div>
    );
  }
  if (!account.verified) return <div className="card p-5"><VerifyEmailStep devCode={null} onDone={() => refresh()} onRestart={() => { setMode("signup"); refresh(); }} /></div>;

  return (
    <div className="space-y-4">
      {profiles.length > 0 && !adding && (
        <fieldset className="space-y-2">
          <legend className="label mb-2">{L(locale, "لمن هذا الكشف؟", "Who is this visit for?")}</legend>
          {profiles.map((p) => (
            <label key={p.id} className={cn("card flex items-center gap-3 p-4", p.id === skip ? "cursor-not-allowed bg-paper text-muted" : "cursor-pointer", patientId === p.id && "border-crimson ring-2 ring-crimson/20")}>
              <input type="radio" name="pt" className="h-4 w-4 accent-[#a32035]" disabled={p.id === skip} checked={patientId === p.id} onChange={() => setPatientId(p.id)} />
              <span><b>{p.fullName}</b>{p.age != null && <span className="text-sm text-muted"> · {p.age} {L(locale, "سنة", "yrs")}</span>}
                {p.id === skip && <span className="block text-xs">{L(locale, "محجوز له في هذا الموعد", "Already booked for this time")}</span>}</span>
            </label>
          ))}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdding(true)}>+ {L(locale, "مريض آخر", "Another patient")}</button>
        </fieldset>
      )}
      {adding && (
        <form className="card space-y-3 p-5" onSubmit={(ev) => {
          ev.preventDefault();
          start(async () => {
            const r = await createProfileAction({ fullName: f.fullName, age: f.age ? Number(f.age) : null, phone: f.phone, gender: (f.gender || null) as "male" | "female" | null });
            if (!r.ok) return setE(r.error);
            await refresh(); setPatientId((r.data as { id: string }).id); setAdding(false);
          });
        }}>
          {e && <Alert>{err(e)}</Alert>}
          <Field label={L(locale, "الاسم الثلاثي للمريض", "Patient's full name (three parts)")}>{(id) => <input id={id} className="input" value={f.fullName} onChange={(x) => setF({ ...f, fullName: x.target.value })} required minLength={5} />}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={L(locale, "السن", "Age")}>{(id) => <input id={id} type="number" min={0} max={120} inputMode="numeric" className="input" value={f.age} onChange={(x) => setF({ ...f, age: x.target.value })} required />}</Field>
            <Field label={`${L(locale, "النوع", "Gender")} (${L(locale, "اختياري", "optional")})`}>{(id) => (
              <select id={id} className="input" value={f.gender} onChange={(x) => setF({ ...f, gender: x.target.value })}>
                <option value="">—</option><option value="male">{L(locale, "ذكر", "Male")}</option><option value="female">{L(locale, "أنثى", "Female")}</option>
              </select>)}</Field>
          </div>
          <Field label={L(locale, "رقم الموبايل", "Mobile number")}>{(id) => <input id={id} type="tel" dir="ltr" className="input" value={f.phone} onChange={(x) => setF({ ...f, phone: x.target.value })} required />}</Field>
          <div className="flex gap-2">
            <Submit pending={pending} className="flex-1">{L(locale, "حفظ", "Save")}</Submit>
            {profiles.length > 0 && <button type="button" className="btn btn-secondary" onClick={() => setAdding(false)}>{L(locale, "إلغاء", "Cancel")}</button>}
          </div>
        </form>
      )}
      {patientId && !adding && (
        <>
          {profiles.find((p) => p.id === patientId)?.visited ? (
            <p className="card p-3 text-sm">{L(locale, "هذه زيارة متابعة، لأن لك زيارة سابقة في العيادة.", "This is a follow-up visit: you have visited the clinic before.")}</p>
          ) : <fieldset>
            <legend className="label mb-2">{L(locale, "كشف أول أم متابعة؟", "First visit or follow-up?")}</legend>
            <div className="grid grid-cols-2 gap-2">
              {[false, true].map((v) => (
                <label key={String(v)} className={cn("card flex cursor-pointer items-center gap-2 p-3", followUp === v && "border-crimson ring-2 ring-crimson/20")}>
                  <input type="radio" name="fu" className="h-4 w-4 accent-[#a32035]" checked={followUp === v} onChange={() => setFollowUp(v)} />
                  {v ? L(locale, "متابعة", "Follow-up") : L(locale, "كشف أول", "First visit")}
                </label>
              ))}
            </div>
          </fieldset>}
          {followUp && (
            <div className="card space-y-2 p-4">
              <p className="label">{L(locale, "رفع الروشتة أو التحاليل السابقة", "Upload the previous prescription or test results")} <span className="font-normal text-muted">({L(locale, "اختياري", "optional")})</span></p>
              <input type="file" accept="image/*,application/pdf" className="block w-full text-sm" onChange={(x) => {
                const file = x.target.files?.[0] ?? null; setDoc(file);
                if (file && patientId) { const fd = new FormData(); fd.set("file", file); fd.set("patientId", patientId); fd.set("docType", "prescription"); (window as unknown as { __mmDoc?: FormData }).__mmDoc = fd; }
              }} />
              <p className="text-xs text-muted">{L(locale, "صورة أو PDF حتى 4 ميجابايت (الصور الكبيرة تُصغَّر تلقائيًا). يراها الطبيب فقط.", "Image or PDF up to 4 MB (large photos are made smaller automatically). Only the doctor can see it.")}</p>
              {doc && <p className="text-xs text-ok"><Check size={12} className="inline" /> {doc.name}</p>}
            </div>
          )}
          <button type="button" className="btn btn-primary w-full" disabled={followUp === null} onClick={onNext}>{L(locale, "التالي", "Next")}</button>
        </>
      )}
    </div>
  );
}

function ResidenceStep({ branchId, sessionId, patientId, visitType, setVisitType, value, onChange, onNext, onOtherDay }: {
  branchId: string; sessionId: string | null; patientId: string; visitType: "regular" | "urgent"; setVisitType: (v: "regular" | "urgent") => void; onOtherDay: () => void;
  value: { country: string; nationality: string; passportDocId: string | null; price: number | null };
  onChange: (v: { country: string; nationality: string; passportDocId: string | null; price: number | null }) => void; onNext: () => void;
}) {
  const locale = useLocale(); const err = useErr();
  const countries = useMemo(() => sortedCountries(locale), [locale]);
  const [isEgyptian, setIsEgyptian] = useState<boolean | null>(value.nationality ? value.nationality === "EG" : null);
  const [e, setE] = useState<string | null>(null); const [uploading, startUp] = useTransition();
  const [fileName, setFileName] = useState<string | null>(null);
  const [savedPassport, setSavedPassport] = useState<string | null>(null);
  const [quote, setQuote] = useState<{ available: boolean; urgentOnly?: boolean; soon?: boolean; soonDays?: number; laterPrice?: number | null } | null>(null);
  useEffect(() => {
    // returning patient: prefill where they live and reuse the passport already on file
    lastResidenceAction(patientId).then((r) => {
      if (!r.ok) return; const d = r.data as { country: string; nationality: string; passportDocId: string | null };
      setSavedPassport(d.passportDocId);
      if (!value.country && d.country) { setIsEgyptian(d.nationality === "EG"); onChange({ country: d.country, nationality: d.nationality, passportDocId: value.passportDocId ?? d.passportDocId, price: null }); }
      else if (!value.passportDocId && d.passportDocId) onChange({ ...value, passportDocId: d.passportDocId });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);
  useEffect(() => {
    if (!value.country || !value.nationality) return;
    setQuote(null);
    if (!sessionId) { onlinePriceAction(branchId, visitType, value.country, value.nationality).then((r) => r.ok && onChange({ ...value, price: r.data as number })); return; }
    // the place and price follow where the patient lives; they never pick regular/urgent
    onlineQuoteAction(sessionId, value.country, value.nationality).then((r) => {
      if (!r.ok) return; const q = r.data as { available: boolean; visitType?: "regular" | "urgent"; urgentOnly?: boolean; price?: number; soon?: boolean; soonDays?: number; laterPrice?: number | null };
      setQuote(q);
      if (q.available) { setVisitType(q.visitType!); onChange({ ...value, price: q.price! }); } else onChange({ ...value, price: null });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value.country, value.nationality, branchId, sessionId]);
  const needPassport = !!value.country && value.country !== "EG"; // only patients living outside Egypt upload a passport
  const ready = !!value.country && !!value.nationality && (!needPassport || !!value.passportDocId) && value.price != null;
  return (
    <div className="space-y-4">
      <p className="text-ink-soft">{L(locale, "سعر الاستشارة الأونلاين يتحدد حسب مكان إقامتك وجنسيتك.", "The online consultation price depends on where you live and your nationality.")}</p>
      <Field label={L(locale, "أين تقيم الآن؟", "Where do you live now?")}>
        {(id) => (
          <select id={id} className="input text-lg" value={value.country} onChange={(x) => onChange({ ...value, country: x.target.value, price: null })}>
            <option value="">{L(locale, "اختر الدولة", "Choose the country")}</option>
            {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        )}
      </Field>
      <fieldset>
        <legend className="label mb-2">{L(locale, "ما جنسيتك؟", "What is your nationality?")}</legend>
        <div className="grid grid-cols-2 gap-2">
          {[true, false].map((eg) => (
            <label key={String(eg)} className={cn("card flex cursor-pointer items-center gap-2 p-3", isEgyptian === eg && "border-crimson ring-2 ring-crimson/20")}>
              <input type="radio" name="nat" className="h-4 w-4 accent-[#a32035]" checked={isEgyptian === eg}
                onChange={() => { setIsEgyptian(eg); onChange({ ...value, nationality: eg ? "EG" : "", price: null }); }} />
              {eg ? L(locale, "مصري", "Egyptian") : L(locale, "جنسية أخرى", "Other nationality")}
            </label>
          ))}
        </div>
        {isEgyptian === false && (
          <select className="input mt-2" value={value.nationality} onChange={(x) => onChange({ ...value, nationality: x.target.value, price: null })} aria-label={L(locale, "الجنسية", "Nationality")}>
            <option value="">{L(locale, "اختر الجنسية", "Choose the nationality")}</option>
            {countries.filter((c) => c.code !== "EG").map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
        )}
      </fieldset>
      {needPassport && <div className="card space-y-2 p-4">
        <p className="label">{savedPassport ? L(locale, "صورة جواز السفر", "Passport photo") : L(locale, "صورة جواز السفر (مطلوبة)", "Passport photo (required)")}</p>
        {savedPassport && value.passportDocId === savedPassport && <p className="rounded-xl bg-ok-soft p-2 text-sm text-ok"><Check size={14} className="inline" /> {L(locale, "جوازك مرفوع عندنا من قبل، لا حاجة لرفعه مرة أخرى. ارفع صورة جديدة فقط إذا تغيّر الجواز.", "Your passport is already on file; no need to upload it again. Upload a new one only if it changed.")}</p>}
        <p className="text-xs text-muted">{L(locale, "صورة واضحة لصفحة البيانات. تراها إدارة العيادة فقط للتأكد من الحجز.", "A clear photo of the data page. Only the clinic team sees it, to confirm the booking.")}</p>
        <input type="file" accept="image/*,application/pdf" className="block w-full text-sm" disabled={uploading} onChange={(x) => {
          const file = x.target.files?.[0]; if (!file) return;
          const fd = new FormData(); fd.set("file", file); fd.set("patientId", patientId); fd.set("docType", "passport");
          startUp(async () => { setE(null); const r = await sendUpload(fd, uploadPatientDocumentAction); if (r.ok) { setFileName(file.name); onChange({ ...value, passportDocId: (r.data as { documentId: string }).documentId }); } else setE(r.error); });
        }} />
        {uploading && <p className="text-xs text-muted">{L(locale, "جارٍ الرفع…", "Uploading…")}</p>}
        {value.passportDocId && value.passportDocId !== savedPassport && <p className="text-xs text-ok"><Check size={12} className="inline" /> {fileName ?? L(locale, "تم رفع الجواز", "Passport uploaded")}</p>}
        {e && <Alert>{err(e)}</Alert>}
      </div>}
      {value.price != null && (
        <div className="flex items-center justify-between rounded-2xl bg-blush p-4">
          <span className="font-semibold">{L(locale, "سعر الاستشارة", "Consultation price")}</span><b className="text-xl text-crimson">{money(value.price, locale)}</b>
        </div>
      )}
      {quote?.available && quote.soon && value.price != null && (
        <p className="rounded-xl bg-paper p-3 text-sm text-ink-soft">{quote.laterPrice != null
          ? L(locale, `موعدك خلال ${quote.soonDays} أيام من اليوم، فيُطبَّق سعر الموعد القريب. المواعيد الأبعد من ${quote.soonDays} أيام سعرها ${money(quote.laterPrice, locale)}.`, `Your appointment is within ${quote.soonDays} days, so the near-date price applies. Appointments more than ${quote.soonDays} days away cost ${money(quote.laterPrice, locale)}.`)
          : L(locale, `موعدك خلال ${quote.soonDays} أيام من اليوم، فيُطبَّق سعر الموعد القريب.`, `Your appointment is within ${quote.soonDays} days, so the near-date price applies.`)}</p>
      )}
      {quote && !quote.available && (
        <Alert kind="warn">{L(locale, "هذا اليوم لم يعد متاحًا لك. اختر يومًا آخر.", "This day is no longer available for you. Please pick another day.")}</Alert>
      )}
      {quote?.urgentOnly && (
        <Alert kind="warn">{L(locale, "يمكنك الحجز في هذا اليوم كمستعجل فقط بالسعر الموضح، أو اختيار يوم آخر.", "You can book this day as urgent only at the price shown, or pick another day.")}</Alert>
      )}
      <button type="button" className="btn btn-primary w-full" disabled={!ready} onClick={onNext}>{quote?.urgentOnly ? L(locale, "احجز كمستعجل", "Book as urgent") : L(locale, "التالي", "Next")}</button>
      {quote && (!quote.available || quote.urgentOnly) && <button type="button" className="btn btn-secondary w-full" onClick={onOtherDay}>{L(locale, "اختر يومًا آخر", "Pick another day")}</button>}
    </div>
  );
}

/** Full periods: leave an email and get told once a place frees up. */
function WaitlistBox({ periods, signedIn, who }: { periods: Period[]; signedIn: boolean; who?: { residence: string; nationality: string } }) {
  const locale = useLocale();
  const [sid, setSid] = useState(periods[0].id); const [done, setDone] = useState(false); const [err, setErr] = useState<string | null>(null); const [pending, start] = useTransition();
  if (done) return <Alert kind="ok">{L(locale, "تم. سنرسل لك بريدًا فور توفر مكان في هذه الفترة.", "Done. We will email you as soon as a place opens up in this period.")}</Alert>;
  return (
    <div className="card space-y-2 p-4">
      <p className="font-semibold">{L(locale, "الفترة غير متاحة؟ نبلغك لو توفر مكان", "Period unavailable? We will tell you if a place opens up")}</p>
      {periods.length > 1 && <select className="input" value={sid} onChange={(e) => setSid(e.target.value)}>{periods.map((p) => <option key={p.id} value={p.id}>{fmtT(p.startTime, locale)} – {fmtT(p.endTime, locale)}</option>)}</select>}
      {!signedIn ? (
        <a className="btn btn-secondary btn-sm" href={`${locale === "en" ? "/en" : ""}/account/login?next=${encodeURIComponent("/book")}`}>{L(locale, "سجّل الدخول لتنضم لقائمة الانتظار", "Sign in to join the waitlist")}</a>
      ) : (<>
        {err && <Alert>{L(locale, "تعذر التسجيل، حاول مرة أخرى.", "Could not join, try again.")}</Alert>}
        <button type="button" className="btn btn-secondary btn-sm" disabled={pending} onClick={() => start(async () => { const r = await joinWaitlistAction({ sessionId: sid, ...(who ?? {}) }); if (r.ok) setDone(true); else setErr(r.error); })}>{L(locale, "أبلغني عند توفر مكان", "Notify me")}</button>
      </>)}
    </div>
  );
}

/** Online: where the patient lives decides the price and which places they can take, so ask it before showing days. */
function WhereFrom({ value, onChange }: { value: { country: string; nationality: string }; onChange: (country: string, nationality: string) => void }) {
  const locale = useLocale();
  const countries = useMemo(() => sortedCountries(locale), [locale]);
  const [c, setC] = useState(value.country); const [eg, setEg] = useState<boolean | null>(value.nationality ? value.nationality === "EG" : null); const [n, setN] = useState(value.nationality && value.nationality !== "EG" ? value.nationality : "");
  const nat = eg ? "EG" : n;
  return (
    <div className="space-y-4">
      <p className="text-ink-soft">{L(locale, "قبل اختيار اليوم: أين تقيم وما جنسيتك؟ نعرض لك بعدها الأيام المتاحة لك وسعرك.", "Before picking a day: where do you live and what is your nationality? We then show the days open to you and your price.")}</p>
      <label className="block"><span className="label">{L(locale, "أين تقيم الآن؟", "Where do you live now?")}</span>
        <select className="input mt-1 text-lg" value={c} onChange={(e) => setC(e.target.value)}><option value="">{L(locale, "اختر الدولة", "Choose the country")}</option>{countries.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></label>
      <fieldset>
        <legend className="label mb-2">{L(locale, "ما جنسيتك؟", "What is your nationality?")}</legend>
        <div className="grid grid-cols-2 gap-2">
          {[true, false].map((x) => (
            <label key={String(x)} className={cn("card flex cursor-pointer items-center gap-2 p-3", eg === x && "border-crimson ring-2 ring-crimson/20")}>
              <input type="radio" name="wf-nat" className="h-4 w-4 accent-[#a32035]" checked={eg === x} onChange={() => setEg(x)} />
              {x ? L(locale, "مصري", "Egyptian") : L(locale, "جنسية أخرى", "Other nationality")}
            </label>
          ))}
        </div>
        {eg === false && <select className="input mt-2" value={n} onChange={(e) => setN(e.target.value)} aria-label={L(locale, "الجنسية", "Nationality")}><option value="">{L(locale, "اختر الجنسية", "Choose the nationality")}</option>{countries.filter((x) => x.code !== "EG").map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select>}
      </fieldset>
      <button type="button" className="btn btn-primary w-full" disabled={!c || !nat} onClick={() => onChange(c, nat)}>{L(locale, "عرض الأيام المتاحة", "Show available days")}</button>
    </div>
  );
}
