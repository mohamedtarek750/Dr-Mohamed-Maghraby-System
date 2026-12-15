import type { Question } from "./types";

const q: Question = {
  slug: "personality-disorder-vs-mental-illness",
  category: "psychiatry",
  status: "published",
  needsTranscript: false,
  reviewedAt: "2026-12-15",
  reviewNote: "المطابقة متوسطة: الفيديو يذكر اضطراب الشخصية في جملة واحدة (الشخصية النرجسية) ثم يشرح اضطراب القلق مثالًا للمرض النفسي. يقرر الدكتور هل يكفي ذلك لهذا السؤال.",
  video: { id: "ZEl9NTW3wkg", title: "الفرق بين اضطراب الشخصية والمرض النفسي.. مين فيهم محتاج دواء؟", publishedAt: "2026-05-04", durationSec: 95 },
  ar: {
    question: "ما الفرق بين اضطراب الشخصية والمرض النفسي؟",
    shortAnswer: "يفرّق د. محمد مغربي بين الاثنين: المرض النفسي خلل كيميائي، أما اضطراب الشخصية، مثل الشخصية النرجسية، فقد يوجد عند شخص ليس عنده مرض نفسي. ويضرب مثالًا للمرض النفسي باضطراب القلق: صاحبه يكبّر الأمور ويفسرها تفسيرًا كارثيًا ويفرط في التفكير في المستقبل، وقد تصحبه أعراض جسمانية، وهو يحتاج إلى علاج دوائي يحقق التوازن الداخلي.",
    body: `## اضطراب الشخصية ليس مرضًا نفسيًا بالضرورة

يقول الدكتور إن هناك فرقًا بين الاثنين: قد يكون الشخص بلا مرض نفسي، أي بلا خلل كيميائي، لكن عنده اضطراب شخصية نرجسي. فالنرجسية اضطراب في الشخصية.

## مثال المرض النفسي: القلق

في المقابل يدخل العيادة شخص قلق، يتكلم وفي جسمه رعشة، وعنده أعراض قلق شديدة. وينظر الطبيب إلى أي درجة وصلت هذه الأعراض. وقد يكون معه اكتئاب، وهو ما يسمى الاكتئاب المصحوب بأعراض قلق.

## كيف يفكر صاحب اضطراب القلق؟

- يكبّر الأمور كثيرًا، وهو ما يسمى التفسير الكارثي للأمور. مثاله أم خرجت ابنتها ولم ترد على الهاتف، فتتصور أن مكروهًا كبيرًا أصابها، مع أن الهاتف ربما فرغ شحنه.
- القلق على أمور كثيرة، كما في اضطراب القلق العام: أم مسؤولة، قلقة على زوجها وعلى أولادها، حتى تُستنزَف مع الوقت.
- ربط الأمور ببعضها وتكرار «ماذا لو؟».
- التفكير في المستقبل بشكل مبالغ فيه.
- الخوف من الحاضر: «أخاف أن يحدث شيء الآن».

وقد تأتي مع ذلك أعراض جسمانية بحسب نوع الاضطراب.

## هل يحتاج إلى دواء؟

يقول الدكتور إن اضطراب القلق مرض نفسي، ويحتاج إلى العلاج الدوائي ليتحقق التوازن الداخلي.`,
  },
  en: {
    question: "What is the difference between a personality disorder and a mental illness?",
    shortAnswer: "Dr. Mohamed Maghraby separates the two: a mental illness is a chemical imbalance, while a personality disorder, such as narcissistic personality, can exist in someone who has no mental illness. As an example of mental illness he gives anxiety disorder: the person magnifies things, reads them as catastrophes and thinks too much about the future, sometimes with physical symptoms, and needs medication to restore the internal balance.",
    body: `## A personality disorder is not necessarily a mental illness

The doctor says there is a difference between the two: a person may have no mental illness, meaning no chemical imbalance, yet have narcissistic personality disorder. Narcissism is a disorder of personality.

## The example of mental illness: anxiety

By contrast, an anxious person walks into the clinic, speaking with a tremor in his body and showing strong anxiety symptoms. The doctor looks at how far these symptoms have gone. Depression may come with it, which is called depression with anxiety symptoms.

## How does a person with an anxiety disorder think?

- He magnifies things greatly, which is called catastrophic misinterpretation. The example is a mother whose daughter went out and did not answer her phone, so she imagines something terrible has happened to her, when the phone may simply have run out of battery.
- Worry about many things, as in generalized anxiety disorder: a mother with responsibilities, worried about her husband and her children, until she is worn out over time.
- Linking things together and repeating "what if?"
- Thinking about the future in an exaggerated way.
- Fear of the present: "I am afraid something will happen now."

Physical symptoms may come with this, depending on the type of disorder.

## Does it need medication?

The doctor says anxiety disorder is a mental illness and needs medication so that the internal balance is achieved.`,
  },
};
export default q;
