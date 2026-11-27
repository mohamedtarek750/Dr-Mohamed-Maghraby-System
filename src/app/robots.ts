import type { MetadataRoute } from "next";
import { env } from "@/server/lib/env";

const PRIVATE = ["/dashboard", "/en/dashboard", "/account", "/en/account", "/api/", "/pay/", "/en/pay/", "/book", "/en/book"];

export default function robots(): MetadataRoute.Robots {
  const base = env.appUrl();
  const ai = ["GPTBot", "ChatGPT-User", "OAI-SearchBot", "ClaudeBot", "Claude-User", "Claude-SearchBot", "PerplexityBot", "Google-Extended", "Applebot-Extended", "CCBot"];
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE },
      ...ai.map((ua) => ({ userAgent: ua, allow: "/", disallow: PRIVATE })),
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
