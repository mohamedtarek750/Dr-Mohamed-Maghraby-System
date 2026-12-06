import { AlertTriangle } from "lucide-react";
import { FORMS, answerText, flagsOf, type Answers, type FormKind } from "@/lib/visit-forms";

const L = (locale: string, ar: string, en: string) => (locale === "en" ? en : ar);

/** The doctor's reading view of a filled form: what needs attention first, then each section, unanswered questions left out. */
export function VisitFormAnswers({ kind, answers, locale, lastVisit, compact }: { kind: FormKind; answers: Answers; locale: string; lastVisit?: string | null; compact?: boolean }) {
  const en = locale === "en";
  const flags = flagsOf(kind, answers);
  return (
    <div className="space-y-3 text-sm">
      {flags.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-err/30 bg-err-soft p-3 font-semibold text-err">
          <AlertTriangle size={16} />{flags.map((f) => <span key={f.key}>{en ? f.en : f.ar}</span>).reduce<React.ReactNode[]>((acc, x, i) => (i ? [...acc, " · ", x] : [x]), [])}
        </div>
      )}
      {lastVisit && <p className="text-muted">{L(locale, "آخر زيارة:", "Last visit:")} <span dir="ltr">{lastVisit}</span></p>}
      {FORMS[kind].sections.map((s) => {
        const rows = s.fields.map((f) => [f, answerText(f, answers, locale)] as const).filter(([, t]) => t);
        if (!rows.length) return null;
        return (
          <div key={s.key}>
            {!compact && <h3 className="mb-1 font-bold text-crimson">{en ? s.en : s.ar}</h3>}
            <dl className="divide-y divide-line rounded-xl bg-paper">
              {rows.map(([f, t]) => (
                <div key={f.key} className="grid gap-1 p-2.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                  <dt className="text-muted">{en ? f.en : f.ar}</dt>
                  <dd className="whitespace-pre-wrap font-semibold">{t}</dd>
                </div>
              ))}
            </dl>
          </div>
        );
      })}
    </div>
  );
}
