import { QUESTIONS } from "@/content/questions";
import type { Question } from "@/content/questions/types";

export type { Question };

/** Everything a page needs before it may go live: both languages written, reviewed, and the video's real details. */
export function isComplete(q: Question): boolean {
  const filled = (t: Question["ar"]) => !!t.question.trim() && !!t.shortAnswer.trim() && !!t.body.trim();
  return filled(q.ar) && filled(q.en) && !q.needsTranscript && !!q.reviewedAt && !!q.video.publishedAt && !!q.video.durationSec;
}

/** Live on the site: marked "published" by the owner and complete. A draft is never live. */
export const isLive = (q: Question) => q.status === "published" && isComplete(q);

/** Has text to read (a draft waiting for the doctor's review, or a live page). */
const hasText = (q: Question) => !!q.ar.shortAnswer.trim() && !!q.ar.body.trim();

/**
 * Drafts are shown only off the live site (local runs and preview deployments), so the doctor can read a page
 * before it is published. On the live site this is always false.
 */
export const previewDrafts = () => process.env.VERCEL_ENV !== "production" && (!!process.env.VERCEL_ENV || process.env.NODE_ENV !== "production");

const newestFirst = (a: Question, b: Question) =>
  (b.reviewedAt ?? "").localeCompare(a.reviewedAt ?? "") || (b.video.publishedAt ?? "").localeCompare(a.video.publishedAt ?? "") || a.slug.localeCompare(b.slug);

/** Questions that have a page: the live ones, plus (when drafts are previewed) written drafts. Newest first. */
export function listQuestions(drafts = previewDrafts(), all: Question[] = QUESTIONS): Question[] {
  return all.filter((q) => isLive(q) || (drafts && hasText(q))).sort(newestFirst);
}

/** Questions still waiting for a transcript or for writing: listed on the preview only, never linked. */
export function pendingQuestions(drafts = previewDrafts(), all: Question[] = QUESTIONS): Question[] {
  return drafts ? all.filter((q) => !isLive(q) && !hasText(q)) : [];
}

export function findQuestion(slug: string, drafts = previewDrafts(), all: Question[] = QUESTIONS): Question | undefined {
  return listQuestions(drafts, all).find((q) => q.slug === slug);
}

/** Up to n other questions, the same category first. */
export function relatedQuestions(q: Question, n = 3, drafts = previewDrafts(), all: Question[] = QUESTIONS): Question[] {
  const others = listQuestions(drafts, all).filter((o) => o.slug !== q.slug);
  return [...others.filter((o) => o.category === q.category), ...others.filter((o) => o.category !== q.category)].slice(0, n);
}

export const CATEGORIES = [
  { key: "psychiatry", ar: "الطب النفسي", en: "Psychiatry" },
  { key: "neurology", ar: "المخ والأعصاب", en: "Neurology" },
] as const;

export const youtubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const youtubeEmbedUrl = (id: string) => `https://www.youtube-nocookie.com/embed/${id}`;
export const youtubeThumbUrl = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** 467 -> "PT7M47S" (schema.org duration). */
export function isoDuration(sec: number): string {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}${s || (!h && !m) ? `${s}S` : ""}`;
}

/** 467 -> "7:47". */
export function clockDuration(sec: number): string {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

/** Body text without the "## " and "- " markers, for the video's written text in structured data. */
export const plainText = (body: string) => body.split("\n").map((l) => l.replace(/^(## |- )/, "").trim()).filter(Boolean).join("\n");

/** "2026-12-15" -> a long date in the page's language. */
export function longDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}
