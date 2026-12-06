/** The doctor's two paper forms, as data: shared by the patient's form page, the staff screens and the server checks. */
export type FormKind = "intake" | "followup";
export type Opt = { v: string; ar: string; en: string };
export type Field = {
  key: string; ar: string; en: string;
  type: "text" | "textarea" | "number" | "choice" | "multi" | "yesno";
  options?: Opt[];
  /** a short text asked only when the answer is "yes" (yesno) or one of `detailOn` (choice) */
  detail?: { ar: string; en: string }; detailOn?: string[];
  required?: boolean; min?: number; max?: number;
  /** options the doctor must notice at once */
  flag?: string[];
};
export type Section = { key: string; ar: string; en: string; fields: Field[] };
export type Answers = Record<string, string | string[] | number | null>;

const o = (v: string, ar: string, en: string): Opt => ({ v, ar, en });
const YES_NO = [o("no", "لا", "No"), o("yes", "نعم", "Yes")];

export const FORMS: Record<FormKind, { ar: string; en: string; sections: Section[] }> = {
  intake: {
    ar: "استمارة بيانات وتاريخ مرضي", en: "Personal details and medical history",
    sections: [
      { key: "personal", ar: "البيانات الشخصية", en: "Personal details", fields: [
        { key: "fullName", ar: "الاسم رباعي", en: "Full name", type: "text", required: true },
        { key: "age", ar: "السن", en: "Age", type: "number", min: 1, max: 120, required: true },
        { key: "gender", ar: "النوع", en: "Gender", type: "choice", options: [o("male", "ذكر", "Male"), o("female", "أنثى", "Female")], required: true },
        { key: "marital", ar: "الحالة الاجتماعية", en: "Marital status", type: "choice", options: [o("single", "أعزب", "Single"), o("married", "متزوج", "Married"), o("divorced", "مطلق", "Divorced"), o("widowed", "أرمل", "Widowed")] },
        { key: "occupation", ar: "المهنة / الدراسة", en: "Occupation / studies", type: "text" },
        { key: "phone", ar: "رقم الهاتف", en: "Phone number", type: "text", required: true },
        { key: "address", ar: "العنوان", en: "Address", type: "text" },
      ] },
      { key: "general", ar: "التاريخ الطبي العام", en: "General medical history", fields: [
        { key: "chronic", ar: "هل تعاني من أمراض مزمنة؟", en: "Do you have any chronic illness?", type: "yesno", options: YES_NO, detail: { ar: "اذكرها", en: "Which ones?" } },
        { key: "regularMeds", ar: "هل تتناول أدوية بانتظام؟", en: "Do you take any medicines regularly?", type: "yesno", options: YES_NO, detail: { ar: "اذكر الأدوية", en: "Which medicines?" } },
        { key: "surgeries", ar: "هل أجريت عمليات أو تعرضت لإصابات بالرأس أو حوادث سابقًا؟", en: "Have you had operations, head injuries or accidents before?", type: "textarea" },
        { key: "familyHistory", ar: "تاريخ العائلة المرضي (نفسي أو عصبي)", en: "Family history (psychiatric or neurological)", type: "textarea" },
      ] },
      { key: "psych", ar: "التاريخ النفسي والعصبي", en: "Psychiatric and neurological history", fields: [
        { key: "mainReason", ar: "السبب الرئيسي لزيارتك", en: "The main reason for your visit", type: "textarea", required: true },
        { key: "since", ar: "متى بدأت الأعراض الحالية؟", en: "When did the current symptoms start?", type: "text" },
        { key: "priorTreatment", ar: "هل سبق وتلقيت علاجًا نفسيًا أو تناولت أدوية نفسية؟", en: "Have you had psychiatric treatment or medicines before?", type: "yesno", options: YES_NO, detail: { ar: "إذا نعم، ما هي؟", en: "If yes, what was it?" } },
        { key: "hospitalized", ar: "هل سبق وتم حجزك في مستشفى نفسي؟", en: "Have you ever been admitted to a psychiatric hospital?", type: "yesno", options: YES_NO, detail: { ar: "متى وأين؟", en: "When and where?" } },
      ] },
      { key: "symptoms", ar: "الأعراض الحالية", en: "Current symptoms", fields: [
        { key: "symptoms", ar: "اختر كل ما تشعر به", en: "Choose everything you feel", type: "multi", flag: ["self_harm"], options: [
          o("depression", "اكتئاب أو حزن مستمر", "Depression or lasting sadness"),
          o("anxiety", "قلق أو توتر زائد", "Too much anxiety or tension"),
          o("panic", "نوبات هلع أو خوف مفاجئ", "Panic attacks or sudden fear"),
          o("obsessions", "وساوس أو أفكار متكررة", "Obsessions or repeated thoughts"),
          o("sleep", "صعوبة في النوم أو كوابيس", "Trouble sleeping or nightmares"),
          o("memory", "ضعف التركيز أو الذاكرة", "Poor concentration or memory"),
          o("hallucinations", "سماع أصوات أو رؤية أشياء غير موجودة", "Hearing or seeing things that are not there"),
          o("seizures", "نوبات تشنج أو فقدان وعي", "Fits or loss of consciousness"),
          o("headache", "صداع متكرر أو ألم بالأعصاب", "Frequent headaches or nerve pain"),
          o("self_harm", "أفكار إيذاء النفس أو الانتحار", "Thoughts of self-harm or suicide"),
        ] },
      ] },
      { key: "habits", ar: "العادات ونمط الحياة", en: "Habits and lifestyle", fields: [
        { key: "smoking", ar: "التدخين", en: "Smoking", type: "yesno", options: YES_NO, detail: { ar: "عدد السجائر في اليوم", en: "Cigarettes a day" } },
        { key: "substances", ar: "الكحول أو المواد المخدرة", en: "Alcohol or drugs", type: "yesno", options: YES_NO, detail: { ar: "نوعها", en: "What kind?" } },
        { key: "sleepHours", ar: "عدد ساعات النوم يوميًا", en: "Hours of sleep a day", type: "number", min: 0, max: 24 },
        { key: "diet", ar: "النظام الغذائي", en: "Eating habits", type: "choice", options: [o("regular", "منتظم", "Regular"), o("irregular", "غير منتظم", "Irregular")] },
        { key: "exercise", ar: "ممارسة الرياضة", en: "Exercise", type: "choice", options: [o("regular", "بانتظام", "Regularly"), o("sometimes", "أحيانًا", "Sometimes"), o("no", "لا", "No")] },
      ] },
      { key: "notes", ar: "ملاحظات إضافية", en: "Anything else", fields: [
        { key: "notes", ar: "ملاحظات إضافية (اختياري)", en: "Anything else you want the doctor to know (optional)", type: "textarea" },
      ] },
    ],
  },
  followup: {
    ar: "استمارة متابعة", en: "Follow-up form",
    sections: [
      { key: "who", ar: "البيانات", en: "Details", fields: [
        { key: "fullName", ar: "الاسم", en: "Name", type: "text", required: true },
        { key: "age", ar: "السن", en: "Age", type: "number", min: 1, max: 120 },
      ] },
      { key: "progress", ar: "من آخر زيارة حتى الآن", en: "Since the last visit", fields: [
        { key: "progress", ar: "كيف تشعر من آخر زيارة؟", en: "How have you been since the last visit?", type: "choice", required: true, flag: ["worse"], options: [
          o("much_better", "أشعر بتحسن كبير", "Much better"), o("slightly_better", "أشعر بتحسن بسيط", "A little better"),
          o("no_change", "لا يوجد تغيير", "No change"), o("worse", "أشعر بتدهور في الحالة", "Worse") ] },
        { key: "progressNotes", ar: "اذكر السبب أو أي ملاحظات", en: "Why, or any notes", type: "textarea" },
      ] },
      { key: "meds", ar: "الأدوية", en: "Medicines", fields: [
        { key: "adherence", ar: "هل ما زلت تتناول الأدوية بانتظام؟", en: "Are you still taking your medicines regularly?", type: "choice", required: true, flag: ["no"], options: [o("yes", "نعم", "Yes"), o("sometimes", "أحيانًا", "Sometimes"), o("no", "لا", "No")] },
        { key: "medsNotes", ar: "لو توقفت ولو ليوم واحد أو غيرت الجرعة — اذكر السبب", en: "If you stopped even for one day or changed the dose, say why", type: "textarea" },
        { key: "sideEffects", ar: "هل تعاني من أي آثار جانبية أو أعراض جديدة؟", en: "Any side effects or new symptoms?", type: "yesno", options: YES_NO, detail: { ar: "صفها", en: "Describe them" } },
      ] },
      { key: "now", ar: "حالتك الآن", en: "How you are now", fields: [
        { key: "sleep", ar: "نومك حاليًا", en: "Your sleep now", type: "choice", options: [o("good", "جيد", "Good"), o("broken", "متقطع", "Broken"), o("hard", "صعوبة في النوم", "Hard to fall asleep"), o("too_much", "نوم زائد", "Too much sleep")] },
        { key: "mood", ar: "مزاجك العام", en: "Your general mood", type: "choice", detailOn: ["other"], detail: { ar: "اكتبه", en: "Describe it" }, options: [o("normal", "طبيعي", "Normal"), o("depressed", "مكتئب", "Low"), o("anxious", "قلق", "Anxious"), o("irritable", "عصبي", "Irritable"), o("other", "آخر", "Other")] },
      ] },
      { key: "notes", ar: "ملاحظات", en: "Notes", fields: [
        { key: "discuss", ar: "ملاحظات تريد مناقشتها مع الطبيب", en: "Things you want to discuss with the doctor", type: "textarea" },
      ] },
    ],
  },
};

