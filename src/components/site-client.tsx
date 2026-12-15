"use client";
import { useState } from "react";
import { useLocale } from "next-intl";
import { Menu, X } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";

export function LocaleSwitch({ label }: { label: string }) {
  const locale = useLocale();
  const pathname = usePathname();
  return (
    <Link href={pathname} locale={locale === "ar" ? "en" : "ar"} replace className="btn btn-ghost btn-sm" hrefLang={locale === "ar" ? "en" : "ar"}>
      {label}
    </Link>
  );
}

export function MobileMenu({ items, label }: { items: { href: string; label: string }[]; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:hidden">
      <button type="button" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)} className="btn btn-ghost btn-sm px-2">
        {open ? <X size={22} /> : <Menu size={22} />}
      </button>
      {open && (
        <div className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-line bg-white pb-[env(safe-area-inset-bottom)] shadow-sm">
          <nav className="mx-auto flex max-w-6xl flex-col px-4 py-2">
            {items.map((i) => (
              <Link key={i.href} href={i.href} onClick={() => setOpen(false)} className="rounded-lg px-3 py-3 text-ink hover:bg-paper">{i.label}</Link>
            ))}
          </nav>
        </div>
      )}
    </div>
  );
}
