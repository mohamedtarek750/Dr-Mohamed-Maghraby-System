"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useLocale } from "next-intl";
import { Search, X } from "lucide-react";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { quickSearchAction } from "@/app/actions/staff";
import { L, fileNo } from "@/lib/l";

type Found = { patients: { id: string; name: string; fileNo: number; phone: string | null }[]; bookings: { id: string; code: string; name: string; date: string }[] };

/** «بحث» at the top of every page: type a name, mobile, file number or booking code and jump straight to it. */
export function QuickSearch({ canPatients }: { canPatients: boolean }) {
  const locale = useLocale(); const router = useRouter(); const path = usePathname();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [busy, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => { if (open) { setQ(""); setFound(null); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setFound(null); return; }
    const t = setTimeout(() => start(async () => { const r = await quickSearchAction(term); if (r.ok && r.data) setFound(r.data); }), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [open]);
  const empty = found && !found.patients.length && !found.bookings.length;
  const day = (d: string) => new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG-u-nu-latn", { timeZone: "UTC", day: "numeric", month: "long" }).format(new Date(`${d}T12:00:00Z`));
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)} aria-haspopup="dialog"><Search size={17} aria-hidden /><span>{L(locale, "بحث", "Search")}</span></button>
      {open && (
        <div className="fixed inset-0 z-50 bg-ink/40" role="dialog" aria-modal="true" aria-label={L(locale, "بحث", "Search")} onClick={() => setOpen(false)}>
          <div className="mx-auto mt-0 max-w-xl bg-white p-3 shadow-xl sm:mt-16 sm:rounded-2xl sm:p-4" onClick={(e) => e.stopPropagation()}>
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (canPatients && q.trim()) router.push(`/dashboard/patients?q=${encodeURIComponent(q.trim())}`); }}>
              <label className="relative flex-1">
                <Search size={18} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
                <input ref={input} className="input ps-10 text-base" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search"
                  placeholder={L(locale, "الاسم أو الموبايل أو رقم الملف أو رقم الحجز", "Name, mobile, file no. or booking code")} aria-label={L(locale, "ابحث", "Search")} />
              </label>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)} aria-label={L(locale, "إغلاق", "Close")}><X size={20} /></button>
            </form>
            <div className="mt-2 max-h-[70dvh] overflow-y-auto">
              {q.trim().length < 2 && <p className="p-2 text-sm text-muted">{L(locale, "اكتب حرفين على الأقل.", "Type at least two characters.")}</p>}
              {busy && !found && <p className="p-2 text-sm text-muted">{L(locale, "جارٍ البحث…", "Searching…")}</p>}
              {empty && <p className="p-2 text-sm text-muted">{L(locale, "لا توجد نتائج.", "No results.")}</p>}
              {found && found.bookings.length > 0 && (
                <ul className="divide-y divide-line">
                  {found.bookings.map((b) => (
                    <li key={b.id}><Link href={`/dashboard/bookings/${b.id}`} className="flex items-center justify-between gap-2 rounded-xl p-3 hover:bg-paper">
                      <span><span className="block font-semibold">{b.name}</span><span className="block text-xs text-muted">{L(locale, "حجز", "Booking")} <span className="font-mono" dir="ltr">{b.code}</span> · {day(b.date)}</span></span>
                      <span className="text-sm font-semibold text-crimson">{L(locale, "فتح الحجز", "Open booking")}</span>
                    </Link></li>
                  ))}
                </ul>
              )}
              {found && found.patients.length > 0 && (
                <ul className="divide-y divide-line">
                  {found.patients.map((p) => (
                    <li key={p.id}><Link href={`/dashboard/patients/${p.id}`} className="flex items-center justify-between gap-2 rounded-xl p-3 hover:bg-paper">
                      <span><span className="block font-semibold">{p.name}</span><span className="block text-xs text-muted"><span className="font-mono" dir="ltr">{fileNo(p.fileNo)}</span>{p.phone && <> · <span dir="ltr">{p.phone}</span></>}</span></span>
                      <span className="text-sm font-semibold text-crimson">{L(locale, "فتح الملف", "Open file")}</span>
                    </Link></li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
