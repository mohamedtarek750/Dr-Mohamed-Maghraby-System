import { cache } from "react";
import { QUESTIONS } from "@/content/questions";
import type { Question } from "@/content/questions/types";
import { getSetting } from "../services/settings";

/** Questions the clinic has not taken off the site from the dashboard. Every public page lists from this. */
export const shownQuestions = cache(async (): Promise<Question[]> => {
  const { hidden } = await getSetting("questions");
  return hidden.length ? QUESTIONS.filter((q) => !hidden.includes(q.slug)) : QUESTIONS;
});
