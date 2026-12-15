import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { QUESTIONS } from "@/content/questions";
import type { Question } from "@/content/questions/types";
import { questionJsonLd } from "@/lib/jsonld";
import { clockDuration, findQuestion, isComplete, isLive, isoDuration, listQuestions, pendingQuestions, plainText, relatedQuestions } from "@/lib/questions";

const dir = path.resolve(import.meta.dirname, "../../src/content/questions");

const make = (slug: string, over: Partial<Question> = {}): Question => ({
  slug, category: "psychiatry", status: "published", needsTranscript: false, reviewedAt: "2026-12-01",
  video: { id: `vid-${slug}`, title: "عنوان", publishedAt: "2026-11-01", durationSec: 120 },
  ar: { question: "سؤال؟", shortAnswer: "إجابة", body: "نص" }, en: { question: "Question?", shortAnswer: "Answer", body: "Text" },
  ...over,
});

describe("questions section", () => {
  it("every question file is in the index, with its file name as the address", () => {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".ts") && !["index.ts", "types.ts"].includes(f)).map((f) => f.replace(/\.ts$/, "")).sort();
    expect(QUESTIONS.map((q) => q.slug).sort()).toEqual(files);
    for (const q of QUESTIONS) expect(q.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("one video serves one question only", () => {
    const ids = QUESTIONS.map((q) => q.video.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{11}$/);
  });

  it("a question marked published has every field filled in, and nothing is written without a transcript", () => {
    for (const q of QUESTIONS) {
      if (q.status === "published") expect(isComplete(q), q.slug).toBe(true);
      if (q.needsTranscript) expect(q.ar.shortAnswer + q.ar.body + q.en.shortAnswer + q.en.body, q.slug).toBe("");
      expect(q.ar.question.trim() && q.en.question.trim(), q.slug).toBeTruthy();
      expect(`${q.ar.question}${q.ar.shortAnswer}${q.ar.body}`, q.slug).not.toContain("المغربي");
    }
  });

  it("a written answer has both languages, and its direct answer is 40 to 60 words", () => {
    for (const q of QUESTIONS) {
      if (q.needsTranscript) continue;
      for (const t of [q.ar, q.en]) expect(t.shortAnswer.trim() && t.body.trim(), q.slug).toBeTruthy();
      const words = q.ar.shortAnswer.trim().split(/\s+/).length;
      expect(words, q.slug).toBeGreaterThanOrEqual(40);
      expect(words, q.slug).toBeLessThanOrEqual(60);
      expect(q.ar.body, q.slug).toContain("## ");
      expect(q.en.body.split("## ").length, q.slug).toBe(q.ar.body.split("## ").length);
    }
  });

  it("a draft never shows on the live site, written or not", () => {
    const all = [make("live"), make("written-draft", { status: "draft" }), make("empty-draft", { status: "draft", needsTranscript: true, ar: { question: "س؟", shortAnswer: "", body: "" } })];
    expect(listQuestions(false, all).map((q) => q.slug)).toEqual(["live"]);
    expect(findQuestion("written-draft", false, all)).toBeUndefined();
    expect(pendingQuestions(false, all)).toEqual([]);
    // off the live site the doctor can read a written draft; an unwritten one is only listed
    expect(listQuestions(true, all).map((q) => q.slug).sort()).toEqual(["live", "written-draft"]);
    expect(pendingQuestions(true, all).map((q) => q.slug)).toEqual(["empty-draft"]);
  });

  it("published but incomplete stays hidden", () => {
    const all = [make("no-review", { reviewedAt: null }), make("no-english", { en: { question: "Q?", shortAnswer: "", body: "" } }), make("no-text-yet", { needsTranscript: true })];
    expect(all.some(isLive)).toBe(false);
    expect(listQuestions(false, all)).toEqual([]);
  });

  it("a page may go live without the video's date and length; its structured data then leaves the video out, never guessing", () => {
    const yt = { watch: "https://www.youtube.com/watch?v=x", embed: "e", thumb: "t", transcript: "نص" };
    const full = make("full"), bare = make("bare", { video: { id: "x", title: "t", publishedAt: null, durationSec: null } });
    expect(isLive(bare)).toBe(true);
    const types = (q: Question) => (questionJsonLd(q, "ar", { home: "الرئيسية", hub: "أسئلة" }, { ...yt, duration: q.video.durationSec ? isoDuration(q.video.durationSec) : null })["@graph"] as { "@type": string }[]).map((n) => n["@type"]);
    expect(types(full)).toEqual(["MedicalWebPage", "VideoObject", "BreadcrumbList"]);
    expect(types(bare)).toEqual(["MedicalWebPage", "BreadcrumbList"]);
    const page = questionJsonLd(bare, "ar", { home: "h", hub: "q" }, { ...yt, duration: null })["@graph"][0] as Record<string, unknown>;
    expect(page.video).toBeUndefined();
  });

  it("related questions leave out the page itself and prefer the same category", () => {
    const all = [make("a"), make("b"), make("c", { category: "neurology" }), make("d"), make("e", { category: "neurology" })];
    const rel = relatedQuestions(all[0], 3, false, all).map((q) => q.slug);
    expect(rel).toHaveLength(3);
    expect(rel).not.toContain("a");
    expect(rel.slice(0, 2).sort()).toEqual(["b", "d"]);
  });

  it("durations and plain text", () => {
    expect(isoDuration(467)).toBe("PT7M47S");
    expect(isoDuration(4119)).toBe("PT1H8M39S");
    expect(isoDuration(45)).toBe("PT45S");
    expect(clockDuration(467)).toBe("7:47");
    expect(clockDuration(4119)).toBe("1:08:39");
    expect(plainText("## عنوان\n\n- نقطة\nفقرة")).toBe("عنوان\nنقطة\nفقرة");
  });
});
