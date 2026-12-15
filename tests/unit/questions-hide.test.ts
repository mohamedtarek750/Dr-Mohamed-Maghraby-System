import { beforeEach, describe, expect, it } from "vitest";
import { resetDb, staffActor } from "./helpers";
import { setQuestionHidden } from "@/server/services/admin";
import { getSetting } from "@/server/services/settings";
import { activity } from "@/server/services/activity";
import { QUESTIONS } from "@/content/questions";
import { findQuestion, listQuestions } from "@/lib/questions";

/** What every public page lists from: the questions not taken off the site (same rule as src/server/web/questions.ts). */
const shown = async () => { const { hidden } = await getSetting("questions"); return QUESTIONS.filter((q) => !hidden.includes(q.slug)); };

describe("taking a question off the site from the dashboard", () => {
  beforeEach(resetDb);

  it("a hidden question leaves every list and its own page; showing it brings it back", async () => {
    const owner = await staffActor("owner");
    const live = listQuestions(false, await shown());
    expect(live.length).toBeGreaterThan(1);
    const slug = live[0].slug;
    await setQuestionHidden(owner, slug, true);
    await setQuestionHidden(owner, slug, true); // twice changes nothing
    expect((await getSetting("questions")).hidden).toEqual([slug]);
    const after = listQuestions(false, await shown());
    expect(after.map((q) => q.slug)).not.toContain(slug);
    expect(after).toHaveLength(live.length - 1);
    expect(findQuestion(slug, false, await shown())).toBeUndefined();
    expect(findQuestion(slug, true, await shown())).toBeUndefined(); // not on the preview either
    await setQuestionHidden(owner, slug, false);
    expect((await getSetting("questions")).hidden).toEqual([]);
    expect(findQuestion(slug, false, await shown())?.slug).toBe(slug);
  });

  it("needs the website text permission, refuses an unknown address, and is written in the activity log by name", async () => {
    const owner = await staffActor("owner");
    const desk = await staffActor("booking_staff");
    desk.perms.delete("content.manage");
    const slug = QUESTIONS[0].slug;
    await expect(setQuestionHidden(desk, slug, true)).rejects.toThrow("forbidden");
    await expect(setQuestionHidden(owner, "no-such-question", true)).rejects.toThrow("not_found");
    await setQuestionHidden(owner, slug, true);
    const log = await activity({ group: "settings" }, "ar");
    const row = log.rows.find((r) => r.action.includes("إخفاء سؤال"));
    expect(row?.detail).toBe(QUESTIONS[0].ar.question);
  });
});
