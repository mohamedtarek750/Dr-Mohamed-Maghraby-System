import Image from "next/image";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requirePatient } from "@/server/web/current";
import { getClinic } from "@/server/services/clinic";
import { L } from "@/lib/l";
import { SignOutButton } from "@/components/account-client";
import { LocaleSwitch } from "@/components/site-client";
import { TestBanner } from "@/components/site-chrome";
import { NoticeBell, PortalNav, type PortalItem } from "@/components/portal";
import { unseenNotices } from "@/server/services/portal";
import { THEME_INIT, ThemeScope, ThemeToggle } from "@/components/theme";

export const metadata = { robots: { index: false, follow: false } };

/**
 * The patient's own space, apart from the public site: their visits, files, settings, booking and payment.
 * Nothing here leads back to the pages that introduce the clinic.
 */
export default async function PortalLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale, "/account");
  const c = await getClinic();
  const unseen = await unseenNotices(v.user.id);
  const items: PortalItem[] = [
    { href: "/account", label: L(locale, "الرئيسية", "Home"), icon: "home" },
    { href: "/account/visits", label: L(locale, "زياراتي", "Visits"), icon: "visits" },
    { href: "/account/prescriptions", label: L(locale, "الروشتات", "Prescriptions"), icon: "rx" },
    { href: "/account/documents", label: L(locale, "تحاليل وأشعة", "Labs & scans"), icon: "files" },
    { href: "/account/settings", label: L(locale, "الإعدادات", "Settings"), icon: "settings" },
  ];
  return (
    <div className="flex min-h-dvh flex-col bg-paper">
      <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      <ThemeScope />
      <header className="sticky top-0 z-40 border-b border-line bg-white">
        <TestBanner locale={locale} />
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-4">
          <Link href="/account" className="flex min-w-0 items-center gap-2 font-bold">
            <Image src="/brand/avatar-v2.png" alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-full object-cover ring-2 ring-blush" />
            <span className="truncate text-sm">{locale === "en" ? c.identity.doctorEn : c.identity.doctorAr}</span>
          </Link>
          <div className="flex shrink-0 items-center gap-1">
            <NoticeBell count={unseen} label={L(locale, "الإشعارات", "Notifications")} />
            <ThemeToggle dark={L(locale, "الوضع الليلي", "Dark mode")} light={L(locale, "الوضع النهاري", "Light mode")} />
            <LocaleSwitch label={locale === "ar" ? "English" : "العربية"} />
            <SignOutButton label={L(locale, "خروج", "Sign out")} />
          </div>
        </div>
      </header>
      <PortalNav items={items} />
      <main id="main" className="mx-auto w-full max-w-4xl flex-1 px-4 pb-24 pt-6 sm:pb-6">
        {!v.user.emailVerifiedAt && (
          <Link href="/account/verify" className="mb-4 block rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm font-semibold text-warn">
            {L(locale, "أكّد بريدك الإلكتروني لإتمام الحجز ←", "Verify your email to complete bookings →")}
          </Link>
        )}
        {children}
      </main>
    </div>
  );
}
