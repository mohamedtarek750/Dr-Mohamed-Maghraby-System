"use client";
import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { ArrowRight, ArrowLeft, Menu, X, LogOut, Home, Plus, Wallet, Phone, List, CalendarDays, Users, BarChart3, Undo2, Clock, Settings, FileText, ShieldCheck, History, Mail, UserRound, Repeat, Globe, TrendingUp, Receipt, Stethoscope, Video } from "lucide-react";

const ICONS: Record<string, typeof Home> = { home: Home, plus: Plus, wallet: Wallet, phone: Phone, list: List, calendar: CalendarDays, users: Users, chart: BarChart3, undo: Undo2, clock: Clock, settings: Settings, file: FileText, shield: ShieldCheck, history: History, mail: Mail, user: UserRound, repeat: Repeat, globe: Globe, profit: TrendingUp, receipt: Receipt, stethoscope: Stethoscope, video: Video };
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { signOutAction } from "@/app/actions/auth";
import { L, cn } from "@/lib/l";
import { ThemeToggle } from "@/components/theme";
import { QuickSearch } from "./quick-search";

export function DashNav({ items, groups, name, banner, search, children }: { items: { href: string; label: string; icon: string; group: string }[]; groups: Record<string, string>; name: string; banner?: React.ReactNode; search?: { patients: boolean } | null; children: React.ReactNode }) {
  const locale = useLocale(); const path = usePathname(); const router = useRouter();
  const [open, setOpen] = useState(false);
  useEffect(() => { document.body.style.overflow = open ? "hidden" : ""; return () => { document.body.style.overflow = ""; }; }, [open]);
  useEffect(() => setOpen(false), [path]);
  const active = (h: string) => (h === "/dashboard" ? path === h : path.startsWith(h));
  const list = (
    <nav className="flex flex-col gap-4 p-3" aria-label="dashboard">
      {Object.entries(groups).map(([g, title]) => {
        const its = items.filter((i) => i.group === g);
        if (!its.length) return null;
        const links = its.map((i) => {
              const Icon = ICONS[i.icon] ?? Home;
              return (
                <Link key={i.href} href={i.href} onClick={() => setOpen(false)} aria-current={active(i.href) ? "page" : undefined}
                  className={cn("flex items-center gap-3 rounded-xl px-3 py-3 text-[15px]", active(i.href) ? "bg-blush font-semibold text-crimson" : "text-ink hover:bg-paper")}>
                  <Icon size={19} aria-hidden />{i.label}
                </Link>
              );
            });
        if (g === "more" && its.length > 1) return (
          <details key={g} open={its.some((i) => active(i.href))} className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl px-3 py-2 text-xs font-bold text-muted hover:bg-paper">{title}<span className="transition group-open:rotate-180">▾</span></summary>
            {links}
          </details>
        );
        return (
          <div key={g}>
            {g !== "more" && !(its.length === 1 && its[0].label === title) && <p className="px-3 pb-1 text-xs font-bold text-muted">{title}</p>}
            {links}
          </div>
        );
      })}
      <div className="flex items-center gap-1 border-t border-line pt-3 sm:hidden">
        <ThemeToggle dark={L(locale, "الوضع الليلي", "Dark mode")} light={L(locale, "الوضع النهاري", "Light mode")} />
        <Link href={path} locale={locale === "ar" ? "en" : "ar"} replace className="btn btn-ghost btn-sm">{locale === "ar" ? "English" : "العربية"}</Link>
      </div>
    </nav>
  );
  return (
    <>
      <div className="sticky top-0 z-30">
      {banner}
      <header className="flex h-14 items-center justify-between border-b border-line bg-white px-3">
        <div className="flex items-center gap-2">
          <button className="btn btn-ghost btn-sm px-2 lg:hidden" aria-label={L(locale, "القائمة", "Menu")} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={22} /> : <Menu size={22} />}<span className="text-sm">{L(locale, "القائمة", "Menu")}</span></button>
          <span className="hidden text-sm font-semibold sm:inline">{name}</span>
        </div>
        <div className="flex items-center gap-1">
          {search && <QuickSearch canPatients={search.patients} />}
          <span className="hidden items-center gap-1 sm:flex">
            <ThemeToggle dark={L(locale, "الوضع الليلي", "Dark mode")} light={L(locale, "الوضع النهاري", "Light mode")} />
            <Link href={path} locale={locale === "ar" ? "en" : "ar"} replace className="btn btn-ghost btn-sm">{locale === "ar" ? "English" : "العربية"}</Link>
          </span>
          <button className="btn btn-ghost btn-sm" onClick={async () => { await signOutAction(); router.replace("/dashboard/login"); router.refresh(); }}><LogOut size={16} /><span>{L(locale, "خروج", "Sign out")}</span></button>
        </div>
      </header>
      {open && <div className="absolute inset-x-0 top-full z-40 h-[calc(100dvh-100%)] overflow-y-auto overscroll-contain bg-white pb-[max(2rem,env(safe-area-inset-bottom))] lg:hidden">{list}</div>}
      </div>
      <div className="flex">
        <aside className={cn("sticky hidden w-64 shrink-0 overflow-y-auto border-e border-line bg-white lg:block", banner ? "top-[5.25rem] h-[calc(100dvh-5.25rem)]" : "top-14 h-[calc(100dvh-3.5rem)]")}>{list}</aside>
        <main id="main" className="min-w-0 flex-1 px-3 py-5 sm:px-5"><div className="mx-auto max-w-5xl">{path !== "/dashboard" && <BackButton path={path} />}{children}</div></main>
      </div>
    </>
  );
}

/** Plain navigation back: previous page if we came from inside the dashboard, otherwise one level up. Never undoes anything. */
function BackButton({ path }: { path: string }) {
  const locale = useLocale(); const router = useRouter();
  const up = path.split("/").slice(0, -1).join("/") || "/dashboard";
  const go = () => {
    const ref = typeof document !== "undefined" ? document.referrer : "";
    if (window.history.length > 1 && (!ref || new URL(ref).origin === window.location.origin)) router.back();
    else router.push(up);
  };
  const Icon = locale === "en" ? ArrowLeft : ArrowRight;
  return <button type="button" onClick={go} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-ink-soft hover:text-crimson"><Icon size={16} />{L(locale, "رجوع", "Back")}</button>;
}
