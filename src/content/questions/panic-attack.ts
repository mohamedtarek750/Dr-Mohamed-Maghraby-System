import type { Question } from "./types";

const q: Question = {
  slug: "panic-attack",
  category: "psychiatry",
  status: "published",
  needsTranscript: false,
  reviewedAt: "2026-12-15",
  video: { id: "JyDqXZKnnds", title: "بتحس إنك بتموت وأنت سليم؟.. السر اللي مبيظهرش في رسم القلب وعلاجه في إيدك!", publishedAt: null, durationSec: null },
  ar: {
    question: "ما هي نوبة الهلع؟",
    shortAnswer: "نوبة الهلع، كما يصفها د. محمد مغربي، نوبة ليس لها سبب: شخص نائم أو لم يفعل شيئًا يشعر فجأة بالاختناق وبضربات قلب سريعة جدًا، وتسيطر عليه فكرة أنه يموت الآن. يذهب إلى المستشفى فيجدون قلبه سليمًا. وتختفي النوبة وحدها خلال عشرين إلى ثلاثين دقيقة، وتتأثر بطريقة تفكير الشخص وتفاعله مع الموقف.",
    body: `## كيف تبدو النوبة؟

- تأتي بلا سبب، حتى والشخص نائم أو لم يفعل شيئًا.
- شعور مفاجئ بالاختناق.
- ضربات قلب سريعة جدًا في الصدر.
- إحساس بأنه يموت، وتسيطر عليه فكرة الموت.

## الفحوصات تأتي سليمة

يذهب المصاب إلى المستشفى ويفحصه الأطباء، ويُجرى له رسم قلب وأشعة على القلب وإنزيمات القلب، فتكون النتيجة أن قلبه سليم.

## كم تستمر؟

تختفي النوبة وحدها خلال عشرين إلى ثلاثين دقيقة. وقد يتغير ذلك بحسب طريقة تفكير الشخص وتفاعله مع الموقف: من يعرف أنها نوبة هلع وكم تستمر يختلف عمن لا يعرف ويظن أنه سيموت فعلًا.

## ماذا يحدث في الجسم؟

يذكر الدكتور أن الأدرينالين يكون مرتفعًا، وأن الكورتيزول هو الهرمون المسؤول عن التوتر، ومعه الكورتيكوتروبين، وأن ذلك قد يؤدي إلى التهابات أو أوجاع في الجسم.`,
  },
  en: {
    question: "What is a panic attack?",
    shortAnswer: "A panic attack, as Dr. Mohamed Maghraby describes it, is an attack with no cause: a person who is asleep or doing nothing suddenly feels he is choking, with a very fast heartbeat, and is gripped by the thought that he is dying right now. At the hospital his heart is found healthy. The attack fades by itself within twenty to thirty minutes, and is shaped by how the person thinks and reacts.",
    body: `## What does an attack look like?

- It comes with no cause, even when the person is asleep or has done nothing.
- A sudden feeling of choking.
- A very fast heartbeat in the chest.
- A feeling that he is dying, with the thought of death taking over.

## The tests come back normal

The person goes to hospital and is examined by doctors. He has an ECG, a heart scan and heart enzyme tests, and the result is that his heart is healthy.

## How long does it last?

The attack fades by itself within twenty to thirty minutes. This can change with how the person thinks and reacts: someone who knows it is a panic attack and how long it lasts is different from someone who does not and believes he is really going to die.

## What happens in the body?

The doctor mentions that adrenaline is high, that cortisol is the hormone responsible for stress, along with corticotropin, and that this may lead to inflammation or aches in the body.`,
  },
};
export default q;
