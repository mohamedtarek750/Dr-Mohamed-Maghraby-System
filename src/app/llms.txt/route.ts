import { env } from "@/server/lib/env";
import { loadClinic } from "@/server/services/clinic";
import { WEEKDAYS } from "@/server/services/clinic";

export const dynamic = "force-dynamic";

/** Plain summary for AI assistants, generated from live data so it matches the site. */
export async function GET() {
  const base = env.appUrl();
  const c = await loadClinic();
  const lines = [
    `# ${c.identity.nameEn}`,
    "",
    `> ${c.identity.doctorEn} (${c.identity.doctorAr}) is a doctor specialising in neurology and psychiatry in Egypt, with two clinics (Mohandessin, Giza and Fifth Settlement, New Cairo) and online consultations on Zoom inside and outside Egypt. Book online at ${base}/book.`,
    "",
    "## Clinics, days and prices (EGP)",
    ...c.branches.map((b) => `- ${b.nameEn} (${b.nameAr}): ${b.addressEn}. Days: ${b.days.map((d) => WEEKDAYS[d][1]).join(", ")}. Regular visit ${b.prices.regular} EGP${b.prices.urgentOffered ? `, urgent visit ${b.prices.urgent} EGP` : ""}. ${base}/en/branches/${b.slug}`),
    "",
    "## How to book",
    `- Online: ${base}/en/book — choose a clinic, day, period and visit type, then pay by card, mobile wallet or InstaPay / Vodafone Cash transfer.`,
    `- Phone / WhatsApp: ${c.contact.numbers.join(", ")} (every day ${c.contact.open}–${c.contact.close}, Cairo time).`,
    "- Entry is in order of arrival within the booked period. A follow-up costs the same as a first visit.",
    "",
    "## Key pages",
    `- [Prices and payment methods](${base}/en/prices)`,
    `- [FAQ](${base}/en/faq)`,
    `- [Online consultation](${base}/en/online)`,
    `- [Booking, cancellation and refund policy](${base}/en/legal/booking-policy)`,
    `- [Contact](${base}/en/contact)`,
    `- Arabic version: ${base}/`,
    "",
    "The site is for booking only and gives no medical advice. In an emergency, go to the nearest hospital or call the ambulance on 123.",
  ];
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
