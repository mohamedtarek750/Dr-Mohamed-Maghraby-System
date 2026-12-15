import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getClinic } from "@/server/services/clinic";
import { currentViewer } from "@/server/web/current";
import { isTestMode } from "@/server/providers/payment";
import { LocaleSwitch, MobileMenu } from "./site-client";
import { L } from "@/lib/l";
import { SocialLinks } from "./social-links";
import { MadeBy } from "./made-by";
import { listQuestions } from "@/lib/questions";
import { shownQuestions } from "@/server/web/questions";
import fs from "node:fs";
import path from "node:path";

export const hasLogo = () => { try { return fs.existsSync(path.join(process.cwd(), "public/brand/logo.png")); } catch { return false; } };

export function TestBanner({ locale }: { locale: string }) {
  if (!isTestMode()) return null;
  return (
    <div className="bg-warn-soft px-4 py-1.5 text-center text-xs font-semibold text-warn" role="status">
      {L(locale, "وضع التجربة: لا يتم خصم أي أموال حقيقية", "Test mode: no real money is charged")}
    </div>
  );
}

export async function Header({ locale }: { locale: string }) {
  const t = await getTranslations("nav");
  const clinic = await getClinic();
  const viewer = await currentViewer();
  const hasQuestions = listQuestions(undefined, await shownQuestions()).length > 0;
  const items = [
    { href: "/about", label: t("about") },
    { href: "/branches", label: t("branches") },
    { href: "/online", label: t("online") },
    ...(hasQuestions ? [{ href: "/questions", label: t("questions") }] : []),
    { href: "/faq", label: t("faq") },
    { href: "/contact", label: t("contact") },
  ];
  const accountHref = viewer?.user.kind === "staff" ? "/dashboard" : viewer ? "/account" : "/account/login";
  const accountLabel = viewer?.user.kind === "staff" ? t("dashboard") : viewer ? t("account") : t("signIn");
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/90 backdrop-blur">
      <TestBanner locale={locale} />
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
        <Link href="/" className="flex items-center gap-2 font-bold text-ink">
          {hasLogo() ? <Image src="/brand/logo.png" alt="" width={36} height={36} className="rounded" /> :
            <Image src="/brand/avatar-v2.png" alt="" width={44} height={44} className="h-11 w-11 rounded-full object-cover ring-2 ring-blush" />}
          <span className="whitespace-nowrap text-sm leading-tight sm:text-base">{locale === "en" ? clinic.identity.doctorEn : clinic.identity.doctorAr}</span>
        </Link>
        <nav aria-label="main" className="hidden items-center gap-1 lg:flex">
          {items.map((i) => <Link key={i.href} href={i.href} className="rounded-lg px-3 py-2 text-sm text-ink-soft hover:bg-paper hover:text-ink">{i.label}</Link>)}
        </nav>
        <div className="flex items-center gap-2">
          <LocaleSwitch label={t("language")} />
          <Link href={accountHref} className="btn btn-ghost btn-sm hidden sm:inline-flex">{accountLabel}</Link>
          <Link href="/book" className="btn btn-primary btn-sm">{t("book")}</Link>
          <MobileMenu items={[...items, { href: accountHref, label: accountLabel }]} label={t("menu")} />
        </div>
      </div>
    </header>
  );
}

export async function Footer({ locale }: { locale: string }) {
  const t = await getTranslations();
  const c = await getClinic();
  const hasQuestions = listQuestions(undefined, await shownQuestions()).length > 0;
  const legal = [
    ["/legal/privacy", L(locale, "سياسة الخصوصية", "Privacy policy")],
    ["/legal/terms", L(locale, "شروط الاستخدام", "Terms of use")],
    ["/legal/booking-policy", L(locale, "سياسة الحجز والإلغاء والاسترداد", "Booking, cancellation and refund policy")],
    ["/prices", L(locale, "طرق الدفع", "Payment methods")],
    ["/legal/disclaimer", L(locale, "إخلاء المسؤولية الطبية والطوارئ", "Medical disclaimer and emergencies")],
    ["/legal/telemedicine", L(locale, "الموافقة على الاستشارة عن بُعد", "Telemedicine consent")],
    ["/legal/cookies", L(locale, "ملفات تعريف الارتباط", "Cookies")],
  ];
  return (
    <footer className="mt-16 border-t border-line bg-paper">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
        <div>
          <p className="font-bold">{locale === "en" ? c.identity.nameEn : c.identity.nameAr}</p>
          <ul className="mt-3 space-y-1 text-sm text-ink-soft">
            {c.contact.numbers.map((n) => <li key={n} dir="ltr" className="text-start"><a href={`tel:${n}`} className="hover:text-crimson">{n}</a></li>)}
          </ul>
          {c.contact.emergency && <p className="mt-2 text-sm font-semibold text-err">{L(locale, "الطوارئ:", "Emergencies:")} <a href={`tel:${c.contact.emergency}`} dir="ltr">{c.contact.emergency}</a></p>}
          <p className="mt-2 text-sm text-muted">{L(locale, "مواعيد التواصل", "Contact hours")}: <span dir="ltr">{c.contact.open}–{c.contact.close}</span></p>
          <SocialLinks identity={c.identity} size="sm" className="mt-3" />
        </div>
        <div>
          <p className="font-bold">{t("nav.branches")}</p>
          <ul className="mt-3 space-y-1 text-sm">
            {c.branches.map((b) => <li key={b.id}><Link href={`/branches/${b.slug}`} className="text-ink-soft hover:text-crimson">{locale === "en" ? b.nameEn : b.nameAr}</Link></li>)}
          </ul>
          {hasQuestions && <p className="mt-4 text-sm"><Link href="/questions" className="font-bold hover:text-crimson">{t("nav.questions")}</Link></p>}
        </div>
        <div>
          <p className="font-bold">{t("footer.legal")}</p>
          <ul className="mt-3 space-y-1 text-sm">
            {legal.map(([h, l]) => <li key={h}><Link href={h} className="text-ink-soft hover:text-crimson">{l}</Link></li>)}
          </ul>
        </div>
      </div>
      <div className="border-t border-line px-4 py-4 text-center text-xs text-ink-soft">
        <p>{t("footer.emergency")}</p>
        <p className="mt-1 text-muted">© {new Date().getFullYear()} {locale === "en" ? c.identity.doctorEn : c.identity.doctorAr}</p>
      </div>
      <MadeBy className="border-t border-line" />
    </footer>
  );
}
