"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { Menu, X, LogOut } from "lucide-react";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { signOutAction } from "@/app/actions/auth";
import { L, cn } from "@/lib/l";

export function DashNav({ items, name }: { items: { href: string; label: string }[]; name: string }) {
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
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-white px-3 lg:ps-64">
        <div className="flex items-center gap-2">
          <button className="btn btn-ghost btn-sm px-2 lg:hidden" aria-label={L(locale, "القائمة", "Menu")} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X size={20} /> : <Menu size={20} />}</button>
          <span className="text-sm font-semibold">{name}</span>
        </div>
        <div className="flex items-center gap-1">
          <Link href={path} locale={locale === "ar" ? "en" : "ar"} className="btn btn-ghost btn-sm">{locale === "ar" ? "English" : "العربية"}</Link>
          <button className="btn btn-ghost btn-sm" onClick={async () => { await signOutAction(); router.replace("/dashboard/login"); router.refresh(); }}><LogOut size={16} /><span className="hidden sm:inline">{L(locale, "خروج", "Sign out")}</span></button>
        </div>
      </header>
      <aside className="fixed inset-y-0 start-0 z-20 hidden w-60 overflow-y-auto border-e border-line bg-white pt-14 lg:block">{list}</aside>
      {open && <div className="fixed inset-0 top-14 z-40 overflow-y-auto bg-white lg:hidden">{list}</div>}
    </>
  );
}
