import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic, Montserrat } from "next/font/google";
import { notFound } from "next/navigation";
import { NextIntlClientProvider, hasLocale } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { env } from "@/server/lib/env";
import { SwRegister } from "@/components/sw-register";
import "../globals.css";

const arabic = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], weight: ["400", "500", "600", "700"], variable: "--font-arabic", display: "swap" });
const latin = Montserrat({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-latin", display: "swap" });

export const viewport: Viewport = { themeColor: "#A32035", width: "device-width", initialScale: 1 };

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: new URL(env.appUrl()),
    manifest: "/manifest.webmanifest",
    // new file names whenever the picture changes: browsers keep an old icon for a long time otherwise
    icons: {
      icon: [{ url: "/brand/favicon-round-v3.png", sizes: "96x96", type: "image/png" }, { url: "/brand/favicon-round-48-v3.png", sizes: "48x48", type: "image/png" }],
      shortcut: "/favicon.ico",
      apple: [{ url: "/apple-touch-icon.png?v=3", sizes: "180x180" }],
    },
    openGraph: { images: [{ url: "/brand/og-v2.jpg", width: 1200, height: 630, alt: "Dr. Mohamed Maghraby" }] },
    twitter: { card: "summary_large_image", images: ["/brand/og-v2.jpg"] },
    appleWebApp: { capable: true, title: "د. محمد مغربي", statusBarStyle: "default" },
  };
}

export const dynamic = "force-dynamic";

export default async function LocaleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return (
    <html suppressHydrationWarning lang={locale} dir={locale === "ar" ? "rtl" : "ltr"} className={`${arabic.variable} ${latin.variable}`}>
      <body className="min-h-dvh antialiased">
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
        <SwRegister />
      </body>
    </html>
  );
}
