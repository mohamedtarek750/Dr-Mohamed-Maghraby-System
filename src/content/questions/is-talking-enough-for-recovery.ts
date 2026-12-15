import type { Question } from "./types";

const q: Question = {
  slug: "is-talking-enough-for-recovery",
  category: "psychiatry",
  status: "published",
  needsTranscript: false,
  sensitive: true,
  reviewedAt: "2026-12-15",
  reviewNote: "الكلمة الأخيرة في النص الآلي غير واضحة («الإحباط والانتكاس»)، وتُراجَع.",
  video: { id: "UQ7UzgGaBSw", title: "ليه الكلام والفضفضة مش كفاية؟.. سيكولوجية التعافي الكيميائي.", publishedAt: "2026-05-01", durationSec: 61 },
  ar: {
    question: "هل تكفي الفضفضة للعلاج النفسي؟",
    shortAnswer: "ليس دائمًا. يقول د. محمد مغربي إن التوازن الكيميائي يلعب دورًا كبيرًا في سلوك الإنسان. فهناك اكتئاب كيميائي يأتي تدريجيًا، ولا يشعر صاحبه بأنه بخير إلا حين يعود هذا التوازن، وذلك يحتاج إلى علاج دوائي والتزام قوي. ويحذّر من ضغط الأهل على المريض ليفعل ما لا يقدر عليه، لأن ذلك يصيبه بالإحباط والانتكاس.",
    body: `## التوازن الكيميائي والسلوك

يقول الدكتور إننا كلنا نعبّر عن مشاعرنا بطرق مختلفة، وإن التوازن الكيميائي يلعب دورًا كبيرًا جدًا في سلوك الإنسان، وفي إظهار الجزء الجيد من شخصيته أو الجزء السلبي منها.

## الاكتئاب يأتي تدريجيًا

يفرّق الدكتور بين اضطراب عدم التكيف، وهو اضطراب مزاجي، وبين الاكتئاب. فالاكتئاب يأتي تدريجيًا: يبدأ ثم يكمل ويسحب الإنسان معه.

## الاكتئاب الكيميائي

هناك اكتئاب كيميائي، ومعناه أن الشخص لن يشعر بأنه بخير إلا حين يحدث التوازن الكيميائي. وهذا التوازن يحتاج إلى علاج دوائي والتزام قوي جدًا. ويقول الدكتور إن العلاج آمن جدًا، وإن الطب يتطور كل يوم وتظهر حلول جديدة وحديثة.

## الالتزام بقدر الاستطاعة

الالتزام المطلوب هو ما يستطيعه الإنسان. فالطبيب يعرف أن المريض في ظروفه الحالية لا يقدر على أشياء معينة، فلا يطلبها منه.

## ضغط الأهل

قد يضغط الأهل على المريض: لا بد أن تخرج، وهو يقول: لا أقدر. فيصاب بالإحباط والانتكاس. ويصف الدكتور ذلك بأنه الخوف الحقيقي.`,
  },
  en: {
    question: "Is talking it out enough for recovery?",
    shortAnswer: "Not always. Dr. Mohamed Maghraby says chemical balance plays a large part in how a person behaves. There is a chemical depression that comes on gradually, and the person does not feel well until that balance returns, which needs medication and strong commitment. He warns against families pressing the patient to do what he cannot, because that leaves him frustrated and can set him back.",
    body: `## Chemical balance and behaviour

The doctor says we all express our feelings in different ways, and that chemical balance plays a very large part in a person's behaviour and in bringing out the good side of his character or the negative side.

## Depression comes on gradually

The doctor separates adjustment disorder, which is a mood disorder, from depression. Depression comes gradually: it starts, then continues and pulls the person along with it.

## Chemical depression

There is a chemical depression, which means the person will not feel well until the chemical balance returns. That balance needs medication and very strong commitment. The doctor says the treatment is very safe, and that medicine advances every day with new and modern solutions.

## Commitment within one's ability

The commitment asked for is what the person is able to do. The doctor knows that the patient, in his present circumstances, cannot do certain things, so he does not ask them of him.

## Pressure from the family

The family may press the patient: you must go out, while he says: I cannot. He ends up frustrated and set back. The doctor describes that as the real fear.`,
  },
};
export default q;
