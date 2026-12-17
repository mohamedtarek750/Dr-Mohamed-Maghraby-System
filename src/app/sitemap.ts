import type { MetadataRoute } from "next";
import { env } from "@/server/lib/env";
import { loadClinicShared as loadClinic } from "@/server/services/clinic";
import { listQuestions } from "@/lib/questions";
import { shownQuestions } from "@/server/web/questions";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = env.appUrl();
  let slugs: string[] = [];
  try { slugs = (await loadClinic()).branches.map((b) => b.slug); } catch { slugs = []; }
  let questions: ReturnType<typeof listQuestions> = [];
  try { questions = listQuestions(false, await shownQuestions()); } catch { questions = []; } // published only: a draft is never listed
  const paths = ["/", "/about", "/branches", ...slugs.map((s) => `/branches/${s}`), "/online", "/prices", "/faq",
    ...(questions.length ? ["/questions", ...questions.map((q) => `/questions/${q.slug}`)] : []), "/contact",
    "/legal/privacy", "/legal/terms", "/legal/booking-policy", "/legal/disclaimer", "/legal/telemedicine", "/legal/cookies"];
  return paths.map((p) => {
    const ar = `${base}${p === "/" ? "" : p}` || base;
    const en = `${base}/en${p === "/" ? "" : p}`;
    return { url: ar, lastModified: new Date(), changeFrequency: "weekly", priority: p === "/" ? 1 : 0.7, alternates: { languages: { ar, en, "x-default": ar } } };
  });
}
