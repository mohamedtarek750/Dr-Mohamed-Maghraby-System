import { env } from "@/server/lib/env";
import type { loadClinic } from "@/server/services/clinic";

type Clinic = Awaited<ReturnType<typeof loadClinic>>;
const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function clinicJsonLd(c: Clinic, locale: string) {
  const base = env.appUrl();
  const en = locale === "en";
  const physician = {
    "@type": "Physician",
    "@id": `${base}/#physician`,
    name: en ? c.identity.doctorEn : c.identity.doctorAr,
    medicalSpecialty: ["Neurologic", "Psychiatric"],
    jobTitle: "Neuropsychiatrist",
    url: base,
    sameAs: [c.identity.facebook, c.identity.facebook2, c.identity.instagram, c.identity.youtube, c.identity.tiktok].filter(Boolean),
    telephone: c.contact.numbers[0],
  };
  const clinics = c.branches.filter((b) => !b.isOnline).map((b) => ({
    "@type": "MedicalClinic",
    "@id": `${base}/branches/${b.slug}#clinic`,
    name: `${en ? c.identity.nameEn : c.identity.nameAr} — ${en ? b.nameEn : b.nameAr}`,
    address: { "@type": "PostalAddress", streetAddress: en ? b.addressEn : b.addressAr, addressLocality: b.slug === "mohandessin" ? "Giza" : "New Cairo", addressCountry: "EG" },
    hasMap: b.mapUrl,
    telephone: c.contact.numbers[0],
    url: `${base}${en ? "/en" : ""}/branches/${b.slug}`,
    medicalSpecialty: ["Neurologic", "Psychiatric"],
    openingHoursSpecification: b.periods.map((p) => ({ "@type": "OpeningHoursSpecification", dayOfWeek: DAY[p.weekday], opens: p.startTime, closes: p.endTime })),
    priceRange: `${Math.min(...[b.prices.regular, b.prices.urgent].filter(Boolean))}-${Math.max(b.prices.regular, b.prices.urgent)} EGP`,
    employee: { "@id": `${base}/#physician` },
  }));
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": `${base}/#website`, url: base, name: en ? c.identity.nameEn : c.identity.nameAr, inLanguage: ["ar", "en"] },
      physician,
      ...clinics,
    ],
  };
}

export function breadcrumbs(items: { name: string; path: string }[], locale: string) {
  const base = env.appUrl() + (locale === "en" ? "/en" : "");
  return {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: `${base}${it.path === "/" ? "" : it.path}` })),
  };
}
