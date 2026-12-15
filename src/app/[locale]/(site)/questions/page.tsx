import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { JsonLd, pageMeta } from "@/lib/seo";
import { questionsHubJsonLd } from "@/lib/jsonld";
import { CATEGORIES, isLive, listQuestions, pendingQuestions } from "@/lib/questions";
import { shownQuestions } from "@/server/web/questions";
import { L } from "@/lib/l";

const title = (locale: string) => L(locale, "أسئلة وإجابات مع د. محمد مغربي", "Questions & answers with Dr. Mohamed Maghraby");
const description = (locale: string) => L(locale,
  "إجابات د. محمد مغربي المكتوبة والمصوّرة عن أسئلة شائعة في الطب النفسي وأمراض المخ والأعصاب. محتوى توعوي لا يغني عن الكشف.",
  "Dr. Mohamed Maghraby's written and video answers to common questions in psychiatry and neurology. For awareness only; not a substitute for a consultation.");

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return pageMeta(locale, "/questions", title(locale), description(locale), { noindex: !listQuestions(undefined, await shownQuestions()).some(isLive) });
}

export default async function Questions({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const en = locale === "en";
  const all = await shownQuestions();
  const items = listQuestions(undefined, all);
  const pending = pendingQuestions(undefined, all);
  if (!items.length && !pending.length) notFound();
  const live = items.filter(isLive);
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      {live.length > 0 && <JsonLd data={questionsHubJsonLd(live.map((q) => ({ slug: q.slug, question: en ? q.en.question : q.ar.question })), locale, title(locale), description(locale))} />}
      <h1 className="text-3xl font-bold">{L(locale, "أسئلة وإجابات", "Questions & answers")}</h1>
      <p className="mt-3 leading-relaxed text-ink-soft">{L(locale,
        "أسئلة يبحث عنها الناس كثيرًا، يجيب عنها د. محمد مغربي بالفيديو، ومع كل إجابة نصها المكتوب.",
        "Questions people often search for, answered by Dr. Mohamed Maghraby on video, each with its written text.")}</p>
      {CATEGORIES.map((cat) => {
        const list = items.filter((q) => q.category === cat.key);
        if (!list.length) return null;
        return (
          <section key={cat.key} className="mt-10" aria-labelledby={`cat-${cat.key}`}>
            <h2 id={`cat-${cat.key}`} className="text-xl font-bold">{en ? cat.en : cat.ar}</h2>
            <ul className="mt-4 space-y-3">
              {list.map((q) => {
                const t = en ? q.en : q.ar;
                return (
                  <li key={q.slug}>
                    <Link href={`/questions/${q.slug}`} className="card block p-5 hover:border-crimson">
                      <span className="font-semibold text-ink">{t.question}</span>
                      {!isLive(q) && <span className="chip ms-2 bg-warn-soft text-warn">{L(locale, "مسودة", "Draft")}</span>}
                      <span className="mt-2 block text-sm leading-relaxed text-ink-soft">{t.shortAnswer}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {pending.length > 0 && (
        <section className="mt-10 rounded-2xl border border-dashed border-line p-5" aria-labelledby="pending">
          <h2 id="pending" className="font-bold">{L(locale, "للمراجعة الداخلية فقط: أسئلة لم تُكتب بعد", "Internal preview only: questions not written yet")}</h2>
          <p className="mt-1 text-sm text-muted">{L(locale, "هذه القائمة لا تظهر في الموقع الحي.", "This list never appears on the live site.")}</p>
          <ul className="mt-3 space-y-1 text-sm text-ink-soft">
            {pending.map((q) => <li key={q.slug}>{en ? q.en.question : q.ar.question} — {q.needsTranscript ? L(locale, "يحتاج تفريغًا", "needs a transcript") : L(locale, "مسودة", "draft")}</li>)}
          </ul>
        </section>
      )}
      <p className="mt-10 text-sm text-muted">{L(locale, "محتوى توعوي لا يغني عن الكشف.", "For awareness only; not a substitute for a consultation.")}</p>
    </div>
  );
}
