import { env } from "@/server/lib/env";
import { loadClinicShared as loadClinic } from "@/server/services/clinic";
import { WEEKDAYS } from "@/server/services/clinic";
import { listQuestions } from "@/lib/questions";
import { shownQuestions } from "@/server/web/questions";

export const dynamic = "force-dynamic";

/** Plain summary for AI assistants, generated from live data so it matches the site. */
export async function GET() {
  const base = env.appUrl();
  const c = await loadClinic();
  const questions = listQuestions(false, await shownQuestions()); // published only
  const lines = [
    `# ${c.identity.nameEn}`,
    "",
    `> ${c.identity.doctorEn} (${c.identity.doctorAr}) is a doctor specialising in neurology and psychiatry in Egypt, with two clinics (Mohandessin, Giza and Fifth Settlement, New Cairo) and online consultations on Zoom inside and outside Egypt. Book online at ${base}/book.`,
    "",
    "## Clinics and days",
    ...c.branches.map((b) => `- ${b.nameEn} (${b.nameAr}): ${b.addressEn}. Days: ${b.days.map((d) => WEEKDAYS[d][1]).join(", ")}. ${b.isOnline ? "No fixed hours: the clinic arranges the time after booking. " : ""}${base}/en/branches/${b.slug}`),
    "",
    "## How to book",
    `- Online: ${base}/en/book — choose a clinic, day, period and visit type, then pay by card, mobile wallet or InstaPay / Vodafone Cash transfer.`,
    `- Phone / WhatsApp: ${c.contact.numbers.join(", ")} (every day ${c.contact.open}–${c.contact.close}, Cairo time).`,
    "- Clinic visits: entry is in order of arrival within the booked period. Online consultations get a set time from the clinic.",
    "",
    "## Key pages",
    `- [Payment methods](${base}/en/prices)`,
    `- [FAQ](${base}/en/faq)`,
    `- [Online consultation](${base}/en/online)`,
    `- [Booking, cancellation and refund policy](${base}/en/legal/booking-policy)`,
    `- [Contact](${base}/en/contact)`,
    `- Arabic version: ${base}/`,
    "",
    ...(questions.length ? [
      "## Questions answered by the doctor",
      "Each page has a short written answer, the fuller text of what the doctor said, and a link to his video (in Arabic) on his official YouTube channel.",
      ...questions.map((q) => `- [${q.en.question}](${base}/en/questions/${q.slug}) (Arabic: ${base}/questions/${q.slug}): ${q.en.shortAnswer}`),
      "",
    ] : []),
    "The content is for awareness only and does not replace a medical consultation. In an emergency, go to the nearest hospital or call the ambulance on 123.",
  ];
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
