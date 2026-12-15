import type { Question } from "./types";

const q: Question = {
  slug: "sudden-behaviour-change-and-stroke",
  category: "neurology",
  status: "published",
  needsTranscript: false,
  reviewedAt: "2026-12-15",
  reviewNote: "غُيّر السؤال عن «ما علامات الجلطة الدماغية؟» لأن الفيديو لا يعدّد علامات الجلطة، بل يروي حالة واحدة. نهاية النص الآلي غير واضحة: يُراجَع أن الرنين أظهر جلطة فعلًا.",
  video: { id: "MS5XKNL9bsg", title: "تغيير الشخصية المفاجئ مش دايماً نفسية.. ليه العياط أو التصرفات الغريبة ممكن تكون جلطة؟", publishedAt: "2026-05-19", durationSec: 103 },
  ar: {
    question: "هل تغيّر السلوك المفاجئ قد يكون جلطة في المخ؟",
    shortAnswer: "نعم، قد يكون. يروي د. محمد مغربي أن رجلًا عاديًا وُجد فجأة يبكي وحده ويتصرف تصرفات غريبة جدًا، فطلب له رنينًا على المخ، وتبيّن وجود جلطة. ويوضح أن هذا الجانب يخص المخ والأعصاب لا النفسية، وأن فقدان الذاكرة أو تغيّر التصرفات بعد إصابة في الرأس يستدعي أشعة مقطعية أو رنينًا للتأكد من سلامة المخ.",
    body: `## تغيّر مفاجئ في السلوك

يقول الدكتور إن هناك جانبًا لا يخص النفسية بل المخ والأعصاب، وإنه رأى ذلك كثيرًا: رجل عادي جدًا له شخصية معينة، وفجأة وجده أهله يبكي وحده ويفعل أشياء غريبة ويتصرف تصرفات غريبة جدًا. وحين جاءه شخص حدث له هذا التغيّر المفاجئ في السلوك، طلب منه رنينًا على المخ، وتبيّن وجود جلطة.

## فقدان الذاكرة بعد إصابة في الرأس

يقول الدكتور إن الخبطة في الرأس لها عامل كبير جدًا. ولذلك تُجرى أشعة مقطعية أو رنين لمعرفة هل المخ سليم أم يوجد نزيف.

والنزيف في المخ سبب رئيسي: يؤثر في منطقة معينة من الدماغ، فلا يتذكر الشخص، أو يكون في غيبوبة، أو يكون تائهًا. وقد لا يتذكر وتكون تصرفاته أيضًا غير طبيعية.

## هل يُعالَج الزهايمر؟

يقول الدكتور إنه لم يظهر في العالم علاج يُصلح الزهايمر، وإن العلاجات كلها تعمل على إبطاء تقدّمه. والسبب أنه مرض تنكّسي عصبي، أي شيء بدأ يضمر ويتلف، فبدل أن يتلف بسرعة يُبطَّأ تلفه.`,
  },
  en: {
    question: "Can a sudden change in behaviour be a stroke?",
    shortAnswer: "Yes, it can. Dr. Mohamed Maghraby tells of an ordinary man who was suddenly found crying alone and behaving very strangely; he asked for an MRI of the brain, and a clot was found. He explains that this side belongs to neurology, not psychology, and that memory loss or changed behaviour after a head injury calls for a CT or MRI scan to make sure the brain is sound.",
    body: `## A sudden change in behaviour

The doctor says there is a side that does not belong to psychology but to neurology, and that he has seen it often: a very ordinary man with a certain character, and suddenly his family found him crying alone, doing strange things and behaving very strangely. When a person came to him with this sudden change in behaviour, he asked for an MRI of the brain, and a clot was found.

## Memory loss after a head injury

The doctor says a blow to the head plays a very big part. That is why a CT or MRI scan is done, to find out whether the brain is sound or there is bleeding.

Bleeding in the brain is a main cause: it affects a certain area of the brain, so the person does not remember, or is in a coma, or is confused. He may not remember and his behaviour may also not be normal.

## Can Alzheimer's be cured?

The doctor says no treatment has appeared in the world that repairs Alzheimer's, and that all the treatments work on slowing its progress. The reason is that it is a neurodegenerative disease, meaning something has begun to shrink and be damaged; instead of being damaged quickly, the damage is slowed.`,
  },
};
export default q;
