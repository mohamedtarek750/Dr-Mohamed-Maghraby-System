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

type QuestionLd = {
  slug: string; reviewedAt: string | null;
  video: { id: string; title: string; publishedAt: string | null; durationSec: number | null };
  ar: { question: string; shortAnswer: string; body: string }; en: { question: string; shortAnswer: string; body: string };
};

/** A question page: the page itself, the doctor's video it is built on, and its place in the site. */
export function questionJsonLd(q: QuestionLd, locale: string, labels: { home: string; hub: string }, yt: { watch: string; embed: string; thumb: string; duration: string | null; transcript: string }) {
  const root = env.appUrl();
  const base = root + (locale === "en" ? "/en" : "");
  const t = locale === "en" ? q.en : q.ar;
  const url = `${base}/questions/${q.slug}`;
  const doctor = { "@id": `${root}/#physician` };
  // a video is described only with its real upload date and length; without them the page stands on its own
  const video = !q.video.publishedAt || !yt.duration ? null : {
    "@type": "VideoObject", "@id": `${url}#video`,
    name: q.video.title, description: q.ar.shortAnswer, inLanguage: "ar",
    thumbnailUrl: yt.thumb, url: yt.watch, embedUrl: yt.embed,
    uploadDate: q.video.publishedAt, duration: yt.duration,
    ...(yt.transcript ? { transcript: yt.transcript } : {}),
  };
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "MedicalWebPage", "@id": `${url}#page`, url, name: t.question, headline: t.question, description: t.shortAnswer,
        inLanguage: locale === "en" ? "en" : "ar", isPartOf: { "@id": `${root}/#website` },
        author: doctor, reviewedBy: doctor, ...(q.reviewedAt ? { lastReviewed: q.reviewedAt, dateModified: q.reviewedAt } : {}),
        medicalAudience: { "@type": "MedicalAudience", audienceType: "Patient" },
        ...(video ? { video: { "@id": `${url}#video` } } : {}),
      },
      ...(video ? [video] : []),
      { ...breadcrumbs([{ name: labels.home, path: "/" }, { name: labels.hub, path: "/questions" }, { name: t.question, path: `/questions/${q.slug}` }], locale), "@context": undefined },
    ],
  };
}

/** The questions hub: a collection page with the list of question pages. */
export function questionsHubJsonLd(items: { slug: string; question: string }[], locale: string, title: string, description: string) {
  const root = env.appUrl();
  const base = root + (locale === "en" ? "/en" : "");
  return {
    "@context": "https://schema.org", "@type": "CollectionPage", "@id": `${base}/questions#page`, url: `${base}/questions`, name: title, description,
    inLanguage: locale === "en" ? "en" : "ar", isPartOf: { "@id": `${root}/#website` },
    mainEntity: { "@type": "ItemList", numberOfItems: items.length, itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.question, url: `${base}/questions/${it.slug}` })) },
  };
}
