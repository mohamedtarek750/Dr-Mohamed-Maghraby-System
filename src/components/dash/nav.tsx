"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { Menu, X, LogOut } from "lucide-react";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { signOutAction } from "@/app/actions/auth";
import { L, cn } from "@/lib/l";

export function DashNav({ items, name, banner, children }: { items: { href: string; label: string }[]; name: string; banner?: React.ReactNode; children: React.ReactNode }) {
  const locale = useLocale(); const path = usePathname(); const router = useRouter();
  const [open, setOpen] = useState(false);
  const active = (h: string) => (h === "/dashboard" ? path === h : path.startsWith(h));
  const list = (
    <nav className="flex flex-col gap-0.5 p-3" aria-label="dashboard">
      {items.map((i) => (
        <Link key={i.href} href={i.href} onClick={() => setOpen(false)} aria-current={active(i.href) ? "page" : undefined}
          className={cn("rounded-lg px-3 py-2.5 text-sm", active(i.href) ? "bg-blush font-semibold text-crimson" : "text-ink-soft hover:bg-paper")}>{i.label}</Link>
      ))}
    </nav>
  );
  return (
    <>
      <div className="sticky top-0 z-30">
      {banner}
      <header className="flex h-14 items-center justify-between border-b border-line bg-white px-3">
        <div className="flex items-center gap-2">
          <button className="btn btn-ghost btn-sm px-2 lg:hidden" aria-label={L(locale, "القائمة", "Menu")} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={20} /> : <Menu size={20} />}</button>
          <span className="text-sm font-semibold">{name}</span>
        </div>
        <div className="flex items-center gap-1">
          <Link href={path} locale={locale === "ar" ? "en" : "ar"} className="btn btn-ghost btn-sm">{locale === "ar" ? "English" : "العربية"}</Link>
          <button className="btn btn-ghost btn-sm" onClick={async () => { await signOutAction(); router.replace("/dashboard/login"); router.refresh(); }}><LogOut size={16} /><span className="hidden sm:inline">{L(locale, "خروج", "Sign out")}</span></button>
        </div>
      </header>
      {open && <div className="absolute inset-x-0 top-full z-40 h-[calc(100dvh-3.5rem)] overflow-y-auto bg-white lg:hidden">{list}</div>}
      </div>
      <div className="flex">
        <aside className={cn("sticky hidden w-60 shrink-0 overflow-y-auto border-e border-line bg-white lg:block", banner ? "top-[5.25rem] h-[calc(100dvh-5.25rem)]" : "top-14 h-[calc(100dvh-3.5rem)]")}>{list}</aside>
        <main id="main" className="min-w-0 flex-1 px-3 py-5 sm:px-5"><div className="mx-auto max-w-5xl">{children}</div></main>
      </div>
    </>
  );
}
