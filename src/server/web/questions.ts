import { cache } from "react";
import { QUESTIONS } from "@/content/questions";
import type { Question } from "@/content/questions/types";
import { getSiteSettings } from "../services/clinic";

/**
 * Questions the clinic has not taken off the site from the dashboard. Every public page lists from this, so when the
 * doctor switches the whole section off it is empty: the menu link, the home list, the pages and the site map all go.
 */
export const shownQuestions = cache(async (): Promise<Question[]> => {
  const { questions: { hidden }, clinicRules } = await getSiteSettings(["questions", "clinicRules"]);
  if (!clinicRules.siteQuestions) return [];
  return hidden.length ? QUESTIONS.filter((q) => !hidden.includes(q.slug)) : QUESTIONS;
});