export const formKindFor = (b: { isFollowUp: boolean }): FormKind => (b.isFollowUp ? "followup" : "intake");
export const allFields = (kind: FormKind) => FORMS[kind].sections.flatMap((s) => s.fields);
export const needsDetail = (f: Field, v: unknown) => !!f.detail && (f.type === "yesno" ? v === "yes" : !!f.detailOn?.includes(String(v)));

/** Answers the doctor should see first (e.g. thoughts of self-harm, feeling worse, stopped medicines). */
export function flagsOf(kind: FormKind, a: Answers): { key: string; ar: string; en: string }[] {
  const out: { key: string; ar: string; en: string }[] = [];
  for (const f of allFields(kind)) {
    if (!f.flag) continue;
    const v = a[f.key];
    for (const opt of f.options ?? []) if (f.flag.includes(opt.v) && (Array.isArray(v) ? v.includes(opt.v) : v === opt.v)) out.push({ key: `${f.key}:${opt.v}`, ar: opt.ar, en: opt.en });
  }
  return out;
}

const MAX_TEXT = 1500;
/** Keeps only known answers in the right shape. On submit, required answers must be there; returns the missing keys. */
export function cleanAnswers(kind: FormKind, raw: unknown, submit: boolean): { answers: Answers; missing: string[] } {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const answers: Answers = {}, missing: string[] = [];
  const text = (v: unknown, max = MAX_TEXT) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : typeof v === "number" ? String(v) : "");
  for (const f of allFields(kind)) {
    const v = src[f.key];
    let out: Answers[string] = null;
    if (f.type === "text" || f.type === "textarea") out = text(v, f.type === "text" ? 200 : MAX_TEXT) || null;
    else if (f.type === "number") {
      const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))) : NaN;
      out = Number.isFinite(n) && n >= (f.min ?? 0) && n <= (f.max ?? 1e6) ? Math.round(n) : null;
    } else if (f.type === "choice" || f.type === "yesno") out = f.options!.some((x) => x.v === v) ? (v as string) : null;
    else if (f.type === "multi") { const list = Array.isArray(v) ? v.filter((x) => f.options!.some((o) => o.v === x)) : []; out = list.length ? [...new Set(list as string[])] : null; }
    answers[f.key] = out;
    if (needsDetail(f, out)) answers[`${f.key}_detail`] = text(src[`${f.key}_detail`], 300) || null;
    if (submit && f.required && (out == null || (Array.isArray(out) && !out.length))) missing.push(f.key);
  }
  return { answers, missing };
}

/** One answer as readable text, for the doctor's screens and the print view. */
export function answerText(f: Field, a: Answers, locale: string): string | null {
  const en = locale === "en";
  const v = a[f.key];
  if (v == null || (Array.isArray(v) && !v.length)) return null;
  const lab = (x: string) => { const opt = f.options?.find((o) => o.v === x); return opt ? (en ? opt.en : opt.ar) : x; };
  let s = Array.isArray(v) ? v.map(lab).join(en ? ", " : "، ") : f.options ? lab(String(v)) : String(v);
  const d = a[`${f.key}_detail`];
  if (d) s += ` — ${d}`;
  return s;
}
