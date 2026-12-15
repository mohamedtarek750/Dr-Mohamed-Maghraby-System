import type { Question } from "./types";

const q: Question = {
  slug: "are-we-all-mentally-ill",
  category: "psychiatry",
  status: "published",
  needsTranscript: false,
  reviewedAt: "2026-12-15",
  reviewNote: "النص الآلي ينقطع قبل أن يكمل الدكتور الأعراض الرئيسية للفصام، فاكتُفي بالضلالات.",
  video: { id: "SkNAj4J-ovU", title: "هل فعلاً كلنا مرضى نفسيين؟ (الرد الطبي)", publishedAt: "2026-04-09", durationSec: 93 },
  ar: {
    question: "هل كلنا مرضى نفسيون؟",
    shortAnswer: "لا. يقول د. محمد مغربي إن هناك فرقًا كبيرًا بين الأعراض النفسية والمرض النفسي. الأعراض النفسية ضيق عابر، كمن يغلق عليه غرفته يومين أو ثلاثة ثم يعود إلى حياته. أما المرض النفسي فخلل كيميائي صريح، تتغير فيه مواد مثل السيروتونين والنورإبينفرين والدوبامين، وقد يأتي بعد مشكلة أو ظروف أو لسبب وراثي، ومثاله الواضح الفصام.",
    body: `## هل المقولة صحيحة؟

سُئل الدكتور عن مقولة «كلنا مرضى نفسيون»، فأجاب بأنها غير صحيحة، لأن هناك فرقًا كبيرًا جدًا بين الأعراض النفسية والمرض النفسي.

## الأعراض النفسية

شخص متضايق قليلًا، يغلق عليه غرفته ولا يريد أن يخرج، لكنها يومان أو ثلاثة ثم ينفرج الأمر ويعود إلى حياته.

## المرض النفسي

المرض النفسي عند الدكتور خلل كيميائي صريح: مستوى معين من التغيير، كأن يتغير السيروتونين قليلًا، ويتغير النورإبينفرين قليلًا، ويرتفع الدوبامين قليلًا. شخص كان طبيعيًا جدًا ثم مرّ بمشكلة أو بظروف، أو كانت عنده مشكلة وراثية، فتغيّرت فيه أشياء لم تكن كذلك.

## مثال واضح: الفصام

يوضح الدكتور أن الفصام ليس شخصًا يلعب دورين كما يُفهم خطأً. هو شخص يعاني أعراضًا رئيسية وأعراضًا فرعية. ومن الأعراض الرئيسية الضلالات، أي أفكار ليست حقيقية: شخص يقول إن الناس يراقبونه في الشارع، أو إنهم يقرؤون أفكاره.

ويرجع ذلك إلى زيادة مادة الدوبامين في المخ. والدوبامين ناقل كيميائي موجود في المخ، فإذا زاد عن حدوده الطبيعية بدرجة ما نشأت مشكلة الذهان. والذهان هو العنوان الرئيسي، وتحته الفصام بأنواعه.`,
  },
  en: {
    question: "Are we all mentally ill?",
    shortAnswer: "No. Dr. Mohamed Maghraby says there is a big difference between psychological symptoms and mental illness. Psychological symptoms are a passing low, like someone who shuts himself in his room for two or three days and then returns to life. Mental illness is a clear chemical imbalance in which substances such as serotonin, norepinephrine and dopamine change; it may follow a problem, circumstances or a hereditary cause, and schizophrenia is the clear example.",
    body: `## Is the saying true?

The doctor was asked about the saying "we are all mentally ill" and answered that it is not true, because there is a very big difference between psychological symptoms and mental illness.

## Psychological symptoms

A person is a little upset, shuts himself in his room and does not want to go out, but it is two or three days, then it eases and he returns to his life.

## Mental illness

Mental illness, for the doctor, is a clear chemical imbalance: a certain level of change, such as serotonin shifting a little, norepinephrine shifting a little and dopamine rising a little. A person was perfectly normal, then went through a problem or circumstances, or had a hereditary problem, and things in him changed that were not like that before.

## A clear example: schizophrenia

The doctor explains that schizophrenia is not a person playing two roles, as it is wrongly understood. It is a person with main symptoms and secondary symptoms. Among the main symptoms are delusions, meaning thoughts that are not real: a person says people are watching him in the street, or reading his thoughts.

This goes back to a rise of dopamine in the brain. Dopamine is a chemical transmitter present in the brain; when it rises above its normal limits to a certain degree, the problem of psychosis arises. Psychosis is the main heading, and under it comes schizophrenia in its types.`,
  },
};
export default q;
