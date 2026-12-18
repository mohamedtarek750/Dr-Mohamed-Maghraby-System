"use client";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { AlertTriangle, CalendarClock, Check, ChevronDown, ClipboardList, Lock, Search, Undo2, UserX, Users, X } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { markSeenAction, readVisitFormAction, saveVisitNoteAction, setNoShowAction, setReturnAction } from "@/app/actions/staff";
import { VisitFormAnswers } from "../visit-form-answers";
import type { Answers, FormKind } from "@/lib/visit-forms";
import { Alert, useErr } from "../ui/form";
import { L, cn, fileNo } from "@/lib/l";

type Visit = { id: string; code: string; patientId: string; fileNo: number; name: string; age: number | null; visitType: string; isFollowUp: boolean; asks?: boolean; progress?: number | null; time: string | null; note: string | null; seenAt: string | null; noShowAt: string | null; returnBy?: string | null; form: "submitted" | "draft" | null; flagged: boolean; with: string[] };
/** The signed-in person's own private notes, by visit: on this visit, and from the same patient's visit before. */
type Notes = Record<string, { mine: string; prev: { date: string; text: string | null } | null }>;
type Period = { id: string; key: string; branchAr: string; branchEn: string; isOnline: boolean; startTime: string | null; endTime: string | null; startsAt: string | null; endsAt: string | null; patients: Visit[] };

