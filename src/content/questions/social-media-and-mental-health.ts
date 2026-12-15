import type { Question } from "./types";

const q: Question = {
  slug: "social-media-and-mental-health",
  category: "psychiatry",
  status: "published",
  needsTranscript: false,
  reviewedAt: "2026-12-15",
  reviewNote: "النص الآلي ينقطع عند «يُخصَّص لها مثلًا نصف ساعة في…». يُراجَع المقدار الذي ذكره الدكتور، وكذلك نسبة السبعين في المئة.",
  video: { id: "creCHb8gNcM", title: "هل السوشيال ميديا بتأثر بالسلب على الحالة النفسية او المخ ؟", publishedAt: "2026-04-05", durationSec: 63 },
  ar: {
    question: "هل تؤثر وسائل التواصل الاجتماعي على الصحة النفسية؟",
    shortAnswer: "نعم. يقول د. محمد مغربي إن البيئة تؤثر في الإنسان كثيرًا، ووسائل التواصل الاجتماعي مجتمع مفتوح له مميزات وعيوب كثيرة. يرى الناس فيه من هم أعلى منهم أو أقل، فيتقلبون بين الحزن والفرح والرضا وعدم الرضا ويدخلون في دوامة نفسية ومقارنات. ويبقى المخ يعمل بشدة فيستهلك طاقة مكانها حياتك، ولذلك ينصح بتحديد وقت لها.",
    body: `## البيئة تؤثر في الإنسان

يقول الدكتور إن البيئة تؤثر في الإنسان تأثيرًا كبيرًا يقدّره بسبعين في المئة، وهو رقم كبير. وهذا التأثير يبدأ في إظهار جينات كل شخص، الحسن منها والسيئ.

## مجتمع مفتوح

وسائل التواصل الاجتماعي عيوبها كثيرة ومميزاتها كثيرة أيضًا. وهي مجتمع مفتوح يضع كل الدرجات أمام بعضها: هناك من يرى من هم أعلى منه كثيرًا، وهناك من يرى من هم أقل منه كثيرًا.

## دوامة المقارنة

يتقلب كل واحد بين الحزن والفرح والسعادة، وبين الشعور بالرضا وعدم الرضا، ويدخل في دوامة نفسية يخرج منها بخلل في التفكير: لماذا لستُ غنيًا مثل هذا؟ ولماذا ليس عندي ما عند تلك؟ وما قصة هذا الذي صار حديث الناس؟

## ماذا يحدث في المخ؟

يجد الشخص نفسه فجأة مصابًا بالصداع. فالدوبامين يتحرك، والمخ يعمل بدرجة شديدة جدًا، فيستهلك نفسه. وهذه الطاقة، كما يقول الدكتور، مكانها حياتك أنت.

## تحديد وقت

ينصح الدكتور بأن يُحدَّد لوسائل التواصل الاجتماعي وقت، ويذكر نصف ساعة مثالًا.`,
  },
  en: {
    question: "Does social media affect mental health?",
    shortAnswer: "Yes. Dr. Mohamed Maghraby says the environment affects a person greatly, and social media is an open society with many advantages and many faults. People see those far above them or far below, swing between sadness, joy, contentment and discontent, and fall into a spiral of comparison. The brain keeps working hard and burns energy that belongs in your own life, so he advises setting a time limit.",
    body: `## The environment affects a person

The doctor says the environment has a great effect on a person, which he puts at seventy percent, a large figure. That effect begins to bring out each person's genes, the good and the bad.

## An open society

Social media has many faults and many advantages too. It is an open society that puts every level in front of every other: some people see those far above them, and some see those far below.

## The spiral of comparison

Each person swings between sadness, joy and happiness, between feeling content and discontent, and enters a psychological spiral he comes out of with distorted thinking: why am I not rich like him? Why don't I have what she has? What is the story behind this trend?

## What happens in the brain?

The person suddenly finds he has a headache. Dopamine is moving, and the brain is working at a very high level, so it wears itself out. That energy, the doctor says, belongs in your own life.

## Setting a time

The doctor advises setting a time for social media, and gives half an hour as an example.`,
  },
};
export default q;
