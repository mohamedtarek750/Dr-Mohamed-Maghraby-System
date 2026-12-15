import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { Play } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { getClinic } from "@/server/services/clinic";
import { EmergencyNote } from "@/components/emergency-note";
import { JsonLd, pageMeta, Prose } from "@/lib/seo";
import { questionJsonLd } from "@/lib/jsonld";
import { clockDuration, findQuestion, isLive, isoDuration, longDate, plainText, relatedQuestions, youtubeEmbedUrl, youtubeThumbUrl, youtubeWatchUrl } from "@/lib/questions";
import { L } from "@/lib/l";
import { shownQuestions } from "@/server/web/questions";

type P = { params: Promise<{ locale: string; slug: string }> };

export async function generateMetadata({ params }: P) {
  const { locale, slug } = await params;
  const all = await shownQuestions();
  const q = findQuestion(slug, undefined, all);
  if (!q) return {};
  const t = locale === "en" ? q.en : q.ar;
  return pageMeta(locale, `/questions/${q.slug}`, `${t.question} – ${L(locale, "د. محمد مغربي", "Dr. Mohamed Maghraby")}`, t.shortAnswer, { noindex: !isLive(q) });
}

export default async function QuestionPage({ params }: P) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const all = await shownQuestions();
  const q = findQuestion(slug, undefined, all);
  if (!q) notFound();
  const en = locale === "en";
  const t = en ? q.en : q.ar;
  const c = await getClinic();
  const related = relatedQuestions(q, 3, undefined, all);
  const watch = youtubeWatchUrl(q.video.id);
  return (
    <article className="mx-auto max-w-3xl px-4 py-12">
      {isLive(q) && (
        <JsonLd data={questionJsonLd(q, locale, { home: L(locale, "الرئيسية", "Home"), hub: L(locale, "أسئلة وإجابات", "Questions & answers") },
          { watch, embed: youtubeEmbedUrl(q.video.id), thumb: youtubeThumbUrl(q.video.id), duration: q.video.durationSec ? isoDuration(q.video.durationSec) : null, transcript: plainText(q.ar.body) })} />
      )}
      <nav aria-label="breadcrumb" className="text-sm text-muted">
        <Link href="/questions" className="hover:text-crimson">{L(locale, "أسئلة وإجابات", "Questions & answers")}</Link>
      </nav>
      {!isLive(q) && <p className="chip mt-3 bg-warn-soft text-warn">{L(locale, "مسودة للمراجعة: لا تظهر في الموقع الحي", "Draft for review: not shown on the live site")}</p>}
      {!isLive(q) && q.reviewNote && (
        <p lang="ar" dir="rtl" className="mt-3 rounded-xl border border-dashed border-line p-3 text-sm text-muted">
          <b>ملاحظة للمراجعة:</b> {q.reviewNote}
        </p>
      )}
      <h1 className="mt-3 text-3xl font-bold leading-snug">{t.question}</h1>
      <p className="mt-5 text-lg leading-loose text-ink">{t.shortAnswer}</p>

      <div className="card mt-6 p-5">
        <a href={watch} target="_blank" rel="noopener" className="btn btn-primary h-auto min-h-11 max-w-full whitespace-normal py-2 text-center">
          <Play size={18} aria-hidden className="shrink-0" />{L(locale, "شاهد إجابة الدكتور على يوتيوب", "Watch the doctor's answer on YouTube")}
        </a>
        <p className="mt-3 text-sm text-ink-soft"><bdi lang="ar">{q.video.title}</bdi></p>
        <p className="mt-1 text-sm text-muted">
          {q.video.durationSec ? <>{L(locale, "مدة الفيديو:", "Video length:")} <span dir="ltr">{clockDuration(q.video.durationSec)}</span></> : null}
          {en && <>{q.video.durationSec ? " · " : ""}The video is in Arabic.</>}
        </p>
      </div>

      <section className="mt-10" aria-labelledby="said">
        <h2 id="said" className="text-2xl font-bold">{L(locale, "ماذا قال الدكتور", "What the doctor said")}</h2>
        <div className="mt-2"><Prose text={t.body} /></div>
      </section>

      {q.reviewedAt && (
        <p className="mt-8 text-sm text-ink-soft">
          {L(locale, "راجعه د. محمد مغربي", "Reviewed by Dr. Mohamed Maghraby")} · <time dateTime={q.reviewedAt}>{longDate(q.reviewedAt, locale)}</time>
        </p>
      )}

      {q.sensitive && (
        <div className="mt-6 space-y-3">
          <EmergencyNote locale={locale} number={c.contact.emergency} />
          {c.contact.helpline && <p className="card p-4">{L(locale, "خط دعم الصحة النفسية:", "Mental-health helpline:")} <b dir="ltr">{c.contact.helpline}</b></p>}
        </div>
      )}

      <div className="mt-8">
        <Link href="/book" className="btn btn-primary">{L(locale, "احجز موعدك الآن", "Book your appointment")}</Link>
      </div>

      {related.length > 0 && (
        <section className="mt-12" aria-labelledby="related">
          <h2 id="related" className="text-xl font-bold">{L(locale, "أسئلة ذات صلة", "Related questions")}</h2>
          <ul className="mt-4 space-y-2">
            {related.map((r) => (
              <li key={r.slug}><Link href={`/questions/${r.slug}`} className="card block p-4 font-semibold hover:border-crimson">{en ? r.en.question : r.ar.question}</Link></li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-10 rounded-2xl bg-paper p-4 text-sm text-ink-soft">{L(locale, "محتوى توعوي لا يغني عن الكشف.", "For awareness only; not a substitute for a consultation.")}</p>
    </article>
  );
}
