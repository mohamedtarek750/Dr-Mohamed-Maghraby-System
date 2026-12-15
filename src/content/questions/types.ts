/**
 * One question of the "Questions & answers" section. Each question lives in its own file in this folder and is
 * listed in index.ts.
 *
 * status: every question starts as "draft". A draft is never shown on the live site, in the sitemap or in llms.txt.
 * It goes live only when the owner changes status to "published" after the doctor has reviewed the text, and only
 * if both languages are written and reviewedAt is set (see isComplete in src/lib/questions.ts). The clinic can also
 * take any question off the site from the dashboard ("أسئلة وإجابات"), without touching these files.
 *
 * needsTranscript: true while the video has no written text to work from. The answer is never written without it.
 *
 * Medical content (shortAnswer, body) comes only from what the doctor says in the video.
 */
export type QuestionText = {
  /** the question as people type it into a search box */
  question: string;
  /** direct answer, 40 to 60 words */
  shortAnswer: string;
  /** "What the doctor said": "## " headings, "- " bullets, blank line between paragraphs */
  body: string;
};

export type Question = {
  /** short English address: /questions/<slug> */
  slug: string;
  category: "psychiatry" | "neurology";
  status: "draft" | "published";
  needsTranscript: boolean;
  /** depression and self-harm topics: the page shows the emergency notice */
  sensitive?: boolean;
  /** date the doctor reviewed the text, YYYY-MM-DD */
  reviewedAt: string | null;
  /** a note for the doctor's review (Arabic); shown on the draft page only, never on a live page */
  reviewNote?: string;
  /** the video on the doctor's official YouTube channel; one video serves one question only.
   *  publishedAt / durationSec are the real values from YouTube, or null when not known (never guessed) */
  video: { id: string; title: string; publishedAt: string | null; durationSec: number | null };
  ar: QuestionText;
  en: QuestionText;
};

/** The doctor's official YouTube channel: the only accepted source of videos. */
export const CHANNEL_ID = "UCR7-vMeMy5slnjuMuuFPl5A";
