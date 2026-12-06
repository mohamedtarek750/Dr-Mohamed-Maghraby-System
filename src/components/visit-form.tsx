"use client";
import { useMemo, useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { Check, Save, Send } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Alert, useErr } from "./ui/form";
import { saveVisitFormAction } from "@/app/actions/booking";
import { saveVisitFormStaffAction } from "@/app/actions/staff";
import { FORMS, needsDetail, type Answers, type Field, type FormKind } from "@/lib/visit-forms";
import { L, cn } from "@/lib/l";

/** The doctor's questionnaire, one section at a time on a single page. Used by patients and by staff filling it with them. */
export function VisitForm({ bookingId, kind, initial, submitted, mode, backHref, header }: {
  bookingId: string; kind: FormKind; initial: Answers; submitted: boolean; mode: "patient" | "staff"; backHref: string;
  header?: React.ReactNode;
}) {
  const locale = useLocale(); const err = useErr(); const router = useRouter(); const en = locale === "en";
  const [a, setA] = useState<Answers>(initial);
  const [missing, setMissing] = useState<string[]>([]);
  const [e, setE] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const form = FORMS[kind];
  const set = (k: string, v: Answers[string]) => { setA((x) => ({ ...x, [k]: v })); setSaved(null); if (missing.includes(k)) setMissing((m) => m.filter((x) => x !== k)); };
  const selfHarm = Array.isArray(a.symptoms) && a.symptoms.includes("self_harm");
  const total = useMemo(() => form.sections.flatMap((s) => s.fields).filter((f) => f.required).length, [form]);
  const done = form.sections.flatMap((s) => s.fields).filter((f) => f.required && a[f.key] != null && a[f.key] !== "" && !(Array.isArray(a[f.key]) && !(a[f.key] as string[]).length)).length;

  const send = (submit: boolean) => start(async () => {
    setE(null); setSaved(null);
    const r = mode === "patient" ? await saveVisitFormAction(bookingId, a, submit) : await saveVisitFormStaffAction(bookingId, a, submit);
    if (!r.ok) {
      const miss = (r.details?.missing as string[] | undefined) ?? [];
      setMissing(miss); setE(r.error);
      if (miss[0]) document.getElementById(`f-${miss[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (submit) { router.replace(`${backHref}${backHref.includes("?") ? "&" : "?"}form=sent`); router.refresh(); }
    else setSaved(L(locale, "تم الحفظ. يمكنك إكمالها لاحقًا قبل موعدك.", "Saved. You can finish it later, before your visit."));
  });

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <p className="text-xs text-muted">{L(locale, "عيادة الطب النفسي والعصبي — د. محمد المغربي", "Psychiatry and neurology clinic — Dr. Mohamed Maghraby")}</p>
        <h1 className="mt-1 text-2xl font-bold">{en ? form.en : form.ar}</h1>
        {header}
        <p className="mt-2 text-sm text-ink-soft">{mode === "patient"
          ? L(locale, "إجاباتك يراها الطبيب فقط، وتوفّر وقت الكشف. الحقول المعلَّمة بنجمة مطلوبة، والباقي اختياري.", "Only the doctor sees your answers, and they save time at the visit. Starred questions are needed; the rest are optional.")
          : L(locale, "تملؤها مع المريض. تُحفظ في ملفه وتظهر للطبيب في عيادة اليوم.", "Fill it in with the patient. It is saved in their file and shown to the doctor on the clinic-day screen.")}</p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-paper" aria-hidden><div className="h-full rounded-full bg-crimson transition-all" style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
      </div>

      {form.sections.map((s, i) => (
        <section key={s.key} className="card space-y-4 p-5">
          <h2 className="flex items-center gap-2 font-bold"><span className="grid h-7 w-7 place-items-center rounded-full bg-blush text-sm text-crimson">{i + 1}</span>{en ? s.en : s.ar}</h2>
          {s.fields.map((f) => <div key={f.key}>{question(f)}</div>)}
          {s.key === "symptoms" && selfHarm && mode === "patient" && (
            <Alert kind="warn">{L(locale, "شكرًا لأنك أخبرتنا. إن كانت لديك أفكار لإيذاء نفسك الآن، اتصل بالعيادة فورًا أو توجّه إلى أقرب قسم طوارئ، ولا تبقَ وحدك.", "Thank you for telling us. If you have thoughts of hurting yourself right now, call the clinic at once or go to the nearest emergency department, and do not stay alone.")}</Alert>
          )}
        </section>
      ))}

      <div data-hide-fab className="sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-line bg-white/95 p-4 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border">
        {e && <Alert>{e === "form_incomplete" ? L(locale, "أكمل الأسئلة المعلَّمة باللون الأحمر.", "Please answer the questions marked in red.") : err(e)}</Alert>}
        {saved && <Alert kind="ok">{saved}</Alert>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary flex-1" disabled={pending} onClick={() => send(true)}><Send size={16} />{submitted ? L(locale, "حفظ التعديلات", "Save changes") : L(locale, "إرسال للطبيب", "Send to the doctor")}</button>
          {!submitted && <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => send(false)}><Save size={16} />{L(locale, "حفظ وإكمال لاحقًا", "Save and finish later")}</button>}
        </div>
      </div>
    </div>
  );

  // a plain function (not a component) so inputs keep focus while typing
  function question(f: Field) {
    const v = a[f.key];
    const bad = missing.includes(f.key);
    const title = <>{en ? f.en : f.ar}{f.required && <span className="text-crimson"> *</span>}</>;
    const pill = (on: boolean) => cn("rounded-xl border px-3 py-2 text-sm transition", on ? "border-crimson bg-blush font-semibold text-crimson" : "border-line bg-white hover:border-crimson/40");
    const detail = needsDetail(f, v) && (
      <input className="input mt-2" value={String(a[`${f.key}_detail`] ?? "")} maxLength={300} placeholder={en ? f.detail!.en : f.detail!.ar}
        aria-label={en ? f.detail!.en : f.detail!.ar} onChange={(x) => set(`${f.key}_detail`, x.target.value)} />
    );
    return (
      <div id={`f-${f.key}`} className={cn("rounded-xl", bad && "ring-2 ring-err/60 ring-offset-4")}>
        {(f.type === "text" || f.type === "number") && (
          <label className="block"><span className="label">{title}</span>
            <input className="input" inputMode={f.type === "number" ? "numeric" : undefined} dir={f.key === "phone" ? "ltr" : undefined}
              value={v == null ? "" : String(v)} maxLength={200} onChange={(x) => set(f.key, x.target.value)} /></label>
        )}
        {f.type === "textarea" && (
          <label className="block"><span className="label">{title}</span>
            <textarea className="input min-h-24" value={v == null ? "" : String(v)} maxLength={1500} onChange={(x) => set(f.key, x.target.value)} /></label>
        )}
        {(f.type === "choice" || f.type === "yesno") && (
          <fieldset><legend className="label">{title}</legend>
            <div className="flex flex-wrap gap-2">
              {f.options!.map((o) => (
                <button key={o.v} type="button" aria-pressed={v === o.v} className={pill(v === o.v)} onClick={() => set(f.key, v === o.v ? null : o.v)}>{en ? o.en : o.ar}</button>
              ))}
            </div>{detail}
          </fieldset>
        )}
        {f.type === "multi" && (
          <fieldset><legend className="label">{title}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {f.options!.map((o) => {
                const list = Array.isArray(v) ? v : [];
                const on = list.includes(o.v);
                return (
                  <button key={o.v} type="button" aria-pressed={on} onClick={() => set(f.key, on ? list.filter((x) => x !== o.v) : [...list, o.v])}
                    className={cn("flex items-center gap-2 text-start", pill(on), f.flag?.includes(o.v) && on && "border-err bg-err-soft text-err")}>
                    <span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded border", on ? "border-current bg-current" : "border-line")}>{on && <Check size={14} className="text-white" />}</span>
                    {en ? o.en : o.ar}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}
      </div>
    );
  }
}
