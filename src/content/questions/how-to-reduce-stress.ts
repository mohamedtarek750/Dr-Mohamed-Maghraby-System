import type { Question } from "./types";

const q: Question = {
  slug: "how-to-reduce-stress",
  category: "psychiatry",
  status: "published",
  needsTranscript: false,
  reviewedAt: "2026-12-15",
  reviewNote: "نسبة الخمسين في المئة قالها الدكتور في الفيديو، وتُراجَع قبل النشر.",
  video: { id: "ENCF3w7L93k", title: "طرق تقليل التوتر", publishedAt: null, durationSec: null },
  ar: {
    question: "كيف أقلل التوتر؟",
    shortAnswer: "يذكر د. محمد مغربي أمرين يقللان التوتر. الأول المشي والرياضة: من يمشي مشيًا سريعًا أو يجري جريًا خفيفًا بانتظام، ثلث ساعة إلى نصف ساعة كل يوم، يتحكم في خوفه بقوة. والثاني النوم: أن ينال الإنسان قسطًا كافيًا من الراحة ولا يسهر، فتنضبط ساعته البيولوجية. ويقول إن التوتر يبدأ عندها يقل بنسبة خمسين في المئة.",
    body: `## أولًا: المشي والرياضة

يقول الدكتور إن من يمشون مشيًا سريعًا أو يجرون جريًا خفيفًا، وينتظمون على ذلك كل يوم ثلث ساعة أو نصف ساعة، ومن يتحركون كثيرًا عمومًا، يتحكمون في خوفهم بقوة شديدة.

ويستدل على ذلك بمشهدين:

- الطلاب وقت الامتحانات يقفون على باب اللجنة ممسكين بكتبهم ويتحركون كل قليل، لأن الحركة تقلل التوتر.
- الشخص المتوتر يهز رجله كل قليل، لأنه يشعر أن توتره يقل حين يهزها.

## ثانيًا: النوم

أن ينام الإنسان عدد ساعات كافيًا. ويقول الدكتور إن ذلك ليس له مقياس ثابت، فلا يوجد شيء اسمه ست ساعات أو ثماني ساعات. المهم الظروف التي ينام فيها، والحالة النفسية التي ينام عليها.

وحين ينال الإنسان قسطًا كافيًا من الراحة، ولا يسهر، وينضبط نومه لتنضبط الساعة البيولوجية لجسمه، يبدأ التوتر يقل بنسبة خمسين في المئة، وهو رقم كبير جدًا.`,
  },
  en: {
    question: "How can I reduce stress?",
    shortAnswer: "Dr. Mohamed Maghraby names two things that lower stress. The first is walking and exercise: people who walk briskly or jog lightly on a regular basis, twenty to thirty minutes a day, control their fear strongly. The second is sleep: getting enough rest and not staying up late, so the body clock is set right. He says stress then begins to drop by fifty percent.",
    body: `## First: walking and exercise

The doctor says people who walk briskly or jog lightly and keep it up every day for twenty minutes or half an hour, and people who move a lot in general, control their fear very strongly.

He points to two scenes as evidence:

- Students at exam time stand at the door of the hall holding their books and moving every little while, because movement lowers stress.
- A tense person keeps shaking his leg, because he feels his tension drops when he does.

## Second: sleep

That a person sleeps enough hours. The doctor says there is no fixed measure for this; there is no such thing as six hours or eight hours. What matters is the conditions he sleeps in and the state of mind he sleeps in.

When a person gets enough rest, does not stay up late and keeps his sleep regular so that his body clock is set right, stress begins to drop by fifty percent, which is a very large figure.`,
  },
};
export default q;
