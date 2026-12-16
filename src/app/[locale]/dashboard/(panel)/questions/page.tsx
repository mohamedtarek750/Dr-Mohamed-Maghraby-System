import { setRequestLocale } from "next-intl/server";
import { requireStaff } from "@/server/web/current";
import { getSetting } from "@/server/services/settings";
import { QUESTIONS } from "@/content/questions";
import { CATEGORIES, isLive, youtubeWatchUrl } from "@/lib/questions";
import { QuestionToggle } from "@/components/dash/question-toggle";
import { env } from "@/server/lib/env";
import { L } from "@/lib/l";

/** Every question of the "Questions & answers" section, with a button to take it off the site or put it back. */
export default async function QuestionsAdmin({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale, "content.manage");
  const hidden = new Set((await getSetting("questions")).hidden);
  const sectionOn = (await getSetting("clinicRules")).siteQuestions;
  const en = locale === "en";
  const site = env.appUrl() + (en ? "/en" : "");
  const shown = sectionOn ? QUESTIONS.filter((q) => isLive(q) && !hidden.has(q.slug)).length : 0;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{L(locale, "أسئلة وإجابات", "Questions & answers")}</h1>
      {!sectionOn && (
        <p className="rounded-xl border border-warn/30 bg-warn-soft p-3 text-sm text-warn">
          {L(locale, "القسم كله متوقف الآن ولا يظهر منه شيء في الموقع. يشغّله الطبيب من «إعدادات العيادة» ثم «قرارات الطبيب» ثم «أقسام الموقع».", "The whole section is switched off, and none of it is on the site. The doctor turns it on under Clinic settings, Doctor's decisions, Site sections.")}
        </p>
      )}
      <p className="text-sm text-muted">
        {L(locale, `يظهر في الموقع الآن ${shown} من ${QUESTIONS.length} سؤالًا. إخفاء السؤال يزيل صفحته من الموقع ومن نتائج البحث، ولا يحذف نصه ولا الفيديو من يوتيوب، ويمكن إظهاره مرة أخرى في أي وقت.`,
          `${shown} of ${QUESTIONS.length} questions are on the site now. Hiding a question removes its page from the site and from search results. Its text and the YouTube video are not deleted, and it can be shown again at any time.`)}
      </p>
      {CATEGORIES.map((cat) => {
        const items = QUESTIONS.filter((q) => q.category === cat.key);
        if (!items.length) return null;
        return (
          <section key={cat.key} className="space-y-2">
            <h2 className="font-bold">{en ? cat.en : cat.ar}</h2>
            {items.map((q) => {
              const off = hidden.has(q.slug), live = isLive(q);
              return (
                <div key={q.slug} className={`card flex flex-wrap items-start justify-between gap-3 p-4 ${off ? "opacity-70" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{en ? q.en.question : q.ar.question}</p>
                    <p className="mt-1 text-sm text-muted"><bdi lang="ar">{q.video.title}</bdi></p>
                    <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      <span className={`chip ${off ? "bg-paper text-muted" : live ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn"}`}>
                        {off ? L(locale, "مخفي", "Hidden") : !live ? L(locale, "مسودة", "Draft") : sectionOn ? L(locale, "ظاهر في الموقع", "On the site") : L(locale, "يظهر عند تشغيل القسم", "Shown once the section is on")}
                      </span>
                      {live && !off && sectionOn && <a href={`${site}/questions/${q.slug}`} target="_blank" rel="noopener" className="underline hover:text-crimson">{L(locale, "فتح الصفحة", "Open the page")}</a>}
                      <a href={youtubeWatchUrl(q.video.id)} target="_blank" rel="noopener" className="underline hover:text-crimson">{L(locale, "الفيديو على يوتيوب", "Video on YouTube")}</a>
                    </p>
                  </div>
                  <QuestionToggle slug={q.slug} hidden={off} />
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