const t12 = (t: string, locale: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? L(locale, "ص", "AM") : L(locale, "م", "PM")}`;
};
const hm = (iso: string, locale: string) => new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG", { timeZone: "Africa/Cairo", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/** When the doctor wants the patient back, counted from the visit's day (the server accepts only these). */
const RETURNS: [number, string, string][] = [[7, "أسبوع", "1 week"], [14, "أسبوعين", "2 weeks"], [30, "شهر", "1 month"], [60, "شهرين", "2 months"], [90, "3 أشهر", "3 months"], [180, "6 أشهر", "6 months"]];
const dayName = (d: string, locale: string) => new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", { timeZone: "UTC", day: "numeric", month: "long" }).format(new Date(`${d}T12:00:00Z`));

/** The doctor's working screen: one period at a time, waiting patients on top, a single tap when each one is done. */
export function ClinicDay({ periods, isToday, canMark, canOpenFile, canReadForms, initial, forms = true, notes = null }: { periods: Period[]; isToday: boolean; canMark: boolean; canOpenFile: boolean; canReadForms: boolean; initial?: string; forms?: boolean; notes?: Notes | null }) {
  const locale = useLocale(); const err = useErr(); const router = useRouter();
  // open the period running now (or the next one), unless one was asked for
  const pick = () => {
    if (initial && periods.some((p) => p.key === initial)) return initial;
    const now = Date.now();
    const live = periods.find((p) => p.startsAt && p.endsAt && Date.parse(p.startsAt) - 3600_000 <= now && now < Date.parse(p.endsAt) + 3600_000);
    const next = periods.find((p) => p.startsAt && Date.parse(p.startsAt) > now);
    return (live ?? next ?? periods[periods.length - 1])?.key;
  };
  const [sel, setSel] = useState(pick);
  const [q, setQ] = useState("");
  const [local, setLocal] = useState<Record<string, boolean>>({}); // marks not yet echoed back by the server
  const [gone, setGone] = useState<Record<string, boolean>>({}); // "absent" marks not yet echoed back
  const [showDone, setShowDone] = useState(false);
  // the last "done" / "absent" tap, offered for undo for a few seconds (and, after "done", the return date)
  const [last, setLast] = useState<{ v: Visit; kind: "done" | "absent"; n: number } | null>(null);
  const [ret, setRet] = useState<Record<string, string | null>>({}); // return dates set in this sitting
  const [retOpen, setRetOpen] = useState<string | null>(null);
  useEffect(() => { if (!last) return; const t = setTimeout(() => setLast(null), last.kind === "done" ? 12_000 : 8_000); return () => clearTimeout(t); }, [last]);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  // the visit form opened beside the list (read on demand, so it is logged only when the doctor opens it)
  const [open, setOpen] = useState<{ v: Visit; data: { kind: FormKind; answers: Answers } | null; loading: boolean } | null>(null);
  const openForm = (v: Visit) => {
    setOpen({ v, data: null, loading: true });
    start(async () => {
      const r = await readVisitFormAction(v.id);
      if (!r.ok) { setOpen(null); setError(r.error); return; }
      setOpen({ v, data: r.data ? { kind: r.data.kind, answers: r.data.answers } : null, loading: false });
    });
  };
  // private note: the one being written, and those saved in this sitting (shown at once, before the list refreshes)
  const [noteEdit, setNoteEdit] = useState<{ id: string; text: string } | null>(null);
  const [noteSaved, setNoteSaved] = useState<Record<string, string>>({});
  const [noteBusy, setNoteBusy] = useState(false);
  const saveNote = () => {
    if (!noteEdit) return;
    const { id, text } = noteEdit;
    setError(null); setNoteBusy(true);
    start(async () => {
      const r = await saveVisitNoteAction(id, text);
      setNoteBusy(false);
      if (!r.ok) { setError(r.error); return; }
      setNoteSaved((x) => ({ ...x, [id]: text.trim() })); setNoteEdit(null);
      router.refresh();
    });
  };
  // the list changes during the day (new bookings, other screens): refresh quietly
  useEffect(() => { if (!isToday) return; const t = setInterval(() => router.refresh(), 45_000); return () => clearInterval(t); }, [isToday, router]);

  const period = periods.find((p) => p.key === sel) ?? periods[0];
  const seen = (v: Visit) => (v.id in local ? local[v.id] : !!v.seenAt);
  const groups = useMemo(() => {
    const list = (period?.patients ?? []).filter((v) => !q.trim() || v.name.includes(q.trim()) || fileNo(v.fileNo).toLowerCase().includes(q.trim().toLowerCase()));
    const absent = (v: Visit) => (v.id in gone ? gone[v.id] : !!v.noShowAt);
    return { waiting: list.filter((v) => !seen(v) && !absent(v)), done: list.filter((v) => seen(v)), missed: list.filter((v) => !seen(v) && absent(v)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, q, local, gone]);

  if (!periods.length) return <div className="card p-6 text-center text-muted">{L(locale, "لا توجد حجوزات مؤكدة في هذا اليوم.", "No confirmed bookings on this day.")}</div>;
  const total = period.patients.length, doneN = period.patients.filter(seen).length;

  const returnOf = (v: Visit) => (v.id in ret ? ret[v.id] : v.returnBy ?? null);
  const setReturn = (v: Visit, days: number | null) => {
    setError(null);
    start(async () => {
      const r = await setReturnAction(v.id, days);
      if (!r.ok) { setError(r.error); return; }
      setRet((x) => ({ ...x, [v.id]: r.data ?? null })); setRetOpen(null);
      setLast((x) => (x && x.v.id === v.id ? null : x));
      router.refresh();
    });
  };
  const mark = (v: Visit, on: boolean) => {
    setError(null); setLocal((x) => ({ ...x, [v.id]: on }));
    setLast(on ? { v, kind: "done", n: Date.now() } : null);
    start(async () => {
      const r = await markSeenAction(v.id, on);
      if (!r.ok) { setLocal((x) => { const y = { ...x }; delete y[v.id]; return y; }); setError(r.error); return; }
      router.refresh();
    });
  };
  const markAbsent = (v: Visit, on: boolean) => {
    setError(null); setGone((x) => ({ ...x, [v.id]: on }));
    setLast(on ? { v, kind: "absent", n: Date.now() } : null);
    start(async () => {
      const r = await setNoShowAction(v.id, on);
      if (!r.ok) { setGone((x) => { const y = { ...x }; delete y[v.id]; return y; }); setError(r.error); return; }
      router.refresh();
    });
  };
  const label = (p: Period) => `${locale === "en" ? p.branchEn : p.branchAr} · ${p.startTime ? (p.isOnline ? L(locale, "أونلاين", "Online") : t12(p.startTime, locale)) : L(locale, "طوارئ", "Emergency")}`;

  return (
    <div className={cn("space-y-4", last && "pb-48")}>
      {periods.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {periods.map((p) => {
            const d = p.patients.filter(seen).length;
            return (
              <button key={p.key} type="button" onClick={() => { setSel(p.key); setQ(""); }}
                className={cn("shrink-0 rounded-2xl border px-4 py-2 text-start text-sm", p.key === period.key ? "border-crimson bg-blush font-bold text-crimson" : "border-line bg-white")}>
                {label(p)}<span className="block text-xs font-normal text-muted">{L(locale, `تم ${d} من ${p.patients.length}`, `${d} of ${p.patients.length} seen`)}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="card p-3"><p className="text-xs text-muted">{L(locale, "حاجزون", "Booked")}</p><p className="text-2xl font-bold">{total}</p></div>
        <div className="card p-3"><p className="text-xs text-muted">{L(locale, "تم", "Completed")}</p><p className="text-2xl font-bold text-ok">{doneN}</p></div>
        <div className="card p-3"><p className="text-xs text-muted">{L(locale, "ينتظرون", "Waiting")}</p><p className="text-2xl font-bold text-crimson">{canMark ? groups.waiting.length : total - doneN - groups.missed.length}</p></div>
      </div>

      {total > 6 && (
        <label className="relative block">
          <Search size={18} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" />
          <input className="input ps-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder={L(locale, "ابحث بالاسم أو رقم الملف", "Search by name or file number")} />
        </label>
      )}
      {error && <Alert>{err(error)}</Alert>}
      {!canMark && isToday === false && <p className="text-sm text-muted">{L(locale, "يُسجَّل انتهاء الكشف يوم الموعد أو بعده.", "Visits are marked on the day or after.")}</p>}

      <section className="card divide-y divide-line">
        <h2 className="p-4 font-bold">{L(locale, `ينتظرون (${groups.waiting.length})`, `Waiting (${groups.waiting.length})`)}</h2>
        {groups.waiting.map((v) => (
          <div key={v.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <Who v={v} canOpenFile={canOpenFile} />
            {canMark && (
              <div className="flex shrink-0 gap-2">
                <button type="button" onClick={() => mark(v, true)} className="btn btn-primary min-w-24 text-base"><Check size={18} /> {L(locale, "تم", "Done")}</button>
                <button type="button" onClick={() => markAbsent(v, true)} className="btn btn-secondary"><UserX size={16} /> {L(locale, "غائب", "Absent")}</button>
              </div>
            )}
            {noteLine(v)}
          </div>
        ))}
        {!groups.waiting.length && <p className="p-4 text-sm text-muted">{q ? L(locale, "لا توجد نتائج.", "No results.") : L(locale, "لا أحد ينتظر في هذه الفترة.", "Nobody is waiting in this period.")}</p>}
      </section>

      {groups.done.length > 0 && (
        <section className="card divide-y divide-line bg-paper">
          <button type="button" onClick={() => setShowDone((x) => !x)} className="flex w-full items-center justify-between p-4 text-start font-bold text-ok" aria-expanded={showDone}>
            {L(locale, `تم (${groups.done.length})`, `Completed (${groups.done.length})`)}<ChevronDown size={18} className={cn("transition-transform", showDone && "rotate-180")} />
          </button>
          {showDone && groups.done.map((v) => (
            <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 p-4 opacity-80">
              <Who v={v} canOpenFile={canOpenFile} seenAt={v.seenAt} />
              {canMark && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setRetOpen(retOpen === v.id ? null : v.id)} className="btn btn-secondary btn-sm" aria-expanded={retOpen === v.id}>
                    <CalendarClock size={14} /> {returnOf(v) ? L(locale, `يرجع ${dayName(returnOf(v)!, locale)}`, `Back by ${dayName(returnOf(v)!, locale)}`) : L(locale, "موعد العودة", "Come back in")}
                  </button>
                  <button type="button" onClick={() => mark(v, false)} className="btn btn-ghost btn-sm"><Undo2 size={14} /> {L(locale, "تراجع", "Undo")}</button>
                </div>
              )}
              {canMark && retOpen === v.id && <div className="basis-full">{returnPicker(v)}</div>}
              {noteLine(v)}
            </div>
          ))}
        </section>
      )}

      {groups.missed.length > 0 && (
        <section className="card divide-y divide-line">
          <h2 className="p-4 font-bold text-warn">{L(locale, `لم يحضروا (${groups.missed.length})`, `Did not come (${groups.missed.length})`)}</h2>
          {groups.missed.map((v) => (
            <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 p-4">
              <Who v={v} canOpenFile={canOpenFile} />
              {canMark && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => markAbsent(v, false)} className="btn btn-ghost btn-sm"><Undo2 size={14} /> {L(locale, "تراجع", "Undo")}</button>
                  <button type="button" onClick={() => mark(v, true)} className="btn btn-secondary btn-sm"><Check size={14} /> {L(locale, "حضر وتم", "Came — completed")}</button>
                </div>
              )}
              {noteLine(v)}
            </div>
          ))}
        </section>
      )}
      {last && (
        <div className="fixed inset-x-0 bottom-0 z-40 p-3 sm:p-4" role="status" aria-live="polite">
          <div className="mx-auto max-w-2xl space-y-2 rounded-2xl bg-ink p-4 text-white shadow-xl">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate font-semibold">{last.kind === "done" ? L(locale, `تم: ${last.v.name}`, `Completed: ${last.v.name}`) : L(locale, `غائب: ${last.v.name}`, `Absent: ${last.v.name}`)}</span>
              <span className="flex shrink-0 gap-2">
                <button type="button" className="btn btn-sm bg-white text-ink" onClick={() => { const x = last; setLast(null); if (x.kind === "done") mark(x.v, false); else markAbsent(x.v, false); }}><Undo2 size={14} /> {L(locale, "تراجع", "Undo")}</button>
                <button type="button" className="btn btn-sm btn-ghost text-white" onClick={() => setLast(null)} aria-label={L(locale, "إغلاق", "Close")}><X size={16} /></button>
              </span>
            </div>
            {last.kind === "done" && <div><p className="mb-1 text-sm text-white/80">{L(locale, "يرجع بعد؟ (اختياري)", "Come back in? (optional)")}</p>{returnPicker(last.v, true)}</div>}
          </div>
        </div>
      )}
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" onClick={() => setOpen(null)}>
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div><p className="text-lg font-bold">{open.v.name}</p><p className="text-sm text-muted">{open.v.isFollowUp ? L(locale, "استمارة المتابعة", "Follow-up form") : L(locale, "استمارة البيانات والتاريخ المرضي", "Medical history form")}</p></div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(null)} aria-label={L(locale, "إغلاق", "Close")}><X size={18} /></button>
            </div>
            {open.loading ? <p className="text-sm text-muted">{L(locale, "جارٍ التحميل…", "Loading…")}</p>
              : open.data ? <VisitFormAnswers kind={open.data.kind} answers={open.data.answers} locale={locale} />
              : <p className="text-sm text-muted">{L(locale, "لم تُملأ الاستمارة.", "The form was not filled in.")}</p>}
            {canOpenFile && <Link href={`/dashboard/patients/${open.v.patientId}`} className="btn btn-secondary btn-sm mt-4">{L(locale, "ملف المريض والاستمارات السابقة", "Patient file and earlier forms")}</Link>}
          </div>
        </div>
      )}
    </div>
  );

  /** The return-date choices of one visit: a tap sets it, the chosen one is marked, and it can be cleared. */
  function returnPicker(v: Visit, dark = false) {
    const cur = returnOf(v);
    return (
      <div className="flex flex-wrap gap-1.5">
        {RETURNS.map(([d, ar, en]) => (
          <button key={d} type="button" onClick={() => setReturn(v, d)}
            className={cn("btn btn-sm", dark ? "bg-white/10 text-white ring-1 ring-white/30 hover:bg-white/20" : "btn-secondary")}>{L(locale, ar, en)}</button>
        ))}
        {cur && <button type="button" onClick={() => setReturn(v, null)} className={cn("btn btn-sm btn-ghost", dark && "text-white")}>{L(locale, "بدون موعد", "No date")}</button>}
        {cur && <span className={cn("self-center text-sm", dark ? "text-white/80" : "text-muted")}>{L(locale, `الآن: يرجع ${dayName(cur, locale)}`, `Now: back by ${dayName(cur, locale)}`)}</span>}
      </div>
    );
  }

  /**
   * The private note of one visit, on its own line under the row. A plain function (not a component) so the text
   * being typed survives the list refreshing itself.
   */
  function noteLine(v: Visit) {
    if (!notes) return null;
    const n = notes[v.id];
    const mine = v.id in noteSaved ? noteSaved[v.id] : n?.mine ?? "";
    const editing = noteEdit?.id === v.id;
    const day = (d: string) => new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${d}T12:00:00Z`));
    return (
      <div className="basis-full space-y-2">
        {n?.prev && (
          <p className="rounded-xl border border-line bg-paper px-3 py-2 text-sm">
            <span className="flex items-center gap-1 text-xs font-semibold text-muted"><Lock size={12} aria-hidden />{L(locale, `ملاحظتك من الزيارة السابقة · ${day(n.prev.date)}`, `Your note from the previous visit · ${day(n.prev.date)}`)}</span>
            <span className="mt-0.5 block whitespace-pre-wrap">{n.prev.text ?? L(locale, "تعذّر فتح هذه الملاحظة.", "This note could not be opened.")}</span>
          </p>
        )}
        {editing ? (
          <div className="rounded-xl border border-line p-3">
            <label className="block text-sm font-semibold" htmlFor={`note-${v.id}`}>{L(locale, "ملاحظتك الخاصة على هذه الزيارة", "Your private note on this visit")}</label>
            <textarea id={`note-${v.id}`} className="input mt-1 min-h-24" maxLength={2000} autoFocus value={noteEdit.text} onChange={(e) => setNoteEdit({ id: v.id, text: e.target.value })}
              placeholder={L(locale, "مثال: كان مركّزًا جدًا في هذه الزيارة.", "Example: very focused during this visit.")} />
            <p className="mt-1 flex items-start gap-1 text-xs text-muted"><Lock size={12} className="mt-0.5 shrink-0" aria-hidden />{L(locale, "لا يراها أحد غيرك: لا المريض ولا أي أحد من فريق العيادة. تظهر لك أنت في زيارته القادمة.", "Only you see it: not the patient and nobody on the clinic team. It is shown to you at their next visit.")}</p>
            <div className="mt-2 flex gap-2">
              <button type="button" className="btn btn-primary btn-sm" disabled={noteBusy} onClick={saveNote}>{L(locale, "حفظ", "Save")}</button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={noteBusy} onClick={() => setNoteEdit(null)}>{L(locale, "إلغاء", "Cancel")}</button>
            </div>
          </div>
        ) : mine ? (
          <div className="rounded-xl border border-line px-3 py-2 text-sm">
            <span className="flex items-center justify-between gap-2 text-xs font-semibold text-muted">
              <span className="flex items-center gap-1"><Lock size={12} aria-hidden />{L(locale, "ملاحظتك على هذه الزيارة · لا يراها غيرك", "Your note on this visit · only you see it")}</span>
              <button type="button" className="font-semibold text-crimson" onClick={() => setNoteEdit({ id: v.id, text: mine })}>{L(locale, "تعديل", "Edit")}</button>
            </span>
            <span className="mt-0.5 block whitespace-pre-wrap">{mine}</span>
          </div>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm text-muted" onClick={() => setNoteEdit({ id: v.id, text: "" })}><Lock size={14} aria-hidden /> {L(locale, "ملاحظة خاصة", "Private note")}</button>
        )}
      </div>
    );
  }

  function Who({ v, canOpenFile, seenAt }: { v: Visit; canOpenFile: boolean; seenAt?: string | null }) {
    const name = <span className="text-lg font-bold">{v.name}</span>;
    return (
      <div className="min-w-0 flex-1">
        {canOpenFile ? <Link href={`/dashboard/patients/${v.patientId}`} className="hover:underline">{name}</Link> : name}
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-mono text-muted" dir="ltr">{fileNo(v.fileNo)}</span>
          {v.age != null && <span className="text-muted">· {L(locale, `${v.age} سنة`, `${v.age} y`)}</span>}
          <span className={cn("chip", v.isFollowUp ? "bg-paper" : "bg-blush text-crimson")}>{v.isFollowUp ? L(locale, "متابعة", "Follow-up") : L(locale, "أول زيارة", "First visit")}</span>
          {v.visitType === "urgent" && <span className="chip bg-warn-soft text-warn">{L(locale, "مستعجل", "Urgent")}</span>}
          {v.visitType === "emergency" && <span className="chip bg-err-soft text-err">{L(locale, "طوارئ", "Emergency")}</span>}
          {v.time && <span className="chip bg-paper">{t12(v.time, locale)}</span>}
          {canReadForms && v.asks && <Link href={`/dashboard/bookings/${v.id}`} className="chip bg-blush text-crimson">{L(locale, "لديه أسئلة للطبيب", "Has questions")}</Link>}
          {canReadForms && v.progress != null && <span className="chip bg-paper text-ink-soft">{v.progress < 0 ? L(locale, "يشعر أنه أسوأ", "Feels worse") : L(locale, `تحسّن ${v.progress * 10}%`, `${v.progress * 10}% better`)}</span>}
          {v.with.length > 0 && <span className="chip gap-1 bg-paper text-ink-soft"><Users size={12} />{L(locale, `مع: ${v.with.join("، ")}`, `With: ${v.with.join(", ")}`)}</span>}
          {!forms ? null : v.form ? (
            canReadForms
              ? <button type="button" onClick={() => openForm(v)} className={cn("chip gap-1", v.flagged ? "bg-err-soft text-err" : v.form === "submitted" ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn")}>
                  {v.flagged ? <AlertTriangle size={12} /> : <ClipboardList size={12} />}{v.flagged ? L(locale, "الاستمارة: تحتاج انتباه", "Form: needs attention") : v.form === "submitted" ? L(locale, "الاستمارة", "Form") : L(locale, "استمارة غير مكتملة", "Unfinished form")}
                </button>
              : <span className="chip bg-paper text-muted"><ClipboardList size={12} /> {v.form === "submitted" ? L(locale, "ملأ الاستمارة", "Form filled") : L(locale, "استمارة غير مكتملة", "Unfinished form")}</span>
          ) : <span className="chip bg-paper text-muted">{L(locale, "بدون استمارة", "No form")}</span>}
          {seenAt && <span className="text-muted">· {L(locale, `الساعة ${hm(seenAt, locale)}`, `at ${hm(seenAt, locale)}`)}</span>}
        </div>
        {v.note && <p className="mt-1 text-sm text-ink-soft">{v.note}</p>}
      </div>
    );
  }
}
