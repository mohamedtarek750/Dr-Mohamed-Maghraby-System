import type { Metadata } from "next";
import { env } from "@/server/lib/env";

export function pageMeta(locale: string, path: string, title: string, description: string, opts: { noindex?: boolean } = {}): Metadata {
  const base = env.appUrl();
  const ar = `${base}${path === "/" ? "" : path}` || base;
  const en = `${base}/en${path === "/" ? "" : path}`;
  return {
    title, description,
    alternates: { canonical: locale === "en" ? en : ar || "/", languages: { ar, en, "x-default": ar } },
    openGraph: { title, description, url: locale === "en" ? en : ar, siteName: locale === "en" ? "Dr. Mohamed Maghraby" : "د. محمد مغربي", locale: locale === "en" ? "en_US" : "ar_EG", type: "website", images: [{ url: "/brand/og-v2.jpg", width: 1200, height: 630, alt: "Dr. Mohamed Maghraby" }] },
    twitter: { card: "summary_large_image", title, description, images: ["/brand/og-v2.jpg"] },
    robots: opts.noindex ? { index: false, follow: false } : undefined,
  };
}
export const noindex: Metadata = { robots: { index: false, follow: false } };

export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

/** Minimal, safe renderer for content blocks: "## " headings, "- " bullets, blank lines = paragraphs. No HTML. */
export function Prose({ text }: { text: string }) {
  const blocks = text.split(/\n\s*\n/);
  return (
    <div className="prose-c">
      {blocks.map((b, i) => {
        const lines = b.split("\n").filter(Boolean);
        if (!lines.length) return null;
        if (lines.every((l) => l.startsWith("- "))) return <ul key={i}>{lines.map((l, j) => <li key={j}>{l.slice(2)}</li>)}</ul>;
        return (
          <div key={i}>
            {lines.map((l, j) => l.startsWith("## ") ? <h2 key={j}>{l.slice(3)}</h2> : l.startsWith("- ") ? <ul key={j}><li>{l.slice(2)}</li></ul> : <p key={j}>{l}</p>)}
          </div>
        );
      })}
    </div>
  );
}

/** Parse the FAQ content block ("Q:/س:" and "A:/ج:" lines). */
export function parseFaq(text: string) {
  const out: { q: string; a: string }[] = [];
  for (const chunk of text.split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    const q = lines.find((l) => /^(Q:|س:)/.test(l));
    const a = lines.filter((l) => /^(A:|ج:)/.test(l)).join(" ");
    if (q && a) out.push({ q: q.replace(/^(Q:|س:)\s*/, ""), a: a.replace(/^(A:|ج:)\s*/, "") });
  }
  return out;
}
