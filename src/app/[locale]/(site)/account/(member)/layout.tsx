import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requirePatient } from "@/server/web/current";
import { L } from "@/lib/l";
import { SignOutButton } from "@/components/account-client";

export const metadata = { robots: { index: false, follow: false } };

export default async function AccountLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const v = await requirePatient(locale, "/account");
  const items = [
    ["/account", L(locale, "حجوزاتي", "My bookings")],
    ["/account/profiles", L(locale, "المرضى", "Patients")],
    ["/account/documents", L(locale, "ملفاتي", "My documents")],
    ["/account/settings", L(locale, "الإعدادات", "Settings")],
  ];
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{L(locale, "مرحبًا", "Hello")}, <b className="text-ink">{v.user.name || v.user.email}</b></p>
        <SignOutButton label={L(locale, "تسجيل الخروج", "Sign out")} />
      </div>
      {!v.user.emailVerifiedAt && (
        <Link href="/account/verify" className="mb-4 block rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm font-semibold text-warn">
          {L(locale, "أكّد بريدك الإلكتروني لإتمام الحجز ←", "Verify your email to complete bookings →")}
        </Link>
      )}
      <nav className="mb-6 flex gap-1 overflow-x-auto rounded-xl bg-paper p-1" aria-label="account">
        {items.map(([h, l]) => <Link key={h} href={h} className="btn btn-secondary btn-sm whitespace-nowrap">{l}</Link>)}
      </nav>
      {children}
    </div>
  );
}
