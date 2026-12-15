import type { Question } from "./types";

const q: Question = {
  slug: "dealing-with-manic-episodes",
  category: "psychiatry",
  status: "published",
  needsTranscript: false,
  sensitive: true,
  reviewedAt: "2026-12-15",
  reviewNote: "هذا المقطع مقتطع من فيديو «ما هو اضطراب ثنائي القطب؟» الطويل، فمحتواه يتكرر في صفحة ذلك السؤال. يقرر الدكتور هل يُنشر السؤالان أم يُكتفى بأحدهما.",
  video: { id: "xpZAGLhNjSM", title: "كيفية التعامل مع نوبات الهوس", publishedAt: null, durationSec: null },
  ar: {
    question: "كيف أتعامل مع نوبات الهوس؟",
    shortAnswer: "يقول د. محمد مغربي إن التعامل مع نوبات الهوس يتوقف على شدة الحالة. إذا كان الشخص خطرًا على نفسه أو على من حوله ولا يستطيع أحد إيقافه، فالخطوة الأولى الحجز في المستشفى. وإذا كانت الحالة مستقرة نسبيًا مع تقلبات شديدة في المزاج والنوم والطاقة، فالعلاج دوائي يعتمد على محسّنات المزاج لا على أدوية الاكتئاب.",
    body: `## بحسب شدة الحالة

- إذا كان الشخص خطرًا جدًا على من حوله، وقد يؤذي نفسه أو يؤذي غيره، ولا يستطيع أحد إيقافه، ويتصرف تصرفات غريبة في نوبات الهوس، فالخطوة الأولى الحجز في المستشفى.
- إذا كانت المشكلة مستقرة نوعًا ما، لكن تقلبات المزاج والنوم والطاقة شديدة ولا يعرف الشخص كيف يتصرف معها، فالعلاج دوائي.

## هدف العلاج الدوائي

الهدف الأول إعادة مرونة المخ، حتى يكون المخ في حالته المستقرة ويقدر على مواجهة التقلبات المزاجية بشكل أبسط.

## لماذا لا تكفي أدوية الاكتئاب؟

الاعتماد الأكبر عند الدكتور على محسّنات المزاج لا على أدوية الاكتئاب. فأدوية الاكتئاب إذا أُخذت من دون محسّن مزاج كافٍ واستقرار مزاجي كافٍ قد تُدخل الشخص في نوبة هوس أو هوس خفيف، أي النوبات التي تكون فيها الطاقة مرتفعة.

## الهوس والهوس الخفيف

- نوبة الهوس تستمر أسبوعًا أو أكثر. وهي تخص النوع الأول من اضطراب ثنائي القطب، وهو واضح جدًا ويعطّل الحياة، خصوصًا إذا صاحبته ضلالات أو هلاوس سمعية أو بصرية أو حسية.
- الهوس الخفيف يستمر أربعة أيام أو أقل، وهو أقل حدة لكنه مؤثر جدًا في حياة الإنسان.

وصاحب الهوس الخفيف شخص مكتئب فعلًا، بلا طاقة ولا مزاج، لكنه يشعر بفوران في رأسه ومخه لا يهدأ، وقد يكون في تصرفاته اندفاع وعصبية غير مبررة. تأتيه طاقة شديدة أحيانًا وتغيب تمامًا أحيانًا. وهذا يختلف عن الاكتئاب الذي يكون فيه الشخص أغلب الوقت بلا شغف ولا طاقة.`,
  },
  en: {
    question: "How do I deal with manic episodes?",
    shortAnswer: "Dr. Mohamed Maghraby says dealing with manic episodes depends on how severe the case is. If the person is a danger to himself or to those around him and nobody can stop him, the first step is admission to hospital. If the case is fairly stable but with severe swings in mood, sleep and energy, the treatment is medication that relies on mood stabilisers, not antidepressants.",
    body: `## According to how severe the case is

- If the person is very dangerous to those around him, may harm himself or someone else, nobody can stop him and he behaves strangely during manic episodes, the first step is admission to hospital.
- If the problem is fairly stable, but the swings in mood, sleep and energy are severe and the person does not know how to deal with them, the treatment is medication.

## The aim of medication

The first aim is to restore the brain's plasticity, so the brain is in its stable state and can face mood swings more easily.

## Why are antidepressants not enough?

The doctor's main reliance is on mood stabilisers, not antidepressants. Antidepressants taken without enough of a mood stabiliser and enough mood stability can push the person into a manic or hypomanic episode, meaning the episodes in which energy is high.

## Mania and hypomania

- A manic episode lasts a week or more. It belongs to type one bipolar disorder, which is very obvious and disrupts life, especially when it comes with delusions or with hallucinations of hearing, sight or touch.
- Hypomania lasts four days or less. It is less sharp but has a strong effect on a person's life.

A person with hypomania is truly depressed, with no energy or mood, yet feels his head is boiling and his mind will not rest, and his behaviour may show impulsiveness and unjustified irritability. Strong energy comes at times and is completely absent at others. This differs from depression, in which the person has no passion and no energy most of the time.`,
  },
};
export default q;
